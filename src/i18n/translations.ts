export type Locale = 'en' | 'vi';

export type ModuleId = 'warroom' | 'sprint' | 'forecast' | 'flags' | 'billing' | 'dlq' | 'webhooks' | 'audit' | 'architecture';

export interface Translations {
  appTagline: string;
  organization: string;
  rbacRole: string;
  roleSandboxLabel: string;
  roleModeActive: string;
  readOnlyLocked: string;
  collapseSidebar: string;
  expandSidebar: string;
  commandSearchPlaceholder: string;
  commandKHint: string;
  lightMode: string;
  darkMode: string;
  liveMultiTabSync: string;
  syncPeersConnected: string;
  nav: Record<ModuleId, { title: string; subtitle: string }>;
  roles: {
    Owner: string;
    Admin: string;
    Member: string;
    Viewer: string;
  };
  warroom: {
    title: string;
    subtitle: string;
  };
  sprint: {
    title: string;
    subtitle: string;
    newIssue: string;
    createIssueTitle: string;
    issueTitleLabel: string;
    assigneeLabel: string;
    priorityLabel: string;
    pointsLabel: string;
    durationLabel: string;
    dependenciesLabel: string;
    cancel: string;
    create: string;
    kanbanTab: string;
    ganttTab: string;
    burnupTab: string;
    projectDuration: string;
    criticalTasks: string;
    avgSlack: string;
    velocity: string;
    days: string;
    pts: string;
    ptsPerDay: string;
    criticalPathBanner: string;
    wipLimit: string;
    moveBack: string;
    moveNext: string;
    criticalBadge: string;
    floatDays: string;
    esEf: string;
    lsLf: string;
    burnupTitle: string;
    idealLine: string;
    actualLine: string;
    totalScope: string;
    projectedFinish: string;
    undo: string;
    redo: string;
    dragHint: string;
    openDetails: string;
    ganttDepsLegend: string;
    drawer: {
      stageLabel: string;
      specHeading: string;
      previewTab: string;
      editTab: string;
      saveChanges: string;
      savedToast: string;
      commentsHeading: string;
      commentPlaceholder: string;
      postComment: string;
      noComments: string;
      readOnlyNotice: string;
    };
    columns: {
      backlog: string;
      in_progress: string;
      in_review: string;
      done: string;
    };
  };
  billing: {
    title: string;
    subtitle: string;
    planTier: string;
    seatProration: string;
    currentSeats: string;
    targetSeats: string;
    daysRemaining: string;
    usageMetering: string;
    apiCallsMtd: string;
    couponCode: string;
    applyCoupon: string;
    clearCoupon: string;
    taxJurisdiction: string;
    printInvoice: string;
    exportCsv: string;
    invoicePreview: string;
    subtotal: string;
    discount: string;
    tax: string;
    totalDue: string;
    effectivePer1k: string;
    prorationNet: string;
    tierBreakdown: string;
    billTo: string;
    invoiceMeta: string;
    lineDescription: string;
    qty: string;
    unitPrice: string;
    amount: string;
    paidStatus: string;
    draftStatus: string;
  };
  webhooks: {
    title: string;
    subtitle: string;
    apiKeysHeading: string;
    createKey: string;
    keyNamePlaceholder: string;
    environment: string;
    scopes: string;
    rotate: string;
    revoke: string;
    oneTimeSecretTitle: string;
    oneTimeSecretHint: string;
    copySecret: string;
    copied: string;
    dismiss: string;
    debuggerHeading: string;
    simulateHeading: string;
    eventType: string;
    scenario: string;
    dispatchEvent: string;
    replayAs200: string;
    replayAs500: string;
    replayAs429: string;
    signatureInspector: string;
    verifySignature: string;
    retryScheduleHeading: string;
    attempt: string;
    expCap: string;
    jitteredDelay: string;
    cumulative: string;
    scheduledUtc: string;
    noRetriesNeeded: string;
  };
  audit: {
    title: string;
    subtitle: string;
    rbacMatrixHeading: string;
    ledgerHeading: string;
    chainVerified: string;
    chainCompromised: string;
    simulateTamper: string;
    restoreChain: string;
    exportCsv: string;
    exportJson: string;
    filterAllOrgs: string;
    filterCurrentOrg: string;
    filterAllOutcomes: string;
    filterAllowed: string;
    filterDenied: string;
    searchPlaceholder: string;
    capability: string;
    domain: string;
    seq: string;
    timestamp: string;
    actorRole: string;
    actionTarget: string;
    outcome: string;
    hashChain: string;
  };
  arch: {
    title: string;
    subtitle: string;
    rlsTab: string;
    redisTab: string;
    dotnetTab: string;
    rlsSimulatorTitle: string;
    rlsSimulatorDesc: string;
    executeQuery: string;
    lockSimulatorTitle: string;
    acquireLock: string;
    duplicateRequest: string;
    releaseLock: string;
    benchmarkTitle: string;
  };
  palette: {
    placeholder: string;
    empty: string;
    sections: {
      modules: string;
      organizations: string;
      roles: string;
      actions: string;
    };
    actions: {
      toggleTheme: string;
      toggleLang: string;
      printInvoice: string;
      exportAudit: string;
    };
  };
  forecast: {
    title: string;
    subtitle: string;
    scopeCreepLabel: string;
    teamCapacityLabel: string;
    remainingBacklog: string;
    effectiveBacklog: string;
    p50Title: string;
    p85Title: string;
    p95Title: string;
    histogramTitle: string;
    histogramSubtitle: string;
    probabilityAxis: string;
    cumulativeAxis: string;
    historicalTitle: string;
    resetSliders: string;
    seedLabel: string;
    apiBridgeTitle: string;
    sprintsUnit: string;
    daysUnit: string;
    boardSyncNote: string;
  };
  dlq: {
    title: string;
    subtitle: string;
    replayAllBtn: string;
    replaySingleBtn: string;
    allProviders: string;
    allStatuses: string;
    statusDlq: string;
    statusDelivered: string;
    statusReplayed: string;
    searchPlaceholder: string;
    hmacTitle: string;
    hmacVerified: string;
    hmacFailed: string;
    simulateTamper: string;
    payloadHeading: string;
    backoffTraceHeading: string;
    rbacGateHint: string;
    emptyQueue: string;
    kpiTotal: string;
    kpiDlq: string;
    kpiReplayed: string;
    kpiAvgLatency: string;
  };
  flags: {
    title: string;
    subtitle: string;
    canarySectionTitle: string;
    canarySectionSubtitle: string;
    bucketTesterTitle: string;
    bucketTesterSubtitle: string;
    tenantIdLabel: string;
    tenantRingLabel: string;
    killSwitchBtn: string;
    restoreFlagBtn: string;
    abSectionTitle: string;
    abSectionSubtitle: string;
    presetsLabel: string;
    controlGroupLabel: string;
    treatmentGroupLabel: string;
    visitorsLabel: string;
    conversionsLabel: string;
    confidenceLabel: string;
    srmCheckTitle: string;
    bellCurveTitle: string;
    bellCurveSubtitle: string;
    variantComparisonTitle: string;
    apiBridgeTitle: string;
  };
}

