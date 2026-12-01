# TJ Universal Video Processor

The video intelligence pipeline (download → captions/Whisper → scenes → frames → coverage) needs
`yt-dlp`, `FFmpeg` and Whisper. **Cloudflare Workers cannot run any of those**, so this service is a
separate container. The frontend talks to it directly, or through the Worker proxy at
`/api/video/analyse` when you want the token kept server-side.

| Endpoint | Purpose |
| --- | --- |
| `GET /health` | Capability probe used by the app's Settings diagnostics |
| `POST /analyse` | Download + captions/Whisper + scene detection + frames + real coverage |
| `POST /render` | Render a vertical/square clip with FFmpeg (the Worker `/api/clips` proxy calls this) |
| `GET /docs` | FastAPI schema |

## Contract

```jsonc
// POST /analyse  { "url": "https://…", "max_seconds": 600, "transcribe": true }
{
  "source":   { "title": "…", "duration": 754.2, "thumbnail": "…", "author": "…", "platform": "youtube", "url": "…" },
  "captions": { "segments": [{ "start": 0.0, "end": 3.2, "text": "…" }], "source": "platform captions" },
  "scenes":   [{ "start": 0.0, "end": 4.4, "label": "Scene 1" }],
  "frames":   [{ "time": 6.1 }],
  "coverage": {
    "analysedSeconds": 702.0, "totalSeconds": 754.2, "percent": 93,
    "method": "yt-dlp + FFmpeg + platform captions",
    "gaps": [{ "start": 640.0, "end": 682.0 }], "warnings": []
  },
  "engine": "yt-dlp + FFmpeg + faster-whisper",
  "warnings": []
}
```

`coverage` describes **how much of the video was actually processed**. It is never a prediction of
views or virality. When a step is skipped (no audio track, Whisper crash, trimmed source) the reason
appears in `warnings` and the percentage drops accordingly.

## Run locally

```bash
cd services/processor
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
# FFmpeg must be on PATH: https://ffmpeg.org/download.html
uvicorn app:app --host 0.0.0.0 --port 8000
curl localhost:8000/health
```

Then in the app: **Settings → Video processing service URL** = `http://localhost:8000`.
Because browser pages on `https://` cannot call `http://localhost`, run the app locally too, or put
the processor behind HTTPS.

## Host it cheaply

| Option | Free tier | Notes |
| --- | --- | --- |
| Fly.io | Limited free allowance / pay-as-you-go | `fly launch` with this Dockerfile; set `WHISPER_MODEL=tiny` to save RAM |
| Hugging Face Spaces | Free CPU Spaces (sleeps when idle) | Docker Space; good for demos, slow cold starts |
| Railway / Render | Trial credits, then paid | Simple Docker deploys |
| Oracle Cloud Always Free | ARM VM free tier | You run Docker yourself; the most genuinely free option |
| Your own VPS | — | `docker build -t tjv . && docker run -p 8000:8000 tjv` |

Free CPU processing is slow and memory-bound: `base` or `tiny` Whisper, `MAX_DOWNLOAD_MB` under 512,
and `max_seconds` capped at 300–600 on small instances. Nothing here is unlimited or instant.

## Environment

| Variable | Default | Meaning |
| --- | --- | --- |
| `PROCESSOR_TOKEN` | empty | Bearer token required on `/analyse` and `/render` |
| `ALLOWED_ORIGIN` | `*` | CORS origin — set it to your app origin in production |
| `WHISPER_MODEL` | `base` | `tiny`, `base`, `small`, `medium`, `large-v3` |
| `MAX_DOWNLOAD_MB` | `512` | Refuse larger downloads |
| `WORK_DIR` | `/tmp/tjv` | Scratch space; jobs are deleted after each request |

## Legal / platform limits

Downloading media must respect each platform's terms and local copyright law. Some videos (private,
age-gated, DRM-protected, region-locked) will fail — the service returns a clear error instead of
inventing a transcript. TikTok, Instagram and X frequently require cookies; add a
`cookies.txt` next to `app.py` and pass `--cookies` to yt-dlp if you have the right to process that
content.

## Licensing

This service only *invokes* third-party tools; it does not vendor them. yt-dlp (Unlicense),
FFmpeg (LGPL/GPL depending on build), faster-whisper (MIT) and the Whisper models (MIT) keep their
own licences. See `OPEN_SOURCE_CREDITS.md`.
