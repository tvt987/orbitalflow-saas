# 01 — Tổng Quan Dự Án / Project Overview: OrbitalFlow SaaS v5.0

> **Vietnamese / English Executive Dossier** · Engineered by **Truong Van Tinh** (Solution Architect)
> **Live Control Plane Architecture:** `.NET 10` Clean Architecture Backend + `React 19` / `TypeScript 5.9` + Unified 60 FPS Dual-Deck Canvas 2D War-Room

---

## 1. Bối Cảnh Bài Toán Thực Tế / Real-World Domain Problem

### Tiếng Việt
Các tổ chức phần mềm B2B quy mô lớn thường vận hành tách rời 5 nhóm công cụ trọng yếu: quản trị sprint (Linear/Jira), phát hành Canary & Feature Flag (LaunchDarkly), thử nghiệm A/B thống kê, tính cước sử dụng theo bậc (Stripe), và kiểm toán bảo mật đa khách hàng (SOC2 Audit + Webhook DLQ). Sự phân mảnh này gây ra 4 rủi ro tốn kém trong thực tế sản xuất:

1. **Đứt gãy giữa sự cố phát hành và tiến độ Sprint:** Khi cụm Canary vượt ngưỡng lỗi `5xx > 2.5% SLA` hoặc phát sinh blocker trên đường găng (Critical Path), lãnh đạo kỹ thuật không thấy ngay tác động dây chuyền lên xác suất giao hàng `P50 / P85 / P95`.
2. **Rò rỉ dữ liệu liên khách hàng (Sev-0 Cross-Tenant Leak):** Chỉ một truy vấn thiếu `WHERE tenant_id = @TenantId` hoặc kiểm soát phân quyền yếu có thể làm lộ lộ trình sản phẩm, hóa đơn và khóa webhook giữa các tổ chức.
3. **Sai số dấu phẩy động & trùng lặp tính cước:** Tính cước kết hợp ghế (seat proration) và bậc API bằng kiểu `float/double` gây lệch từng xu khi đối soát ERP, còn retry mạng đồng thời dễ gây trừ tiền kép (double-billing).
4. **Quyết định phát hành thiếu kiểm định thống kê:** Đội ngũ dễ đẩy tính năng dựa trên cảm tính hoặc bỏ qua lỗi lệch mẫu phân bổ lưu lượng (Sample Ratio Mismatch — SRM) khiến kết luận A/B sai hoàn toàn.

### English
Enterprise B2B engineering organizations routinely operate five disconnected control planes: sprint/roadmap tracking, canary rollouts and feature flags, statistical A/B experimentation, hybrid seat + usage billing, and multi-tenant governance (RBAC, webhook DLQ, immutable audit logs). That fragmentation creates four high-cost production failures:

1. **Blind Spots Between Runtime Faults and Delivery Forecasting:** When a canary deployment breaches a `2.5%` HTTP `5xx` error budget or a critical-path blocker slips by `+3` days, release directors lack an immediate quantitative view of downstream schedule cascade and `P50 / P85 / P95` delivery probability.
2. **Cross-Tenant Data Isolation Risk:** Relying solely on application-level `WHERE` clauses risks Sev-0 tenant leakage across regulated fintech, healthcare, and omnichannel retail accounts.
3. **Floating-Point Billing Drift and Retry Double-Charging:** Hybrid mid-cycle seat proration and graduated API metering computed in IEEE-754 floating-point produce penny reconciliation errors, while unguarded retries trigger duplicate ledger commits.
4. **Unvalidated Feature Releases:** Shipping experiments without Two-Proportion Z-Tests, confidence intervals, and Pearson Chi-Square SRM checks leads teams to ship noisy or traffic-corrupted variants.

---

## 2. Mục Tiêu Hệ Thống & Dữ Liệu Đa Khách Hàng / System Goals & Multi-Tenant Scope

**OrbitalFlow SaaS v5.0** hợp nhất toàn bộ vòng đời vận hành kỹ thuật thành một **Control Plane Đa Khách Hàng (Multi-Tenant Engineering Control Plane)** vận hành đồng thời trên hai tầng:
- **Tầng trực diện (Persistent Above-the-Fold Dual-Deck War-Room):** Màn hình chỉ huy thời gian thực 60 FPS kết hợp đường ống lưu lượng Canary, cầu dao tự động hoàn nguyên (Auto-Rollback Circuit Breaker), đồ thị Gantt CPM tương tác kéo-thả và vũ trụ sống động Living World Mission Control.
- **Tầng phân hệ chuyên sâu (8-Tab Coupled Enterprise Workbench):** Đồng bộ trực tiếp trạng thái theo thời gian thực với War-Room, sổ cái kiểm toán băm chuỗi `SHA-256` và nhiều tab trình duyệt qua `BroadcastChannel`.

