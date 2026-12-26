# ASSIGNA

Multi-department automated academic scheduling and faculty loading platform built for Gordon College. Powered by Google OR-Tools CP-SAT, FastAPI, Firebase, and React.

- **Frontend:** https://gcassigna.web.app (Firebase Hosting — project `logos-gc`, site `gcassigna`)
- **Backend API:** https://p01--assigna-api--9fpg4p7zwf2x.code.run (Northflank)

---

## Core Capabilities

### Multi-Department Architecture
- Isolated college workspaces with department-scoped faculty, courses, rooms, schedules, and minor-course prefixes
- Per-department branding, logo, and 14 accent themes with light/dark mode support
- Super Admin oversight across all departments without breaking tenant isolation

### Scheduling Engine & Workflows
- **Direct Dean Generation:** Google OR-Tools CP-SAT solver supporting both **Schedule first** and **Plan loads first** (Faculty Load Plan) modes
- **Program Chair Queue & Approval Workflow:** Turn-based pipeline where chairs configure and submit program drafts, Deans review/edit and approve into the Master Schedule, and finalized timetables publish to faculty
- **Manual Placement Canvas:** Interactive pinning, auto-fill, savepoints, undo/redo, and real-time conflict checking
- **Configurable Scheduling Policy:** Operating days and hours, lecture/lab unit-to-hour ratios, strict lunch enforcement, merge rules, and online-only Practicum/OJT courses
- **Readiness Checks & Analytics:** Coverage, faculty load distribution, room utilization, and cross-program conflict checks for both Deans and Program Chairs

### Cross-Program Room Demand & Visibility
- `By Course` and `By Room` views backed by `GET /settings/rooms/usage`, aggregating peak-semester weekly demand across all programs sharing a room pool (excluding online-only courses)
- Plain-English room chip badges (`X programs`, `X courses`) and inspect modals listing which programs and courses share each room
- Non-blocking shared-pool and overload warnings for both Deans and Program Chairs

### Audit Trails & Transparency
- Role-scoped activity log (`GET /activity`) tracking course edits, room assignments, faculty profiles and specialization ratings, policies, role changes, schedules, accounts, and department operations
- Contextual **History** modals directly inside Course, Room, Faculty, and Specialization workflows
- **System Admin Audit Log** with collapsible multi-select **Advanced Filters** (Categories, Departments, Actor Role, Time Range), removable active filter chips, `Timeline` / `Table` view toggle, and CSV export

### Exports & User Experience
- Official Excel (`.xlsx`) schedules, PDF faculty load sheets, and `.ics` calendar exports
- Installable Progressive Web App (`vite-plugin-pwa`)
- Per-page guided tours (`react-joyride`), role-tailored FAQ modal, and inline `(i)` info badges across all portals

---

## Roles & Portals

Roles are stored as Firebase custom claims and enforced on both the API and router guards.

| Role | Claim | Portal & Responsibilities |
|---|---|---|
| **Super Admin** | `super_admin` (`isSuperAdmin: true`) | System Admin Console (`/login/super-admin`): manage colleges/departments, Dean and user accounts, system monitoring/cache/health, and the cross-department Audit Log |
| **Dean** | `admin` | Department workspace: faculty & load management, courses, rooms & policy, Program Chair role assignment, turn-based queue/approvals, direct & manual scheduling, analytics, and publishing |
| **Program Chair** | `coordinator` | Program-scoped workspace: manage assigned program's courses, room pool & assignments, block/curriculum config, queue draft generation & submission, readiness/analytics, and own teaching schedule |
| **Faculty** | `faculty` | Personal workspace: update profile, preferred days/times, and subject specialization ratings (1–5); view published schedule and export load/calendar |

Accounts support **multi-role access** (e.g., `Dean + Faculty`, `Program Chair + Faculty`) with seamless portal switching. Initial Super Admin and manual role assignments can be provisioned with the backend scripts under `packages/backend/scripts/`.

---

## How Scheduling Works

Courses are prioritized (lab courses first, then block count and unit load) and solved in phases via Google OR-Tools CP-SAT. Each phase locks in its assigned slots before the next runs to prevent cross-type collisions.

