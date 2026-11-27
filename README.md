# OrbitalFlow SaaS v3.0 — Enterprise Multi-Tenant B2B Platform

**Enterprise Multi-Tenant Operations with Live RBAC Impersonation Sandbox, Deterministic 500-Run Monte Carlo Sprint Delivery Forecast, Webhook Event Inspector & DLQ Replay Console, CPM Gantt, Stripe-Style Usage Metering & Proration, and Cryptographic Audit Ledger (`.NET 10` + `React 19`)**

- **Live Frontend Control Plane:** [https://tvt987.github.io/orbitalflow-saas/](https://tvt987.github.io/orbitalflow-saas/)
- **OpenAPI 3.1 Specification:** [`docs/openapi.yaml`](./docs/openapi.yaml) & runtime `/openapi/v1.json`
- **Architecture Decision Records:** [`ADR-001` (PostgreSQL RLS & RBAC)](./docs/ADR-001-MultiTenant-RLS-Isolation.md) · [`ADR-002` (Idempotent Usage Billing)](./docs/ADR-002-Idempotent-Usage-Billing.md)
- **Engineered by:** **Truong Van Tinh** — Solution Architect (`.NET 10`, `React 19`, `TypeScript`, `PostgreSQL RLS`, `Redis`, `Docker`)

---

## System Architecture

```mermaid
flowchart LR
    subgraph Browser["Browser Control Plane (React 19 + TypeScript + Vite 7)"]
        UI["Daylight Indigo / Slate Dark UI<br/>Top-Bar Role Impersonation Sandbox"]
        Kanban["Pointer DnD Kanban + CPM Gantt<br/>Undo/Redo (Ctrl+Z) + AST Drawer"]
        MonteCarlo["Monte Carlo 500-Run Forecast<br/>Mulberry32 SVG Histogram + S-Curve"]
        DLQ["Webhook DLQ Replay Console<br/>Stripe/Slack/GitHub + HMAC-SHA256"]
        BC["BroadcastChannel<br/>Real-Time Multi-Tab Sync"]
        UI --> Kanban & MonteCarlo & DLQ & BC
    end

    subgraph Edge["Docker Edge Gateway"]
        Nginx["Nginx 1.27 Alpine<br/>Static SPA + /api Reverse Proxy"]
    end

    subgraph Backend[".NET 10 Clean Architecture API (OrbitalFlow.sln)"]
        API["OrbitalFlow.Api v3.0<br/>Minimal API + OpenAPI 3.1"]
        RBAC["RbacPolicyEvaluator<br/>X-Tenant-Id + Owner/Admin/Engineer/Billing Viewer"]
        CPM["CpmScheduler &<br/>MonteCarloForecastEngine (Mulberry32)"]
        Bill["BillingProrationCalculator<br/>Integer-Cent Metering"]
        Crypto["HMACSHA256 DLQ Replay &<br/>SHA-256 Hash-Chained Audit Ledger"]
        API --> RBAC --> CPM & Bill & Crypto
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

## Enterprise Capabilities (v3.0)

### 1. Live Top-Bar Role Impersonation Sandbox
- **Instant Workspace Header Switcher (`Owner` | `Admin` | `Engineer` | `Billing Viewer`):** Switch active RBAC personas right from the TopBar (4-pill segmented control on desktop, zero-overflow compact selector on mobile) and watch capability enforcement update across every module live.
- **Real `HTTP 403 Forbidden · RBAC Policy Guard` Enforcement:** Switching to `Billing Viewer` blocks issue creation, sprint status drag-and-drop, seat/plan changes, and webhook DLQ replay with an `HTTP 403 Forbidden · RBAC Policy Guard` toast AND appends a timestamped `DENIED` entry to the SHA-256 hash-chained Audit Ledger.

### 2. Monte Carlo 500-Run Sprint Delivery Forecast (`monteCarloSprintEngine.ts` + lazy `MonteCarloForecastView.tsx`)
- **Bit-Identical Seeded `Mulberry32` PRNG (TypeScript + `.NET 10`):** Runs 500 empirical sprint velocity simulations from live remaining backlog story points and historical throughput samples.
- **Interactive Scenario Modeling:** Adjust **Scope Creep (`+0%..+40%`)** and **Team Capacity (`-20%..+30%`)** sliders (or load instant presets) to recalculate the **SVG Probability Distribution Histogram + Cumulative S-Curve** and **`P50 (Median)`**, **`P85 (Commit Target)`**, and **`P95 (SLA Safe)`** completion sprint dates in real time.

### 3. Webhook Event Inspector & Dead-Letter Queue (DLQ) Replay Console (`webhookDlqEngine.ts` + lazy `WebhookDlqConsole.tsx`)
- **Multi-Provider Delivery Inspector:** Inspect outgoing **Stripe**, **Slack**, and **GitHub** deliveries across `200 OK`, `502 Bad Gateway`, `429 Rate Limited`, and `TIMEOUT` with full JSON payloads and exponential backoff attempt traces (`+1s`, `+2s`, `+4s`).
- **Live RFC 2104 `HMAC-SHA256` Verification & RBAC-Gated Replay:** Constant-time signature verification badge (with 1-byte tamper test switch) plus **1-click Replay Failed Event** and **Replay All DLQ** strictly gated to `Owner` / `Admin` (`HTTP 403` for `Engineer` and `Billing Viewer`), minting fresh `X-Orbital-Signature` headers and logging every replay to the audit chain.

### 4. Core Operations Suite (v2.0 Preserved & Hardened)
- **Pointer Drag-and-Drop Kanban + Command History (`Ctrl+Z` / `Ctrl+Shift+Z`)** with WIP limits, Linear-grade Issue Detail Drawer (zero-HTML AST Markdown renderer + comments), and CPM Gantt with SVG dependency arrows and live bar resizing.
- **Stripe-Style Hybrid Seat + Graduated Usage Billing** in exact integer USD cents with mid-cycle proration, tax/VAT, coupon engine, UTF-8 BOM CSV export, and A4 print stylesheet.
- **Real-Time Multi-Tab Sync (`BroadcastChannel`)** + **Strict CSP & Referrer-Policy** + **Code-Split Lazy Bundles** (`index` entry `< 95 kB`).

### 5. Compiled & Tested `.NET 10` Clean Architecture Backend (`backend/`)
- **`OrbitalFlow.Domain` (`net10.0`):** Multi-tenant entities (`Tenant`, `SprintIssue`, `UsageRecord`, `WebhookEndpoint`, `WebhookDlqEvent`, `AuditEntry`), 19-capability `RbacPolicyEvaluator` (with `Engineer` / `Billing Viewer` persona aliases), `CpmScheduler`, deterministic Mulberry32 `MonteCarloForecastEngine`, integer-cent `BillingProrationCalculator`, `SHA256` `AuditHashChainLedger`, and `HMACSHA256` `WebhookSigner`.
- **`OrbitalFlow.Api` (`net10.0` Minimal API + OpenAPI 3.1):**
  - `GET /health` (`v3.0.0`) & `GET /openapi/v1.json`
  - `POST /api/v1/sprints/forecast` — deterministic 500-run Mulberry32 Monte Carlo P50/P85/P95 forecast API
  - `GET /api/v1/webhooks/dlq` & `POST /api/v1/webhooks/dlq/{eventId}/replay` — RBAC-enforced (`X-Role`) DLQ replay returning `403` for `Viewer`/`Billing Viewer`/`Member`/`Engineer` and `200 OK` with fresh verified `HMAC-SHA256` signature for `Owner`/`Admin`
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
npm test        # 112 deterministic Vitest unit tests (10 suites)
npm run build   # Strict TypeScript check + code-split Vite bundle
npm run preview # Preview production build locally
```

### Local `.NET 10` Backend Development & Testing
```bash
dotnet test backend/OrbitalFlow.sln          # 30 xUnit + WebApplicationFactory tests (0 warnings)
dotnet run --project backend/src/OrbitalFlow.Api
```

---

## Verification & Quality Gates

| Verification Gate | Command / Harness | Result |
|---|---|---|
| **Gate 1 — Frontend Unit Tests** | `npm test` (Vitest 3.2) | **112 / 112 passed** (10 test suites) |
| **Gate 2 — Production Bundle Split** | `npm run build` (`tsc -b && vite build`) | **0 errors**, lean `index` entry (`83.67 kB` / `25.08 kB` gzip) + 7 lazy module chunks (`module-forecast` `21.31 kB`, `module-webhook-dlq` `14.43 kB`) |
| **Gate 3 — `.NET 10` Backend Tests** | `dotnet build -warnaserror && dotnet test backend/OrbitalFlow.sln` | **30 / 30 passed**, 0 warnings, 0 errors |
| **Gate 4 — Headless Playwright E2E** | `1440x900` & `390x844` vs `vite preview` | **0 console/page/network errors**, **0px horizontal overflow**, Top-Bar Role Switcher `HTTP 403` Guard + Audit `DENIED`, Monte Carlo Scope Creep P50/P85/P95 recalc, DLQ HMAC Verification & Replay, and Strict CSP verified live |
