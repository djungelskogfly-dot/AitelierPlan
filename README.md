# **Ai**teiler Plan — Architectural Home Space Planner

**Aiteiler Plan** is a millimetre-accurate, 5-step architectural home space planner and 3D interior visualiser. Upload a floor plan, room photo, or short walkthrough clip, define your household lifestyle, generate and interactively edit 2D layouts with live 3D white-clay sync, render photorealistic interior styles with custom ambient soundtracks and spoken walkthroughs, and export print-ready dimensioned SVG plans and narrated animated MP4 room tours.

---

## 5-Step Workflow

### 1. Capture Space
- Upload a **floor plan image/PDF**, **room photo**, or **short walkthrough video** (up to 15 MB), or start directly from a calibrated template room.
- Extracts room dimensions (millimetres), wall thickness, ceiling height, doors (with swing direction), windows, archways, and existing furniture footprints.
- Includes interactive scale verification and calibration confidence tracking.

### 2. Lifestyle Intake
- Select **Household Mode** (`Single`, `Couple`, `Family`) and **Room Type** (`Living Room`, `Bedroom`, `Home Office`, `Dining Room`).
- Toggle lifestyle habit chips (`Work from home`, `Hosting guests`, `Kids play zone`, `Pet friendly`, `Extra storage`, `TV/Movie nights`, `Reading nook`) and add custom must-have wishlist notes.
- Generates **3 distinct minimal black-and-white architectural 2D space plans** tailored to room circulation, focal anchors, and daily habits.

### 3. 2D Space Plan Editor (with Live 3D Clay Preview)
- Select, drag (50 mm snap grid), rotate (90° increments), duplicate, resize in millimetres, or delete furniture directly on the interactive SVG canvas.
- Add pieces from a quick palette (`Sofa`, `Armchair`, `Coffee Table`, `Dining Table`, `Desk`, `Bed`, `Wardrobe`, `Bookshelf`, `Rug`, `Plant`) with realistic architectural millimetre defaults.
- **Deterministic Geometry Checks** (`src/geometry/checks.ts`) highlight overlapping or out-of-bounds items in red and display walkway clearance warnings whenever circulation gaps drop below `750 mm`.
- Includes **Undo / Redo** history and a side-by-side **Live 3D Clay Preview** that updates in real time as furniture moves.

### 4. 3D Visualiser & Style Customiser
- Full interactive **Three.js / React Three Fiber** 3D white-clay viewport synced to your edited 2D layout, with 3 camera presets (`Corner Wide View`, `Eye-Level Entry`, `Top-Angle Overview`) and free orbit controls.
- Choose from 6 interior style presets (`Japandi`, `Warm Minimalist`, `Mid-Century Modern`, `Modern Organic`, `Contemporary Industrial`, `Coastal Calm`), 3 lighting moods (`Morning Daylight`, `Golden Hour`, `Warm Evening`), and typed or voice-dictated custom style notes.
- Captures a clean PNG snapshot of the current 3D camera view and renders photorealistic materials and lighting while strictly preserving exact room geometry, openings, and furniture placement.
- **Multi-Style Gallery**: Compare 2–4 rendered styles side by side, inspect the original clay reference, and star your favourite render.
- **Audio Studio**: Compose a room-matched ambient soundtrack with **Lyria** and generate a spoken British-English architectural walkthrough highlighting the room's entry flow, natural light, anchor furniture zones, and style materials.

### 5. Exports
1. **Styled Render Downloads**: One-click PNG download for every render in the Multi-Style Gallery.
2. **Narrated Animated 3D Video Clip (MP4)**: Pick a styled render and camera motion preset (`Slow Pan Left to Right` or `Gentle Room Orbit`) to synthesise an animated walkthrough clip combined with the spoken walkthrough narrative and a balanced Lyria background soundtrack in one downloadable MP4. Video duration automatically adapts smoothly to match the full spoken narration without cutting off speech.
3. **Dimensioned Architectural Floor Plan (SVG & Print/PDF)**: Publication-grade architectural drawing with outer and interior wall chains (mm & m), door swing arcs, labelled furniture footprints with dimensions, room area (m²), household summary, North compass, and a true 1:1 calibrated graphic scale bar—available via **Download SVG** and A4 landscape **Print / Save as PDF**.

---

## AI & Media Stack

All AI calls run strictly server-side via the official `@google/genai` SDK (`GEMINI_API_KEY` is never exposed to the browser):