| Tổ chức (Tenant) | Mã & Khu vực (Region) | Dịch vụ Canary (Edge Service) | Lưu lượng nền (Ingress RPS) | Thuế suất & Gói cước |
|---|---|---|---|---|
| **Acme Fintech Ltd** | `org-acme` (`ACM`) · `eu-west-2 (London)` | `edge-checkout-router` (`v2.4.12` -> `v2.5.0-rc4`) | `4,200 RPS` (`25%` Canary) | `UK VAT 20%` · Growth (`18 -> 24` seats) |
| **Nordic Health Ops** | `org-nordic` (`NHO`) · `eu-north-1 (Stockholm)` | `fhir-ingest-edge` (`v2.4.8` -> `v2.5.0-rc2`) | `3,850 RPS` (`20%` Canary) | `EU SE VAT 25%` · Enterprise (`32 -> 38` seats) |
| **Pacific Retail Group** | `org-pacific` (`PRG`) · `ap-southeast-1 (Singapore)` | `pos-voucher-edge` (`v2.4.15` -> `v2.5.0-rc5`) | `5,400 RPS` (`30%` Canary) | `SG GST 9%` · Growth (`22` seats) |

---

## 3. Các Năng Lực Chủ Lực / Flagship Capabilities

1. **Dual-Deck Live Engineering War-Room (`WarRoomLiveStage.tsx` + `warRoomLiveEngine.ts`):**
   - Đường ống lưu lượng Canary 60 FPS mô phỏng `95–135` gói tin chạy qua van chia tải (`0% -> 100%`), cầu dao ngắt mạch tự động (`CLOSED_HEALTHY` -> `DEGRADED_WARN` -> `OPEN_AUTO_ROLLED_BACK`) khi `5xx > 2.5% SLA`, cùng kịch bản bơm lỗi `6.80% 5xx` liên kết kéo trễ `+3` ngày trên đường găng CPM.
   - Đồ thị Gantt CPM thao tác trực tiếp trên Canvas: kéo ngang dịch ngày, kéo mép phải đổi thời lượng, bật `+ Link DAG` để nối/gỡ phụ thuộc kèm chặn vòng lặp chu trình (Cycle Blocking), lớp cắt `Cutaway X-Ray WIP` theo Định luật Little (`W = L / lambda`), hoàn tác `40` bước (`Ctrl+Z` / `Ctrl+Shift+Z`) và con trỏ đồng đội nhiều người chơi (`BroadcastChannel`).
2. **Wave 18 Living World Mission Control (`warRoomLivingWorldEngine.ts` + `warRoomLivingWorldRenderer.ts`):**
   - Biến tầng trên của War-Room thành trung tâm điều hành sống động với các nhân vật điều hành, đội drone CI-CD tự hành, bảng theo dõi đa khu vực và đạo diễn 4 pha tự động luân chuyển.
3. **Feature Flags FNV-1a & A/B Experiment Statistical Lab (`featureFlagsEngine.ts`):**
   - Quản trị 4 cờ tính năng doanh nghiệp (`redis-lua-voucher-engine`, `ai-sprint-copilot-v2`, `stripe-tiered-proration`, `zero-downtime-schema-v4`) với phân bổ vòng khách hàng (`Internal Dogfood` -> `Beta Design Partners` -> `Enterprise GA`), băm `FNV-1a 32-bit`, nút `Kill-Switch` 1 chạm và bộ kiểm định Z-Test hai tỷ lệ + Pearson Chi-Square SRM (`p_srm < 0.001`).
4. **Monte Carlo 500-Run Sprint Forecast (`monteCarloSprintEngine.ts`):**
   - Mô phỏng `500` lần bằng bộ sinh ngẫu nhiên xác định `Mulberry32` (đồng nhất bit giữa TypeScript và `.NET 10`) xuất biểu đồ phân phối xác suất, đường cong tích lũy S-Curve và mốc ngày giao hàng `P50 / P85 / P95`.
5. **Stripe-Style Integer-Cent Billing & Mid-Cycle Proration (`billingMeterEngine.ts`):**
   - Tính toán hoàn toàn bằng số nguyên cent USD (`integer cents`), hỗ trợ nâng/hạ số ghế giữa kỳ với hai dòng hạch toán tín dụng/thu mới rõ ràng, 3 bậc cước API, mã giảm giá có trần (`SCALE10`, `ORBIT20`, `CREDIT250`), hóa đơn A4 in trực tiếp và xuất CSV an toàn công thức.
6. **Zero-Trust RBAC, Webhook DLQ Replay & SHA-256 Audit Ledger:**
   - Sandbox giả lập 4 vai trò trực tiếp trên TopBar (`Owner`, `Admin`, `Engineer` / `Member`, `Billing Viewer` / `Viewer`) kiểm soát `20` quyền chi tiết, phản hồi `HTTP 403 Policy Guard`, ghi chuỗi kiểm toán băm `SHA-256` chống giả mạo và gửi lại hàng đợi lỗi Webhook DLQ (Stripe, Slack, GitHub) kèm chữ ký `HMAC-SHA256` chuẩn RFC 2104.
