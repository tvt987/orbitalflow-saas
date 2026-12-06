# 02 — Hướng Dẫn Sử Dụng / Interactive User Guide

> **Step-by-Step Walkthrough (VI / EN)** · Toàn bộ thao tác tương tác trên **Dual-Deck War-Room**, **Living World Director** và **8 phân hệ Coupled Workbench**.

---

## 1. Điều Hướng Nhanh & Thanh Công Cụ Đầu Trang / Masthead & Workspace Controls

### Tiếng Việt
Khi mở ứng dụng, giao diện mặc định ở chế độ **Daylight SaaS Control Plane** với khách hàng **Acme Fintech Ltd (`acme-fintech`)** và vai trò **Owner**. Bạn có thể điều khiển toàn cục từ thanh **TopBar** và **Sidebar**:

1. **Chuyển tổ chức đa khách hàng (Sidebar Tenant Switcher):** Chuyển giữa `Acme Fintech Ltd` (`4,200 RPS`), `Nordic Health Ops` (`3,850 RPS`) và `Pacific Retail Group` (`5,400 RPS`). Mọi tác vụ Gantt, cấu hình Canary, hóa đơn và nhật ký kiểm toán tự động cô lập theo đúng tenant đang chọn.
2. **Sandbox Giả Lập Vai Trò RBAC (TopBar Role Switcher):** Chuyển tức thì giữa `Owner`, `Admin`, `Engineer` (`Member`) và `Billing Viewer` (`Viewer`).
   - Khi chọn **`Billing Viewer`**, mọi thao tác ghi (kéo thanh Gantt, chỉnh thanh trượt Canary, bơm lỗi 500, bấm Kill-Switch cờ tính năng, replay DLQ) sẽ bị chặn bởi **`HTTP 403 Forbidden · RBAC Policy Guard`** kèm thông báo đỏ và ghi một bản ghi `DENIED` vào sổ cái `SHA-256`.
3. **Bảng Lệnh Nhanh (`Ctrl+K` / nút Search):** Tìm nhanh tổ chức, chuyển vai trò, nhảy tới 9 phân hệ, in nhanh hóa đơn A4 hoặc xuất file CSV kiểm toán.
4. **Chuyển Ngôn Ngữ (`EN / VI`) & Giao Diện (`Daylight / Dark Night`):** Nhấn nút quả cầu trên TopBar (hoặc phím `L`) để đổi song ngữ Anh-Việt; nhấn nút Mặt Trăng/Mặt Trời để đổi toàn bộ giao diện và phối màu Canvas War-Room.
5. **Tài Liệu Dự Án (`Docs & Tech`):** Nhấn nút `Docs & Tech` trên thanh TopBar để mở hộp thoại tài liệu kỹ thuật 4 tab (hệ thống tự động phát sự kiện `tvt:pause-bg-webgl` để tạm dừng vòng lặp Canvas nền, tiết kiệm 100% GPU khi bạn đang đọc).

### English
OrbitalFlow launches in **Daylight SaaS Control Plane** mode for **Acme Fintech Ltd (`acme-fintech`)** under the **Owner** persona:

- **Tenant Context Switching (Sidebar):** Switch across `Acme Fintech Ltd`, `Nordic Health Ops`, and `Pacific Retail Group` to isolate tasks, canary profiles, billing state, webhooks, and audit streams per tenant.
- **Live RBAC Impersonation Sandbox (TopBar):** Toggle `Owner`, `Admin`, `Engineer`, or `Billing Viewer` at any time. Selecting `Billing Viewer` immediately activates read-only enforcement across the War-Room canvas and all 8 workbench tabs, emitting `HTTP 403 Policy Guard` notices and `DENIED` entries in the SHA-256 ledger.
- **Quick Tools:** Press `Ctrl+K` for the Command Palette, `L` to toggle `EN / VI`, `?` to view the Studio Shortcut Legend, or click **`Docs & Tech`** in the TopBar to open this embedded documentation reader (automatically pausing background Canvas animation while open).

