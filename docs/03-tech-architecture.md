# 03 — Công Nghệ Bên Trong / Tech Stack & Architecture

> **Exact Codebase Architecture Audit (VI / EN)** · Mọi phiên bản thư viện, module, thuật toán và cấu hình hiệu năng dưới đây được trích xuất trực tiếp từ `package.json`, `vite.config.ts`, `index.html`, `OrbitalFlow.Api.csproj` và `docker-compose.yml`.

---

## 1. Bảng Công Nghệ Thực Tế / Exact Technology Stack

| Lớp hệ thống (Layer) | Công nghệ & Phiên bản chính xác | Vai trò kiến trúc |
|---|---|---|
| **Frontend Runtime** | `React 19.2.0` + `React DOM 19.2.0` | Giao diện Control Plane, `React.lazy` code-splitting, `createPortal` modal isolation |
| **Type Safety** | `TypeScript 5.9.3` (`strict: true`, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`) | Kiểm soát kiểu dữ liệu toàn bộ 15 engine thuần túy và hợp đồng trạng thái UI |
| **Build & Bundler** | `Vite 7.1.9` + `@vitejs/plugin-react 5.0.4` | Tách chunk có kiểm soát (`react-vendor`, `warroom-stage`, `workbench-deep`, lazy docs) |
| **Styling System** | `Tailwind CSS 4.1.14` (`@tailwindcss/vite 4.1.14`) + CSS Custom Properties (`src/index.css`) | Chủ đề Daylight/Dark Night bằng biến `--bg-*` / `--ink-*`, in hóa đơn `@media print` A4 |
| **Frontend Testing** | `Vitest 3.2.4` (`3.2.7` runner, `environment: 'node'`) | 17 bộ test đơn vị bao gồm kiểm thử toán học, Golden Vectors và Source Hygiene Guards |
| **Backend API** | `.NET 10` (`net10.0`, `TreatWarningsAsErrors=true`) + `Microsoft.AspNetCore.OpenApi 10.0.12` | Clean Architecture (`OrbitalFlow.Domain` + `OrbitalFlow.Api`), Minimal API + OpenAPI 3.1 |
| **Backend Testing** | `xUnit` + `WebApplicationFactory` (`OrbitalFlow.Api.Tests`) | 46 test tích hợp API, phân quyền RBAC 403 và đối chiếu bit-identical Golden Vectors |
| **Edge & Infra** | `Nginx 1.27 Alpine` (`nginx.conf`), `PostgreSQL 16 Alpine`, `Redis 7 Alpine`, `Docker Compose` | Reverse proxy `/api`, `/openapi`, `/health`, `FORCE ROW LEVEL SECURITY`, Lua Idempotency |

---

## 2. Sơ Đồ Kiến Trúc Tổng Thể / Modular System Architecture

```text
+---------------------------------------------------------------------------------+
|  Browser Control Plane (React 19.2 + TypeScript 5.9 + Vite 7.1 + Tailwind 4.1)  |
|                                                                                 |
|  [TopBar + Sidebar]  -> Live RBAC Impersonation (Owner/Admin/Engineer/Viewer)   |
|                      -> Lazy ProjectDocsDrawer (Vite ?raw, 0B at T=0)           |
|                                                                                 |
|  [WarRoomLiveStage]  -> Unified Single-Canvas 2D Engine (mode: 'canvas2d-gpu')  |
|   (warroom-stage)       - Upper Deck: Living World (Maya, Kai, 4 Drones, 3 Reg) |
|                         - Upper Deck: Canary Pipe + Auto-Rollback Circuit Break |
|                         - Lower Deck: Direct-Manipulation Gantt CPM + X-Ray WIP |
|                                                                                 |
|  [CoupledWorkbench]  -> Deferred Chunk (+220ms, excluded from modulePreload)    |
|   (workbench-deep)      8 Tabs: Sprint | Forecast | Flags/SRM | Billing |       |
|                                 DLQ | Webhooks | Audit | Architecture Proof     |
|                                                                                 |
|  [15 Pure Engines]   -> Zero-DOM math/crypto/state engines + BroadcastChannel   |
+---------------------------------------+-----------------------------------------+
                                        | HTTPS / Reverse Proxy (Nginx 1.27)
+---------------------------------------v-----------------------------------------+
|  .NET 10 Clean Architecture Backend (backend/OrbitalFlow.sln)                   |
|  - OrbitalFlow.Api    : Minimal API v5.0 + OpenAPI 3.1 (/openapi/v1.json)       |
|  - OrbitalFlow.Domain : 7 Entities + 8 Domain Services (bit-identical w/ TS)    |
|  - Stateful Targets   : PostgreSQL 16 (FORCE RLS) + Redis 7 (SET NX PX + Lua)   |
+---------------------------------------------------------------------------------+
```

---

## 3. Phân Rã Các Engine Thuần Túy / Core Pure Simulation & Domain Engines

Toàn bộ logic nghiệp vụ và mô phỏng của OrbitalFlow được tách khỏi React thành **15 module thuần túy** trong `src/engines/`, có thể kiểm thử độc lập trên Node.js và đối chiếu song song với `OrbitalFlow.Domain/Services/*.cs`:

| Engine (`src/engines/`) | Đối xứng `.NET 10` (`OrbitalFlow.Domain`) | Chức năng lõi & Thuật toán |
|---|---|---|
| `warRoomLiveEngine.ts` | `CpmScheduler.cs` + `MonteCarloForecastEngine.cs` | Máy trạng thái cầu dao Canary (`CLOSED_HEALTHY` / `DEGRADED_WARN` / `OPEN_AUTO_ROLLED_BACK`), kéo/resize thanh Gantt, cascade phụ thuộc, con trỏ multiplayer |
| `warRoomLivingWorldEngine.ts` | Frontend Choreography Engine | Đạo diễn 4 pha (`sprint_dispatch`, `canary_probe`, `incident_auto_heal`, `global_rollout`), động học nhân vật Maya Lin & Kai Sato, 4 drone CI-CD, đo đạc 3 khu vực |
| `sprintGanttEngine.ts` | `CpmScheduler.cs` + `LittlesLawWipAnalyzer.cs` | Thuật toán đường găng CPM (Forward/Backward Pass `ES/EF/LS/LF/Total Float`), chặn chu trình DFS `wouldCreateCycle`, Định luật Little (`W = L / lambda`) |
| `monteCarloSprintEngine.ts` | `MonteCarloForecastEngine.cs` | Bộ sinh ngẫu nhiên xác định `Mulberry32` chạy 500 mô phỏng xuất `P50 / P85 / P95`, Histogram & S-Curve |
| `featureFlagsEngine.ts` | `FeatureFlagsExperimentEngine.cs` | Băm `FNV-1a 32-bit` UTF-8 (`0..9999`), 3 vòng Tenant Ring, Kill-Switch, Z-Test hai tỷ lệ, Abramowitz & Stegun (`7.1.26`) Normal CDF, Pearson Chi-Square SRM |
| `billingMeterEngine.ts` | `BillingProrationCalculator.cs` | Hạch toán số nguyên cent USD (`integer cents`), proration 2 dòng (tín dụng + thu mới), 3 bậc API, mã giảm giá có trần, VAT/GST, CSV an toàn công thức |
| `rbacEngine.ts` | `RbacPolicyEvaluator.cs` | Ma trận `4` vai trò x `20` năng lực (`Capability`), kiểm tra khớp `tenantId` (`TENANT_MISMATCH`) và tạo thông điệp `HTTP 403` |
| `auditLedgerEngine.ts` | `AuditHashChainLedger.cs` | Sổ cái kiểm toán bất biến nối chuỗi băm `SHA-256` (`prevHash -> entryHash`), kiểm định toàn vẹn chuỗi và lưu bền `localStorage` |
| `webhookCryptoEngine.ts` & `webhookDlqEngine.ts` | `WebhookSigner.cs` | Ký & xác thực `HMAC-SHA256` chuẩn RFC 2104 (`t={unix},v1={hex}`), chống replay, phát hiện sửa 1 byte, backoff mũ và replay DLQ |
| `multiTabSyncEngine.ts` & `undoStackEngine.ts` | Frontend State Sync | Đồng bộ nhiều tab thời gian thực qua `BroadcastChannel` (`TASKS_SYNC`, `BILLING_SYNC`, `AUDIT_SYNC`, `WARROOM_CANARY_SYNC`, `WARROOM_CURSOR_SYNC`) và ngăn xếp Undo/Redo 40 snapshot |
| `studioMotion.ts` & `markdownParser.ts` | Frontend Runtime Guards | Nhận diện tầng GPU/SwiftShader, giám sát CPU frame-time, định tuyến phím tắt và bộ phân tích AST Markdown không chèn HTML |

---

## 4. Chiến Lược 60 FPS, Chống Giật SwiftShader & Ngân Sách T=0 / 60 FPS Rendering & SwiftShader Anti-Lag Strategy

### Tiếng Việt & English Technical Blueprint
Thay vì khởi tạo ngữ cảnh WebGL nặng nề với nhiều đèn động tốn bộ nhớ, OrbitalFlow xây dựng sân khấu đồ họa bằng **Unified Hardware-Accelerated Canvas 2D (`mode: 'canvas2d-gpu'`)** kết hợp 6 kỹ thuật tối ưu hóa cấp hệ thống:

1. **Zero PointLights, Zero `shadowBlur`, Zero `backdrop-filter`:**
   - Hoàn toàn **0 PointLights**, **0 WebGL context bloat** trong vòng lặp render, **0 `shadowBlur`**, **0 `backdrop-blur`**, và **0 `feGaussianBlur`** (được khóa cứng bằng bài kiểm tra tĩnh `wave11FieldHardening.test.ts`).
   - Toàn bộ quầng sáng gói tin (`emeraldSprite`, `violetSprite`, `crimsonSprite`) và nền lưới `24x24` (`patternTile`) được vẽ trước một lần lên **offscreen procedural canvases** (`buildProceduralSprites`) rồi blit bằng `drawImage` ở tốc độ cực cao.
2. **Zero React `setState` Inside `requestAnimationFrame`:**
   - Vòng lặp hoạt ảnh đọc toàn bộ dữ liệu phản ứng qua `liveSceneRef.current` và `directorRef.current`, cập nhật nhãn FPS và thanh tiến độ pha trực tiếp qua DOM refs (`fpsPillRef.current.textContent`, `phaseProgressRef.current.style.width`) — đảm bảo **0 Hz React re-render churn** khi Canvas chạy ở 60 FPS.
3. **Nhận Diện Tự Động GPU vs SwiftShader (`detectCanvasRenderTier` trong `studioMotion.ts`):**
   - Kiểm tra nhanh chuỗi renderer phần mềm (`swiftshader|llvmpipe|softpipe|mesa offscreen|microsoft basic render|swrast`) và giải phóng ngay context thăm dò bằng `WEBGL_lose_context`.
   - Trên máy có GPU phần cứng (`tier: 'high-gpu'`, nhãn `GPU`): `maxDpr = 2.0`, `minFrameIntervalMs = 0` (chạy mượt 60 FPS gốc).
   - Trên môi trường giả lập phần mềm/CI không GPU (`tier: 'balanced-swiftshader'`, nhãn `SW`): tự động giới hạn `maxDpr = 1.0`, `minFrameIntervalMs = 185ms` để chống nghẽn CPU mà vẫn giữ khung hình sắc nét.
4. **Cổng Kiểm Soát Vòng Lặp 5 Lớp (`shouldStepLivingWorld`):**
   - Dừng ngay vòng lặp `rAF` (0% CPU/GPU) khi bất kỳ điều kiện nào đúng: tab bị ẩn (`document.hidden`), Canvas ra khỏi khung nhìn (`IntersectionObserver`), người dùng bấm tạm dừng (`Space`), hệ thống phát sự kiện **`tvt:pause-bg-webgl`** (bao gồm khi mở `ProjectDocsDrawer`), hoặc hệ điều hành bật `prefers-reduced-motion`.
   - Kẹp bước thời gian `MAX_FRAME_DT_SEC = 0.05s` và nội suy giảm chấn độc lập tần số quét `1 - exp(-lambda * dt)`.
5. **Đo Đạc Đơn Đồng Hồ Loại Trừ Warmup (`createUnifiedCpuTelemetryGuard`):**
   - Bỏ qua `3` khung hình khởi động đầu tiên, tính trung bình trượt EMA thời gian xử lý CPU thực tế, khóa hiển thị `<= 60 FPS` và xuất telemetry chuẩn qua `window.__TVT_STAGE_METRICS__`.
6. **Kiểm Soát Ngân Sách Chunk T=0 (`vite.config.ts`):**
   - Chuẩn hóa đường dẫn Windows (`split('\\').join('/')`), tách riêng `react-vendor`, `warroom-stage`, trì hoãn nạp `workbench-deep` `+220ms` sau khi vẽ xong Hero (đồng thời loại khỏi `modulePreload`), và tải lười hoàn toàn `ProjectDocsDrawer` cùng 4 tệp `.md?raw` chỉ khi người dùng nhấn mở tài liệu (**0 byte phát sinh ở T=0**).

---

## 5. Bảo Mật OWASP, Cô Lập Đa Khách Hàng & Chống Khóa Cuộn / Security & Resilience Controls

- **Strict Self-Only OWASP CSP (`index.html`):**
  ```text
  default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline';
  font-src 'self' data:; img-src 'self' data: blob:; connect-src 'self';
  object-src 'none'; base-uri 'self'; form-action 'self';
  ```
  Không dùng `unsafe-eval`, không tải font hay script từ CDN bên ngoài, đặt `Referrer-Policy: strict-origin-when-cross-origin`, cùng các header bảo vệ trên `nginx.conf` (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`).
- **Zero-XSS DOM Discipline:** Tuyệt đối không sử dụng `dangerouslySetInnerHTML`, `innerHTML`, hay `eval` ở bất kỳ file giao diện nào. Cả `IssueDetailDrawer` (`markdownParser.ts`) lẫn `ProjectDocsDrawer` đều phân tích Markdown thành cây phần tử React JSX thuần túy.
- **PostgreSQL `FORCE ROW LEVEL SECURITY` (`docs/ADR-001-MultiTenant-RLS-Isolation.md`):** Cô lập dữ liệu tầng cơ sở dữ liệu kết hợp `SET LOCAL app.current_tenant = @TenantId` an toàn với PgBouncer transaction pooling, cộng thêm lớp kiểm tra `RbacPolicyEvaluator` tại API.
- **Redis Atomic Idempotency (`docs/ADR-002-Idempotent-Usage-Billing.md`):** Khóa phân tán `SET lock:idem:{tenant}:{key} {fencingToken} NX PX 30000` kết hợp kịch bản Lua kiểm chứng quyền sở hữu trước khi giải phóng khóa và lưu cache kết quả 24 giờ.
- **Anti-Scroll-Trap UX (Rule 12):** Dùng `overflow-x: clip;` toàn cục, không ép `overscroll-behavior: contain` hay `scroll-behavior: smooth` lên `html, body`, dùng `focus({ preventScroll: true })` trên Command Palette và chỉ chặn cuộn zoom Canvas khi có phím bổ trợ (`Ctrl / Meta / Alt`).
