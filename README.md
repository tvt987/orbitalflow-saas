# OrbitalFlow SaaS v5.0 — Live Multiplayer Engineering War-Room, Canary Pipe & Enterprise Control Plane

**Enterprise Multi-Tenant Engineering War-Room & Operations Platform (`Linear × Figma Multiplayer × LaunchDarkly × Stripe`): 60fps HiDPI Animated Canary Rollout Traffic Pipe with Auto-Rollback Circuit Breaker, Direct-Manipulation Drag-and-Wire Interactive Gantt CPM (with DAG cycle detection & live 500-run Monte Carlo P50/P85/P95 impact), Live Multiplayer Teammate Presence Cursors + 2-Tab `BroadcastChannel` Sync, Feature-Flag FNV-1a Canary & A/B Z-Test SRM Lab, Live RBAC Impersonation (`403` Guard), Webhook DLQ Replay, Stripe-Style Usage Billing & SHA-256 Hash-Chained Audit Ledger (`.NET 10` + `React 19`)**

- **Live Frontend Control Plane:** [https://tvt987.github.io/orbitalflow-saas/](https://tvt987.github.io/orbitalflow-saas/)
- **OpenAPI 3.1 Specification (`v5.0.0`):** [`docs/openapi.yaml`](./docs/openapi.yaml) & runtime `/openapi/v1.json`
- **Architecture Decision Records:** [`ADR-001` (PostgreSQL RLS & RBAC)](./docs/ADR-001-MultiTenant-RLS-Isolation.md) · [`ADR-002` (Idempotent Usage Billing)](./docs/ADR-002-Idempotent-Usage-Billing.md)
- **Engineered by:** **Truong Van Tinh** — Solution Architect (`.NET 10`, `React 19`, `TypeScript`, `PostgreSQL RLS`, `Redis`, `Docker`)

---

## System Architecture

```mermaid
flowchart LR
    subgraph Browser["Browser Control Plane (React 19 + TypeScript + Vite 7)"]
        UI["Daylight Indigo / Slate Dark UI<br/>Top-Bar Role Impersonation Sandbox"]
        WarRoom["War-Room Live Stage (v5.0)<br/>60fps Canary Pipe + Auto-Rollback + Drag CPM Gantt"]
        Kanban["Linear Suite: Pointer DnD Kanban<br/>CPM Gantt + Undo/Redo + AST Drawer"]
        MonteCarlo["Monte Carlo 500-Run Forecast<br/>Mulberry32 SVG Histogram + S-Curve"]
        FlagsAB["LaunchDarkly Suite: Flags & A/B Lab<br/>FNV-1a Canary + Kill-Switch + Z-Test SRM"]
        StripeDLQ["Stripe Suite: Integer-Cent Billing<br/>Webhook DLQ + HMAC-SHA256 Replay"]
        BC["BroadcastChannel<br/>Real-Time Multi-Tab & Presence Sync"]
        UI --> WarRoom & Kanban & MonteCarlo & FlagsAB & StripeDLQ & BC
    end

    subgraph Edge["Docker Edge Gateway"]
        Nginx["Nginx 1.27 Alpine<br/>Static SPA + /api Reverse Proxy"]
    end

    subgraph Backend[".NET 10 Clean Architecture API (OrbitalFlow.sln)"]
        API["OrbitalFlow.Api v5.0<br/>Minimal API + OpenAPI 3.1"]
        RBAC["RbacPolicyEvaluator (20 Caps)<br/>X-Tenant-Id + Owner/Admin/Engineer/Billing Viewer"]
        CPM["CpmScheduler &<br/>MonteCarloForecastEngine (Mulberry32)"]
        Exp["FeatureFlagsExperimentEngine<br/>FNV-1a 32-bit + A/B Z-Test + Pearson SRM"]
        Bill["BillingProrationCalculator &<br/>HMACSHA256 DLQ + SHA-256 Audit Ledger"]
        API --> RBAC --> CPM & Exp & Bill
    end

    subgraph Data["Stateful Infrastructure (docker-compose.yml)"]
        PG[("PostgreSQL 16<br/>FORCE ROW LEVEL SECURITY")]
        Redis[("Redis 7<br/>SET NX PX + Lua Idempotency")]
    end

    Browser --> Nginx --> API
    API --> PG
    API --> Redis
```

---

## Enterprise Capabilities (v5.0 Masterwork)

### 1. Live Multiplayer Engineering War-Room (`warRoomLiveEngine.ts` + lazy `WarRoomLiveStage.tsx`)
- **60fps HiDPI Animated Canary Rollout Traffic Pipe & Auto-Rollback Circuit Breaker:** Streams 200+ glowing request droplets (`v2.4 Stable` emerald vs `v2.5 Canary` violet) through an animated Edge Traffic Splitter Valve (`0% → 100%` scrubber + presets + embedded `5xx vs 2.5% SLA` sparkline). Clicking **`INJECT CANARY 500 SPIKE`** triggers a blazing crimson error burst (`6.80% 5xx`) that trips the **Auto-Rollback Circuit Breaker**, physically slamming an armored `BREAKER 0%` gate shut across the Canary conduit and safely rerouting `100%` of ingress back to Stable (with strict `HTTP 403 RBAC DENIED` enforcement for `Billing Viewer`).
- **Direct-Manipulation Interactive Gantt CPM Graph:** Physically drag any sprint task bar horizontally (or use `-1/+1` nudges & right-edge resize handles) to cascade downstream dependent tasks, stretch live SVG Bezier dependency arrows, recompute Critical Path & float slack, and update the coupled **500-run Mulberry32 Monte Carlo P50/P85/P95** delivery forecast in `<2ms`. Toggle **`+ LINK DEP`** to wire/unwire DAG dependencies with automatic circular cycle blocking (`Cycle Blocked`).
- **Live Multiplayer Teammate Presence (`Ghosts ON/OFF` + `BroadcastChannel`):** Figma-grade GPU-transformed presence cursors (`Sarah · Staff FE`, `Minh · SRE Lead`) with reactive status badges plus real 2-tab `BroadcastChannel` Canary & Cursor synchronization.

### 2. Feature-Flag Canary Rollout & A/B Experiment Statistical Significance Lab (`featureFlagsEngine.ts` + lazy `FeatureFlagsExperimentLab.tsx`)
- **Multi-Tenant Canary Rollout & 1-Click Instant Kill-Switch:** Manage 4 enterprise flags (`redis-lua-voucher-engine`, `ai-sprint-copilot-v2`, `stripe-tiered-proration`, `zero-downtime-schema-v4`) with `0%–100%` rollout sliders, progressive Tenant Ring targeting (`Internal Dogfood` → `Beta Design Partners` → `Enterprise GA`), and **1-click Instant Kill-Switch** that drops traffic to `0%` and appends an immutable SHA-256 audit event.
- **Deterministic 32-Bit FNV-1a Bucket Hash Tester:** Enter any `tenantId` and ring to evaluate `CONTROL` vs `TREATMENT` with exact hex hash, bucket percentile (`0.00%–99.99%`), and visual canary threshold bar — bit-identical with `.NET 10` `FeatureFlagsExperimentEngine`.
- **RBAC Policy Enforcement (`flag:manage`):** Respects the live Top-Bar Role Switcher (`Owner` / `Admin` mutate & trigger kill-switches cleanly; `Billing Viewer` & `Engineer` receive an inline `403 RBAC Denied` banner, workspace toast, and SHA-256 `DENIED` audit log entry).
- **Two-Proportion Z-Test, Confidence Intervals & Pearson Chi-Square SRM Detector:** Pure-math Abramowitz & Stegun (`7.1.26`) Normal CDF engine (zero heavy deps) computing Conversion Rates, Relative Lift %, `90% / 95% / 99%` Confidence Intervals, Two-Tailed p-value, Pearson Chi-Square Sample Ratio Mismatch (`SRM_PASS` vs `SRM_ALERT` at `p_srm < 0.001`), Observed Power, and **Ship / Hold / Investigate SRM** verdict — rendered with an interactive inline SVG **Normal Distribution Lift & Confidence-Interval Bell Curve** + Variant Comparison Bars and 3 calibrated presets (`Winner Ship +14.8% Conv, p=0.004`, `Underpowered Noise p=0.31`, `SRM Traffic Bug p_srm < 0.001`).

### 3. Live Top-Bar Role Impersonation Sandbox (v3.0)
- **Instant Workspace Header Switcher (`Owner` | `Admin` | `Engineer` | `Billing Viewer`):** Switch active RBAC personas right from the TopBar and observe live `HTTP 403 Forbidden · RBAC Policy Guard` enforcement and immutable `DENIED` audit logging across War-Room Live, Sprint Board, Feature Flags, Billing, and Webhook DLQ.

### 4. Monte Carlo 500-Run Sprint Delivery Forecast (v3.0)
- **Bit-Identical Seeded `Mulberry32` PRNG (TypeScript + `.NET 10`):** 500 empirical throughput simulations with Scope Creep (`+0%..+40%`) and Team Capacity (`-20%..+30%`) sliders driving an inline SVG Probability Histogram + Cumulative S-Curve and `P50` / `P85` / `P95` delivery dates.

### 5. Webhook Event Inspector & Dead-Letter Queue (DLQ) Replay Console (v3.0)
- **Multi-Provider Inspector + RFC 2104 `HMAC-SHA256` Verification:** Inspect Stripe, Slack, and GitHub webhook deliveries with 1-byte tamper detection, exponential backoff attempt traces, and `Owner` / `Admin`-gated 1-click single & batch DLQ replay.

### 6. Core Operations & Billing Suite (v2.0 Preserved & Hardened)
- **Linear-Grade Pointer DnD Kanban + CPM Gantt** with WIP limits, `Ctrl+Z` / `Ctrl+Shift+Z` command history, AST Markdown issue drawer, and SVG dependency arrows.
- **Stripe-Style Hybrid Seat + Graduated Usage Billing** in exact integer USD cents with mid-cycle proration, tax/VAT, coupon engine, formula-safe UTF-8 BOM CSV export, and A4 invoice print layout.
- **Real-Time Multi-Tab Sync (`BroadcastChannel`)** + **Strict CSP & Referrer-Policy** + **Code-Split Lazy Bundles** (`index` entry `< 95 kB`).

### 7. Compiled & Tested `.NET 10` Clean Architecture Backend (`backend/`, `TreatWarningsAsErrors=true`)
- **`OrbitalFlow.Domain` (`net10.0`):** Entities (`Tenant`, `SprintIssue`, `UsageRecord`, `WebhookEndpoint`, `WebhookDlqEvent`, `FeatureFlagRule`, `AuditEntry`), 20-capability `RbacPolicyEvaluator`, `FeatureFlagsExperimentEngine` (FNV-1a + Abramowitz & Stegun Normal CDF + Two-Proportion Z-Test + Pearson Chi-Square SRM), `CpmScheduler`, Mulberry32 `MonteCarloForecastEngine`, integer-cent `BillingProrationCalculator`, `AuditHashChainLedger`, and `WebhookSigner`.
- **`OrbitalFlow.Api` (`net10.0` Minimal API + OpenAPI 3.1):**
  - `GET /health` (`v5.0.0`) & `GET /openapi/v1.json`
  - `POST /api/v1/experiments/evaluate` — Two-Proportion Z-Test, Lift %, CI, SRM Detector & optional FNV-1a Canary Bucket parity API
  - `GET /api/v1/flags` & `POST /api/v1/flags/{flagKey}/kill-switch` — RBAC-enforced (`flag:manage`) instant traffic shutoff with SHA-256 audit entry
  - `POST /api/v1/sprints/forecast` — deterministic 500-run Mulberry32 Monte Carlo P50/P85/P95 API
  - `GET /api/v1/webhooks/dlq` & `POST /api/v1/webhooks/dlq/{eventId}/replay`
  - `GET/POST /api/v1/tenants/{tenantId}/issues`, `GET /gantt/cpm`, `POST /billing/prorate`, `POST /webhooks/sign`, `GET /audit/verify`

---

## Quickstart

### Full-Stack Docker Compose (`web` + `api` + `postgres:16` + `redis:7`)
```bash
docker compose up --build
# Frontend Control Plane: http://localhost:8080
# .NET 10 API Health:     http://localhost:5080/health
# OpenAPI 3.1 JSON:       http://localhost:5080/openapi/v1.json
```

### Local Frontend Development & Testing
```bash
npm install
npm test        # 173 deterministic Vitest unit tests (12 suites)
npm run build   # Strict TypeScript check + code-split Vite bundle
npm run preview # Preview production build locally
```

### Local `.NET 10` Backend Development & Testing
```bash
dotnet test backend/OrbitalFlow.sln          # 46 xUnit + WebApplicationFactory tests (TreatWarningsAsErrors=true, 0 warnings)
dotnet run --project backend/src/OrbitalFlow.Api
```

---

## Verification & Quality Gates (v5.0)

| Verification Gate | Command / Harness | Result |
|---|---|---|
| **Gate 1 — Frontend Unit Tests** | `npm test` (Vitest 3.2) | **173 / 173 passed** (12 test suites, +32 new `warRoomLiveEngine` tests) |
| **Gate 2 — Production Bundle Split** | `npm run build` (`tsc -b && vite build`) | **0 errors, 0 warnings**, ultra-lean `index` entry (`58.62 kB` / `19.42 kB` gzip) + lazy `module-warroom` (`62.30 kB`), `module-warroom-engine` (`14.77 kB`), `module-sprint` (`33.80 kB`), `module-flags-ab` (`46.31 kB`) |
| **Gate 3 — `.NET 10` Backend Tests** | `dotnet build -p:TreatWarningsAsErrors=true && dotnet test backend/OrbitalFlow.sln` | **46 / 46 passed**, 0 warnings, 0 errors |
| **Gate 4 — Headless Playwright E2E** | `1440x900` & `390x844` vs `vite preview` | **0 console/page/network errors**, **0px horizontal overflow**, 60fps Canary Traffic Pipe + `500` Auto-Rollback Circuit Breaker (`0%` lock), Drag-and-Wire Gantt CPM (`+3d` cascade, DAG cycle block, live `P85` shift), Viewer `403 RBAC DENIED`, 2-tab `BroadcastChannel` sync & Strict CSP verified live |