---

## 2. Điều Khiển Sân Khấu War-Room Kép & Living World / Dual-Deck War-Room & Living World Choreography

Sân khấu trung tâm (`WarRoomLiveStage`) được giữ cố định phía trên cùng để bạn luôn quan sát tác động thời gian thực.

### A. Đạo Diễn 4 Pha Living World (`Director Bar` phía trên Canvas)
Thanh **Director** điều phối 4 pha kịch bản vận hành trung tâm dữ liệu (mỗi pha dừng `8.5` giây khi bật `Auto-Cycle: ON`):

| Mã pha | Tên pha (EN / VI) | Điều gì diễn ra trên Canvas? |
|---|---|---|
| **`01`** | **Sprint Dispatch** / **Điều phối Sprint** | Maya Lin tăng tốc gõ console xếp hàng 4 epic ưu tiên; `Code-Merge Launch Pad` phóng các pod `EPIC-1` / `EPIC-2` vào luồng `BUILD`. |
| **`02`** | **Canary Probe** / **Thăm dò Canary** | Drone `PROBE` lơ lửng tại cổng `CANARY`, chiếu chùm quét LiDAR kiểm tra độ trễ `p99` và ngân sách lỗi trên 3 màn hình `US-EAST`, `EU-WEST`, `AP-SOUTH`. |
| **`03`** | **Incident Auto-Heal** / **Tự phục hồi Sự cố** | Xuất hiện điểm nóng `HOTSPOT` tại `EU-WEST`; Kai Sato nâng tay chỉ huy, drone `HEAL-X` bắn tia hồ quang tái tạo và chuyển hướng lưu lượng an toàn. |
| **`04`** | **Global Rollout** / **Phát hành Toàn cầu** | Làn sóng phát hành xanh (`green_wave`) quét ngang 3 khu vực, xác nhận `SLA 99.99%`; cả Maya Lin và Kai Sato chuyển biểu cảm ăn mừng (`celebrate`). |

- **Thao tác nhanh:** Nhấp bất kỳ nút pha `01..04` để khóa pha thủ công (tự động tắt `Auto-Cycle`), nhấn **`Auto-Cycle: ON / OFF`** để bật lại chu trình tự động, hoặc **nhấp trực tiếp lên Maya Lin / Kai Sato ngay trên Canvas** để chuyển sang pha kế tiếp.

### B. Đường Ống Lưu Lượng Canary & Cầu Dao Tự Động Hoàn Nguyên (Upper Deck)
1. **Điều chỉnh tỷ lệ Canary (`Canary Split`):** Kéo thanh trượt `0%..100%`, bấm các mốc nhanh **`0%` / `25%` / `50%` / `100%`**, hoặc **nhấp trực tiếp vào hình tròn Van chia tải (Valve)** trên Canvas để xoay vòng tỷ lệ.
2. **Thử nghiệm sự cố (`Inject Chaos 500`):** Bấm nút đỏ **`Inject Chaos 500`** (hoặc nhấp vào khối **Canary Cluster** trên Canvas) để bơm đột biến lỗi `6.80% 5xx`:
   - Cầu dao tự động chuyển sang **`OPEN 0%` (`OPEN_AUTO_ROLLED_BACK`)**, đóng sập cổng chặn lưu lượng sang Canary và bảo toàn `100%` lưu lượng về cụm Stable.
   - Đạo diễn Living World tự động chuyển ngay sang pha **`03 Incident Auto-Heal`**.
   - Đồng thời tạo độ trễ dây chuyền **`+3` ngày** trên tác vụ đang nằm trên đường găng của sơ đồ Gantt phía dưới, lập tức cập nhật ngày `MC P85` và `% SLA` trên thanh KPI.
