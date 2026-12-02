# FieldLens – Mobile-First Political & Climate Intelligence App

FieldLens is a mobile-first web app (installable PWA) for policy staff who need quick access to information about legislators, districts, elections and climate issues while travelling or in meetings, **including when the connection drops**.

The repository has three parts:

1. **Web app (`/frontend`)**: a React + TypeScript **Progressive Web App** with a bottom tab bar, legislator profiles, district maps, search, saved favorites and collections, and settings. It works offline: saved profiles open without a connection, and changes made offline sync when the device reconnects.
2. **Backend API (`/backend/app`)**: Python + FastAPI with JWT auth, an **idempotent sync endpoint** for offline changes, climate positions computed only from sourced vote records, geographic lookups and product analytics.
3. **Database (`/backend/db/schema.sql`)**: PostgreSQL with **Row-Level Security** keeping each user's favorites, collections, history and preferences private, and analytics readable only by admins.

> **Stack:** React 19 · TypeScript · Vite · **vite-plugin-pwa (Workbox)** · **IndexedDB (idb)** · Tailwind CSS · React Router · Leaflet (GeoJSON) · Recharts · Python 3.12 · FastAPI · SQLAlchemy · PostgreSQL 16 (RLS) · JWT · bcrypt · Pytest · Playwright · Docker · GitHub Actions · Google Cloud Run · Google Cloud Monitoring (structured logs)

Two ways to run it:

| Mode | What runs | Use it for |
| --- | --- | --- |
| **Docker** (recommended) | PostgreSQL + API + production PWA build via `docker compose up` | Reviewers: the service worker and offline mode work like in production |
| **Local dev** | `uvicorn` + `npm run dev` | Development with hot reload (the service worker is only active in `build`/`preview`) |

> **Data notice:** all legislators, bills, votes and elections are **fictional sample data** from `backend/app/seed.py`. State codes are real; district boundaries are simplified grids. Source links point at `example.org` placeholders, to be replaced with links to real legislative records.

---

## Contents

