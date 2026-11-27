# OrbitalFlow SaaS

**Multi-Tenant B2B SaaS Operations, Critical Path Project Delivery & Stripe-Style Usage-Based Billing Platform**

Live Demo: `https://tvt987.github.io/orbitalflow-saas/`  
Engineered by **Truong Van Tinh** — Solution Architect (.NET 8/10, React 19, TypeScript, PostgreSQL RLS, Redis)

---

## Core Engineering Capabilities

1. **Multi-Tenant RBAC Policy Engine (`src/engines/rbacEngine.ts`)**
   - Deterministic 4-tier role matrix (`Owner | Admin | Member | Viewer`) across 18 granular capabilities and strict tenant-boundary isolation.
   - Switching to `Viewer` locks all mutating controls across Sprint, Billing, API Keys, Webhooks, and Audit Export with policy tooltips and live `denied` audit trail logging.

2. **Sprint Kanban + Critical Path Method (CPM) Gantt Engine (`src/engines/sprintGanttEngine.ts`)**
   - Kahn topological sort with circular dependency cycle detection, Forward Pass (`ES/EF`), Backward Pass (`LS/LF`), `Total Float`, `Free Float`, and real-time red **Critical Path** computation.
   - Enforced Kanban WIP limits, drag-and-drop & click stage transitions, live duration editing, and an SVG 14-day Sprint Burnup & Velocity forecast chart.

3. **Stripe-Style Hybrid Seat + Graduated Usage Metering & Mid-Cycle Proration Engine (`src/engines/billingMeterEngine.ts`)**
   - Exact integer-cent graduated API tiers (`0–100K` free, `100K–1M` @ `$0.002/call`, `1M+` @ `$0.0012/call`).
   - Mid-cycle daily seat proration (`daysRemaining / daysInCycle`) generating separate unused-time credits and remaining-cycle charges, capped promo coupons (`ORBIT20`, `SCALE10`, `CREDIT250`), regional VAT/GST, printable A4 Commercial Invoice (`@media print`), and formula-safe UTF-8 BOM CSV ledger export.

4. **Web Crypto HMAC-SHA256 Webhook Signer, Scoped API Keys & Retry Backoff Debugger (`src/engines/webhookCryptoEngine.ts`)**
   - RFC 2104 / Web Crypto `X-Orbital-Signature: t=...,v1=...` signing & constant-time replay-window verification.
   - Scoped `orb_live_` / `orb_test_` API key generation with one-time secret reveal, SHA-256 fingerprinting, rotation, and revocation.
   - HTTP `200 OK` / `500 Timeout` / `429 Rate Limit` simulation, deterministic **Exponential Backoff with Equal Jitter** retry timeline, and 1-click Replay.

5. **Immutable Hash-Chained Audit Ledger (`src/engines/auditLedgerEngine.ts`)**
   - SHA-256 hash-linked audit log (`prevHash -> sha256`) persisted in `localStorage` with live tamper detection, multi-facet filtering, and RFC 4180 formula-injection-safe UTF-8 BOM CSV & JSON exports.

6. **Production `.NET / SQL Architecture` Blueprint**
   - Interactive PostgreSQL Row-Level Security (`FORCE ROW LEVEL SECURITY` + `SET LOCAL app.current_tenant`) query isolation simulator, Redis `SET NX PX` + atomic Lua idempotency lock simulator, and `.NET 8/10 Minimal API + Dapper` contract blueprint.

---

## Development & Verification

```bash
npm install
npm test        # 64 deterministic Vitest engine tests
npm run build   # Strict TypeScript check + Vite production bundle
npm run preview # Preview production build locally
```
