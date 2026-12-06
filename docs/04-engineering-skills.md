# 04 — Kỹ Năng Kỹ Thuật Đã Dùng / Engineering Skills Matrix

> **Solution Architect & Senior/Master Engineering Evidence (VI / EN)** · Mọi kỹ năng dưới đây đều gắn trực tiếp với mã nguồn, thiết kế kiến trúc và bài kiểm thử thực thi ngay trong kho lưu trữ `orbitalflow-saas`.

---

## 1. Kiến Trúc Giải Pháp & Hệ Thống Phân Tán / Solution Architecture & Distributed Systems

| Kỹ năng kỹ thuật (Skill) | Minh chứng thực tế trong mã nguồn `orbitalflow-saas` | Cấp độ năng lực |
|---|---|---|
| **Multi-Tenant Isolation & PostgreSQL RLS** | `docs/ADR-001-MultiTenant-RLS-Isolation.md`, `RbacPolicyEvaluator.cs`, `rbacEngine.ts` — thiết kế mô hình Shared Schema + `FORCE ROW LEVEL SECURITY` + `SET LOCAL` tương thích PgBouncer, chặn chéo tenant bằng mã lỗi `TENANT_MISMATCH` (`HTTP 403`) | Solution Architect |
| **Idempotent Financial & High-Concurrency Design** | `docs/ADR-002-Idempotent-Usage-Billing.md`, `BillingProrationCalculator.cs`, `billingMeterEngine.ts` — hạch toán số nguyên cent USD (`long`), khóa phân tán Redis `SET NX PX` kèm kịch bản Lua xác thực fencing token triệt tiêu double-billing | Solution Architect |
| **Clean Architecture `.NET 10` & OpenAPI 3.1** | `backend/OrbitalFlow.sln` tách rạch ròi `OrbitalFlow.Domain` (7 Entities, 8 Services không phụ thuộc framework) và `OrbitalFlow.Api` (Minimal API, `Microsoft.AspNetCore.OpenApi 10.0.12`, `TreatWarningsAsErrors=true`, hợp đồng `docs/openapi.yaml`) | Senior / Master Backend |
| **Cross-Stack Bit-Identical Parity Engineering** | `tests/golden_vectors.json` kiểm chứng đồng thời bởi `src/engines/__tests__/goldenVectors.test.ts` (Vitest) và `backend/tests/OrbitalFlow.Api.Tests/GoldenVectorsParityTests.cs` (xUnit) — bảo đảm đầu ra giống nhau từng bit giữa TypeScript và C# `.NET 10` | Solution Architect |
| **Real-Time Browser Multi-Tab State Synchronization** | `src/engines/multiTabSyncEngine.ts` + `src/App.tsx` — đồng bộ sự kiện `TASKS_SYNC`, `BILLING_SYNC`, `AUDIT_SYNC`, `WARROOM_CANARY_SYNC` và `WARROOM_CURSOR_SYNC` qua `BroadcastChannel` có đếm peer và cơ chế fallback an toàn | Senior Frontend Architect |

---

## 2. Toán Học Ứng Dụng, Thuật Toán & Thống Kê / Applied Math, Algorithms & Statistics

