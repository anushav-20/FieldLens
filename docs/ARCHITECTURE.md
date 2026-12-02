# Architecture

This document collects the architecture sections of the [README](../README.md) in one place for someone about to change FieldLens.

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
