# OrbitalFlow Enterprise v2.0 — Full-Stack Multi-Tenant B2B SaaS Monorepo

**Multi-Tenant Operations, Critical Path Method (CPM) Delivery, Stripe-Style Usage Metering & Proration, and Cryptographic Governance Platform (`.NET 10` + `React 19`)**

- **Live Frontend Control Plane:** [https://tvt987.github.io/orbitalflow-saas/](https://tvt987.github.io/orbitalflow-saas/)
- **OpenAPI 3.1 Specification:** [`docs/openapi.yaml`](./docs/openapi.yaml) & runtime `/openapi/v1.json`
- **Architecture Decision Records:** [`ADR-001` (PostgreSQL RLS & RBAC)](./docs/ADR-001-MultiTenant-RLS-Isolation.md) · [`ADR-002` (Idempotent Usage Billing)](./docs/ADR-002-Idempotent-Usage-Billing.md)
- **Engineered by:** **Truong Van Tinh** — Solution Architect (`.NET 10`, `React 19`, `TypeScript`, `PostgreSQL RLS`, `Redis`, `Docker`)

---

## System Architecture

```mermaid
flowchart LR
    subgraph Browser["Browser Control Plane (React 19 + TypeScript + Vite 7)"]
        UI["Daylight Indigo UI<br/>Code-Split via React.lazy"]
        Kanban["Pointer DnD Kanban<br/>Undo/Redo (Ctrl+Z)"]
        Gantt["CPM Gantt + SVG Arrows<br/>Live Bar Resize"]
        Drawer["Issue Detail Drawer<br/>Safe AST Markdown + Comments"]
        BC["BroadcastChannel<br/>Real-Time Multi-Tab Sync"]
        UI --> Kanban & Gantt & Drawer & BC
    end

    subgraph Edge["Docker Edge Gateway"]
        Nginx["Nginx 1.27 Alpine<br/>Static SPA + /api Reverse Proxy"]
    end

    subgraph Backend[".NET 10 Clean Architecture API (OrbitalFlow.sln)"]
        API["OrbitalFlow.Api<br/>Minimal API + OpenAPI 3.1"]
        RBAC["RbacPolicyEvaluator<br/>X-Tenant-Id + 4-Tier RBAC"]
        CPM["CpmScheduler<br/>Kahn Topo + Float + Edges"]
        Bill["BillingProrationCalculator<br/>Integer-Cent Metering"]
        Crypto["HMACSHA256 Signer &<br/>SHA-256 Audit Ledger"]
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

## Enterprise Capabilities (v2.0)

### 1. Frontend Deep Craft (`React 19` + `TypeScript` + `Tailwind v4`)
- **Pointer Drag-and-Drop Kanban + Command History (`Ctrl+Z` / `Ctrl+Shift+Z`):** Smooth pointer-event card dragging across `Backlog / In Progress / In Review / Done` with floating ghost preview, enforced WIP limits, live RBAC `issue:write` checks, and bounded immutable Undo/Redo stack (`src/engines/undoStackEngine.ts`).
- **Linear-Grade Issue Detail Slide-Over Drawer (`src/components/IssueDetailDrawer.tsx`):** Click any issue card or Gantt row to edit Title, Stage, Priority, Story Points, Duration, Assignee, author Markdown specs with a **zero-HTML AST React renderer** (`src/engines/markdownParser.ts`, zero `dangerouslySetInnerHTML`), and post live threaded team comments.
- **Interactive CPM Gantt Dependency Arrows & Bar Resize:** Synchronized SVG dependency arrows highlighting zero-float critical edges in red, plus `+/-` duration buttons and interactive right-edge pointer resize handles that recalculate Early/Late dates, float slack, and project duration live.
- **Real-Time Multi-Tab Sync (`BroadcastChannel`):** Moving issues, adding comments, undoing/redoing, or updating billing seats in Tab 1 instantaneously synchronizes to Tab 2 with a live `Live Multi-Tab Sync` indicator badge in the TopBar (`src/engines/multiTabSyncEngine.ts`).
- **Code-Split Production Bundles:** Secondary modules (`Billing`, `Webhooks`, `Audit`, `Architecture`, `IssueDetailDrawer`) lazy-loaded via `React.lazy` + `Suspense` and Vite `manualChunks`.

### 2. Compiled & Tested `.NET 10` Clean Architecture Backend (`backend/`)
- **`OrbitalFlow.Domain` (`net10.0`):** Multi-tenant entities (`Tenant`, `SprintIssue`, `UsageRecord`, `WebhookEndpoint`, `AuditEntry`), 18-capability `RbacPolicyEvaluator`, `CpmScheduler`, integer-cent `BillingProrationCalculator`, real `SHA256` `AuditHashChainLedger`, and `HMACSHA256` + `CryptographicOperations.FixedTimeEquals` `WebhookSigner`.
- **`OrbitalFlow.Api` (`net10.0` Minimal API + Built-in OpenAPI):**
  - `GET /health` & `GET /openapi/v1.json`
  - `GET /api/v1/tenants/{tenantId}/issues` & `POST /api/v1/tenants/{tenantId}/issues` (enforces `X-Tenant-Id` + `X-Role`, returning `403 Forbidden` for `Viewer` or cross-tenant calls and logging denials to the SHA-256 audit chain)
  - `GET /api/v1/tenants/{tenantId}/gantt/cpm`
  - `POST /api/v1/tenants/{tenantId}/billing/prorate`
  - `POST /api/v1/tenants/{tenantId}/webhooks/sign`
  - `GET /api/v1/tenants/{tenantId}/audit/verify`
- **`OrbitalFlow.Api.Tests` (`xUnit` + `WebApplicationFactory<Program>`):** 18 end-to-end integration and domain tests verifying tenant isolation, `Viewer` 403 lockout, CPM calculation & cycle detection, integer-cent proration & capped coupons, RFC 2104 HMAC-SHA256 verification, and SHA-256 tamper detection.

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
npm test        # 85 deterministic Vitest unit tests
npm run build   # Strict TypeScript check + code-split Vite bundle
npm run preview # Preview production build locally
```

### Local `.NET 10` Backend Development & Testing
```bash
dotnet test backend/OrbitalFlow.sln          # 18 xUnit + WebApplicationFactory tests
dotnet run --project backend/src/OrbitalFlow.Api
```

---

## Verification & Quality Gates

| Verification Gate | Command / Harness | Result |
|---|---|---|
| **Gate 1 — Frontend Unit Tests** | `npm test` (Vitest 3.2) | **85 / 85 passed** (8 test suites) |
| **Gate 2 — Production Bundle Split** | `npm run build` (`tsc -b && vite build`) | **0 errors**, lean `index` entry (`74.6 kB` / `22.2 kB` gzip) + 5 lazy module chunks |
| **Gate 3 — `.NET 10` Backend Tests** | `dotnet test backend/OrbitalFlow.sln` | **18 / 18 passed**, 0 warnings, 0 errors |
| **Gate 4 — Headless Playwright E2E** | `1440x900` & `390x844` vs `vite preview` | **0 console/page/network errors**, **0px overflow**, DnD + `Ctrl+Z`, Drawer + Comments, Gantt SVG arrows, Multi-Tab BroadcastChannel Sync & RBAC Viewer lock verified live |
