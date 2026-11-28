# OrbitalFlow SaaS v4.0 — Linear × Stripe × LaunchDarkly Enterprise B2B Platform

**Enterprise Multi-Tenant Operations Completing the Linear × Stripe × LaunchDarkly Holy Trinity: Multi-Tenant Feature-Flag Canary Rollouts (FNV-1a), Instant Kill-Switch, Two-Proportion Z-Test & Pearson Chi-Square SRM Experiment Lab, Live RBAC Impersonation Sandbox, Deterministic 500-Run Monte Carlo Sprint Delivery Forecast, Webhook Event Inspector & DLQ Replay Console, CPM Gantt, Stripe-Style Usage Metering & Proration, and Cryptographic SHA-256 Audit Ledger (`.NET 10` + `React 19`)**

- **Live Frontend Control Plane:** [https://tvt987.github.io/orbitalflow-saas/](https://tvt987.github.io/orbitalflow-saas/)
- **OpenAPI 3.1 Specification (`v4.0.0`):** [`docs/openapi.yaml`](./docs/openapi.yaml) & runtime `/openapi/v1.json`
- **Architecture Decision Records:** [`ADR-001` (PostgreSQL RLS & RBAC)](./docs/ADR-001-MultiTenant-RLS-Isolation.md) · [`ADR-002` (Idempotent Usage Billing)](./docs/ADR-002-Idempotent-Usage-Billing.md)
- **Engineered by:** **Truong Van Tinh** — Solution Architect (`.NET 10`, `React 19`, `TypeScript`, `PostgreSQL RLS`, `Redis`, `Docker`)

---

## System Architecture

```mermaid
flowchart LR
    subgraph Browser["Browser Control Plane (React 19 + TypeScript + Vite 7)"]
        UI["Daylight Indigo / Slate Dark UI<br/>Top-Bar Role Impersonation Sandbox"]
        Kanban["Linear Suite: Pointer DnD Kanban<br/>CPM Gantt + Undo/Redo + AST Drawer"]
        MonteCarlo["Monte Carlo 500-Run Forecast<br/>Mulberry32 SVG Histogram + S-Curve"]
        FlagsAB["LaunchDarkly Suite: Flags & A/B Lab<br/>FNV-1a Canary + Kill-Switch + Z-Test SRM"]
        StripeDLQ["Stripe Suite: Integer-Cent Billing<br/>Webhook DLQ + HMAC-SHA256 Replay"]
        BC["BroadcastChannel<br/>Real-Time Multi-Tab Sync"]
        UI --> Kanban & MonteCarlo & FlagsAB & StripeDLQ & BC
    end

    subgraph Edge["Docker Edge Gateway"]
        Nginx["Nginx 1.27 Alpine<br/>Static SPA + /api Reverse Proxy"]
    end

    subgraph Backend[".NET 10 Clean Architecture API (OrbitalFlow.sln)"]
        API["OrbitalFlow.Api v4.0<br/>Minimal API + OpenAPI 3.1"]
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

## Enterprise Capabilities (v4.0 Masterwork)

### 1. Feature-Flag Canary Rollout & A/B Experiment Statistical Significance Lab (`featureFlagsEngine.ts` + lazy `FeatureFlagsExperimentLab.tsx`)
- **Multi-Tenant Canary Rollout & 1-Click Instant Kill-Switch:** Manage 4 enterprise flags (`redis-lua-voucher-engine`, `ai-sprint-copilot-v2`, `stripe-tiered-proration`, `zero-downtime-schema-v4`) with `0%–100%` rollout sliders, progressive Tenant Ring targeting (`Internal Dogfood` → `Beta Design Partners` → `Enterprise GA`), and **1-click Instant Kill-Switch** that drops traffic to `0%` and appends an immutable SHA-256 audit event.
- **Deterministic 32-Bit FNV-1a Bucket Hash Tester:** Enter any `tenantId` and ring to evaluate `CONTROL` vs `TREATMENT` with exact hex hash, bucket percentile (`0.00%–99.99%`), and visual canary threshold bar — bit-identical with `.NET 10` `FeatureFlagsExperimentEngine`.
- **RBAC Policy Enforcement (`flag:manage`):** Respects the live Top-Bar Role Switcher (`Owner` / `Admin` mutate & trigger kill-switches cleanly; `Billing Viewer` & `Engineer` receive an inline `403 RBAC Denied` banner, workspace toast, and SHA-256 `DENIED` audit log entry).
- **Two-Proportion Z-Test, Confidence Intervals & Pearson Chi-Square SRM Detector:** Pure-math Abramowitz & Stegun (`7.1.26`) Normal CDF engine (zero heavy deps) computing Conversion Rates, Relative Lift %, `90% / 95% / 99%` Confidence Intervals, Two-Tailed p-value, Pearson Chi-Square Sample Ratio Mismatch (`SRM_PASS` vs `SRM_ALERT` at `p_srm < 0.001`), Observed Power, and **Ship / Hold / Investigate SRM** verdict — rendered with an interactive inline SVG **Normal Distribution Lift & Confidence-Interval Bell Curve** + Variant Comparison Bars and 3 calibrated presets (`Winner Ship +14.8% Conv, p=0.004`, `Underpowered Noise p=0.31`, `SRM Traffic Bug p_srm < 0.001`).

### 2. Live Top-Bar Role Impersonation Sandbox (v3.0)
- **Instant Workspace Header Switcher (`Owner` | `Admin` | `Engineer` | `Billing Viewer`):** Switch active RBAC personas right from the TopBar and observe live `HTTP 403 Forbidden · RBAC Policy Guard` enforcement and immutable `DENIED` audit logging across Sprint Board, Feature Flags, Billing, and Webhook DLQ.

### 3. Monte Carlo 500-Run Sprint Delivery Forecast (v3.0)
- **Bit-Identical Seeded `Mulberry32` PRNG (TypeScript + `.NET 10`):** 500 empirical throughput simulations with Scope Creep (`+0%..+40%`) and Team Capacity (`-20%..+30%`) sliders driving an inline SVG Probability Histogram + Cumulative S-Curve and `P50` / `P85` / `P95` delivery dates.

### 4. Webhook Event Inspector & Dead-Letter Queue (DLQ) Replay Console (v3.0)
- **Multi-Provider Inspector + RFC 2104 `HMAC-SHA256` Verification:** Inspect Stripe, Slack, and GitHub webhook deliveries with 1-byte tamper detection, exponential backoff attempt traces, and `Owner` / `Admin`-gated 1-click single & batch DLQ replay.

### 5. Core Operations & Billing Suite (v2.0 Preserved & Hardened)
- **Linear-Grade Pointer DnD Kanban + CPM Gantt** with WIP limits, `Ctrl+Z` / `Ctrl+Shift+Z` command history, AST Markdown issue drawer, and SVG dependency arrows.
- **Stripe-Style Hybrid Seat + Graduated Usage Billing** in exact integer USD cents with mid-cycle proration, tax/VAT, coupon engine, formula-safe UTF-8 BOM CSV export, and A4 invoice print layout.
- **Real-Time Multi-Tab Sync (`BroadcastChannel`)** + **Strict CSP & Referrer-Policy** + **Code-Split Lazy Bundles** (`index` entry `< 95 kB`).

### 6. Compiled & Tested `.NET 10` Clean Architecture Backend (`backend/`, `TreatWarningsAsErrors=true`)
- **`OrbitalFlow.Domain` (`net10.0`):** Entities (`Tenant`, `SprintIssue`, `UsageRecord`, `WebhookEndpoint`, `WebhookDlqEvent`, `FeatureFlagRule`, `AuditEntry`), 20-capability `RbacPolicyEvaluator`, `FeatureFlagsExperimentEngine` (FNV-1a + Abramowitz & Stegun Normal CDF + Two-Proportion Z-Test + Pearson Chi-Square SRM), `CpmScheduler`, Mulberry32 `MonteCarloForecastEngine`, integer-cent `BillingProrationCalculator`, `AuditHashChainLedger`, and `WebhookSigner`.
- **`OrbitalFlow.Api` (`net10.0` Minimal API + OpenAPI 3.1):**
  - `GET /health` (`v4.0.0`) & `GET /openapi/v1.json`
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
npm test        # 141 deterministic Vitest unit tests (11 suites)
npm run build   # Strict TypeScript check + code-split Vite bundle
npm run preview # Preview production build locally
```

### Local `.NET 10` Backend Development & Testing
```bash
dotnet test backend/OrbitalFlow.sln          # 46 xUnit + WebApplicationFactory tests (TreatWarningsAsErrors=true, 0 warnings)
dotnet run --project backend/src/OrbitalFlow.Api
```

---

## Verification & Quality Gates (v4.0)

| Verification Gate | Command / Harness | Result |
|---|---|---|
| **Gate 1 — Frontend Unit Tests** | `npm test` (Vitest 3.2) | **141 / 141 passed** (11 test suites, +29 new `featureFlagsEngine` tests) |
| **Gate 2 — Production Bundle Split** | `npm run build` (`tsc -b && vite build`) | **0 errors**, lean `index` entry (`87.88 kB` / `26.61 kB` gzip) + 8 lazy module chunks (`module-flags-ab` `46.28 kB`, `module-forecast` `21.31 kB`, `module-webhook-dlq` `14.43 kB`) |
| **Gate 3 — `.NET 10` Backend Tests** | `dotnet build -p:TreatWarningsAsErrors=true && dotnet test backend/OrbitalFlow.sln` | **46 / 46 passed** (+16 new v4.0 tests), 0 warnings, 0 errors |
| **Gate 4 — Headless Playwright E2E** | `1440x900` & `390x844` vs `vite preview` | **0 console/page/network errors**, **0px horizontal overflow**, FNV-1a bucket tester, Canary slider, RBAC `403` kill-switch denial + Owner kill-switch + SHA-256 audit log, A/B Z-Test presets (`SHIP`, `HOLD`, `INVESTIGATE_SRM`), Bell Curve SVG, and Strict CSP verified live |