| Capability | Model / Engine | Endpoint |
| --- | --- | --- |
| Space & Floor Plan Extraction | `gemini-3.8-flash` | `POST /api/space/extract` |
| 3-Option Space Planning (Structured Outputs) | `gemini-3.8-flash` | `POST /api/space/generate-plans` |
| Photorealistic Styled Interior Renders | `gemini-3.1-flash-lite-image` | `POST /api/visualiser/render` |
| Ambient Room Soundtrack | `lyria-3-clip-preview` (`v1beta`) | `POST /api/visualiser/soundtrack` |
| Spoken Architectural Walkthrough (Script + TTS) | `gemini-3.8-flash` + `gemini-3.8-flash-lite-tts` (`v1beta`) | `POST /api/visualiser/walkthrough` |
| Voice Note Dictation Transcription | `gemini-3.5-transcribe` (`v1beta`) | `POST /api/visualiser/transcribe` |
| Animated Walkthrough Video + Audio Muxing | `gemini-omni-1.2-flash` (`v1beta`) + `ffmpeg` | `POST /api/visualiser/video/start` |

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4, Three.js, `@react-three/fiber`, `@react-three/drei`, `lucide-react`
- **Backend**: Node.js 22, Express 4, Multer (in-memory stateless uploads), `@google/genai`
- **Media Processing**: `ffmpeg` & `ffprobe` for server-side MP4 video/audio combining and duration matching

---

## Project Structure

```text
├── Dockerfile                          # Multi-stage Node 22-slim Cloud Run image with FFmpeg
├── GEMINI.md / CLAUDE.md               # Cloud Run deployment rules
├── server.ts                           # Express HTTP server (0.0.0.0, /healthz, API routes, Vite/SPA)
├── server/
│   ├── spaceExtractor.ts               # Media upload validation & Gemini space extraction
│   ├── spacePlanner.ts                 # 3-option interior layout planner with Structured Outputs
│   ├── visualiserService.ts            # Styled renders, Lyria soundtrack, TTS walkthrough, transcription
│   └── videoService.ts                 # Async Omni video jobs, FFmpeg muxing & HTTP Range streaming
├── src/
│   ├── App.tsx                         # Main 5-step wizard shell & project state
│   ├── components/
│   │   ├── FloorPlan2D.tsx             # Interactive 2D millimetre SVG editor
│   │   ├── RoomVisualiser3D.tsx        # Synced Three.js 3D clay viewport with PNG snapshot capture
│   │   ├── DimensionedFloorPlanSvg.tsx # Architectural dimensioned SVG sheet & print layout
│   │   └── steps/                      # Step 1–5 views
│   ├── geometry/checks.ts              # Deterministic overlap, bounds & 750 mm clearance checks
│   ├── types/                          # Canonical Room, Lifestyle, and Visualiser TypeScript models
│   └── utils/                          # Geometry helpers, collision solver, interior planner, PNG export
└── .env.example                        # Environment variable template
```

---

## Environment Variables

Copy `.env.example` to `.env` for local development:

```env
GEMINI_API_KEY="YOUR_GEMINI_API_KEY"
APP_URL="http://localhost:3000"
PORT="8080"
```

- `GEMINI_API_KEY` *(required)*: Server-side Gemini API key (paid tier recommended for image, Lyria, TTS, and Omni video models).
- `PORT` *(optional)*: Port bound on `0.0.0.0`. Defaults to `3000` in development and `8080` in production (`NODE_ENV=production`).
- `APP_URL` *(optional)*: Public service URL when deployed.

---

## Local Development

**Prerequisites**: Node.js 22+ and `ffmpeg` / `ffprobe` installed on your PATH.

```bash
# Install dependencies
npm install

# Run development server (Express + Vite middleware on port 3000)
npm run dev

# Type-check and build production bundle
npm run lint
npm run build

# Run production server locally (defaults to http://0.0.0.0:8080)
NODE_ENV=production npm start
```

---

## Cloud Run Deployment

This application follows stateless Cloud Run deployment best practices (see `GEMINI.md` / `CLAUDE.md`):

- Binds to `0.0.0.0` and reads `PORT` from environment variables (defaults to `8080` in production).
- Stateless design: media uploads stay in memory and temporary FFmpeg workspaces are cleaned up immediately after muxing.
- Exposes `GET /healthz` returning `HTTP 200` (`{"status":"ok"}`).
- Ships with a multi-stage `Dockerfile` running as non-root `USER node` with `ffmpeg` pre-installed.

Deploy directly from source with `gcloud`:

```bash
gcloud run deploy aiteiler-plan \
  --source . \
  --region asia-southeast1 \
  --allow-unauthenticated \
  --memory 2Gi \
  --timeout 300 \
  --set-env-vars "NODE_ENV=production" \
  --set-secrets "GEMINI_API_KEY=GEMINI_API_KEY:latest"
```