3. **Khôi phục (`Reset` hoặc phím `R`):** Đóng lại cầu dao về `CLOSED_HEALTHY`, chuyển Living World sang pha **`04 Global Rollout`**, và trả lịch trình Gantt CPM về mốc gốc của tenant.

### C. Đồ Thị Gantt CPM Tương Tác Trực Tiếp & Phím Thu Phóng (Lower Deck)
1. **Dịch chuyển ngày tác vụ (Drag Shift):** Nhấn giữ và kéo ngang bất kỳ thanh tác vụ nào trên Canvas để thay đổi ngày bắt đầu; toàn bộ tác vụ phụ thuộc phía sau tự động dồn lịch (cascade) và tính lại `ES / EF / LS / LF / Total Float` trong `< 2ms`.
2. **Đổi thời lượng (Drag Resize):** Rê chuột vào mép phải (`10px` cuối) của thanh tác vụ đến khi con trỏ thành `ew-resize`, sau đó kéo để tăng/giảm số ngày thực hiện.
3. **Nối / Gỡ Phụ Thuộc DAG (`+ Link DAG`):** Bật nút **`+ Link DAG`**, nhấp tác vụ nguồn rồi nhấp tác vụ đích trên Canvas để nối hoặc tháo mũi tên phụ thuộc. Nếu liên kết tạo vòng lặp vô hạn, bộ kiểm tra chu trình sẽ tự động chặn (`Cycle Blocked`).
4. **Chế Độ Lớp Cắt X-Ray WIP (`Cutaway X-Ray WIP`):** Bật lớp phủ phân tích tắc nghẽn theo Định luật Little (`W = L / lambda`) và hiển thị chi tiết đường găng ngay trên Canvas.
5. **Thu Phóng Timeline & Đồng Bộ Đa Tab:**
   - Dùng cụm nút **`-` / `1.0x` / `+`** trên thanh công cụ hoặc giữ **`Ctrl` + lăn chuột** (`0.75x` tới `1.85x`) — cuộn chuột trần không bị khóa trang (Rule 12 Anti-Scroll-Trap).
   - Bấm **`2 Peers`** để bật/tắt con trỏ đồng đội multiplayer (`Sarah · Staff FE`, `Minh · SRE Lead`). Mở ứng dụng ở 2 tab cùng trình duyệt để thấy con trỏ, trạng thái Canary, Gantt và kiểm toán đồng bộ tức thì qua `BroadcastChannel`.

---

## 3. Hướng Dẫn 8 Phân Hệ Coupled Enterprise Workbench

Kéo xuống ngay bên dưới War-Room (hoặc bấm phím `2` đến `9`) để làm việc trên 8 tab đồng bộ trực tiếp với War-Room:

1. **Sprint Board & Gantt (`sprint` — phím `2`):** Chuyển đổi giữa **Kanban kéo-thả** (có giới hạn WIP), **Gantt CPM** và **Biểu đồ Burnup**. Nhấp vào bất kỳ thẻ tác vụ nào để mở **Issue Detail Drawer** có trình soạn thảo/xem trước Markdown an toàn AST. Dùng `Ctrl+Z` / `Ctrl+Shift+Z` để hoàn tác/làm lại tối đa 40 bước.
2. **Monte Carlo Forecast (`forecast` — phím `3`):** Điều chỉnh thanh trượt **Scope Creep (`+0%..+40%`)** và **Team Capacity (`-20%..+30%`)** để chạy tức thì `500` mô phỏng `Mulberry32`, quan sát biểu đồ cột xác suất + đường cong tích lũy S-Curve và các mốc cam kết `P50 / P85 / P95`.
3. **Feature Flags & A/B SRM Lab (`flags` — phím `4`):**
   - Kéo thanh trượt rollout `0%..100%`, đổi vòng triển khai (`Internal Dogfood`, `Beta Design Partners`, `Enterprise GA`), kiểm tra băm `FNV-1a` cho từng `tenantId`, hoặc bấm **`Kill-Switch`** cắt lưu lượng về `0%` (yêu cầu quyền `Owner` hoặc `Admin`).
   - Chạy bộ thí nghiệm A/B với 3 kịch bản chuẩn (`Winner Ship`, `Underpowered Noise`, `SRM Traffic Bug`) hoặc tự nhập số lượt truy cập/chuyển đổi để xem đường cong phân phối chuẩn SVG, khoảng tin cậy `90% / 95% / 99%`, `p-value`, trạng thái `SRM_PASS / SRM_ALERT` và khuyến nghị `SHIP / HOLD / INVESTIGATE_SRM`.