- **Hard constraints:** No faculty, room, or section double-booking; operating hours; strict lunch window when enabled; room type matching; course-block room consistency
- **Soft preferences:** Faculty specialization ratings (1–5), course continuity, preferred days/times, compact teaching days, and balanced load distribution
- **Post-solve assignment & repair:** `faculty_assigner.py`, `faculty_cpsat.py`, and `schedule_repair.py` assign eligible faculty and resolve conflicts/TBAs
- **Online-only courses:** Practicum/OJT courses marked `onlineOnly` are excluded from physical room demand counts

### Faculty Load Caps

Full-time regular caps are determined by **prep count** (unique course titles, not course codes), minus any deloading units (designation, research, admin work):

| Status | Preps (Unique Titles) | Regular Cap | Excess / Ceiling Rule |
|---|---|---|---|
| **Full-Time** | 1–2 preps | 24 units | Excess allowed only outside 8:00 AM–5:00 PM |
| **Full-Time** | 3–4 preps | 21 units | Excess allowed only outside 8:00 AM–5:00 PM |
| **Full-Time** | 5+ preps | 18 units | Excess allowed only outside 8:00 AM–5:00 PM |
| **Part-Time** | Any | 15 units | Strict 18-unit ceiling (`15 + 3` buffer); ignores window rule |

---

## Tech Stack

| Layer | Technologies |
|---|---|
| **Backend** | Python 3.11, FastAPI `0.111.0`, Uvicorn `0.30.1` (single worker), Pydantic `1.10.21`, Pandas `2.2.0`, OpenPyXL `3.1.5` |
| **Solver** | Google OR-Tools (CP-SAT) |
| **Database & Auth** | Firebase Admin SDK `6.5.0`, Cloud Firestore, Firebase Authentication (custom claims + department scoping), disk-snapshot cache fallback, `SecurityAndRateLimitMiddleware` |
| **Frontend** | React `19.2.4`, Vite `8.0.1` (`vite-plugin-pwa`), React Router `7.14.0`, Zustand `5.0.12`, Recharts `3.8.1`, Axios, React Joyride `3.2.0`, ExcelJS, SheetJS (`xlsx`), jsPDF, JSZip |
| **Testing** | `pytest` (backend), `Vitest` (frontend) |
| **Hosting** | Northflank (backend), Firebase Hosting (frontend) |

---

## Project Structure

```text
ASSIGNA/
├── package.json                     # Root convenience scripts (dev:backend, dev:frontend)
├── pnpm-workspace.yaml
├── README.md
└── packages/
    ├── backend/
    │   ├── run.py                   # Railway entry point (uvicorn, workers=1)
    │   ├── Procfile                 # web: python run.py
    │   ├── runtime.txt              # python-3.11
    │   ├── requirements.txt
    │   ├── scripts/
    │   │   ├── create_super_admin.py
    │   │   └── set_role.py
    │   ├── tests/
    │   │   ├── test_activity_audit.py
    │   │   └── test_room_usage.py
    │   └── app/
    │       ├── main.py              # FastAPI app, CORS, middleware, startup cache warm
    │       ├── core/                # scheduler, faculty_assigner, faculty_cpsat,
    │       │                        # load_planner, manual_placer, unit_balancing,
    │       │                        # scheduling_policy, schedule_repair, audit,
    │       │                        # policy_audit, auth, coordinator_auth,
    │       │                        # departments, firebase, globals, security
    │       ├── models/              # Request/response schemas
    │       └── routers/             # 18 mounted routers (+ analytics_helpers,
    │                                # coordinator_analytics):
    │                                # health, faculty, courses, schedule, settings,
    │                                # overrides, analytics, block_config,
    │                                # role_management, coordinator, queue, approval,
    │                                # tours, manual_plans, departments, super_admin,
    │                                # load_plan, activity
    └── frontend/
        ├── firebase.json            # Hosting config (site: gcassigna, predeploy build)
        ├── vite.config.js           # Vite + PWA config
        ├── package.json
        └── src/
            ├── pages/
            │   ├── super-admin/     # Overview, Departments, Accounts, Monitoring, Audit Log
            │   ├── admin/           # Dean dashboard, scheduler, courses, faculty, rooms, queue, analytics
            │   ├── coordinator/     # Program Chair workspace & queue submission
            │   ├── faculty/         # Faculty profile, preferences, schedule & exports
            │   └── LoginPage.jsx
            ├── components/          # Shared UI, modals, audit panels, room usage widgets, tours, FAQ
            ├── hooks/
            ├── services/
            │   ├── api.js           # Axios client + Firebase ID token injection
            │   └── firebase.js      # Firebase client initialization
            ├── stores/              # Zustand state stores
            └── utils/               # Export helpers (Excel, PDF, ICS) and utilities
```