7. **Backend `.NET 10` Clean Architecture (`backend/OrbitalFlow.sln`):**
   - Cung cấp API REST thực thi song hành (`OrbitalFlow.Api`, `OrbitalFlow.Domain`, OpenAPI 3.1 tại `/openapi/v1.json`), thiết kế sẵn `ADR-001` (PostgreSQL `FORCE ROW LEVEL SECURITY`) và `ADR-002` (Redis `SET NX PX` + Lua Idempotency), biên dịch nghiêm ngặt `TreatWarningsAsErrors=true`.

---

## 4. Các Thực Thể Sống Trong Living World / Living World Mission Control Actors

Tầng trên của `WarRoomLiveStage` trình diễn một trung tâm điều hành SaaS đang vận hành liên tục với 4 nhóm thực thể phối hợp theo 4 pha kịch bản (`DEFAULT_PHASE_DWELL_SEC = 8.5s`):

| Thực thể (Actor / System) | Vai trò trong War-Room | Hành vi động học & Tương tác |
|---|---|---|
| **Maya Lin** (`VP of Engineering / Release Director`) | Ngồi cánh trái bảng điều khiển cong; điều phối Epic và ngân sách lỗi | Thở tự nhiên, chớp mắt (chu kỳ `3.7s`), đảo mắt theo pha, gõ bàn phím tốc độ cao ở pha Dispatch/Alert, đổi biểu cảm (`confident`, `focused`, `alert`, `celebrate`). Nhấp trực tiếp lên nhân vật để chuyển pha tiếp theo. |
| **Kai Sato** (`AI Ops Co-Pilot Specialist`) | Cánh phải bảng điều khiển; giám sát độ trễ và kích hoạt phục hồi sự cố | Chớp mắt (chu kỳ `4.3s`), vung tay điều hướng làn sóng velocity/recovery (`gestureArmLift`), theo dõi điểm nóng khu vực và đồng bộ cùng trạng thái cầu dao Canary. Nhấp trực tiếp để chuyển pha. |
| **4 Drone / Pod CI-CD Tự hành** (`pod-epic-01`, `pod-epic-02`, `drone-probe-03`, `drone-heal-04`) | Vận chuyển bản dựng từ `Code-Merge Launch Pad` qua 3 cổng `BUILD -> CANARY -> ROLLOUT` | Tự chuyển vai trò theo pha (`courier_pod`, `telemetry_probe`, `heal_drone`, `rollout_escort`), chiếu chùm quét LiDAR thăm dò ở pha 02 và phóng hồ quang phục hồi vào điểm nóng ở pha 03. |
| **3 Màn hình Đa Khu Vực** (`US-EAST`, `EU-WEST`, `AP-SOUTH`) | Theo dõi độ trễ `p99 ms`, tỷ lệ phát hành và trạng thái SLA `99.99%` | Hiển thị thanh tiến độ phân vùng, cảnh báo `HOTSPOT` đỏ tại `EU-WEST` khi sự cố xảy ra, và quét làn sóng xanh đồng bộ (`green_wave`) trong pha 04 Global Rollout. |

---

## 5. Giá Trị Kinh Doanh & Hiệu Quả Kỹ Thuật / Business & Engineering ROI

| Hạng mục đo lường | Cách làm truyền thống | Kiến trúc OrbitalFlow SaaS v5.0 | Tác động thực tế (ROI) |
|---|---|---|---|
| **Thời gian phản ứng lỗi Canary (MTTR)** | Phát hiện chậm qua dashboard rời rạc, rollback thủ công nhiều phút | Tự động ngắt van `0%` ngay khi `5xx > 2.5%` và cô lập vùng nóng | Bảo vệ SLA `99.99%`, triệt tiêu tác động dây chuyền cho 100% lưu lượng Stable |
| **Độ chính xác dự báo Sprint** | Ước lượng chủ quan bằng cảm tính, bỏ qua phụ thuộc DAG | CPM đường găng `< 2ms` + 500 lượt Monte Carlo `P50 / P85 / P95` | Cắt giảm rủi ro trễ mốc cam kết với khách hàng Enterprise |
| **An toàn dữ liệu đa khách hàng** | Phụ thuộc `WHERE` thủ công dễ sót khi mở rộng team | `FORCE ROW LEVEL SECURITY` (`ADR-001`) + 20 quyền RBAC + chuỗi `SHA-256` | Sẵn sàng kiểm toán SOC2/ISO27001 với bằng chứng chống chỉnh sửa |
| **Đối soát doanh thu SaaS** | Lệch xu do số thực dấu phẩy động, rủi ro double-charge | Số nguyên cent USD (`long`) + Redis Lua Idempotency (`ADR-002`) | Khớp 100% giữa giao diện khách hàng, API `.NET 10` và bảng kê CSV/A4 |
| **Hiệu năng hiển thị & Bảo mật Web** | Bundle nặng, tốn GPU liên tục, lộ bề mặt XSS | Canvas 2D không PointLight, tách chunk `workbench-deep` (+220ms), CSP nghiêm ngặt | Ổn định `60 FPS` (tự giảm nhịp an toàn trên SwiftShader) và `0` lỗ hổng chèn HTML |
