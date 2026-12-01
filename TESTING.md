# Testing Report

Updated December 2026 for **TJ Universal Video Intelligence AI (v2.0.0)**.
Environment: Bun 1.4.5, Node 24, TypeScript 5.6, Vite 5.4, Chromium 159 (cloud browser + headless shell),
viewports 1440×1000 and 390×844 (iPhone 13 size).

The November 2026 record for the original studio is preserved at the end.

## Automated checks — v2.0.0

| Check | Command | Result |
| --- | --- | --- |
| Dependency install | `bun install --frozen-lockfile` | Pass |
| App typecheck (strict) | `bunx tsc -b --noEmit` | Pass — 0 errors |
| Worker typecheck | `bunx tsc -p worker/tsconfig.json --noEmit` | Pass — 0 errors |
| Unit + render tests | `bun run test` | **Pass — 74/74 in 7 files** |
| Production build | `bun run build` | Pass — `dist/` with `react`, `icons` and app chunks |
| PWA output | `bun run build` | Pass — `dist/sw.js`, `dist/manifest.webmanifest`, `dist/icons/{192,512}.png` |
| Python service syntax | `python3 -m py_compile services/processor/app.py` | Pass |
| Secret scan | regex scan for provider key shapes | Pass — no keys in the tree |

New suites in v2:

- `src/lib/intelligence.test.ts` (12 tests) — range merging, coverage gaps, coverage clamping and
  percentages, duration fallback warnings, transcript selection for chat, timestamp formatting.
- `src/lib/content.test.ts` (9 tests) — word counts, 155 wpm word budgets, weighted battle totals,
  clamping, tie band, prompt field completeness, 15-section package text.
- `src/app.render.test.tsx` — expanded from 17 to 20 routes (`/intelligence`, `/battle`, `/package`
  added) and the sidebar count assertion updated to 20.

## Browser verification (real Chromium, cloud preview)

Verified at 390×844 unless noted:

- `/`, `/intelligence`, `/battle`, `/package` render with the mobile app shell; horizontal overflow
  is 0 px on all four.
- Home matches the reference composition: brand header with PRO badge and settings, paste card with
  six platform chips, neon analyze button, tool tile grid, promo banner, recent activity, five-tab
  bottom bar.
- Invalid URL (`https://example.com/not-a-video`) shows “Unsupported platform. Use YouTube, TikTok,
  Instagram, Facebook, X, Vimeo or a direct video link.” — no fake success.
- Valid YouTube URL returned **real public metadata** live (title and channel via oEmbed), and the
  page honestly reported “Coverage is unknown” with no processor connected.
- Pasted a 3-cue SRT → transcript rendered, `Video Analysed: 00:14 / 00:14` and `100% Coverage`,
  job and transcript written to `localStorage`, dashboard showed “Analysis Complete”.
- “Copy transcript” wrote to the clipboard and raised the success toast.
- 20 routes render in jsdom with no thrown errors; desktop layout shows the preserved analytics
  section below the app dashboard.

### Not verified here, and why

| Area | Status |
| --- | --- |
| AI generation (rewrite, battle, timed scripts, prompts, package, chat answers) | **Not run** — no provider API key was supplied in this environment. Code paths are unit-tested where pure; live model output is unverified. |
| Processing service end-to-end | **Not run** — FFmpeg and faster-whisper are not installed on the build host and the service needs a container host. Only Python syntax is verified. |
| PWA install prompt | **Blocked** — the preview proxy answers 403 to the browser's automatic manifest fetch; the same URL fetched from the page returns 200. Static hosting will not have this proxy. |
| `bun run test:ui` | **Blocked** — the local Playwright browser needs system libraries (`libglib-2.0`) that are not installed here. Scripts were updated for the new routes/copy and match the checks run manually above. |
| Worker deployment / D1 migration apply | **Not run** — no Cloudflare account credentials or real D1 database IDs. |

## Historical record — original studio (November 2026)

| Check | Command | Result |
| --- | --- | --- |
| Unit + render tests | `bun run test` | Pass — 49/49 in 5 files |
| Browser smoke test | `bun run test:ui` | Pass — 17 routes, 0 runtime errors |
| Layout checks | `bun run test:ui` | Pass — 17/17 |
| Deploy configuration | `freebuff-deploy check` | Pass |

- Navigation drawer, mobile bottom bar and URL validation were exercised in real Chromium.
- A saved project seeded into `localStorage` persisted across reload.
- **Failure found and repaired:** mobile metadata text rendered at 8–9.5 px. A phone-only rule in
  `src/index.css` raises text below 10 px to 10.5 px without changing the desktop composition.

## Reproduce

```bash
bun install
bun run test          # 74 unit + DOM render tests
bun run typecheck
bun run build
bun run dev           # http://localhost:3000
bun run test:ui       # needs a running preview and Playwright system deps
```
