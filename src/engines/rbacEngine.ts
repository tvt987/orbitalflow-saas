/**
 * Multi-Tenant RBAC Policy Engine
 * Enforces deterministic role-based capability matrices and tenant isolation boundaries.
 */

export type RbacRole = 'Owner' | 'Admin' | 'Member' | 'Viewer';

export type Capability =
  | 'issue:read'
  | 'issue:write'
  | 'issue:delete'
  | 'sprint:manage'
  | 'billing:read'
  | 'billing:manage'
  | 'invoice:export'
  | 'apikey:read'
  | 'apikey:create'
  | 'apikey:rotate'
  | 'apikey:revoke'
  | 'webhook:read'
  | 'webhook:manage'
  | 'webhook:replay'
  | 'webhook:dlq_replay'
  | 'flag:manage'
  | 'audit:read'
  | 'audit:export'
  | 'org:settings'
  | 'member:manage';

export interface CapabilityDescriptor {
  capability: Capability;
  domain: 'delivery' | 'billing' | 'security' | 'governance';
  labelEn: string;
  labelVi: string;
  mutating: boolean;
}

export interface PolicyEvaluation {
  allowed: boolean;
  role: RbacRole;
  capability: Capability;
  reasonCode: 'ALLOWED' | 'INSUFFICIENT_ROLE' | 'TENANT_MISMATCH';
  message: string;
  requiredRoles: RbacRole[];
}

export const ROLE_HIERARCHY: readonly RbacRole[] = ['Viewer', 'Member', 'Admin', 'Owner'] as const;

export const CAPABILITY_CATALOG: readonly CapabilityDescriptor[] = [
  { capability: 'issue:read', domain: 'delivery', labelEn: 'Read sprint issues & Gantt', labelVi: 'Xem backlog & sơ đồ Gantt', mutating: false },
  { capability: 'issue:write', domain: 'delivery', labelEn: 'Create & transition issues', labelVi: 'Tạo & chuyển trạng thái tác vụ', mutating: true },
  { capability: 'issue:delete', domain: 'delivery', labelEn: 'Delete issues & break links', labelVi: 'Xóa tác vụ & gỡ phụ thuộc', mutating: true },
  { capability: 'sprint:manage', domain: 'delivery', labelEn: 'Configure WIP limits & sprints', labelVi: 'Cấu hình giới hạn WIP & sprint', mutating: true },
  { capability: 'billing:read', domain: 'billing', labelEn: 'View usage & invoices', labelVi: 'Xem mức dùng & hóa đơn', mutating: false },
  { capability: 'billing:manage', domain: 'billing', labelEn: 'Modify seats, plan & coupons', labelVi: 'Đổi gói, ghế & mã giảm giá', mutating: true },
  { capability: 'invoice:export', domain: 'billing', labelEn: 'Print A4 invoice & export CSV', labelVi: 'In hóa đơn A4 & xuất CSV', mutating: false },
  { capability: 'apikey:read', domain: 'security', labelEn: 'Inspect API key metadata', labelVi: 'Xem danh sách API key', mutating: false },
  { capability: 'apikey:create', domain: 'security', labelEn: 'Generate scoped API keys', labelVi: 'Tạo API key phân quyền', mutating: true },
  { capability: 'apikey:rotate', domain: 'security', labelEn: 'Rotate active API credentials', labelVi: 'Xoay vòng API key đang chạy', mutating: true },
  { capability: 'apikey:revoke', domain: 'security', labelEn: 'Revoke API keys permanently', labelVi: 'Thu hồi API key vĩnh viễn', mutating: true },
  { capability: 'webhook:read', domain: 'security', labelEn: 'Inspect webhook deliveries', labelVi: 'Xem nhật ký giao webhook', mutating: false },
  { capability: 'webhook:manage', domain: 'security', labelEn: 'Edit webhook endpoints & secrets', labelVi: 'Cấu hình endpoint & khóa webhook', mutating: true },
  { capability: 'webhook:replay', domain: 'security', labelEn: 'Replay webhook test dispatches', labelVi: 'Gửi lại webhook thử nghiệm', mutating: true },
  { capability: 'webhook:dlq_replay', domain: 'security', labelEn: 'Replay Dead-Letter Queue (DLQ) events', labelVi: 'Gửi lại hàng đợi lỗi Webhook (DLQ)', mutating: true },
  { capability: 'flag:manage', domain: 'delivery', labelEn: 'Modify canary feature flags & kill-switch', labelVi: 'Điều chỉnh Canary Feature Flag & Kill-Switch', mutating: true },
  { capability: 'audit:read', domain: 'governance', labelEn: 'Read immutable audit ledger', labelVi: 'Xem sổ cái kiểm toán bất biến', mutating: false },
  { capability: 'audit:export', domain: 'governance', labelEn: 'Export audit ledger CSV/JSON', labelVi: 'Xuất sổ cái kiểm toán CSV/JSON', mutating: true },
  { capability: 'org:settings', domain: 'governance', labelEn: 'Modify tenant security settings', labelVi: 'Cấu hình bảo mật tổ chức', mutating: true },
  { capability: 'member:manage', domain: 'governance', labelEn: 'Assign workspace RBAC roles', labelVi: 'Phân quyền vai trò thành viên', mutating: true },
] as const;

