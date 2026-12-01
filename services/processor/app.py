"""
TJ Universal Video Intelligence AI — video processing service.

Cloudflare Workers cannot run yt-dlp, FFmpeg or Whisper, so this small FastAPI
service does the heavy work and returns a JSON contract the frontend understands:

  POST /analyse  {url, max_seconds, transcribe}
    -> {source, captions, scenes, frames, coverage, engine, warnings}

  POST /render   {sourceUrl, start, end, aspect}
    -> video/mp4 bytes (used by the Worker /api/clips proxy)

  GET  /health   -> {ok, engine, version, features}

Everything is real: yt-dlp downloads, FFmpeg extracts audio/frames/scenes,
faster-whisper transcribes. Nothing is fabricated when a step fails — the
warnings array says what was skipped and the coverage reflects it.

Run locally:
  pip install -r requirements.txt
  uvicorn app:app --host 0.0.0.0 --port 8000

Environment:
  PROCESSOR_TOKEN   optional shared bearer token (recommended)
  ALLOWED_ORIGIN    CORS origin (default *)
  MAX_DOWNLOAD_MB   default 512
  WHISPER_MODEL     default base (tiny|base|small|medium|large-v3)
  WORK_DIR          scratch directory, default /tmp/tjv
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import tempfile
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field

VERSION = "1.0.0"
ENGINE = "yt-dlp + FFmpeg + faster-whisper"
WORK_DIR = Path(os.environ.get("WORK_DIR", "/tmp/tjv"))
WORK_DIR.mkdir(parents=True, exist_ok=True)
MAX_DOWNLOAD_MB = int(os.environ.get("MAX_DOWNLOAD_MB", "512"))
PROCESSOR_TOKEN = os.environ.get("PROCESSOR_TOKEN", "").strip()
WHISPER_MODEL = os.environ.get("WHISPER_MODEL", "base")

app = FastAPI(title="TJ Universal Video Processor", version=VERSION)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[os.environ.get("ALLOWED_ORIGIN", "*")],
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)

_whisper_model = None  # lazily loaded; loading costs a few seconds


class AnalyseRequest(BaseModel):
    url: str
    max_seconds: int = Field(default=600, ge=10, le=3600)
    transcribe: bool = True


class RenderRequest(BaseModel):
    sourceUrl: str
    start: float = Field(ge=0)
    end: float = Field(gt=0)
    aspect: str = "9:16"


def require_auth(authorization: Optional[str]) -> None:
    if not PROCESSOR_TOKEN:
        return
    if authorization != f"Bearer {PROCESSOR_TOKEN}":
        raise HTTPException(status_code=401, detail="Unauthorized")


def run(cmd: List[str], timeout: int = 900) -> subprocess.CompletedProcess:
    return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, check=False)


def ffprobe_duration(path: Path) -> Optional[float]:
    proc = run(
        [
            "ffprobe", "-v", "error", "-show_entries", "format=duration",
            "-of", "default=noprint_wrappers=1:nokey=1", str(path),
        ],
        timeout=120,
    )
    try:
        return float(proc.stdout.strip())
    except (TypeError, ValueError):
        return None


def merge_ranges(ranges: List[Dict[str, float]]) -> List[Dict[str, float]]:
    """Union overlapping transcript ranges — the same maths as the frontend."""
    valid = sorted(
        ({"start": max(0.0, r["start"]), "end": max(0.0, r["end"])} for r in ranges if r["end"] > r["start"]),
        key=lambda r: r["start"],
    )
    merged: List[Dict[str, float]] = []
    for item in valid:
        if merged and item["start"] <= merged[-1]["end"] + 0.01:
            merged[-1]["end"] = max(merged[-1]["end"], item["end"])
        else:
            merged.append(item)
    return merged


def coverage_from_segments(segments: List[Dict[str, Any]], duration: float, method: str, warnings: List[str]) -> Dict[str, Any]:
    merged = merge_ranges([{"start": s["start"], "end": s["end"]} for s in segments])
    analysed = sum(max(0.0, r["end"] - r["start"]) for r in merged)
    total = max(0.0, duration or (merged[-1]["end"] if merged else 0.0))
    percent = round(min(100.0, (analysed / total) * 100)) if total else 0
    gaps: List[Dict[str, float]] = []
    cursor = 0.0
    for r in merged:
        if r["start"] - cursor >= 1:
            gaps.append({"start": round(cursor, 2), "end": round(r["start"], 2)})
        cursor = max(cursor, r["end"])
    if total - cursor >= 1:
        gaps.append({"start": round(cursor, 2), "end": round(total, 2)})
    return {
        "analysedSeconds": round(analysed, 1),
        "totalSeconds": round(total, 1),
        "percent": percent,
        "method": method,
        "gaps": gaps,
        "warnings": warnings,
    }


def download(url: str, work: Path) -> Dict[str, Any]:
    """Download the smallest acceptable MP4 with yt-dlp."""
    out = work / "source.%(ext)s"
    proc = run(
        [
            "yt-dlp",
            "--no-playlist",
            "--max-filesize", f"{MAX_DOWNLOAD_MB}M",
            "-f", "bv*[height<=720][ext=mp4]+ba[ext=m4a]/b[height<=720]/b",
            "--merge-output-format", "mp4",
            "--write-info-json",
            "--no-warnings",
            "-o", str(out),
            url,
        ],
        timeout=900,
    )
    info_path = work / "source.info.json"
    info: Dict[str, Any] = {}
    if info_path.exists():
        try:
            info = json.loads(info_path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            info = {}
    video = next((p for p in work.glob("source.*") if p.suffix in {".mp4", ".mkv", ".webm"}), None)
    if not video or not video.exists():
        detail = (proc.stderr or proc.stdout or "").strip().splitlines()
        raise HTTPException(
            status_code=502,
            detail="yt-dlp could not download this URL. " + (detail[-1] if detail else "No media produced."),
        )
    if not info:
        info = {"title": video.stem}
    return {"path": video, "info": info, "log": proc.stdout[-400:], "stderr": proc.stderr[-400:]}


def extract_audio(video: Path, work: Path) -> Optional[Path]:
    audio = work / "audio.wav"
    proc = run(
        ["ffmpeg", "-y", "-i", str(video), "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", str(audio)],
        timeout=600,
    )
    return audio if audio.exists() and audio.stat().st_size > 1024 else None


def transcribe_audio(audio: Path) -> List[Dict[str, Any]]:
    global _whisper_model
    from faster_whisper import WhisperModel  # imported lazily so /health works without the model

    if _whisper_model is None:
        _whisper_model = WhisperModel(WHISPER_MODEL, device="cpu", compute_type="int8")
    segments, _info = _whisper_model.transcribe(str(audio), vad_filter=True, beam_size=1)
    result: List[Dict[str, Any]] = []
    for seg in segments:
        text = (seg.text or "").strip()
        if text:
            result.append({"start": round(float(seg.start), 2), "end": round(float(seg.end), 2), "text": text})
    return result


def existing_captions(info: Dict[str, Any], work: Path) -> List[Dict[str, Any]]:
    """Reuse platform captions when yt-dlp wrote them, avoiding a Whisper pass."""
    for path in work.glob("source*.vtt"):
        try:
            return parse_vtt(path.read_text(encoding="utf-8"))
        except OSError:
            continue
    return []


def parse_vtt(text: str) -> List[Dict[str, Any]]:
    def ts(value: str) -> float:
        value = value.replace(",", ".")
        parts = value.split(":")
        seconds = 0.0
        for part in parts:
            seconds = seconds * 60 + float(part)
        return seconds

    segments: List[Dict[str, Any]] = []
    block: List[str] = []
    for line in text.splitlines() + [""]:
        if line.strip() == "":
            if block:
                timing = next((l for l in block if "-->" in l), None)
                if timing:
                    start_s, end_s = timing.split("-->")[:2]
                    body = " ".join(l for l in block if "-->" not in l and not l.strip().isdigit()).strip()
                    if body:
                        segments.append(
                            {"start": round(ts(start_s.strip().split()[0]), 2),
                             "end": round(ts(end_s.strip().split()[0]), 2), "text": body}
                        )
            block = []
        else:
            block.append(line.strip())
    return segments


def detect_scenes(video: Path, work: Path, threshold: float = 0.32) -> List[Dict[str, Any]]:
    proc = run(
        ["ffmpeg", "-i", str(video), "-filter:v", f"select='gt(scene,{threshold})',showinfo", "-f", "null", "-"],
        timeout=900,
    )
    scenes: List[Dict[str, Any]] = []
    for line in proc.stderr.splitlines():
        if "pts_time:" in line:
            try:
                time = float(line.split("pts_time:")[1].split()[0])
                scenes.append({"start": round(time, 2), "end": round(time, 2), "label": f"Scene {len(scenes) + 1}"})
            except (IndexError, ValueError):
                continue
    for i, scene in enumerate(scenes):
        scene["end"] = scenes[i + 1]["start"] if i + 1 < len(scenes) else scene["end"]
        scene["label"] = f"Scene {i + 1}"
    return scenes


def extract_frames(video: Path, work: Path, duration: float, count: int = 6) -> List[Dict[str, Any]]:
    frames: List[Dict[str, Any]] = []
    if duration <= 0:
        return frames
    step = max(1.0, duration / max(1, count))
    frames_dir = work / "frames"
    frames_dir.mkdir(exist_ok=True)
    for i in range(count):
        time = min(duration - 0.1, i * step + step / 2)
        target = frames_dir / f"frame_{i:02d}.jpg"
        run(
            ["ffmpeg", "-y", "-ss", f"{time:.2f}", "-i", str(video), "-frames:v", "1", "-vf", "scale=360:-2", str(target)],
            timeout=120,
        )
        if target.exists():
            frames.append({"time": round(time, 2), "file": str(target)})
    return frames


def guess_platform(url: str) -> str:
    host = url.split("//")[-1].split("/")[0].lower()
    if "youtube" in host or "youtu.be" in host:
        return "youtube"
    if "tiktok" in host:
        return "tiktok"
    if "instagram" in host:
        return "instagram"
    if "facebook" in host or "fb.watch" in host:
        return "facebook"
    if host in {"x.com", "twitter.com"}:
        return "x"
    if "vimeo" in host:
        return "vimeo"
    return "other"


@app.get("/health")
def health() -> Dict[str, Any]:
    return {
        "ok": True,
        "engine": ENGINE,
        "version": VERSION,
        "features": ["download", "audio", "transcribe", "captions", "scenes", "frames", "render"],
        "whisperModel": WHISPER_MODEL,
        "authRequired": bool(PROCESSOR_TOKEN),
    }


@app.post("/analyse")
def analyse(body: AnalyseRequest, authorization: Optional[str] = Header(default=None)) -> JSONResponse:
    require_auth(authorization)
    warnings: List[str] = []
    work = Path(tempfile.mkdtemp(dir=WORK_DIR, prefix="job-"))
    try:
        download_result = download(body.url, work)
        video: Path = download_result["path"]
        info = download_result["info"]
        duration = float(info.get("duration") or ffprobe_duration(video) or 0)

        if body.max_seconds and duration > body.max_seconds:
            trimmed = work / "trimmed.mp4"
            run(["ffmpeg", "-y", "-t", str(body.max_seconds), "-i", str(video), "-c", "copy", str(trimmed)], timeout=300)
            if trimmed.exists():
                video = trimmed
                duration = body.max_seconds
                warnings.append(f"Video trimmed to the first {body.max_seconds}s for processing.")

        segments = existing_captions(info, work)
        caption_source = "platform captions" if segments else ""
        if not segments and body.transcribe:
            audio = extract_audio(video, work)
            if audio:
                try:
                    segments = transcribe_audio(audio)
                    caption_source = f"Whisper ({WHISPER_MODEL})"
                except Exception as exc:  # noqa: BLE001 - report honestly
                    warnings.append(f"Whisper transcription failed: {exc}")
            else:
                warnings.append("FFmpeg could not extract an audio track.")
        if not segments:
            warnings.append("No captions or transcript were produced for this video.")

        scenes = detect_scenes(video, work)
        frames = extract_frames(video, work, duration)
        coverage = coverage_from_segments(
            segments,
            duration,
            f"yt-dlp + FFmpeg + {caption_source or 'no transcript'}",
            warnings,
        )

        return JSONResponse(
            {
                "source": {
                    "title": info.get("title") or video.stem,
                    "duration": round(duration, 2),
                    "thumbnail": info.get("thumbnail"),
                    "author": info.get("uploader") or info.get("channel"),
                    "platform": guess_platform(body.url),
                    "url": body.url,
                },
                "captions": {"segments": segments, "source": caption_source},
                "scenes": scenes,
                "frames": [{"time": f["time"]} for f in frames],
                "coverage": coverage,
                "engine": ENGINE,
                "warnings": warnings,
            }
        )
    finally:
        shutil.rmtree(work, ignore_errors=True)


@app.post("/render")
def render(body: RenderRequest, authorization: Optional[str] = Header(default=None)) -> Response:
    require_auth(authorization)
    if body.end <= body.start:
        raise HTTPException(status_code=400, detail="end must be greater than start")
    work = Path(tempfile.mkdtemp(dir=WORK_DIR, prefix="render-"))
    try:
        download_result = download(body.sourceUrl, work)
        video: Path = download_result["path"]
        output = work / "clip.mp4"
        if body.aspect == "9:16":
            vf = "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1"
        elif body.aspect == "1:1":
            vf = "scale=1080:1080:force_original_aspect_ratio=increase,crop=1080:1080,setsar=1"
        else:
            vf = "scale=-2:1080,setsar=1"
        proc = run(
            [
                "ffmpeg", "-y", "-ss", str(body.start), "-to", str(body.end), "-i", str(video),
                "-vf", vf, "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
                "-c:a", "aac", "-movflags", "+faststart", str(output),
            ],
            timeout=900,
        )
        if not output.exists():
            raise HTTPException(status_code=502, detail=f"FFmpeg render failed: {proc.stderr[-300:]}")
        return Response(content=output.read_bytes(), media_type="video/mp4")
    finally:
        shutil.rmtree(work, ignore_errors=True)


@app.get("/")
def root() -> Dict[str, str]:
    return {"service": "tj-universal-video-processor", "version": VERSION, "docs": "/docs"}