---

## Getting Started (Local Development)

### Prerequisites
- Python 3.11+
- Node.js 20+ and `pnpm`
- A Firebase project with **Cloud Firestore** and **Firebase Authentication** enabled

### 1. Backend

```bash
cd packages/backend
python -m venv venv
# Windows (PowerShell):
.\venv\Scripts\Activate.ps1
# macOS / Linux:
# source venv/bin/activate

pip install -r requirements.txt
```

Create `packages/backend/.env` with your Firebase service account JSON string:

```env
FIREBASE_CREDENTIALS_JSON='{"type":"service_account","project_id":"...","private_key":"...","client_email":"..."}'
PORT=8000
```

Start the API server:

```bash
uvicorn app.main:app --reload --workers 1 --port 8000
```

> Keep `--workers 1`. Solver progress, active schedule state, and Firestore caches live in process memory (`globals.py` and `firebase.py`). Multiple workers isolate memory across processes and break polling/cache consistency.

### 2. Frontend

```bash
cd packages/frontend
pnpm install
```

Create `packages/frontend/.env`:

```env
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=...
VITE_FIREBASE_PROJECT_ID=...
```

Start the dev server:

```bash
pnpm dev
```

On `localhost`, `packages/frontend/src/services/api.js` automatically targets `http://localhost:8000`; in production it targets `VITE_API_URL` (defaulting to `https://p01--assigna-api--9fpg4p7zwf2x.code.run`).

You can also run either service from the repository root with `pnpm dev:backend` or `pnpm dev:frontend`.

### 3. Bootstrap a Super Admin (First-Time Setup)

```bash
cd packages/backend
python scripts/create_super_admin.py admin@example.com "YourStrongPassword"
```

Sign in at `/login/super-admin` to create departments and provision Dean accounts.

---

## Environment Variables

| Variable | Where | Purpose |
|---|---|---|
| `FIREBASE_CREDENTIALS_JSON` | Backend | Firebase Admin SDK service account JSON string (read by `app/core/firebase.py`) |
| `CACHE_DIR` | Backend (optional) | Directory for disk-snapshot Firestore cache fallback (defaults to `app/core/.cache`) |
| `PORT` | Backend (optional) | HTTP server port (defaults to `8000`) |
| `VITE_FIREBASE_API_KEY` | Frontend | Firebase Web SDK API key |
| `VITE_FIREBASE_AUTH_DOMAIN` | Frontend | Firebase Web SDK auth domain |
| `VITE_FIREBASE_PROJECT_ID` | Frontend | Firebase Web SDK project ID |

> Never commit `.env` files or service account credentials.

---

## Testing

**Backend (`pytest`):**

```bash
cd packages/backend
# Windows (PowerShell):
.\venv\Scripts\python.exe -m pytest -q
# macOS / Linux:
# pytest -q
```

**Frontend (`Vitest`):**

```bash
cd packages/frontend
pnpm test
```

---

## Deployment

### Backend (Northflank)
- Deploys using `packages/backend/Dockerfile` (`build context: /packages/backend`, `python:3.11-slim`, `run.py` with `workers=1`, port `8000`).
- Set `FIREBASE_CREDENTIALS_JSON`, `PORT=8000`, and `ORTOOLS_WORKERS=1` in Northflank runtime variables (single instance on `nf-compute-20`).

### Frontend (Firebase Hosting)
```bash
cd packages/frontend
firebase deploy --only hosting --project logos-gc
```
`firebase.json` automatically runs `pnpm build` in `predeploy` and deploys `dist/` to site `gcassigna`.
