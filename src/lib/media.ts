/**
 * Browser-side media helpers.
 *
 * These are the genuinely-free, no-server parts of the pipeline:
 *  - decode an uploaded video/audio file with WebAudio and encode a 16 kHz
 *    mono WAV that Whisper-compatible APIs accept,
 *  - sample real frames with <video> + <canvas> for scene detection.
 *
 * They never claim to download a URL, and they respect browser limits.
 */

export const TARGET_SAMPLE_RATE = 16_000;
/** Whisper endpoints accept 25 MB; stay below that. */
export const MAX_WAV_BYTES = 24 * 1024 * 1024;

export function estimateWavBytes(seconds: number, sampleRate = TARGET_SAMPLE_RATE): number {
  return Math.ceil(Math.max(0, seconds) * sampleRate * 2 + 44);
}

export function maxWavSeconds(sampleRate = TARGET_SAMPLE_RATE, maxBytes = MAX_WAV_BYTES): number {
  return Math.floor((maxBytes - 44) / (sampleRate * 2));
}

/** Average channels then resample by box-filtering. Pure, unit-tested. */
export function downmixAndDownsample(
  channels: Float32Array[],
  sourceRate: number,
  targetRate = TARGET_SAMPLE_RATE,
): Float32Array {
  const length = channels[0]?.length ?? 0;
  const ratio = sourceRate / targetRate;
  const outLength = Math.max(1, Math.floor(length / ratio));
  const mono = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    let sum = 0;
    for (const channel of channels) sum += channel[i] ?? 0;
    mono[i] = sum / Math.max(1, channels.length);
  }
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i += 1) {
    const start = Math.floor(i * ratio);
    const end = Math.min(length, Math.max(start + 1, Math.floor((i + 1) * ratio)));
    let sum = 0;
    for (let j = start; j < end; j += 1) sum += mono[j];
    out[i] = sum / (end - start);
  }
  return out;
}

/** Encode mono Float32 PCM as a 16-bit WAV blobs. */
export function encodeWav(pcm: Float32Array, sampleRate = TARGET_SAMPLE_RATE): Blob {
  const dataBytes = pcm.length * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  const writeString = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i += 1) view.setUint8(offset + i, value.charCodeAt(i));
  };
  writeString(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, "data");
  view.setUint32(40, dataBytes, true);
  let offset = 44;
  for (let i = 0; i < pcm.length; i += 1) {
    const sample = Math.max(-1, Math.min(1, pcm[i]));
    view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
    offset += 2;
  }
  return new Blob([buffer], { type: "audio/wav" });
}

type AudioCtor = typeof AudioContext;

function audioContext(): AudioContext {
  const Ctor: AudioCtor | undefined =
    window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioCtor }).webkitAudioContext;
  if (!Ctor) throw new Error("This browser cannot decode audio. Try Safari or Chrome, or upload a smaller clip.");
  return new Ctor();
}

export interface ExtractedAudio {
  file: File;
  duration: number;
  truncated: boolean;
  wavBytes: number;
}

/**
 * Decode an uploaded media file and return a WAV File ready for transcription.
 * Throws a readable error when the browser cannot decode the container.
 */
export async function extractAudioFromFile(file: File): Promise<ExtractedAudio> {
  const context = audioContext();
  try {
    const arrayBuffer = await file.arrayBuffer();
    const audio = await context.decodeAudioData(arrayBuffer.slice(0));
    const duration = audio.duration;
    const channels = Array.from({ length: audio.numberOfChannels }, (_, index) => audio.getChannelData(index));
    let pcm = downmixAndDownsample(channels, audio.sampleRate, TARGET_SAMPLE_RATE);
    const limit = maxWavSeconds();
    const truncated = pcm.length > limit;
    if (truncated) pcm = pcm.subarray(0, limit);
    const wav = encodeWav(pcm, TARGET_SAMPLE_RATE);
    return {
      file: new File([wav], `${file.name.replace(/\.[^.]+$/, "") || "audio"}.wav`, { type: "audio/wav" }),
      duration,
      truncated,
      wavBytes: wav.size,
    };
  } catch (err) {
    if (err instanceof Error && /decode|Unable/i.test(err.message)) {
      throw new Error(
        "The browser could not decode this file's audio. Try an MP4/MOV/MP3/WAV/M4A file, or use the processing service for this format.",
      );
    }
    throw err;
  } finally {
    void context.close().catch(() => undefined);
  }
}