| Lĩnh vực thuật toán | Triển khai thực tế & Chi tiết kỹ thuật | Tệp nguồn đối chứng |
|---|---|---|
| **Graph Theory & Critical Path Method (CPM)** | Phân tích topo DAG, Forward Pass (`ES`, `EF`), Backward Pass (`LS`, `LF`), `Total Float`, lọc đường găng động, kéo/resize dây chuyền và phát hiện chu trình bằng DFS (`wouldCreateCycle`) | `sprintGanttEngine.ts`, `warRoomLiveEngine.ts`, `CpmScheduler.cs` |
| **Queueing Theory (Little's Law WIP)** | Tính toán thời gian vòng đời `W = L / lambda`, đánh giá ngưỡng tắc nghẽn `congestionStatus` và trực quan hóa trên lớp cắt `Cutaway X-Ray WIP` | `sprintGanttEngine.ts`, `LittlesLawWipAnalyzer.cs` |
| **Stochastic Simulation (Seeded Monte Carlo)** | Triển khai bộ sinh giả ngẫu nhiên `Mulberry32` 32-bit xác định chạy `500` lượt mô phỏng lịch trình Sprint kèm tham số Scope Creep & Capacity để tính phân vị `P50 / P85 / P95` và đường cong S-Curve | `monteCarloSprintEngine.ts`, `MonteCarloForecastEngine.cs` |
| **Frequentist Statistics & SRM Detection** | Kiểm định giả thuyết Two-Proportion Z-Test, tính phân phối chuẩn tích lũy bằng phép xấp xỉ **Abramowitz & Stegun (`7.1.26`)** (không kéo thư viện toán nặng), khoảng tin cậy `90% / 95% / 99%`, Observed Power và phát hiện lệch mẫu **Pearson Chi-Square SRM (`p_srm < 0.001`)** | `featureFlagsEngine.ts`, `FeatureFlagsExperimentEngine.cs` |
| **Deterministic Hashing & Bucket Routing** | Băm **32-bit FNV-1a UTF-8** ánh xạ khóa `(flagKey, tenantId)` vào 10,000 bucket (`0.00%..99.99%`) phục vụ phát hành Canary theo vòng khách hàng nhất quán tuyệt đối | `featureFlagsEngine.ts`, `FeatureFlagsExperimentEngine.cs` |
| **Integer-Cent Accounting Arithmetic** | Toàn bộ phép nhân tỷ lệ proration, bậc sử dụng API lũy tiến, mã giảm giá trần và thuế VAT/GST thực hiện trong không gian số nguyên cent USD để tránh sai số IEEE-754 | `billingMeterEngine.ts`, `BillingProrationCalculator.cs` |

---

## 3. Đồ Họa Thời Gian Thực & Kỹ Thuật Hiệu Năng Frontend / Graphics & Frontend Performance Engineering

1. **Unified Single-Canvas 60 FPS Architecture (`WarRoomLiveStage.tsx`):**
   - Kết hợp sân khấu Living World (trên) và đồ thị Gantt CPM tương tác kéo-thả (dưới) trên cùng một `<canvas>` HiDPI với hệ thống hit-test hình học chính xác (`hitTestCanvasPoint`) cho van Canary, cụm cluster, hai nhân vật Maya/Kai và từng thanh tác vụ/mép resize.
2. **Vector-Sculpted Character & Drone Kinematics (`warRoomLivingWorldEngine.ts`, `warRoomLivingWorldRenderer.ts`):**
   - Thiết kế bộ động học thuần toán học điều khiển nhịp thở sin, chu kỳ chớp mắt tự nhiên (`computeNaturalBlink`), hướng nhìn (`gazeX`, `gazeY`), tốc độ gõ phím, góc nâng tay cử chỉ, chuyển động Bezier của 4 drone CI-CD, chùm quét LiDAR và hồ quang phục hồi sự cố.
3. **Hardware vs SwiftShader Frame Pacing (`studioMotion.ts`):**
   - Pre-bake procedural sprite offscreen canvases để loại bỏ hoàn toàn `shadowBlur`; vận hành vòng lặp không gây React `setState`; tự động điều tiết `maxDpr` và nhịp khung hình trên SwiftShader; dừng hoàn toàn vòng lặp qua 5 tín hiệu (`visibilitychange`, `IntersectionObserver`, pause, `tvt:pause-bg-webgl`, `prefers-reduced-motion`).
4. **Bundle Engineering & Zero-Overhead Lazy Loading (`vite.config.ts`, `App.tsx`, `ProjectDocsDrawer.tsx`):**
   - Áp dụng `manualChunks` chuẩn hóa phân tách đường dẫn Windows, loại `workbench-deep` khỏi `modulePreload`, nạp trễ `+220ms` sau Hero và dùng `React.lazy` + Vite `?raw` cho `ProjectDocsDrawer` để giữ ngân sách chunk T=0 tối thiểu.
5. **Immutable Command History (`undoStackEngine.ts`):**
   - Thiết kế cấu trúc ngăn xếp bất biến 40 bản chụp hỗ trợ `Ctrl+Z` / `Ctrl+Shift+Z` kết hợp `replacePresentWithoutHistory` để đồng bộ đa tab không làm hỏng lịch sử hoàn tác cục bộ.

---

## 4. Bảo Mật, Kiểm Thử Tự Động & Kỷ Luật Vận Hành / Security, Testing & DevOps Rigor

| Trụ cột chất lượng | Biện pháp kỹ thuật áp dụng | Bằng chứng xác minh |
|---|---|---|
| **OWASP Web Security & Zero-XSS** | Strict CSP tự phục vụ 100%, không CDN ngoài, không `unsafe-eval`, không `dangerouslySetInnerHTML` / `innerHTML`; phân tích Markdown bằng AST JSX thuần (`markdownParser.ts` + `ProjectDocsDrawer.tsx`) | `index.html`, `nginx.conf`, `wave11FieldHardening.test.ts` |
| **Cryptographic Integrity & AuthZ** | Chữ ký `HMAC-SHA256` chuẩn RFC 2104 có chống replay (`webhookCryptoEngine.ts` / `WebhookSigner.cs`), sổ cái kiểm toán băm chuỗi `SHA-256` (`auditLedgerEngine.ts` / `AuditHashChainLedger.cs`) và 20 quyền RBAC | `webhookCryptoEngine.test.ts`, `auditLedgerEngine.test.ts`, `rbacEngine.test.ts` |
| **Static Source Hygiene Guards** | Khóa cứng các nguyên tắc kiến trúc (CSP, chunk split, anti-scroll-trap CSS, cấm `backdrop-blur`/`feGaussianBlur`, cấm emoji UI, cấm SAST DOM sinks) thành test tự động chạy trên mỗi lần `npm test` | `src/engines/__tests__/wave11FieldHardening.test.ts`, `src/components/__tests__/projectDocs.test.ts` |
| **Full-Stack Automated Verification** | Hơn 220 bài kiểm thử đơn vị Frontend (Vitest 3.2) + 46 bài kiểm thử tích hợp Backend `.NET 10` (`WebApplicationFactory`, `TreatWarningsAsErrors=true`) + kiểm định trình duyệt Playwright ở `1440x900` và `390x844` với `0` lỗi console và `0px` tràn ngang | `npm test`, `npm run build`, `dotnet test`, `qa_docs.py` |
| **Containerized Multi-Service Delivery** | Đóng gói hoàn chỉnh 4 dịch vụ (`web`, `api`, `postgres:16-alpine`, `redis:7-alpine`) kèm `healthcheck`, chính sách restart và reverse proxy Nginx sẵn sàng triển khai thực tế | `Dockerfile`, `backend/Dockerfile`, `docker-compose.yml`, `nginx.conf` |

---

## 5. Tóm Tắt Năng Lực Bàn Giao / Executive Delivery Summary

### Tiếng Việt
Dự án `orbitalflow-saas` chứng minh năng lực thiết kế và thực thi trọn vẹn từ tầng dữ liệu phân tán (`PostgreSQL RLS`, `Redis Lua`), tầng dịch vụ `.NET 10 Clean Architecture` đến giao diện điều hành thời gian thực `React 19` + `Canvas 2D 60 FPS` — kết hợp tư duy toán học, thống kê ứng dụng, bảo mật OWASP và kỷ luật kiểm thử tự động chuẩn sản xuất doanh nghiệp.

### English
`orbitalflow-saas` demonstrates end-to-end architectural ownership spanning distributed data isolation (`PostgreSQL FORCE RLS`, `Redis Lua` idempotency), `.NET 10` Clean Architecture APIs with bit-identical cross-stack math parity, high-frame-rate `React 19` + Canvas 2D interactive visualization, OWASP defense-in-depth, and automated verification gates across unit, integration, build, and headless browser visual QA.
