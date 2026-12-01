# TJ Universal Video Intelligence AI

**Watch any video. Understand everything. Create something better.**

An installable, mobile-first AI studio. Paste a link, see exactly how much of the video was
*actually processed*, chat with the transcript, rewrite the script, battle the original against the
rewrite, and export complete 30/45-second content packages with scene image and video prompts.

Built with **React + TypeScript + Vite + Tailwind CSS**, an optional **Cloudflare Worker + D1 + R2 + KV**
backend, and a separate **Python processing service** (`services/processor`) for the work Workers
cannot do: yt-dlp downloads, FFmpeg frames/scenes and Whisper transcription.

---

## What is genuinely functional

| Area | Status | Requires |
| --- | --- | --- |
| Mobile app shell, PWA (installable, offline shell), tab navigation | Working | A production build |
| URL validation + platform detection (YouTube, Shorts, TikTok, Instagram, Facebook, X, Vimeo, direct media) | Working — lookalike domains rejected | Nothing |
| Public metadata (title, thumbnail, author) | Working via oEmbed | Internet |
| **Video Intelligence**: download, captions, Whisper fallback, scenes, frames, **real coverage** | Working when the processor is connected | `services/processor` + yt-dlp/FFmpeg |
| Timestamped transcript + **chat with the video** (answers cite timestamps) | Working | AI key |
| Improvement notes, rewritten script, five+ alternative hooks | Working | AI key |
| **Viral Script Battle** — 9 weighted dimensions, 0–100 for both versions | Working — AI editorial estimate, never audience data | AI key |
| 30-second and 45-second scripts (hook, narration, scenes, on-screen text, sound, edit, CTA, word count) | Working | AI key |
| Scene image prompts (subject, environment, lighting, camera, composition, consistency, 9:16, negative) | Working | AI key |
| Image-to-video / text-to-video prompts (movement, transitions, intensity, duration, continuity) | Working | AI key |
| Complete 15-part content package with copy buttons for every component | Working | AI key |
| Upload-file transcription, paste/import SRT/VTT | Working — files up to 25 MB on the browser path | AI key (Gemini/Groq) |
| Hook/script/storyboard/voiceover/social/calendar/automation studios | Working (carried over) | AI key |
| Voiceover MP3 | Working | ElevenLabs key |
| Image rendering | Works when the model is enabled on your key | Gemini key |
| Project library, search, export/backup | Working — browser storage | Nothing |
| MP4 clip rendering | Needs the processing service (`/render`) | Processor |
| Auto-publishing to social platforms | **Not implemented** — no platform OAuth | Platform API credentials |

The app never fabricates results. Without a provider, AI actions stay locked and say so. Without a
processor, coverage stays unknown instead of being guessed.

## The three honest numbers

1. **Coverage %** — how much of the video was actually analysed (transcript/scene ranges against
   the real duration). Processing measurement only.
2. **Original score / AI-improved score** — weighted craft scores out of 100 for nine script
   dimensions. Editorial estimates.
3. **Word count + estimated seconds** — narration length at 155 words per minute, computed locally.

None of these is a prediction of views, reach or virality.

## Quick start

```bash
bun install
bun run dev          # http://localhost:3000
bun run test         # unit + render tests
bun run typecheck
bun run build
bun run icons        # regenerates the PWA icons (no image deps)
```

### 1. Connect a free AI key