- [Why I built this](#why-i-built-this)
- [Screenshots](#screenshots)
- [Features](#features)
- [Backend API](#backend-api)
- [How it works](#how-it-works)
- [Architecture](#architecture)
- [State management](#state-management)
- [Accessibility](#accessibility)
- [Getting started](#getting-started)
- [Scripts](#scripts)
- [Testing](#testing)
- [Project structure](#project-structure)
- [Security](#security)
- [Deployment](#deployment)
- [Configuration](#configuration)
- [Extending the project](#extending-the-project)
- [Future improvements](#future-improvements)
- [Further documentation](#further-documentation)

---

## Why I built this

I built FieldLens to practise designing for people who use a product on their phone between meetings, often on a poor connection. I wanted it to show:

- **Mobile-first design**: a thumb-friendly bottom tab bar, large touch targets, shortcuts on the home screen, and layouts designed for a phone first and scaled up after.
- **Offline that actually works**: saved profiles open with no signal, changes queue up and sync automatically, and the server applies each queued change exactly once.
- **Claims backed by sources**: a legislator's climate position is computed only from recorded votes, with every vote linked to its source record and the method explained.
- **Accessibility**: screen-reader labels, keyboard navigation, accessible colour contrast and a skip link.
- **Product analytics**: which profiles people open, what they search for (and which searches return nothing), and which features they adopt.

---

## Screenshots

| Home dashboard | Legislator profile | Climate record with sources | Offline mode |
| --- | --- | --- | --- |
| ![Home](docs/screenshots/home.png) | ![Profile](docs/screenshots/profile.png) | ![Climate record](docs/screenshots/climate-record.png) | ![Offline](docs/screenshots/offline.png) |

| District map + stats | Search | Settings + admin analytics | Sign in |
| --- | --- | --- | --- |
| ![Map](docs/screenshots/map.png) | ![Search](docs/screenshots/search.png) | ![Settings](docs/screenshots/settings-analytics.png) | ![Login](docs/screenshots/login.png) |

> Map tiles come from OpenStreetMap and load in a normal browser. They are blank in the map screenshot because the capture environment had no internet access.

---

## Features

| Area | Features |
| --- | --- |
| **Mobile-first dashboard** | Greeting and four quick-access shortcuts (find a legislator, districts near me, compare districts, my collections) · **recently viewed legislators** · **policy updates** filtered by the states you follow, with important ones highlighted · latest votes by your favorites |
| **Legislator profiles** | Name, party, chamber, district and years of service · tabs for Overview, Climate record, Votes, Bills and History · contact details with tap-to-call and email · committees · **legislative history** (terms) · **voting record** · **sponsored bills** · district election results |
| **Climate policy positions** | Computed **only from sourced public records**: the share of recorded votes on climate-related bills cast on the pro-climate side, the count behind it, absences, the method used, and **every vote linked to its source** · "Insufficient record" below 3 votes instead of a guess |
| **Geographic intelligence** | District map from GeoJSON shaded by a colour-blind-safe palette · statistic picker (population, income, poverty, renewable share, PM2.5, heat days, wildfire risk) · district sheet with demographic and environmental stats and the representative · **compare up to 4 districts** · **"Near me"** using device location: the district you're in, then nearby districts by distance |
| **Offline capabilities** | **Service worker** precaches the app shell · every API response is cached in **IndexedDB** · **favorite profiles saved on the device** · map tiles cached for 14 days · an **offline banner** with pending-change count · changes made offline go to an **outbox** and **sync automatically** when the connection returns |
| **Personalized experience** | Favorites · **custom collections** (e.g. "Energy committee", "Santa Fe trip"), creatable offline · notification preferences · states to follow · recently viewed history · sign-out clears data stored on the device |
| **UX & accessibility** | Responsive layouts (bottom bar on phones, side rail on tablets and desktops) · 44 px+ touch targets · accessible contrast · keyboard navigation and visible focus · screen-reader labels, `aria-live` status, tab and switch roles · `safe-area-inset` support |
| **Analytics** | Tracks profile views, searches (with result counts), feature use, map interactions and offline sessions · events batched and sent with `keepalive` · admins see **most viewed profiles, popular searches, feature adoption and daily active users** |

---

## Backend API

| Concern | Implementation |
| --- | --- |
| **Auth** | bcrypt + JWT · sign-up and sign-in through two `SECURITY DEFINER` functions · role re-read from the database on every request · deactivated users lose access immediately |
| **Row-Level Security** | API connects as `fieldlens_app` (`NOBYPASSRLS`) · favorites, collections, collection items, recently viewed, preferences and sync log are **owner-only** · analytics events can be inserted by their user and **read only by admins** |
| **Read-only reference data** | The API role has no write grant on legislators, districts, bills, votes or policy updates |
| **Offline sync** | `POST /api/sync` replays queued operations **in order** · each carries a client-generated `op_id` stored in `sync_log`, so **retries are idempotent** · collections created offline are addressed by their client id until the server assigns one · each op runs in a savepoint; a rejected op (e.g. unknown legislator) is recorded so the client stops retrying |
| **Climate positions** | `services/positions.py` derives the summary from `votes` joined to bills marked pro- or anti-climate, and returns every vote with its `source_url` |
| **Geography** | Point-in-polygon (ray casting) to find the district containing a location, plus haversine distances to the other districts |
| **Analytics** | Allow-listed event names · properties size-capped · summaries computed with SQL over a time window |
| **Monitoring** | `LOG_FORMAT=json` emits **one JSON object per line in the Google Cloud Logging format** (`severity`, `httpRequest` with latency) · slow (>1 s) or 5xx requests log at WARNING for alerting · `/api/health` for uptime checks |

### Main endpoints

| Method | Path | Notes |
| --- | --- | --- |
| `GET` | `/api/dashboard` | updates (filtered by preferences), recently viewed, favorites, favorites' votes |
| `GET` | `/api/search?q=` | legislators and districts; logs the search |
| `GET` | `/api/legislators`, `/api/legislators/{id}` | profile view records history and analytics |
| `GET` | `/api/districts/geojson`, `/api/districts/{id}`, `/api/districts-compare`, `/api/districts-nearby` | geography |
| `GET/PUT/DELETE` | `/api/favorites/{id}` | owner-only |
| `GET/POST/PUT/DELETE` | `/api/collections…` | owner-only |
| `POST` | `/api/sync` | offline outbox replay |
| `GET/PUT` | `/api/preferences` | owner-only |
| `POST` | `/api/analytics/events` | batched |
| `GET` | `/api/analytics/summary` | admin |

---

## How it works

### 1. System overview

```mermaid
flowchart LR
    U[Policy staff on a phone] --> SW[Service worker]
    SW -->|app shell from cache| APP[React PWA]
    APP <-->|cache + outbox| IDB[(IndexedDB)]
    APP -->|JWT, when online| API[FastAPI]
    API -->|"as fieldlens_app<br/>RLS enforced"| DB[(PostgreSQL)]
    API -->|JSON logs| MON[Google Cloud Logging / Monitoring]
```

### 2. What a user does

```mermaid
flowchart TD
    O[Open app from home screen] --> H[Home: shortcuts, recent, policy updates]
    H --> S[Search a legislator]
    H --> N[Districts near me]
    S --> P[Profile]
    N --> D[District sheet] --> P
    P --> CR[Climate record with sources]
    P --> F[Save to favorites - stored on device]
    P --> C[Add to a collection]
    F --> OFF{Connection lost?}
    OFF -->|yes| OP[Saved profiles still open; changes queued]
    OP -->|back online| SY[Auto sync]
    OFF -->|no| SY
```

### 3. Reading data online and offline

```mermaid
sequenceDiagram
    participant UI as Page
    participant L as offline.ts
    participant API as FastAPI
    participant IDB as IndexedDB
    UI->>L: getCached("/api/legislators/7")
    L->>API: GET (Bearer JWT)
    alt online
        API-->>L: 200 profile
        L->>IDB: put cache[path]
        L-->>UI: data (fresh)
    else offline / unreachable
        L->>IDB: read cache[path] and saved profile 7
        IDB-->>L: newest copy
        L-->>UI: data + "Showing saved data from ..."
    end
```

### 4. Offline changes and sync

```mermaid
sequenceDiagram
    participant UI as Profile page
    participant L as offline.ts
    participant IDB as IndexedDB outbox
    participant API as POST /api/sync
    participant DB as PostgreSQL
    UI->>L: setFavorite(legislator, true)
    L->>IDB: update cached lists (optimistic)
    L->>IDB: append op {op_id, type: favorite_add}
    Note over L: offline: banner shows "1 to sync"
    L-->>L: "online" event / 30 s timer
    L->>API: {ops: [...]} in order
    loop each op
        API->>DB: op_id already in sync_log?
        alt yes
            API-->>L: duplicate
        else
            API->>DB: apply in a savepoint + INSERT sync_log
            API-->>L: applied (or rejected with reason)
        end
    end
    L->>IDB: remove finished ops
```

### 5. Outbox operation lifecycle

```mermaid
stateDiagram-v2
    [*] --> queued: change made in the app
    queued --> sending: online and token present
    sending --> applied: server applied it
    sending --> duplicate: op_id seen before
    sending --> rejected: invalid (e.g. deleted legislator)
    sending --> queued: network error - retry later
    applied --> [*]
    duplicate --> [*]
    rejected --> [*]
```

### 6. How a climate position is derived

```mermaid
flowchart LR
    V[Recorded votes] --> J[Join bills marked pro- or anti-climate]
    J --> X[Drop absences]
    X --> A{At least 3 votes?}
    A -->|no| I[Insufficient record]
    A -->|yes| R[Share of votes on the pro-climate side]
    R --> L["≥ 70%: generally supportive<br/>30–70%: mixed<br/>< 30%: generally opposed"]
    J --> E[Every vote listed with its source link]
```

---

## Architecture

```mermaid
flowchart LR
    subgraph Device
        SW[Workbox service worker: shell precache, tile cache]
        subgraph App[React PWA]
            PG[Home · Search · Legislator · Map · Saved · Settings]
            SE[SessionProvider: user, online, pending]
            OF[lib/offline.ts: getCached, outbox, sync, analytics]
            AC[lib/actions.ts: favorites, collections]
        end
        IDB[(IndexedDB: cache · profiles · outbox)]
        PG --> AC --> OF
        PG --> OF
        OF <--> IDB
    end
    subgraph API[FastAPI]
        R1[auth] --- R2[reference] --- R3[personal]
        POS[services/positions.py]
    end
    subgraph DB[PostgreSQL]
        D1[(districts · district_stats · legislators · terms · elections)]
        D2[(bills · sponsorships · votes · policy_updates)]
        D3[(favorites · collections · recently_viewed · preferences · sync_log)]
        D4[(analytics_events)]
    end
    OF -->|/api| API
    R2 --> POS
    API --> DB
```

```mermaid
erDiagram
    districts ||--o{ district_stats : has
    districts ||--o| legislators : represented_by
    districts ||--o{ elections : held_in
    legislators ||--o{ terms : served
    legislators ||--o{ votes : cast
    bills ||--o{ votes : received
    bills ||--o{ sponsorships : has
    legislators ||--o{ sponsorships : sponsors
    users ||--o{ favorites : saves
    users ||--o{ collections : owns
    collections ||--o{ collection_items : contains
    users ||--o{ recently_viewed : views
    users ||--o{ sync_log : synced
```

---

## State management

| State | Where it lives | Why |
| --- | --- | --- |
| User, online status, pending changes | `lib/session.tsx` (React context) | Drives the offline banner and sign-in state everywhere |
| Every GET response | IndexedDB `cache` store | Screens open offline with their last data |
| Favorite profiles | IndexedDB `profiles` store | Guaranteed offline access to the people you care about |
| Offline changes | IndexedDB `outbox` store | Survive app restarts until synced |
| Favorites, collections, preferences | PostgreSQL (owner-only rows) | The source of truth across devices |
| Analytics | In-memory queue, flushed every 15 s or when the app is hidden | Never blocks the UI; works on flaky connections |
| Session token | `localStorage` | Cleared with all device data on sign-out |

---

## Accessibility

- Semantic landmarks (`nav`, `main`, `header`) and a **skip link**
- Every control has an accessible name; icon buttons use `aria-label`
- Profile sections use `role="tablist"` / `role="tab"` with `aria-selected`; toggles use `role="switch"` and `aria-pressed`
- Online/offline and sync status announced with `aria-live`
- Touch targets of at least 44 × 44 px
- Text and badges chosen for WCAG AA contrast; map colours use a colour-blind-safe palette, and the same information is available as text
- Fully usable with a keyboard, with visible focus outlines

---

## Getting started

### Docker

```bash
cp .env.example .env
docker compose up --build
```

Open http://localhost:8080 on your phone or desktop and **install** it from the browser menu. API docs: http://localhost:8000/docs

| Email (password `Password123!`) | Role |
| --- | --- |
| staff@fieldlens.dev | Policy staff |
| staff2@fieldlens.dev | Policy staff (second user, shows privacy) |
| admin@fieldlens.dev | Admin (sees product analytics) |

**Try offline mode:** open a profile, tap **Save to favorites**, then turn on airplane mode (or DevTools → Network → Offline). The profile still opens, and a collection you create offline syncs when you reconnect.

### Local development

```bash
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
createdb fieldlens
export ADMIN_DATABASE_URL=postgresql+psycopg://postgres:postgres@localhost:5432/fieldlens
python -m app.migrate && python -m app.seed
uvicorn app.main:app --reload

cd ../frontend
npm install
npm run dev          # or: npm run build && npm run preview to test the service worker
```

---

## Scripts

| Command | Description |
| --- | --- |
| `python -m app.migrate` | Create the API role, apply schema, RLS policies and grants |
| `python -m app.seed` | Load sample districts, legislators, bills, votes and demo users |
| `uvicorn app.main:app --reload` | Start the API |
| `LOG_FORMAT=json uvicorn app.main:app` | Structured logs for Google Cloud Logging |
| `pytest -q` | Run the 9 backend tests against PostgreSQL |
| `npm run dev` | Web app with hot reload |
| `npm run build` | Type-check, build and generate the service worker and manifest |
| `npm run preview` | Serve the production PWA build |
| `npx playwright test` | End-to-end tests on desktop and Pixel 7 |
| `docker compose up --build` | Run the full stack |

---

## Testing

| Layer | Tool | What is covered |
| --- | --- | --- |
| API | **Pytest** against PostgreSQL with the real schema and RLS | login required · profile with **sourced climate record** and correct share · recently viewed on the dashboard · search · **nearby lookup** finds the containing district first · district detail and comparison · **favorites and collections private between users** · **offline sync: ordered, idempotent, rejected ops** · preferences filter the dashboard · analytics admin-only |
| Browser | **Playwright** on Desktop Chrome and **Pixel 7** | climate record with source links · **save a profile, go offline, open it from the device, create a collection offline, reconnect and verify it synced** · district map and representative · admin analytics |
| CI | **GitHub Actions** | backend tests → frontend build → Playwright against the running stack |

---

## Project structure

```
fieldlens/
├── backend/
│   ├── app/
│   │   ├── core/          # config, RLS-aware sessions, JWT + roles
│   │   ├── routers/       # auth, reference (dashboard, legislators, districts, search), personal (favorites, collections, sync, analytics)
│   │   ├── services/      # positions.py: climate record from sourced votes
│   │   └── main.py        # structured JSON logging for Cloud Monitoring
│   ├── db/schema.sql      # tables, RLS policies, auth functions
│   └── tests/
├── frontend/
│   ├── public/            # icons for the web app manifest
│   ├── src/
│   │   ├── components/    # Layout (tab bar, offline banner), UI primitives
│   │   ├── lib/           # offline.ts (IndexedDB, outbox, sync), actions.ts, session.tsx, hooks.ts
│   │   └── pages/         # Home, Search, Legislator, MapPage, Saved, Settings, Login
│   ├── vite.config.ts     # PWA manifest + Workbox config
│   └── e2e/
├── docs/screenshots/
├── .github/workflows/     # ci.yml, deploy.yml
└── docker-compose.yml
```

---

## Security

The API is built so that data access is enforced by the database as well as by the application code:

- **Row-Level Security.** `backend/db/schema.sql` enables PostgreSQL Row-Level Security, and the API connects as a non-owner role (`APP_DB_ROLE`) so the policies apply. Migrations and seeding use a separate owner connection.
- **Passwords** are hashed with **bcrypt**.
- **Tokens** are signed JWTs (HS256) that expire after `JWT_EXPIRE_MINUTES` (default 12 hours); invalid or expired tokens get a 401.
- **Role checks** are applied per route (`require_role`) on top of the row-level policies.
- **CORS** is an allow-list from `CORS_ORIGINS`, not a wildcard.
- **Headers:** the API sends `X-Content-Type-Options: nosniff`; the web container's nginx sends `X-Content-Type-Options`, `X-Frame-Options: DENY` and `Referrer-Policy: strict-origin-when-cross-origin`.
- **Secrets** come from the environment. The built-in default `JWT_SECRET` (`change-me-in-production`) is only for local use and **must be replaced**; the deploy workflow reads it from Google Secret Manager.
- **Not implemented:** login rate limiting or account lockout.

## Deployment

`docker-compose.yml` starts the whole stack: PostgreSQL 16, a one-shot `migrate` service (migrations and seed data), the API on port 8000 and the web app (nginx) on port 8080.

```bash
docker compose up --build
# Web → http://localhost:8080   API → http://localhost:8000/docs
```

**CI** (`.github/workflows/ci.yml`) runs the backend tests, builds the frontend and runs the Playwright end-to-end tests against the running stack.

**Cloud Run:** `.github/workflows/deploy.yml` builds the images and deploys the API and web app to Google Cloud Run. It is a manual workflow (`workflow_dispatch`) that needs these repository secrets: `GCP_PROJECT_ID`, `GCP_REGION`, `GCP_WORKLOAD_IDENTITY_PROVIDER`, `GCP_SERVICE_ACCOUNT`, and Secret Manager entries `fieldlens-database-url` and `fieldlens-jwt-secret`.

## Configuration

Settings are read from environment variables in `backend/app/core/config.py` (see `.env.example`).

| Variable | Default | Purpose |
| --- | --- | --- |
| `DATABASE_URL`, `ADMIN_DATABASE_URL` | local PostgreSQL | Runtime (non-owner) and migration (owner) connections |
| `APP_DB_ROLE` / `APP_DB_PASSWORD` | `fieldlens_app` | Role the API connects as, so Row-Level Security applies |
| `JWT_SECRET` | `change-me-in-production` | Signing key for access tokens. **Must be replaced** |
| `JWT_EXPIRE_MINUTES` | `720` | Token lifetime (12 hours) |
| `CORS_ORIGINS` | `http://localhost:5173` | Comma-separated allowed origins |
| `LOG_FORMAT` | `text` | Log output format |

## Extending the project

- **New API area:** add a router module under `backend/app/routers/` and include it in `backend/app/main.py`.
- **New table:** add it to `backend/db/schema.sql` together with its Row-Level Security policy, then cover it in `backend/tests/`.
- **New screen:** add a feature under `frontend/src/` and a Playwright test under `frontend/e2e/`.

## Future improvements

1. **Web Push notifications** for policy updates and favorites' votes (the preferences already exist).
2. **Background Sync API** so the outbox flushes even when the app is closed.
3. **Conflict handling** for edits made on two devices offline (last-writer-wins today).
4. **Offline map regions**: pre-download tiles for a chosen state before a trip.
5. **Real legislative data** with real source links, refreshed on a schedule.
6. **Native share sheet** and calendar export for meetings with a legislator.
7. **OpenTelemetry tracing** and Cloud Monitoring dashboards for sync latency and failure rates.

## Further documentation

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md): layers, data flow and how the pieces fit together
- [`CONTRIBUTING.md`](CONTRIBUTING.md): workflow, conventions and the pull request checklist
- [`CHANGELOG.md`](CHANGELOG.md)