4. **Billing & Usage (`billing` — phím `5`):** Thay đổi gói cước (`Starter / Growth / Enterprise`), số ghế mục tiêu (xem ngay dòng tín dụng thời gian chưa dùng và dòng thu phí mới theo tỷ lệ ngày còn lại), sản lượng API theo 3 bậc, áp mã giảm giá (`SCALE10`, `ORBIT20`, `CREDIT250`), xuất CSV kế toán hoặc bấm in hóa đơn A4.
5. **Webhook DLQ Console (`dlq` — phím `6`):** Soi từng sự kiện giao thất bại của Stripe, Slack, GitHub cùng lịch sử retry backoff. Ở vai trò `Owner` / `Admin`, bấm **Replay** từng sự kiện hoặc **Replay All** để ký mới `HMAC-SHA256` và đưa trạng thái về `HTTP 200 OK`.
6. **API Keys & Webhooks (`webhooks` — phím `7`):** Khởi tạo, xoay vòng, thu hồi API key phân phạm vi; ký payload tùy chỉnh bằng `HMAC-SHA256` và thử sửa 1 byte để kiểm chứng bộ phát hiện giả mạo chữ ký.
7. **RBAC & Audit Ledger (`audit` — phím `8`):** Tra cứu bảng ma trận 20 quyền theo 4 vai trò, lọc nhật ký sự kiện theo danh mục, kiểm tra tính toàn vẹn chuỗi băm `SHA-256` và xuất tệp CSV kiểm toán.
8. **Architecture Proof (`architecture` — phím `9`):** Kiểm duyệt mã SQL PostgreSQL `FORCE ROW LEVEL SECURITY`, kịch bản khóa nguyên tử Redis Lua Idempotency và bảng đối chứng tương đương bit giữa Frontend TypeScript và Backend `.NET 10`.

---

## 4. Bảng Phím Tắt Studio / Studio Keyboard Shortcuts

| Phím tắt | Chức năng (VI) | Function (EN) |
|---|---|---|
| `1` – `9` | Chuyển nhanh giữa War-Room và 8 phân hệ Workbench | Switch between War-Room and 8 Workbench modules |
| `Space` | Tạm dừng / Tiếp tục mô phỏng Canvas War-Room | Pause / Resume War-Room Canvas simulation |
| `R` | Khôi phục cầu dao Canary về khỏe mạnh và đặt lại lịch CPM | Reset Canary circuit breaker and baseline CPM schedule |
| `L` | Đổi ngôn ngữ giao diện `EN` / `VI` | Toggle `EN` / `VI` locale |
| `Ctrl+K` / `Cmd+K` | Mở hoặc đóng Bảng Lệnh Nhanh | Open / Close Command Palette |
| `Ctrl+Z` / `Ctrl+Shift+Z` | Hoàn tác / Làm lại lịch trình Sprint & Gantt (40 bước) | Undo / Redo Sprint & Gantt mutations (40 snapshots) |
| `Ctrl + Scroll` | Thu phóng trục thời gian Gantt (`0.75x..1.85x`) | Zoom Gantt timeline without hijacking page scroll |
| `?` | Mở / Ẩn bảng tra cứu phím tắt Studio | Toggle Studio Shortcut Legend |
| `Escape` | Đóng mọi hộp thoại / bảng lệnh / tài liệu đang mở | Close active modal, palette, drawer, or docs reader |