/* ------------------------------------------------------------------ */
/* Frame sampling + scene cuts                                         */
/* ------------------------------------------------------------------ */

export interface SampledFrame {
  time: number;
  dataUrl: string;
  signature: number[];
}

/** 16-bin grayscale histogram of a canvas frame. */
export function frameSignature(data: Uint8ClampedArray): number[] {
  const bins = new Array(16).fill(0);
  const pixels = Math.floor(data.length / 4);
  for (let i = 0; i < data.length; i += 4) {
    const luminance = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    bins[Math.min(15, Math.floor((luminance / 256) * 16))] += 1;
  }
  return bins.map((value) => value / Math.max(1, pixels));
}

/** Histogram distance, 0 (identical) – 1 (completely different). */
export function signatureDistance(a: number[], b: number[]): number {
  if (a.length !== b.length || !a.length) return 1;
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) sum += Math.abs((a[i] ?? 0) - (b[i] ?? 0));
  return Math.min(1, sum / 2);
}

export interface SceneCut {
  start: number;
  end: number;
  label: string;
}

/** Turn frame signatures into scene boundaries. */
export function detectSceneCuts(
  frames: Array<{ time: number; signature: number[] }>,
  threshold = 0.35,
): SceneCut[] {
  if (frames.length < 2) return [];
  const cuts: number[] = [frames[0].time];
  for (let i = 1; i < frames.length; i += 1) {
    if (signatureDistance(frames[i - 1].signature, frames[i].signature) >= threshold) {
      cuts.push(frames[i].time);
    }
  }
  return cuts.map((start, index) => ({
    start,
    end: cuts[index + 1] ?? frames[frames.length - 1].time,
    label: `Scene ${index + 1}`,
  }));
}

function loadVideo(file: File): Promise<{ video: HTMLVideoElement; url: string }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;
    video.src = url;
    const timer = setTimeout(() => {
      URL.revokeObjectURL(url);
      reject(new Error("The browser could not read this video. Try MP4 (H.264) or use the processing service."));
    }, 20_000);
    video.onloadedmetadata = () => {
      clearTimeout(timer);
      resolve({ video, url });
    };
    video.onerror = () => {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      reject(new Error("This video format cannot be decoded in the browser. MP4 (H.264) works best."));
    };
  });
}

function seek(video: HTMLVideoElement, time: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Seeking this video timed out.")), 10_000);
    const done = () => {
      clearTimeout(timer);
      video.removeEventListener("seeked", done);
      resolve();
    };
    video.addEventListener("seeked", done);
    video.currentTime = Math.max(0, Math.min(time, Math.max(0, (video.duration || 0) - 0.05)));
  });
}

/** Sample real frames from a local video file. */
export async function sampleVideoFrames(
  file: File,
  count = 12,
  onProgress?: (index: number, total: number) => void,
): Promise<{ duration: number; frames: SampledFrame[] }> {
  const { video, url } = await loadVideo(file);
  try {
    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    const canvas = document.createElement("canvas");
    const width = 160;
    const height = Math.max(2, Math.round((video.videoHeight / Math.max(1, video.videoWidth)) * width)) || 90;
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Canvas is unavailable in this browser.");

    const frames: SampledFrame[] = [];
    const total = Math.max(1, Math.min(count, 24));
    for (let i = 0; i < total; i += 1) {
      const time = duration ? (duration * (i + 0.5)) / total : 0;
      try {
        await seek(video, time);
        context.drawImage(video, 0, 0, width, height);
        const image = context.getImageData(0, 0, width, height);
        frames.push({
          time: Math.round(time * 10) / 10,
          dataUrl: canvas.toDataURL("image/jpeg", 0.55),
          signature: frameSignature(image.data),
        });
        onProgress?.(i + 1, total);
      } catch {
        /* skip frames that cannot be decoded */
      }
    }
    return { duration, frames };
  } finally {
    URL.revokeObjectURL(url);
  }
}