export const ROLE_PERMISSION_MATRIX: Record<RbacRole, ReadonlySet<Capability>> = {
  Owner: new Set<Capability>([
    'issue:read',
    'issue:write',
    'issue:delete',
    'sprint:manage',
    'billing:read',
    'billing:manage',
    'invoice:export',
    'apikey:read',
    'apikey:create',
    'apikey:rotate',
    'apikey:revoke',
    'webhook:read',
    'webhook:manage',
    'webhook:replay',
    'webhook:dlq_replay',
    'flag:manage',
    'audit:read',
    'audit:export',
    'org:settings',
    'member:manage',
  ]),
  Admin: new Set<Capability>([
    'issue:read',
    'issue:write',
    'issue:delete',
    'sprint:manage',
    'billing:read',
    'billing:manage',
    'invoice:export',
    'apikey:read',
    'apikey:create',
    'apikey:rotate',
    'apikey:revoke',
    'webhook:read',
    'webhook:manage',
    'webhook:replay',
    'webhook:dlq_replay',
    'flag:manage',
    'audit:read',
    'audit:export',
    'member:manage',
  ]),
  Member: new Set<Capability>([
    'issue:read',
    'issue:write',
    'billing:read',
    'invoice:export',
    'apikey:read',
    'webhook:read',
    'webhook:replay',
    'audit:read',
  ]),
  Viewer: new Set<Capability>([
    'issue:read',
    'billing:read',
    'apikey:read',
    'webhook:read',
    'audit:read',
  ]),
};

export function getRoleRank(role: RbacRole): number {
  return ROLE_HIERARCHY.indexOf(role);
}

export function canPerform(role: RbacRole, capability: Capability): boolean {
  return ROLE_PERMISSION_MATRIX[role].has(capability);
}

export function getAllowedRolesForCapability(capability: Capability): RbacRole[] {
  return ROLE_HIERARCHY.filter((role) => ROLE_PERMISSION_MATRIX[role].has(capability));
}

export function getMinimumRoleForCapability(capability: Capability): RbacRole {
  const allowed = getAllowedRolesForCapability(capability);
  return allowed[0] ?? 'Owner';
}

export function evaluatePolicy(params: {
  role: RbacRole;
  capability: Capability;
  actorTenantId: string;
  resourceTenantId: string;
}): PolicyEvaluation {
  const { role, capability, actorTenantId, resourceTenantId } = params;
  const requiredRoles = getAllowedRolesForCapability(capability);

  if (actorTenantId !== resourceTenantId) {
    return {
      allowed: false,
      role,
      capability,
      reasonCode: 'TENANT_MISMATCH',
      message: `Cross-tenant access denied: actor tenant "${actorTenantId}" cannot access resource in "${resourceTenantId}".`,
      requiredRoles,
    };
  }

  if (!canPerform(role, capability)) {
    const minRole = getMinimumRoleForCapability(capability);
    return {
      allowed: false,
      role,
      capability,
      reasonCode: 'INSUFFICIENT_ROLE',
      message: `Role "${role}" lacks "${capability}". Requires ${minRole} or higher.`,
      requiredRoles,
    };
  }

  return {
    allowed: true,
    role,
    capability,
    reasonCode: 'ALLOWED',
    message: `Authorized "${capability}" for role "${role}".`,
    requiredRoles,
  };
}

export function diffRoleCapabilities(
  fromRole: RbacRole,
  toRole: RbacRole
): { gained: Capability[]; lost: Capability[] } {
  const fromSet = ROLE_PERMISSION_MATRIX[fromRole];
  const toSet = ROLE_PERMISSION_MATRIX[toRole];
  const gained: Capability[] = [];
  const lost: Capability[] = [];

  for (const item of CAPABILITY_CATALOG) {
    const had = fromSet.has(item.capability);
    const has = toSet.has(item.capability);
    if (!had && has) gained.push(item.capability);
    if (had && !has) lost.push(item.capability);
  }

  return { gained, lost };
}

export function countRoleCapabilities(role: RbacRole): { total: number; mutating: number; readOnly: number } {
  const set = ROLE_PERMISSION_MATRIX[role];
  let mutating = 0;
  let readOnly = 0;
  for (const item of CAPABILITY_CATALOG) {
    if (set.has(item.capability)) {
      if (item.mutating) mutating++;
      else readOnly++;
    }
  }
  return { total: mutating + readOnly, mutating, readOnly };
}

/**
 * Enterprise v3.0 Role Persona Display Labels & Alias Mapping
 * Maps internal RBAC tiers cleanly to CTO-ready enterprise personas:
 * Owner | Admin | Engineer (Member) | Billing Viewer (Viewer)
 */
export const ROLE_DISPLAY_LABELS: Record<RbacRole, string> = {
  Owner: 'Owner',
  Admin: 'Admin',
  Member: 'Engineer',
  Viewer: 'Billing Viewer',
};

export function getRoleDisplayLabel(role: RbacRole): string {
  return ROLE_DISPLAY_LABELS[role] ?? role;
}

export function resolveRoleAlias(raw: string): RbacRole | null {
  const norm = raw.trim().toLowerCase().replace(/[\s_-]+/g, '');
  if (norm === 'owner') return 'Owner';
  if (norm === 'admin') return 'Admin';
  if (norm === 'member' || norm === 'engineer') return 'Member';
  if (norm === 'viewer' || norm === 'billingviewer') return 'Viewer';
  return null;
}

export function formatHttp403GuardMessage(evaluation: PolicyEvaluation, target: string): string {
  const persona = getRoleDisplayLabel(evaluation.role);
  const minRole = evaluation.requiredRoles[0];
  const reqText = minRole ? `Requires ${getRoleDisplayLabel(minRole)} or higher.` : evaluation.message;
  return `HTTP 403 Forbidden · RBAC Policy Guard — ${persona} blocked on "${evaluation.capability}" (${target}). ${reqText}`;
}