Open **AI Providers** → recommended free start: **Google Gemini**
(<https://aistudio.google.com/app/apikey>), model `gemini-2.5-flash`, **Save & test**.
Alternatives: Groq (fast Whisper), OpenRouter (`:free` models), NVIDIA NIM, Anthropic, any
OpenAI-compatible endpoint (Ollama, LM Studio…), ElevenLabs for speech.

Use **Detect** next to the model selector to ask the provider which models your key can actually
use; OpenRouter free models are listed from real pricing metadata.

Keys live in this browser's localStorage, separate from workspace content, and are never exported or
committed. For production, put keys in Worker secrets and switch the provider to **proxy** mode.

### 2. Connect the video processing service (optional but needed for real coverage)

```bash
cd services/processor
pip install -r requirements.txt      # needs FFmpeg on PATH
uvicorn app:app --host 0.0.0.0 --port 8000
```

Then **Settings → Video processing service URL** = `http://localhost:8000`.
Read [services/processor/README.md](services/processor/README.md) for the JSON contract, Docker
file, free hosting options and limits.

You do not need the processor for YouTube or direct video links: Gemini video understanding reads
them natively. Uploads are decoded in the browser (audio → Whisper-compatible API, frames → scene
detection). The processor is only required for TikTok / Instagram / Facebook / X, whose pages cannot
be extracted from a Worker or the browser.

Without any engine you can still attach a transcript (paste, SRT/VTT, or a saved transcript) and the
app computes speech-level coverage with the method labelled honestly.

## Video intelligence pipeline

The app picks the strongest engine that is actually available, and tells you which one ran:

| Source | Engine | What happens | Cost |
| --- | --- | --- | --- |
| YouTube link | **Gemini video understanding** | The browser sends the public URL as `file_data.file_uri`; Gemini watches video + audio and returns transcript spans, scenes, moments and a summary | Gemini free tier (quotas apply) |
| Direct `.mp4`/`.webm`/`.mov` URL | **Gemini video understanding** | Same path, ≤15 MB public HTTPS files | Gemini free tier |
| Uploaded video/audio | **Browser + Whisper** | WebAudio decodes → 16 kHz mono WAV → Groq/OpenAI-compatible Whisper (or Gemini inline); `<canvas>` samples frames for scene cuts | provider free tier |
| TikTok / Instagram / Facebook / X | **Your processor** (optional) | yt-dlp + FFmpeg + faster-whisper service you host | your host |
| Anything | **Transcript paste** | SRT/VTT/timestamped/plain text; timings spread evenly and labelled approximate | free |

```
URL ─┬─ oEmbed metadata ─────────────────────────── title · thumbnail · author
     ├─ Gemini video ────────────────────────────── transcript spans · scenes · moments · summary
     ├─ browser upload ─ WebAudio WAV → Whisper ─┬─ transcript
     │                   canvas frames ──────────┴─ scene cuts
     └─ processor ─ yt-dlp ─ FFmpeg ─ Whisper ───── transcript + scene timestamps
                              ↓
        coverage = union(transcript ranges) / duration  (method + warnings shown)
                              ↓
   moments (transcript heuristics ∪ AI judgement, labelled) → AI summary → chat with timestamps
                              ↓
   rewrite → battle (9 dimensions) → 15/30/45/60/90s → scene prompts → hooks + platform copy → package
```

Cloudflare Workers cannot execute Python, FFmpeg or GPU work. That is why the processor is a
separate HTTP service and why the Worker exposes it as an authenticated proxy
(`POST /api/video/analyse`) instead of pretending to run it. Gemini native video removes the
processor requirement for YouTube and direct files.

## Free-first providers and infrastructure

- **AI**: Gemini free tier, Groq free tier, OpenRouter `:free` models, local Ollama/LM Studio.
  Free quotas are set by each provider and change; the app never labels a paid model free.
- **Hosting**: Cloudflare Workers + D1 + R2 + KV (free plan limits apply), static assets served by
  the Worker.
- **Processing**: any container host you already have — Fly.io, Hugging Face Spaces, Railway,
  Oracle Always Free, or your own VPS. CPU Whisper is slow; use `tiny`/`base` models and a
  `max_seconds` cap on small machines.

This project does not advertise unlimited free processing. Long videos, big Whisper models and
GPU transcription cost real resources.

## Architecture

```
src/
  components/
    app/                  mobile app shell pieces (brand header, tab bar, paste card, coverage bar)
    dashboard/            studio analytics widgets (preserved)
    layout/ ui/           shell, primitives, copy buttons, toasts
  lib/
    intelligence.ts       coverage maths, processor client, video chat, summaries
    gemini.ts             native video understanding (model discovery, URL/SSRF rules, analysis)
    media.ts              WebAudio decode → WAV, frame sampling, scene-cut detection
    moments.ts            transcript-grounded moment scoring + merge with AI moments
    content.ts            rewrite, battle scoring, 15/30/45/60/90s scripts, platform copy, package
    ai.ts                 provider gateway (chat, transcription, image, speech)
    providers.ts          provider catalogue + local connection storage
    models.ts             real model discovery + free-tier detection
    platforms.ts          URL validation and platform detection
    srt.ts                SRT/VTT import + export
    store.ts              local-first workspace store (useSyncExternalStore)
  pages/                  all studio routes, including Video Intelligence / Script Battle / Package
worker/index.ts           optional Cloudflare API (AI proxy, video proxy, models, D1 projects, clips)
migrations/               D1 schema (0001 studio, 0002 video intelligence + packages)
services/processor/       FastAPI + yt-dlp + FFmpeg + faster-whisper service
public/sw.js              PWA service worker (offline shell, stale-while-revalidate assets)
```

### Routes

Dashboard · **Video Intelligence** · Transcript Studio · Viral Video Analyser · **Viral Script
Battle** · **Content Package** · Content Intelligence · Hook Generator · Script Studio · Image
Prompt Studio · Video Storyboard · Voiceover Studio · Social Media Content · Trend Research ·
Content Calendar · Automation Workflows · Social Media Command · Project Library · AI Providers ·
Settings & Diagnostics.

Mobile tabs: Home · History · AI Models · API · More.

## Privacy & security

- Local-first: workspace data and keys stay in this browser; exports exclude API keys.
- URLs are validated against an allowlist of platform hosts; lookalike domains are rejected.
- Video URLs are never fetched from the browser directly. The Worker rejects loopback, private,
  link-local (`169.254.x`), CGNAT and `*.internal` hosts before calling a processor (SSRF guard).
- Optional KV rate limiting (30 requests/minute/IP) protects AI and proxy routes when `CACHE` is bound.
- Uploads are size-checked and type-checked; AI output is parsed defensively.
- Worker routes support `API_AUTH_TOKEN`, a restricted `ALLOWED_ORIGIN`, and keep
  `PROCESSOR_TOKEN` server-side.
- Coverage, scores and durations are computed from real data and labelled with their method.

## Deployment

The app is a static SPA and runs entirely without a backend (`bun run dev`). For a public URL:

- **Cloudflare Workers + static assets**: see [DEPLOYMENT.md](DEPLOYMENT.md) — D1 migrations
  (`0001`, `0002`), secrets, R2/KV bindings, processor contract, post-deploy checklist.
- **Any static host** (Cloudflare Pages, GitHub Pages, Netlify): `bun run build`, upload `dist/`.
  `public/_headers` and the SPA fallback keep deep links and the service worker correct.

AI keys are entered in **Settings → AI Providers** by each user; they are stored in that browser's
localStorage and sent directly to the provider. A Worker can instead hold keys server-side — deploy
it with `API_AUTH_TOKEN`, set the provider secrets and point Settings at the Worker URL.

## Open-source credits

See [OPEN_SOURCE_CREDITS.md](OPEN_SOURCE_CREDITS.md). The processing sequence follows the
MIT-licensed [claude-video](https://github.com/bradautomates/claude-video) `/watch` design
(native captions first, then Whisper; scene-change frames). No upstream source files were copied;
yt-dlp, FFmpeg and faster-whisper are invoked, not vendored, and keep their own licences.

## Limitations

- TikTok/Instagram/X often require cookies for download; DRM/private/age-gated videos cannot be
  processed and the app says so.
- Gemini video understanding is in preview: availability, supported URL types, 8-hour/day free
  YouTube limit and model names can change. Models are discovered at runtime, never hard-coded.
- Browser decoding depends on codecs the browser supports (MP4/H.264 is safest); unsupported
  containers must go through the processor.
- Moments are transcript heuristics plus AI judgement. They are not engagement predictions and the
  app never invents views, watch time or virality scores.
- Multi-device sync, accounts and team isolation require the Worker plus an auth layer.
- The visual language follows the supplied reference; it is an original implementation, not a pixel
  copy, and was reviewed on a phone-sized viewport only.

## Licence

Application code: see `LICENSE`. Third-party components retain their own licences.
