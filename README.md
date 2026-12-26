# VetScribe SOAP

Mobile-friendly web app (PWA) for a small-animal vet to **record a visit, generate a SOAP note with Gemini, and hand off a clean note for AVImark data entry**.

## Live deploy

- **App URL:** https://vetscribe-soap.onrender.com/
- **GitHub repo:** https://github.com/nimblestart/vetscribe-soap
- **Host:** Render (free web service)

> Free-tier notes: the service **sleeps when idle** (first load after ~15 min can take ~30–60s). The app stores data on the local filesystem (`data/`), which is **ephemeral on Render free** (visits/recordings can be lost on restart/redeploy). Use it as **record → generate → copy into AVImark the same day**; do not treat it as long-term record storage.

## Current workflow (simplified)

1. **New visit** (or **Demo**) — enter minimal details: patient name, owner (optional), reason (optional).
2. **Record/upload audio** (or type notes). Mobile live-mic recording requires **HTTPS or localhost**; an **Upload audio file** fallback is provided.
3. **Generate SOAP note** (Gemini) — or **Use sample note** for a quick demo.
4. **AVImark handoff** — review/edit the single handoff note, **Copy note** into AVImark, then **Mark entered in AVImark**.

Design choices:
- Minimal demographics (full patient demographics already live in AVImark).
- Single AVImark handoff view (no separate SOAP editor screen).
- Demo/sample recording supported for testing.

## Tech stack

- **Frontend:** Vite + React + TypeScript + Tailwind (`src/`)
- **Backend:** Express + TypeScript (`server/`)
- **AI:** Google Gemini (audio transcription + SOAP generation)
- **Storage:** local JSON file `data/visits.json` + uploaded audio in `data/uploads/` (no external DB)

## Local development

### Prerequisites
- Node.js (v20+ recommended; built/tested with Node 24)

### Setup
```bash
npm install
cp .env.example .env
# edit .env and set GEMINI_API_KEY
```

### Run (dev)
```bash
npm run dev
```
- Runs client + server together (concurrently).
- Server: http://localhost:3001 (API + serves app in prod mode)
- Vite dev server also runs (see console output). In dev, the PWA service worker is unregistered/cache-cleared to avoid stale blank screens.

### Build / production
```bash
npm run build
npm start
```
- `npm run build` builds the client (`dist/`) and server (`dist-server/`).
- `npm start` runs `node dist-server/index.js`.

### Typecheck
```bash
npm run typecheck
```

## Environment variables

Create a `.env` (see `.env.example`):

```env
GEMINI_API_KEY=your_gemini_api_key_here
# Optional: override the Gemini model (default shown)
GEMINI_MODEL=gemini-3.5-flash-lite
```

- `GEMINI_API_KEY` — required for real AI transcription/SOAP generation. If missing, generation falls back to a **local demo SOAP** (for testing).
- `GEMINI_MODEL` — default is `gemini-3.5-flash-lite`. The server accepts `models/...`-prefixed IDs as well.
- Gemini key is read from `.env` server-side (never committed). `.env` is gitignored.

## Demo / testing

- **Demo button** loads a sample visit (`POST /api/demo`) using the bundled sample audio `public/sample-visit.wav` and a sample transcript.
- **Use sample note** fills a sample SOAP/handoff note locally.
- With no `GEMINI_API_KEY`, SOAP generation uses a local demo fallback (restart server after changing `.env`).

## Deploying to Render (current setup)

Render Web Service (free):
- **Build command:** `npm install && npm run build`
- **Start command:** `npm start`
- **Environment variables:** `GEMINI_API_KEY` (and optionally `GEMINI_MODEL=gemini-3.5-flash-lite`)

After changing env vars, redeploy/restart the service.

### Render caveats
- Free instances sleep when idle (cold-start delay).
- Filesystem is ephemeral: `data/visits.json` and `data/uploads/` may be lost on restart/redeploy. For real/persistent remote use, run on a VM with a persistent disk (e.g. Oracle Always Free VM) or move storage to a hosted DB/object store.

## Data & privacy notes

- Visit data and recordings are stored locally in `data/` on the machine running the server.
- Audio/transcript/meta are sent to Gemini when you click Generate (when a key is configured). Review generated notes before AVImark entry.
- Do **not** commit `.env` or `data/` (both gitignored).

## Project structure

- `src/` — React client (main UI in `src/App.tsx`, handoff view in `src/components/HandoffTab.tsx`)
- `server/` — Express API (`index.ts`), Gemini integration (`gemini.ts`), JSON storage (`storage.ts`)
- `public/` — PWA assets and `sample-visit.wav`
- `data/` — local runtime data (gitignored): `visits.json`, `uploads/`

## Key API endpoints (server)

- `GET /api/config` — client config (Gemini configured/model)
- `GET/POST /api/visits`, `GET/PUT/DELETE /api/visits/:id`
- `POST /api/visits/:id/audio` — upload audio
- `POST /api/visits/:id/generate` — generate SOAP via Gemini
- `POST /api/visits/:id/status` — mark entered/ready
- `GET /api/visits/:id/export.txt` / batch export
- `POST /api/demo` — create demo visit with sample audio/transcript

## Repo / push notes

- Repo: https://github.com/nimblestart/vetscribe-soap (`main`)
- `.gitignore` excludes `.env`, `node_modules/`, `dist/`, `dist-server/`, and `data/`.
- A real `.env` was **not** committed. Rotate/revoke any credentials that were accidentally shared.