export const TRANSLATIONS: Record<Locale, Translations> = {
  en: {
    appTagline: 'Multi-Tenant SaaS Control Plane',
    organization: 'Organization',
    rbacRole: 'Active RBAC Role',
    roleSandboxLabel: 'Role Sandbox',
    roleModeActive: 'RBAC Live Enforcement',
    readOnlyLocked: 'Billing Viewer read-only — mutations return HTTP 403 & log DENIED',
    collapseSidebar: 'Collapse sidebar',
    expandSidebar: 'Expand sidebar',
    commandSearchPlaceholder: 'Jump to module, org, role, or action...',
    commandKHint: '⌘K',
    lightMode: 'Daylight',
    darkMode: 'Slate Dark',
    liveMultiTabSync: 'Live Multi-Tab Sync',
    syncPeersConnected: 'tabs synced',
    nav: {
      warroom: { title: 'War-Room Live', subtitle: 'Canary pipe, drag CPM & multiplayer' },
      sprint: { title: 'Sprint Board & Gantt', subtitle: 'Kanban WIP & Critical Path Method (CPM)' },
      forecast: { title: 'Monte Carlo Forecast', subtitle: '500-run Mulberry32 P50/P85/P95 delivery' },
      flags: { title: 'Flags & A/B Lab', subtitle: 'FNV-1a canary rollout, kill-switch & Z-test SRM' },
      billing: { title: 'Usage & Stripe Billing', subtitle: 'Tiered metering, mid-cycle proration & A4 invoice' },
      dlq: { title: 'Webhook DLQ Console', subtitle: 'Stripe/Slack/GitHub HMAC inspector & replay' },
      webhooks: { title: 'API Keys & Webhooks', subtitle: 'Scoped credentials, signing & backoff jitter' },
      audit: { title: 'RBAC & Audit Log', subtitle: 'Role matrix & SHA-256 hash-chained ledger' },
      architecture: { title: '.NET / SQL Architecture', subtitle: 'PostgreSQL RLS, Redis locks & Dapper API' },
    },
    roles: {
      Owner: 'Full tenant & DLQ control',
      Admin: 'Billing, keys & DLQ replay',
      Member: 'Engineer: sprints & code',
      Viewer: 'Billing Viewer: read-only 403',
    },
    warroom: {
      title: 'Live Multiplayer Engineering War-Room',
      subtitle: '60fps Canary traffic splitter with Auto-Rollback Circuit Breaker, direct-manipulation drag-and-wire Gantt CPM & live teammate presence.',
    },
    sprint: {
      title: 'Sprint Delivery & Critical Path Gantt',
      subtitle: 'Enforced Kanban WIP limits with real-time CPM Early/Late schedules, float slack, and sprint burnup.',
      newIssue: 'New Issue',
      createIssueTitle: 'Create Engineering Issue',
      issueTitleLabel: 'Issue Title',
      assigneeLabel: 'Assignee',
      priorityLabel: 'Priority',
      pointsLabel: 'Story Points',
      durationLabel: 'Duration (Days)',
      dependenciesLabel: 'Upstream Dependencies',
      cancel: 'Cancel',
      create: 'Create Issue',
      kanbanTab: 'Kanban Board',
      ganttTab: 'CPM Gantt Chart',
      burnupTab: 'Burnup & Velocity',
      projectDuration: 'Critical Path Duration',
      criticalTasks: 'Critical Tasks',
      avgSlack: 'Avg Total Float',
      velocity: 'Sprint Velocity',
      days: 'days',
      pts: 'pts',
      ptsPerDay: 'pts/day',
      criticalPathBanner: 'Critical Path Sequence (Zero Float)',
      wipLimit: 'WIP',
      moveBack: 'Prev',
      moveNext: 'Advance',
      criticalBadge: 'CRITICAL',
      floatDays: 'Float',
      esEf: 'ES / EF',
      lsLf: 'LS / LF',
      burnupTitle: '14-Day Sprint Burnup & Completion Forecast',
      idealLine: 'Ideal Trajectory',
      actualLine: 'Actual Completed',
      totalScope: 'Committed Scope',
      projectedFinish: 'Projected Finish',
      undo: 'Undo',
      redo: 'Redo',
      dragHint: 'Drag cards across lanes or click to inspect spec & comments',
      openDetails: 'Open issue details',
      ganttDepsLegend: 'SVG dependency arrows update live as durations change',
      drawer: {
        stageLabel: 'Workflow Stage',
        specHeading: 'Engineering Spec (Markdown)',
        previewTab: 'Preview',
        editTab: 'Edit Spec',
        saveChanges: 'Save Changes',
        savedToast: 'Issue specification updated',
        commentsHeading: 'Team Discussion',
        commentPlaceholder: 'Add a technical note or review comment...',
        postComment: 'Post Comment',
        noComments: 'No discussion comments yet. Start the thread below.',
        readOnlyNotice: 'Viewer role is read-only — issue editing and commenting are locked.',
      },
      columns: {
        backlog: 'Backlog',
        in_progress: 'In Progress',
        in_review: 'In Review',
        done: 'Done',
      },
    },
    billing: {
      title: 'Hybrid Seat + Usage Metering & Stripe Proration',
      subtitle: 'Exact integer-cent graduated API tiers, daily mid-cycle seat proration, tax/VAT, and printable A4 invoice.',
      planTier: 'Subscription Plan',
      seatProration: 'Mid-Cycle Seat Proration',
      currentSeats: 'Current Billed Seats',
      targetSeats: 'Updated Seats (Mid-Cycle)',
      daysRemaining: 'Days Remaining in 30d Cycle',
      usageMetering: 'Graduated API Usage Metering',
      apiCallsMtd: 'Metered API Calls (MTD)',
      couponCode: 'Promo Coupon',
      applyCoupon: 'Apply',
      clearCoupon: 'Clear',
      taxJurisdiction: 'Tax / VAT Rate',
      printInvoice: 'Print A4 Invoice',
      exportCsv: 'Export CSV Ledger',
      invoicePreview: 'Live Commercial Invoice Preview',
      subtotal: 'Subtotal',
      discount: 'Coupon Discount',
      tax: 'Tax',
      totalDue: 'Total Due (USD)',
      effectivePer1k: 'Effective / 1K Calls',
      prorationNet: 'Net Proration Delta',
      tierBreakdown: 'Graduated Bracket Breakdown',
      billTo: 'Bill To',
      invoiceMeta: 'Invoice Details',
      lineDescription: 'Description',
      qty: 'Qty',
      unitPrice: 'Unit Price',
      amount: 'Amount',
      paidStatus: 'OPEN — NET 30',
      draftStatus: 'PRORATION ACTIVE',
    },
    webhooks: {
      title: 'Scoped API Keys & HMAC-SHA256 Webhook Debugger',
      subtitle: 'Web Crypto X-Orbital-Signature signing, one-time key reveal, HTTP fault simulation & exponential backoff jitter.',
      apiKeysHeading: 'Scoped API Credentials',
      createKey: 'Generate API Key',
      keyNamePlaceholder: 'e.g. Settlement Reconciler Worker',
      environment: 'Environment',
      scopes: 'Scopes',
      rotate: 'Rotate',
      revoke: 'Revoke',
      oneTimeSecretTitle: 'One-Time Secret Key Reveal',
      oneTimeSecretHint: 'Store this credential securely now. Only its SHA-256 fingerprint is retained after dismissal.',
      copySecret: 'Copy Secret',
      copied: 'Copied',
      dismiss: 'I have saved this key',
      debuggerHeading: 'Webhook Delivery Inspector & Replay',
      simulateHeading: 'Dispatch Signed Test Event',
      eventType: 'Event Type',
      scenario: 'Simulated Downstream Response',
      dispatchEvent: 'Sign & Dispatch',
      replayAs200: 'Replay (200 OK)',
      replayAs500: 'Replay (500)',
      replayAs429: 'Replay (429)',
      signatureInspector: 'X-Orbital-Signature (HMAC-SHA256)',
      verifySignature: 'Verify HMAC Signature',
      retryScheduleHeading: 'Exponential Backoff + Equal Jitter Retry Schedule',
      attempt: 'Attempt',
      expCap: 'Exp Cap',
      jitteredDelay: 'Jittered Wait',
      cumulative: 'Cumulative',
      scheduledUtc: 'Scheduled (UTC)',
      noRetriesNeeded: 'Delivered with HTTP 200 OK — zero retries scheduled.',
    },
    audit: {
      title: 'RBAC Enforcement Matrix & Immutable Audit Ledger',
      subtitle: 'Cryptographic SHA-256 hash chain persisted in localStorage with tamper detection and formula-safe CSV export.',
      rbacMatrixHeading: 'Role-Based Capability Matrix',
      ledgerHeading: 'Hash-Chained Workspace Audit Trail',
      chainVerified: 'SHA-256 Chain Verified',
      chainCompromised: 'Chain Integrity Violation',
      simulateTamper: 'Test Tamper Detection',
      restoreChain: 'Restore Verified Ledger',
      exportCsv: 'Export CSV (UTF-8 BOM)',
      exportJson: 'Export JSON',
      filterAllOrgs: 'All Tenants',
      filterCurrentOrg: 'Current Tenant',
      filterAllOutcomes: 'All Outcomes',
      filterAllowed: 'Allowed',
      filterDenied: 'Denied (RBAC)',
      searchPlaceholder: 'Search actor, action, target, or SHA-256 prefix...',
      capability: 'Capability',
      domain: 'Domain',
      seq: 'Seq',
      timestamp: 'Timestamp (UTC)',
      actorRole: 'Actor & Role',
      actionTarget: 'Action & Target',
      outcome: 'Outcome',
      hashChain: 'SHA-256 Hash Link',
    },
    arch: {
      title: 'Production Backend Blueprint (.NET 8/10, PostgreSQL RLS & Redis)',
      subtitle: 'Reference enterprise multi-tenant architecture powering 5,000+ RPS, sub-45ms p99 latency, and zero cross-tenant leakage.',
      rlsTab: 'PostgreSQL Row-Level Security',
      redisTab: 'Redis Idempotency Locks',
      dotnetTab: '.NET 8/10 Minimal API + Dapper',
      rlsSimulatorTitle: 'Interactive Tenant Isolation Query Simulator',
      rlsSimulatorDesc: 'PostgreSQL enforces tenant_id predicates at the storage engine layer via SET LOCAL app.current_tenant inside every transaction.',
      executeQuery: 'Run RLS Query',
      lockSimulatorTitle: 'Interactive Distributed Idempotency Lock (SET NX PX + Lua)',
      acquireLock: 'Send Request (Acquire Lock)',
      duplicateRequest: 'Send Duplicate Retry (Same Idempotency-Key)',
      releaseLock: 'Commit & Lua Release',
      benchmarkTitle: 'Production Concurrency & SLA Envelope',
    },
    palette: {
      placeholder: 'Type a command, module, tenant, or role...',
      empty: 'No matching commands.',
      sections: {
        modules: 'Workspace Modules',
        organizations: 'Switch Tenant Organization',
        roles: 'Switch Active RBAC Role',
        actions: 'Quick Actions',
      },
      actions: {
        toggleTheme: 'Toggle Daylight / Slate Dark Theme',
        toggleLang: 'Switch Language (EN / VI)',
        printInvoice: 'Open Billing & Print A4 Invoice',
        exportAudit: 'Export Hash-Chained Audit Ledger (CSV)',
      },
    },
    forecast: {
      title: 'Monte Carlo 500-Run Sprint Delivery Forecast',
      subtitle: 'Deterministic seeded Mulberry32 velocity simulation computing P50/P85/P95 completion sprint dates from live backlog story points.',
      scopeCreepLabel: 'Scope Creep Expansion',
      teamCapacityLabel: 'Team Capacity Shift',
      remainingBacklog: 'Base Remaining Backlog',
      effectiveBacklog: 'Effective Simulated Backlog',
      p50Title: 'P50 (Median)',
      p85Title: 'P85 (Commit Target)',
      p95Title: 'P95 (SLA Safe)',
      histogramTitle: 'Probability Distribution Histogram & Cumulative S-Curve',
      histogramSubtitle: '500 empirical throughput simulations binned by sprint duration with cumulative confidence overlay.',
      probabilityAxis: 'Run Probability (%)',
      cumulativeAxis: 'Cumulative Confidence (%)',
      historicalTitle: 'Historical Sprint Throughput Distribution',
      resetSliders: 'Reset Baseline',
      seedLabel: 'Mulberry32 Seed',
      apiBridgeTitle: '.NET 10 Deterministic Parity Contract',
      sprintsUnit: 'sprints',
      daysUnit: 'days',
      boardSyncNote: 'Includes active sprint board points + queued Q4 roadmap backlog',
    },
    dlq: {
      title: 'Webhook Event Inspector & Dead-Letter Queue (DLQ) Console',
      subtitle: 'Inspect Stripe, Slack, and GitHub webhook deliveries with live RFC 2104 HMAC-SHA256 verification, backoff traces, and RBAC-gated replay.',
      replayAllBtn: 'Replay All DLQ',
      replaySingleBtn: 'Replay Failed Event',
      allProviders: 'All Providers',
      allStatuses: 'All States',
      statusDlq: 'DLQ Failed',
      statusDelivered: '200 Delivered',
      statusReplayed: 'Replayed OK',
      searchPlaceholder: 'Filter event ID, type, endpoint, or JSON payload...',
      hmacTitle: 'Live HMAC-SHA256 Signature Verification',
      hmacVerified: 'HMAC-SHA256 Verified · Constant-Time Match',
      hmacFailed: 'HMAC-SHA256 Verification Failed',
      simulateTamper: 'Simulate 1-byte tamper',
      payloadHeading: 'Full JSON Webhook Payload',
      backoffTraceHeading: 'Exponential Backoff Delivery Attempt Trace',
      rbacGateHint: 'DLQ Replay strictly enforced for Owner / Admin (HTTP 403 for Engineer & Billing Viewer)',
      emptyQueue: 'No webhook deliveries match the active filters.',
      kpiTotal: 'Total Deliveries',
      kpiDlq: 'Pending in DLQ',
      kpiReplayed: 'Recovered via Replay',
      kpiAvgLatency: 'Avg Response Latency',
    },
    flags: {
      title: 'Feature-Flag Canary Rollout & A/B Experiment Lab',
      subtitle: 'Deterministic 32-bit FNV-1a progressive delivery, RBAC-gated instant kill-switches, Two-Proportion Z-Test, and Pearson Chi-Square SRM detection.',
      canarySectionTitle: 'Multi-Tenant Feature Flag Canary & Instant Kill-Switch Console',
      canarySectionSubtitle: 'Progressive tenant rings, 0%–100% rollout sliders, and 1-click emergency traffic shutoff logged to SHA-256 audit ledger.',
      bucketTesterTitle: 'Deterministic FNV-1a Bucket Hash Tester',
      bucketTesterSubtitle: 'Evaluate any tenantId + ring live — bit-identical to .NET 10 backend.',
      tenantIdLabel: 'Tenant ID to Evaluate',
      tenantRingLabel: 'Simulated Tenant Ring',
      killSwitchBtn: 'Kill Switch',
      restoreFlagBtn: 'Restore',
      abSectionTitle: 'A/B Experiment Two-Proportion Z-Test & SRM Detector',
      abSectionSubtitle: 'Abramowitz & Stegun Normal CDF significance engine with confidence intervals and Sample Ratio Mismatch guardrails.',
      presetsLabel: 'Calibrated Experiment Presets',
      controlGroupLabel: 'Control Variant (A)',
      treatmentGroupLabel: 'Treatment Variant (B)',
      visitorsLabel: 'Visitors (n)',
      conversionsLabel: 'Conversions (x)',
      confidenceLabel: 'Target Confidence Level',
      srmCheckTitle: 'Pearson Chi-Square SRM Health Check',
      bellCurveTitle: 'Normal Distribution Lift & Confidence-Interval Bell Curve',
      bellCurveSubtitle: 'Sampling distribution of relative lift % vs 0% null-effect line (H0) and two-tailed significance region.',
      variantComparisonTitle: 'Variant Conversion Rate & Traffic Split Comparison',
      apiBridgeTitle: '.NET 10 Statistical & FNV-1a Parity Contract',
    },
  },
  vi: {
    appTagline: 'Nền Tảng Điều Hành SaaS Đa Tổ Chức',
    organization: 'Tổ chức (Tenant)',
    rbacRole: 'Vai trò RBAC hiện tại',
    roleSandboxLabel: 'Giả lập Vai trò',
    roleModeActive: 'Thực thi RBAC trực tiếp',
    readOnlyLocked: 'Billing Viewer chỉ đọc — thao tác bị chặn HTTP 403 & ghi log DENIED',
    collapseSidebar: 'Thu gọn thanh bên',
    expandSidebar: 'Mở rộng thanh bên',
    commandSearchPlaceholder: 'Tìm nhanh phân hệ, tổ chức, vai trò...',
    commandKHint: '⌘K',
    lightMode: 'Sáng (Daylight)',
    darkMode: 'Tối (Slate)',
    liveMultiTabSync: 'Đồng Bộ Đa Tab',
    syncPeersConnected: 'tab kết nối',
    nav: {
      warroom: { title: 'War-Room Trực Tiếp', subtitle: 'Ống Canary 60fps, kéo Gantt CPM & đồng đội' },
      sprint: { title: 'Bảng Sprint & Gantt', subtitle: 'Kanban giới hạn WIP & Đường găng CPM' },
      forecast: { title: 'Dự Báo Monte Carlo', subtitle: '500 lượt chạy Mulberry32 P50/P85/P95' },
      flags: { title: 'Flags & A/B Lab', subtitle: 'Canary FNV-1a, Kill-Switch & Kiểm định Z-Test SRM' },
      billing: { title: 'Đo Lường & Hóa Đơn Stripe', subtitle: 'Bậc thang API, proration giữa kỳ & hóa đơn A4' },
      dlq: { title: 'Hàng Đợi Webhook DLQ', subtitle: 'Kiểm tra HMAC Stripe/Slack/GitHub & Replay' },
      webhooks: { title: 'API Key & Webhooks', subtitle: 'API Key phân quyền, ký HMAC & lịch backoff' },
      audit: { title: 'RBAC & Nhật Ký Kiểm Toán', subtitle: 'Ma trận quyền & sổ cái chuỗi băm SHA-256' },
      architecture: { title: 'Kiến Trúc .NET / SQL', subtitle: 'PostgreSQL RLS, khóa Redis & Dapper API' },
    },
    roles: {
      Owner: 'Toàn quyền tổ chức & DLQ',
      Admin: 'Hóa đơn, khóa & Replay DLQ',
      Member: 'Engineer: tác vụ & sprint',
      Viewer: 'Billing Viewer: chỉ đọc (403)',
    },
    warroom: {
      title: 'Phòng Tác Chiến Kỹ Thuật Đa Người Dùng',
      subtitle: 'Ống chia lưu lượng Canary 60fps có Auto-Rollback Circuit Breaker, kéo thả Gantt CPM nối dây trực tiếp & con trỏ đồng đội.',
    },
    sprint: {
      title: 'Quản Lý Sprint & Sơ Đồ Gantt Đường Găng (CPM)',
      subtitle: 'Kiểm soát giới hạn WIP Kanban kết hợp tính toán đường găng ES/EF/LS/LF, độ trễ tự do và biểu đồ Burnup.',
      newIssue: 'Tạo tác vụ',
      createIssueTitle: 'Tạo Tác Vụ Kỹ Thuật Mới',
      issueTitleLabel: 'Tiêu đề tác vụ',
      assigneeLabel: 'Người phụ trách',
      priorityLabel: 'Độ ưu tiên',
      pointsLabel: 'Story Points',
      durationLabel: 'Thời lượng (Ngày)',
      dependenciesLabel: 'Phụ thuộc đầu vào',
      cancel: 'Hủy',
      create: 'Tạo tác vụ',
      kanbanTab: 'Bảng Kanban',
      ganttTab: 'Biểu Đồ Gantt CPM',
      burnupTab: 'Burnup & Vận Tốc',
      projectDuration: 'Tổng Thời Gian Đường Găng',
      criticalTasks: 'Tác Vụ Đường Găng',
      avgSlack: 'Độ Trễ Trung Bình',
      velocity: 'Vận Tốc Sprint',
      days: 'ngày',
      pts: 'điểm',
      ptsPerDay: 'điểm/ngày',
      criticalPathBanner: 'Chuỗi Đường Găng (Độ trễ = 0 ngày)',
      wipLimit: 'WIP',
      moveBack: 'Lùi',
      moveNext: 'Chuyển bước',
      criticalBadge: 'ĐƯỜNG GĂNG',
      floatDays: 'Dư',
      esEf: 'ES / EF',
      lsLf: 'LS / LF',
      burnupTitle: 'Biểu Đồ Burnup 14 Ngày & Dự Báo Hoàn Thành',
      idealLine: 'Tiến độ lý tưởng',
      actualLine: 'Thực tế hoàn thành',
      totalScope: 'Tổng phạm vi cam kết',
      projectedFinish: 'Dự kiến xong',
      undo: 'Hoàn tác',
      redo: 'Làm lại',
      dragHint: 'Kéo thả thẻ giữa các cột hoặc bấm để mở chi tiết & bình luận',
      openDetails: 'Mở chi tiết tác vụ',
      ganttDepsLegend: 'Mũi tên phụ thuộc SVG tự cập nhật khi đổi số ngày',
      drawer: {
        stageLabel: 'Trạng thái quy trình',
        specHeading: 'Đặc tả kỹ thuật (Markdown)',
        previewTab: 'Xem trước',
        editTab: 'Chỉnh sửa',
        saveChanges: 'Lưu thay đổi',
        savedToast: 'Đã cập nhật đặc tả tác vụ',
        commentsHeading: 'Trao đổi nhóm',
        commentPlaceholder: 'Nhập ghi chú kỹ thuật hoặc phản hồi duyệt code...',
        postComment: 'Gửi bình luận',
        noComments: 'Chưa có bình luận nào. Bắt đầu trao đổi bên dưới.',
        readOnlyNotice: 'Vai trò Viewer chỉ đọc — chỉnh sửa tác vụ và bình luận đã bị khóa.',
      },
      columns: {
        backlog: 'Tồn đọng',
        in_progress: 'Đang làm',
        in_review: 'Đang duyệt',
        done: 'Hoàn tất',
      },
    },
    billing: {
      title: 'Định Giá Ghế + Lưu Lượng API & Proration Giữa Kỳ',
      subtitle: 'Tính bậc thang API bằng số nguyên cent, bù trừ proration theo ngày còn lại, thuế VAT và hóa đơn A4.',
      planTier: 'Gói Đăng Ký',
      seatProration: 'Bù Trừ Ghế Giữa Chu Kỳ (Proration)',
      currentSeats: 'Số ghế hiện tại',
      targetSeats: 'Số ghế điều chỉnh',
      daysRemaining: 'Số ngày còn lại (chu kỳ 30 ngày)',
      usageMetering: 'Đo Lường Bậc Thang API',
      apiCallsMtd: 'Lượt gọi API trong tháng',
      couponCode: 'Mã giảm giá',
      applyCoupon: 'Áp dụng',
      clearCoupon: 'Xóa',
      taxJurisdiction: 'Thuế suất VAT/GST',
      printInvoice: 'In Hóa Đơn A4',
      exportCsv: 'Xuất Sổ Cái CSV',
      invoicePreview: 'Xem Trước Hóa Đơn Thương Mại',
      subtotal: 'Tạm tính',
      discount: 'Giảm giá',
      tax: 'Thuế',
      totalDue: 'Tổng Thanh Toán (USD)',
      effectivePer1k: 'Chi phí / 1K lượt gọi',
      prorationNet: 'Chênh lệch Proration',
      tierBreakdown: 'Phân Tích Bậc Thang Lưu Lượng',
      billTo: 'Khách hàng',
      invoiceMeta: 'Thông tin hóa đơn',
      lineDescription: 'Hạng mục',
      qty: 'SL',
      unitPrice: 'Đơn giá',
      amount: 'Thành tiền',
      paidStatus: 'CHỜ THANH TOÁN — NET 30',
      draftStatus: 'ĐANG ÁP DỤNG PRORATION',
    },
    webhooks: {
      title: 'Quản Lý API Key Phân Quyền & Trình Gỡ Lỗi Webhook HMAC',
      subtitle: 'Ký X-Orbital-Signature bằng Web Crypto, hiển thị khóa 1 lần, giả lập lỗi HTTP & lịch retry Exponential Backoff.',
      apiKeysHeading: 'API Key Theo Phạm Vi Quyền',
      createKey: 'Tạo API Key',
      keyNamePlaceholder: 'VD: Worker đối soát thanh toán',
      environment: 'Môi trường',
      scopes: 'Phạm vi quyền',
      rotate: 'Xoay vòng',
      revoke: 'Thu hồi',
      oneTimeSecretTitle: 'Hiển Thị Khóa Bí Mật Một Lần Duy Nhất',
      oneTimeSecretHint: 'Hãy lưu lại ngay bây giờ. Sau khi đóng, hệ thống chỉ giữ mã băm SHA-256.',
      copySecret: 'Sao chép khóa',
      copied: 'Đã chép',
      dismiss: 'Tôi đã lưu khóa an toàn',
      debuggerHeading: 'Trình Kiểm Tra Giao Webhook & Replay',
      simulateHeading: 'Gửi Sự Kiện Giả Lập Có Chữ Ký',
      eventType: 'Loại sự kiện',
      scenario: 'Phản hồi giả lập từ đích',
      dispatchEvent: 'Ký & Gửi',
      replayAs200: 'Replay (200 OK)',
      replayAs500: 'Replay (500)',
      replayAs429: 'Replay (429)',
      signatureInspector: 'Chữ ký X-Orbital-Signature (HMAC-SHA256)',
      verifySignature: 'Xác Minh Chữ Ký HMAC',
      retryScheduleHeading: 'Lịch Thử Lại Exponential Backoff + Equal Jitter',
      attempt: 'Lần thử',
      expCap: 'Trần hàm mũ',
      jitteredDelay: 'Độ trễ Jitter',
      cumulative: 'Tích lũy',
      scheduledUtc: 'Thời điểm dự kiến (UTC)',
      noRetriesNeeded: 'Đã giao thành công HTTP 200 OK — không cần thử lại.',
    },
    audit: {
      title: 'Ma Trận Phân Quyền RBAC & Sổ Cái Kiểm Toán Bất Biến',
      subtitle: 'Chuỗi băm SHA-256 lưu trên localStorage, phát hiện sửa đổi dữ liệu và xuất CSV chống lỗi công thức.',
      rbacMatrixHeading: 'Ma Trận Quyền Hạn Theo Vai Trò',
      ledgerHeading: 'Nhật Ký Kiểm Toán Chuỗi Băm (Hash-Chained)',
      chainVerified: 'Chuỗi SHA-256 Hợp Lệ',
      chainCompromised: 'Phát Hiện Xâm Phạm Chuỗi',
      simulateTamper: 'Thử Giả Mạo Dữ Liệu',
      restoreChain: 'Khôi Phục Chuỗi Chuẩn',
      exportCsv: 'Xuất CSV (UTF-8 BOM)',
      exportJson: 'Xuất JSON',
      filterAllOrgs: 'Mọi tổ chức',
      filterCurrentOrg: 'Tổ chức hiện tại',
      filterAllOutcomes: 'Mọi kết quả',
      filterAllowed: 'Cho phép',
      filterDenied: 'Bị chặn (RBAC)',
      searchPlaceholder: 'Tìm người thực hiện, hành động, mục tiêu hoặc mã băm...',
      capability: 'Quyền hạn',
      domain: 'Nhóm',
      seq: 'STT',
      timestamp: 'Thời gian (UTC)',
      actorRole: 'Người dùng & Vai trò',
      actionTarget: 'Hành động & Mục tiêu',
      outcome: 'Kết quả',
      hashChain: 'Liên kết băm SHA-256',
    },
    arch: {
      title: 'Kiến Trúc Backend Chuẩn Sản Xuất (.NET 8/10, PostgreSQL RLS & Redis)',
      subtitle: 'Bản thiết kế hệ thống đa tổ chức chịu tải 5,000+ RPS, độ trễ p99 < 45ms và cách ly dữ liệu tuyệt đối.',
      rlsTab: 'PostgreSQL Row-Level Security',
      redisTab: 'Khóa Phân Tán Redis Idempotency',
      dotnetTab: '.NET 8/10 Minimal API + Dapper',
      rlsSimulatorTitle: 'Trình Mô Phỏng Cách Ly Truy Vấn Theo Tenant (RLS)',
      rlsSimulatorDesc: 'PostgreSQL ép điều kiện tenant_id ngay ở tầng lưu trữ thông qua SET LOCAL app.current_tenant trong mỗi giao dịch.',
      executeQuery: 'Chạy Truy Vấn RLS',
      lockSimulatorTitle: 'Mô Phỏng Khóa Chống Trùng Lặp (Redis SET NX PX + Lua)',
      acquireLock: 'Gửi Yêu Cầu (Chiếm Khóa)',
      duplicateRequest: 'Gửi Trùng Lặp (Cùng Idempotency-Key)',
      releaseLock: 'Hoàn Tất & Nhả Khóa Lua',
      benchmarkTitle: 'Chỉ Số Chịu Tải & SLA Thực Chiến',
    },
    palette: {
      placeholder: 'Nhập lệnh, phân hệ, tổ chức hoặc vai trò...',
      empty: 'Không tìm thấy lệnh phù hợp.',
      sections: {
        modules: 'Phân hệ hệ thống',
        organizations: 'Chuyển tổ chức (Tenant)',
        roles: 'Chuyển vai trò RBAC',
        actions: 'Thao tác nhanh',
      },
      actions: {
        toggleTheme: 'Đổi giao diện Sáng / Tối',
        toggleLang: 'Đổi ngôn ngữ (EN / VI)',
        printInvoice: 'Mở Hóa Đơn & In A4',
        exportAudit: 'Xuất Nhật Ký Kiểm Toán (CSV)',
      },
    },
    forecast: {
      title: 'Dự Báo Hoàn Thành Sprint — Monte Carlo 500 Lượt Chạy',
      subtitle: 'Mô phỏng vận tốc ngẫu nhiên có hạt giống Mulberry32 tính toán chính xác mốc P50/P85/P95 từ backlog thực tế.',
      scopeCreepLabel: 'Mở Rộng Phạm Vi (Scope Creep)',
      teamCapacityLabel: 'Biến Động Năng Lực Đội Ngũ',
      remainingBacklog: 'Backlog Gốc Còn Lại',
      effectiveBacklog: 'Backlog Sau Mở Rộng',
      p50Title: 'P50 (Trung Vị)',
      p85Title: 'P85 (Mục Tiêu Cam Kết)',
      p95Title: 'P95 (An Toàn SLA)',
      histogramTitle: 'Biểu Đồ Phân Phối Xác Suất & Đường Cong Tích Lũy S-Curve',
      histogramSubtitle: '500 kịch bản vận tốc lịch sử phân nhóm theo chu kỳ sprint kèm đường xác suất tích lũy.',
      probabilityAxis: 'Xác Suất (%)',
      cumulativeAxis: 'Độ Tin Cậy Tích Lũy (%)',
      historicalTitle: 'Phân Phối Vận Tốc Sprint Lịch Sử',
      resetSliders: 'Đặt Lại Gốc',
      seedLabel: 'Hạt Giống Mulberry32',
      apiBridgeTitle: 'Hợp Đồng Đồng Nhất Backend .NET 10',
      sprintsUnit: 'sprint',
      daysUnit: 'ngày',
      boardSyncNote: 'Bao gồm story points đang chạy trên bảng Sprint + backlog lộ trình Q4',
    },
    dlq: {
      title: 'Trình Kiểm Tra Webhook & Hàng Đợi Lỗi DLQ Replay',
      subtitle: 'Giám sát webhook Stripe, Slack và GitHub kèm xác minh chữ ký HMAC-SHA256 thời gian thực, vết thử lại backoff và Replay phân quyền RBAC.',
      replayAllBtn: 'Replay Toàn Bộ DLQ',
      replaySingleBtn: 'Replay Sự Kiện Lỗi',
      allProviders: 'Mọi Nhà Cung Cấp',
      allStatuses: 'Mọi Trạng Thái',
      statusDlq: 'Lỗi DLQ',
      statusDelivered: '200 Thành Công',
      statusReplayed: 'Đã Replay OK',
      searchPlaceholder: 'Tìm mã sự kiện, loại event, endpoint hoặc JSON...',
      hmacTitle: 'Xác Minh Chữ Ký HMAC-SHA256 Trực Tiếp',
      hmacVerified: 'HMAC-SHA256 Hợp Lệ · Khớp Thời Gian Hằng',
      hmacFailed: 'Xác Minh HMAC-SHA256 Thất Bại',
      simulateTamper: 'Giả lập sửa 1 byte',
      payloadHeading: 'Nội Dung JSON Đầy Đủ',
      backoffTraceHeading: 'Nhật Ký Thử Lại Exponential Backoff',
      rbacGateHint: 'Replay DLQ chỉ mở cho Owner / Admin (HTTP 403 với Engineer & Billing Viewer)',
      emptyQueue: 'Không có sự kiện webhook nào khớp bộ lọc hiện tại.',
      kpiTotal: 'Tổng Lượt Giao',
      kpiDlq: 'Đang Chờ DLQ',
      kpiReplayed: 'Đã Khôi Phục Replay',
      kpiAvgLatency: 'Độ Trễ Trung Bình',
    },
    flags: {
      title: 'Phòng Lab Canary Feature Flags & Thử Nghiệm A/B',
      subtitle: 'Phân phối FNV-1a 32-bit tất định theo vòng Tenant, Kill-Switch tức thì phân quyền RBAC, kiểm định Z-Test 2 tỷ lệ và phát hiện sai lệch SRM.',
      canarySectionTitle: 'Bảng Điều Khiển Canary Feature Flag & Kill-Switch Tức Thì',
      canarySectionSubtitle: 'Vòng triển khai Tenant, thanh trượt 0%–100% và nút ngắt lưu lượng khẩn cấp ghi chuỗi băm SHA-256.',
      bucketTesterTitle: 'Trình Kiểm Tra Băm FNV-1a Tất Định',
      bucketTesterSubtitle: 'Nhập bất kỳ tenantId nào để kiểm tra nhóm CONTROL / TREATMENT khớp .NET 10.',
      tenantIdLabel: 'Mã Tenant cần kiểm tra',
      tenantRingLabel: 'Vòng Tenant giả lập',
      killSwitchBtn: 'Kill Switch',
      restoreFlagBtn: 'Khôi phục',
      abSectionTitle: 'Kiểm Định Thống Kê A/B (Z-Test Hai Tỷ Lệ & SRM)',
      abSectionSubtitle: 'Tính phân phối chuẩn Abramowitz & Stegun không thư viện ngoài kèm khoảng tin cậy và cảnh báo SRM.',
      presetsLabel: 'Kịch Bản Thử Nghiệm Chuẩn Hóa',
      controlGroupLabel: 'Nhóm Đối Chứng (Control A)',
      treatmentGroupLabel: 'Nhóm Thử Nghiệm (Treatment B)',
      visitorsLabel: 'Lượt truy cập (n)',
      conversionsLabel: 'Chuyển đổi (x)',
      confidenceLabel: 'Mức Độ Tin Cậy Mục Tiêu',
      srmCheckTitle: 'Kiểm Tra Sai Lệch Tỷ Lệ Mẫu (Pearson Chi-Square SRM)',
      bellCurveTitle: 'Đường Cong Chuẩn Phân Phối Lift % & Khoảng Tin Cậy',
      bellCurveSubtitle: 'Phân phối lấy mẫu mức tăng trưởng tương đối so với mốc vô hiệu 0% (H0) và vùng bác bỏ hai phía.',
      variantComparisonTitle: 'So Sánh Tỷ Lệ Chuyển Đổi & Cân Bằng Lưu Lượng',
      apiBridgeTitle: 'Hợp Đồng Đồng Nhất Backend .NET 10',
    },
  },
};
