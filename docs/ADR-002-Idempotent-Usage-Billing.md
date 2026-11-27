# ADR-002: Idempotent Usage-Based Metering, Integer-Cent Proration & Cryptographic Reconciliation

- **Status:** Accepted
- **Date:** 2026-11-27
- **Authors:** Truong Van Tinh (Solution Architect)
- **System:** OrbitalFlow Enterprise v2.0 (`.NET 10` Billing Engine + Redis 7 + React 19)

---

## 1. Context

Hybrid B2B SaaS pricing combines recurring seat subscriptions, mid-cycle seat upgrades/downgrades (proration), graduated API usage tiers, capped promotional coupons, and regional VAT/GST jurisdictions. Under high-concurrency bursts (network retries, load-balancer timeouts, duplicate webhook deliveries), naive billing pipelines suffer from two catastrophic failure modes:

1. **Double-Billing / Double-Commit Races:** Concurrent retries applying the same seat upgrade or usage rollup twice.
2. **IEEE-754 Floating-Point Penny Drift:** Computing `$59.00 * (14 / 30)` or graduated API call rates (`$0.0012/call`) in binary floats causes 1-cent invoice mismatches between frontend previews, backend settlement, and ERP CSV exports.

## 2. Decision

We enforce a **3-Layer Deterministic & Idempotent Billing Architecture**:

1. **Exact Integer-Cent Monetary Arithmetic (`BillingProrationCalculator` & `billingMeterEngine.ts`)**:
   - All seat prices, proration credits, proration charges, graduated tier amounts, discounts, taxes, and invoice grand totals are stored and rounded exclusively in **64-bit integer USD cents** (`long` in `.NET 10`, integer `number` in TypeScript).
   - Graduated API tiers apply bracket-by-bracket:
     - `Tier 1 (0 - 100,000 calls)`: `$0.00` included
     - `Tier 2 (100,001 - 1,000,000 calls)`: `$0.0020 / call`
     - `Tier 3 (1,000,001+ calls)`: `$0.0012 / call`
   - Mid-cycle proration emits **two explicit accounting entries** rather than a single opaque delta:
     - Negative unused-time credit: `-round(currentSeats * seatPriceCents * (daysRemaining / daysInCycle))`
     - Positive remaining-cycle charge: `+round(targetSeats * seatPriceCents * (daysRemaining / daysInCycle))`
   - Both the React 19 UI (`billingMeterEngine.ts`) and `.NET 10` backend (`BillingProrationCalculator.cs`) implement identical formulas verified by cross-stack unit tests.

2. **Redis Distributed Idempotency Lock (`SET NX PX` + Atomic Owner-Verified Lua Release)**:
   - Every mutating billing commit requires an `Idempotency-Key` header scoped to `(tenant_id, idempotency_key)`.
   - Workers acquire an atomic Redis lock (`SET lock:idem:{tenant}:{key} {fencingToken} NX PX 30000`).
   - Upon PostgreSQL commit, an atomic Lua script checks ownership (`redis.call("GET", KEYS[1]) == ARGV[1]`), caches the serialized HTTP response for 24 hours (`EX 86400`), and deletes the lock key — preventing a stalled worker from releasing another worker's lock after TTL expiry.
   - Duplicate retries immediately receive the cached response without touching PostgreSQL or Stripe.

3. **Immutable SHA-256 Audit & RFC 2104 Webhook Signing**:
   - Every billing proration calculation and invoice event is appended to the tenant's SHA-256 hash-chained audit ledger (`prevHash -> sha256`).
   - Outbound billing webhooks (`invoice.proration_computed`, `usage.tier_crossed`) are signed via `HMACSHA256` (`X-Orbital-Signature: t={unix},v1={hex}`) with a ±300s replay-tolerance window and exponential backoff with equal jitter on `429` / `5xx` downstream faults.

## 3. Alternatives Considered

- **PostgreSQL `SERIALIZABLE` Transactions Only:** Safe against logical anomalies, but serialization retries degrade tail latency sharply under 5,000 RPS burst retries compared to Redis front-door idempotency short-circuiting.
- **Floating-Point USD Dollars (`double`):** Unacceptable for financial ledgers; fails penny-exact reconciliation against Stripe API and UK VAT / EU VAT / SG GST audits.

## 4. Consequences & Verification

- **Positive:** 100% penny-exact parity between browser preview, `.NET 10` API settlement, printable A4 commercial invoice, and RFC 4180 formula-safe UTF-8 BOM CSV ledger export; zero double-billing under retry storms.
- **Trade-offs:** Redis becomes a tier-1 dependency on the billing write path (mitigated via Redis Sentinel/Cluster + PostgreSQL `UNIQUE (tenant_id, idempotency_key)` fallback constraint).
- **Automated Verification:** Verified by 14 frontend Vitest tests (`billingMeterEngine.test.ts`) + `.NET 10` xUnit integration tests (`BillingProrateEndpoint_ComputesExactIntegerCentGraduatedUsageAndProration` & `BillingProrateEndpoint_SupportsSeatDowngradeAndCappedOrbit20Coupon`).
