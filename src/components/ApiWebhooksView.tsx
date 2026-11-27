import React, { useMemo, useState } from 'react';
import type { OrganizationProfile } from '../data/seedData';
import type { PolicyEvaluation, RbacRole } from '../engines/rbacEngine';
import {
  type ApiKeyEnvironment,
  type ApiKeyScope,
  type ScopedApiKeyRecord,
  type WebhookDeliveryRecord,
  type WebhookScenario,
  type WebhookVerificationResult,
  generateScopedApiKey,
  replayWebhookDelivery,
  revokeApiKey,
  rotateApiKey,
  simulateWebhookDelivery,
  verifyWebhookSignature,
} from '../engines/webhookCryptoEngine';
import type { Translations } from '../i18n/translations';
import {
  AlertTriangleIcon,
  CheckCircleIcon,
  CloseIcon,
  CopyIcon,
  PlusIcon,
  RefreshIcon,
} from './Icons';
import { GuardedButton } from './PermissionGuard';

interface ApiWebhooksViewProps {
  t: Translations;
  org: OrganizationProfile;
  role: RbacRole;
  apiKeys: ScopedApiKeyRecord[];
  webhooks: WebhookDeliveryRecord[];
  onApiKeysChange: (
    nextKeys: ScopedApiKeyRecord[],
    auditAction: string,
    target: string,
    detail: string
  ) => void;
  onWebhooksChange: (
    nextWebhooks: WebhookDeliveryRecord[],
    auditAction: string,
    target: string,
    detail: string
  ) => void;
  onRbacDenied: (evaluation: PolicyEvaluation, target: string) => void;
}

const ALL_SCOPES: ApiKeyScope[] = [
  'issues:read',
  'issues:write',
  'billing:read',
  'webhooks:write',
  'audit:read',
];

const EVENT_TYPES = [
  'invoice.finalized',
  'usage.tier_crossed',
  'sprint.sla_warning',
  'apikey.rotated',
];

export const ApiWebhooksView: React.FC<ApiWebhooksViewProps> = ({
  t,
  org,
  role,
  apiKeys,
  webhooks,
  onApiKeysChange,
  onWebhooksChange,
  onRbacDenied,
}) => {
  // API Key creation form state
  const [keyName, setKeyName] = useState('');
  const [keyEnv, setKeyEnv] = useState<ApiKeyEnvironment>('live');
  const [selectedScopes, setSelectedScopes] = useState<ApiKeyScope[]>([
    'billing:read',
    'webhooks:write',
  ]);
  const [revealedSecret, setRevealedSecret] = useState<{
    name: string;
    secret: string;
  } | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);

  // Webhook debugger state
  const [eventType, setEventType] = useState(EVENT_TYPES[0]);
  const [simScenario, setSimScenario] = useState<WebhookScenario>('500_timeout');
  const [selectedDeliveryId, setSelectedDeliveryId] = useState<string>('');
  const [verifyResult, setVerifyResult] = useState<WebhookVerificationResult | null>(null);
  const [tamperCheckPayload, setTamperCheckPayload] = useState(false);

  const orgKeys = useMemo(
    () => apiKeys.filter((k) => k.orgId === org.id),
    [apiKeys, org.id]
  );

  const orgDeliveries = useMemo(
    () => webhooks.filter((w) => w.orgId === org.id),
    [webhooks, org.id]
  );

  const selectedDelivery = useMemo(() => {
    const found = orgDeliveries.find((d) => d.id === selectedDeliveryId);
    return found ?? orgDeliveries[0] ?? null;
  }, [orgDeliveries, selectedDeliveryId]);

  const toggleScope = (scope: ApiKeyScope) => {
    setSelectedScopes((prev) =>
      prev.includes(scope)
        ? prev.length > 1
          ? prev.filter((s) => s !== scope)
          : prev
        : [...prev, scope]
    );
  };

  const handleGenerateKey = () => {
    const generated = generateScopedApiKey({
      orgId: org.id,
      name: keyName.trim() || `${org.prefix} Integration Key`,
      environment: keyEnv,
      scopes: selectedScopes,
      createdBy: org.primaryActor,
    });
    setRevealedSecret({ name: generated.record.name, secret: generated.plaintextSecret });
    setCopiedSecret(false);
    setKeyName('');
    onApiKeysChange(
      [generated.record, ...apiKeys],
      'apikey.created',
      generated.record.name,
      `Generated ${keyEnv} scoped API key (${generated.record.prefix}) with scopes [${generated.record.scopes.join(', ')}].`
    );
  };

  const handleRotateKey = (record: ScopedApiKeyRecord) => {
    const { retiredRecord, replacement } = rotateApiKey(record, org.primaryActor);
    const next = apiKeys.map((k) => (k.id === record.id ? retiredRecord : k));
    setRevealedSecret({
      name: replacement.record.name,
      secret: replacement.plaintextSecret,
    });
    setCopiedSecret(false);
    onApiKeysChange(
      [replacement.record, ...next],
      'apikey.rotated',
      record.name,
      `Rotated ${record.prefix} -> ${replacement.record.prefix} preserving ${record.scopes.length} scopes.`
    );
  };

  const handleRevokeKey = (record: ScopedApiKeyRecord) => {
    const revoked = revokeApiKey(record);
    const next = apiKeys.map((k) => (k.id === record.id ? revoked : k));
    onApiKeysChange(
      next,
      'apikey.revoked',
      record.name,
      `Permanently revoked API key ${record.prefix}.`
    );
  };

  const handleCopySecret = async () => {
    if (!revealedSecret) return;
    try {
      await navigator.clipboard.writeText(revealedSecret.secret);
      setCopiedSecret(true);
    } catch {
      setCopiedSecret(true);
    }
  };

  const handleDispatchSimulated = async () => {
    const nowUnix = Math.floor(Date.now() / 1000);
    const id = `evt_${org.prefix.toLowerCase()}_${String(nowUnix).slice(-4)}`;
    const payloadJson = JSON.stringify(
      {
        id,
        tenant_id: org.id,
        event: eventType,
        emitted_at: new Date(nowUnix * 1000).toISOString(),
        region: org.region,
      },
      null,
      2
    );
    const created = await simulateWebhookDelivery({
      id,
      orgId: org.id,
      eventType,
      endpointUrl: org.webhookEndpoint,
      payloadJson,
      signingSecret: org.webhookSecret,
      scenario: simScenario,
      timestampUnix: nowUnix,
    });
    setSelectedDeliveryId(created.id);
    setVerifyResult(null);
    setTamperCheckPayload(false);
    onWebhooksChange(
      [created, ...webhooks],
      'webhook.dispatched',
      created.id,
      `Dispatched signed ${eventType} (${simScenario} -> HTTP ${created.httpStatus}).`
    );
  };

  const handleReplay = async (record: WebhookDeliveryRecord, scenario: WebhookScenario) => {
    const nowUnix = Math.floor(Date.now() / 1000);
    const updated = await replayWebhookDelivery(record, scenario, nowUnix);
    const next = webhooks.map((w) => (w.id === record.id ? updated : w));
    setVerifyResult(null);
    setTamperCheckPayload(false);
    onWebhooksChange(
      next,
      'webhook.replayed',
      record.id,
      `Replayed ${record.id} (attempt #${updated.attempts.length}) -> HTTP ${updated.httpStatus} (${updated.status}).`
    );
  };

  const handleVerifySignature = () => {
    if (!selectedDelivery) return;
    const latestAttempt = selectedDelivery.attempts[selectedDelivery.attempts.length - 1];
    const header = latestAttempt?.signatureHeader ?? selectedDelivery.signatureHeader;
    const parsedTsMatch = header.match(/t=(\d+)/);
    const tsUnix = parsedTsMatch ? parseInt(parsedTsMatch[1], 10) : Math.floor(Date.now() / 1000);

    const payloadToCheck = tamperCheckPayload
      ? `${selectedDelivery.payloadJson} `
      : selectedDelivery.payloadJson;

    const result = verifyWebhookSignature({
      secret: selectedDelivery.signingSecret,
      payloadString: payloadToCheck,
      signatureHeader: header,
      nowUnix: tsUnix + 5,
      toleranceSeconds: 300,
    });
    setVerifyResult(result);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-lg sm:text-xl font-semibold tracking-tight">{t.webhooks.title}</h1>
        <p className="text-xs sm:text-sm mt-0.5" style={{ color: 'var(--ink-secondary)' }}>
          {t.webhooks.subtitle}
        </p>
      </div>

      {/* SECTION 1: SCOPED API KEYS */}
      <section className="surface-card rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">{t.webhooks.apiKeysHeading}</h2>
          <span className="text-[11px] font-mono" style={{ color: 'var(--ink-muted)' }}>
            SHA-256 Fingerprinted · Prefix-Masked
          </span>
        </div>

        {/* One-Time Reveal Alert */}
        {revealedSecret && (
          <div
            data-testid="one-time-secret-banner"
            className="rounded-xl p-4 space-y-2.5"
            style={{
              backgroundColor: 'var(--emerald-bg)',
              border: '1px solid var(--emerald-border)',
            }}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-xs font-semibold" style={{ color: 'var(--emerald-fg)' }}>
                  {t.webhooks.oneTimeSecretTitle} — {revealedSecret.name}
                </div>
                <p className="text-[11.5px] mt-0.5" style={{ color: 'var(--ink-secondary)' }}>
                  {t.webhooks.oneTimeSecretHint}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRevealedSecret(null)}
                className="p-1 cursor-pointer"
                aria-label={t.webhooks.dismiss}
              >
                <CloseIcon className="w-4 h-4" />
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <code
                data-testid="revealed-secret-value"
                className="flex-1 min-w-[200px] px-3 py-2 rounded-lg text-xs font-mono break-all select-all"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  border: '1px solid var(--emerald-border)',
                  color: 'var(--ink-primary)',
                }}
              >
                {revealedSecret.secret}
              </code>
              <button
                type="button"
                onClick={handleCopySecret}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-white cursor-pointer"
                style={{ backgroundColor: 'var(--emerald-fg)' }}
              >
                <CopyIcon className="w-3.5 h-3.5" />
                {copiedSecret ? t.webhooks.copied : t.webhooks.copySecret}
              </button>
            </div>
          </div>
        )}

        {/* Create Key Toolbar */}
        <div
          className="rounded-xl p-3.5 grid grid-cols-1 lg:grid-cols-12 gap-3 items-end"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            border: '1px solid var(--border-hairline)',
          }}
        >
          <div className="lg:col-span-3">
            <label className="block text-[11px] font-medium mb-1" style={{ color: 'var(--ink-muted)' }}>
              Key Label
            </label>
            <input
              type="text"
              data-testid="input-apikey-name"
              value={keyName}
              onChange={(e) => setKeyName(e.target.value)}
              placeholder={t.webhooks.keyNamePlaceholder}
              className="w-full rounded-lg px-2.5 py-2 text-xs outline-none"
              style={{
                backgroundColor: 'var(--bg-surface)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--ink-primary)',
              }}
            />
          </div>

          <div className="lg:col-span-2">
            <label className="block text-[11px] font-medium mb-1" style={{ color: 'var(--ink-muted)' }}>
              {t.webhooks.environment}
            </label>
            <select
              value={keyEnv}
              onChange={(e) => setKeyEnv(e.target.value as ApiKeyEnvironment)}
              className="w-full rounded-lg px-2.5 py-2 text-xs font-mono outline-none cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-surface)',
                border: '1px solid var(--border-hairline)',
                color: 'var(--ink-primary)',
              }}
            >
              <option value="live">orb_live_</option>
              <option value="test">orb_test_</option>
            </select>
          </div>

          <div className="lg:col-span-5">
            <label className="block text-[11px] font-medium mb-1" style={{ color: 'var(--ink-muted)' }}>
              {t.webhooks.scopes}
            </label>
            <div className="flex flex-wrap gap-1.5">
              {ALL_SCOPES.map((sc) => {
                const active = selectedScopes.includes(sc);
                return (
                  <button
                    key={sc}
                    type="button"
                    onClick={() => toggleScope(sc)}
                    className="px-2 py-1 rounded text-[11px] font-mono cursor-pointer"
                    style={{
                      backgroundColor: active ? 'var(--brand-tint)' : 'var(--bg-surface)',
                      color: active ? 'var(--brand-primary)' : 'var(--ink-muted)',
                      border: `1px solid ${active ? 'var(--brand-border)' : 'var(--border-hairline)'}`,
                    }}
                  >
                    {sc}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-2">
            <GuardedButton
              role={role}
              capability="apikey:create"
              orgId={org.id}
              targetName="apikey:create"
              testId="btn-create-apikey"
              onAllowed={handleGenerateKey}
              onDenied={onRbacDenied}
              className="w-full px-3 py-2 rounded-lg text-xs font-semibold bg-[#4F46E5] text-white hover:bg-[#4338CA]"
            >
              <PlusIcon className="w-3.5 h-3.5" />
              {t.webhooks.createKey}
            </GuardedButton>
          </div>
        </div>

        {/* Keys Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs min-w-[680px]">
            <thead>
              <tr
                className="text-[10.5px] uppercase tracking-wider font-semibold"
                style={{
                  borderBottom: '1px solid var(--border-hairline)',
                  color: 'var(--ink-muted)',
                }}
              >
                <th className="py-2 pr-3">Name & Prefix</th>
                <th className="py-2 px-3">Scopes</th>
                <th className="py-2 px-3">SHA-256 Digest</th>
                <th className="py-2 px-3">Status</th>
                <th className="py-2 pl-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {orgKeys.map((keyRec) => (
                <tr key={keyRec.id}>
                  <td className="py-2.5 pr-3">
                    <div className="font-semibold">{keyRec.name}</div>
                    <div className="font-mono text-[11px] mt-0.5" style={{ color: 'var(--ink-muted)' }}>
                      {keyRec.prefix}
                    </div>
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="flex flex-wrap gap-1">
                      {keyRec.scopes.map((sc) => (
                        <span
                          key={sc}
                          className="px-1.5 py-0.5 rounded font-mono text-[10px]"
                          style={{
                            backgroundColor: 'var(--bg-subtle)',
                            color: 'var(--ink-secondary)',
                          }}
                        >
                          {sc}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                    {keyRec.keyHash.slice(0, 16)}…
                  </td>
                  <td className="py-2.5 px-3">
                    <span
                      className="px-2 py-0.5 rounded-full text-[10.5px] font-mono font-semibold uppercase"
                      style={{
                        backgroundColor:
                          keyRec.status === 'active'
                            ? 'var(--emerald-bg)'
                            : keyRec.status === 'rotated'
                              ? 'var(--amber-bg)'
                              : 'var(--danger-bg)',
                        color:
                          keyRec.status === 'active'
                            ? 'var(--emerald-fg)'
                            : keyRec.status === 'rotated'
                              ? 'var(--amber-fg)'
                              : 'var(--danger-fg)',
                      }}
                    >
                      {keyRec.status}
                    </span>
                  </td>
                  <td className="py-2.5 pl-3 text-right">
                    {keyRec.status === 'active' ? (
                      <div className="inline-flex items-center gap-1.5">
                        <GuardedButton
                          role={role}
                          capability="apikey:rotate"
                          orgId={org.id}
                          targetName={keyRec.name}
                          testId={`btn-rotate-${keyRec.id}`}
                          onAllowed={() => handleRotateKey(keyRec)}
                          onDenied={onRbacDenied}
                          className="px-2.5 py-1 rounded-md text-[11px] font-medium border border-[var(--brand-border)] bg-[var(--brand-tint)] text-[var(--brand-primary)]"
                        >
                          {t.webhooks.rotate}
                        </GuardedButton>
                        <GuardedButton
                          role={role}
                          capability="apikey:revoke"
                          orgId={org.id}
                          targetName={keyRec.name}
                          onAllowed={() => handleRevokeKey(keyRec)}
                          onDenied={onRbacDenied}
                          className="px-2.5 py-1 rounded-md text-[11px] font-medium border border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger-fg)]"
                        >
                          {t.webhooks.revoke}
                        </GuardedButton>
                      </div>
                    ) : (
                      <span className="text-[11px] font-mono" style={{ color: 'var(--ink-muted)' }}>
                        Inactive
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* SECTION 2: LIVE WEBHOOK DELIVERY DEBUGGER */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left: Dispatch Simulator & Delivery Feed */}
        <div className="xl:col-span-5 space-y-4">
          <div className="surface-card rounded-xl p-4 space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
              {t.webhooks.simulateHeading}
            </h2>
            <div className="text-[11px] font-mono truncate px-2.5 py-1.5 rounded-lg" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--ink-secondary)' }}>
              POST {org.webhookEndpoint}
            </div>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div>
                <label className="block text-[11px] font-medium mb-1" style={{ color: 'var(--ink-muted)' }}>
                  {t.webhooks.eventType}
                </label>
                <select
                  value={eventType}
                  onChange={(e) => setEventType(e.target.value)}
                  className="w-full rounded-lg px-2.5 py-2 text-xs font-mono outline-none cursor-pointer"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    border: '1px solid var(--border-hairline)',
                    color: 'var(--ink-primary)',
                  }}
                >
                  {EVENT_TYPES.map((ev) => (
                    <option key={ev} value={ev}>
                      {ev}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium mb-1" style={{ color: 'var(--ink-muted)' }}>
                  {t.webhooks.scenario}
                </label>
                <select
                  data-testid="select-webhook-scenario"
                  value={simScenario}
                  onChange={(e) => setSimScenario(e.target.value as WebhookScenario)}
                  className="w-full rounded-lg px-2.5 py-2 text-xs font-mono outline-none cursor-pointer"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    border: '1px solid var(--border-hairline)',
                    color: 'var(--ink-primary)',
                  }}
                >
                  <option value="200_ok">HTTP 200 OK</option>
                  <option value="500_timeout">HTTP 500 Timeout</option>
                  <option value="429_rate_limit">HTTP 429 Rate Limit</option>
                </select>
              </div>
            </div>
            <GuardedButton
              role={role}
              capability="webhook:replay"
              orgId={org.id}
              targetName={`dispatch:${eventType}`}
              testId="btn-dispatch-webhook"
              onAllowed={() => void handleDispatchSimulated()}
              onDenied={onRbacDenied}
              className="w-full py-2 rounded-lg text-xs font-semibold bg-[#4F46E5] text-white hover:bg-[#4338CA]"
            >
              {t.webhooks.dispatchEvent}
            </GuardedButton>
          </div>

          {/* Deliveries List */}
          <div className="surface-card rounded-xl overflow-hidden">
            <div
              className="px-4 py-2.5 text-xs font-semibold"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderBottom: '1px solid var(--border-hairline)',
              }}
            >
              {t.webhooks.debuggerHeading} ({orgDeliveries.length})
            </div>
            <div className="divide-y divide-[var(--border-hairline)]">
              {orgDeliveries.map((del) => {
                const active = selectedDelivery?.id === del.id;
                const isOk = del.httpStatus === 200;
                return (
                  <button
                    key={del.id}
                    type="button"
                    data-testid={`webhook-item-${del.id}`}
                    onClick={() => {
                      setSelectedDeliveryId(del.id);
                      setVerifyResult(null);
                      setTamperCheckPayload(false);
                    }}
                    className="w-full text-left px-4 py-3 flex items-center justify-between gap-2 transition-colors cursor-pointer"
                    style={{
                      backgroundColor: active ? 'var(--brand-tint)' : 'transparent',
                    }}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-xs font-semibold truncate">
                          {del.eventType}
                        </span>
                      </div>
                      <div className="font-mono text-[10.5px] mt-0.5" style={{ color: 'var(--ink-muted)' }}>
                        {del.id} · {del.attempts.length} attempt(s)
                      </div>
                    </div>
                    <span
                      className="px-2 py-0.5 rounded font-mono text-[11px] font-bold shrink-0"
                      style={{
                        backgroundColor: isOk
                          ? 'var(--emerald-bg)'
                          : del.httpStatus === 429
                            ? 'var(--amber-bg)'
                            : 'var(--danger-bg)',
                        color: isOk
                          ? 'var(--emerald-fg)'
                          : del.httpStatus === 429
                            ? 'var(--amber-fg)'
                            : 'var(--danger-fg)',
                      }}
                    >
                      {del.httpStatus}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Selected Delivery Cryptographic Inspector & Retry Schedule */}
        {selectedDelivery && (
          <div className="xl:col-span-7 surface-card rounded-xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3" style={{ borderBottom: '1px solid var(--border-hairline)' }}>
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-sm font-bold">{selectedDelivery.eventType}</span>
                  <span
                    data-testid="selected-webhook-status"
                    className="px-2 py-0.5 rounded font-mono text-[11px] font-bold"
                    style={{
                      backgroundColor:
                        selectedDelivery.httpStatus === 200
                          ? 'var(--emerald-bg)'
                          : 'var(--danger-bg)',
                      color:
                        selectedDelivery.httpStatus === 200
                          ? 'var(--emerald-fg)'
                          : 'var(--danger-fg)',
                    }}
                  >
                    HTTP {selectedDelivery.httpStatus} · {selectedDelivery.status.toUpperCase()}
                  </span>
                </div>
                <div className="text-[11px] font-mono mt-0.5" style={{ color: 'var(--ink-muted)' }}>
                  {selectedDelivery.id} → {selectedDelivery.endpointUrl}
                </div>
              </div>

              {/* 1-Click Replay Actions */}
              <div className="flex flex-wrap items-center gap-1.5">
                <GuardedButton
                  role={role}
                  capability="webhook:replay"
                  orgId={org.id}
                  targetName={`${selectedDelivery.id}:replay200`}
                  testId="btn-replay-200"
                  onAllowed={() => void handleReplay(selectedDelivery, '200_ok')}
                  onDenied={onRbacDenied}
                  className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-[#059669] text-white"
                >
                  <RefreshIcon className="w-3 h-3" />
                  {t.webhooks.replayAs200}
                </GuardedButton>
                <GuardedButton
                  role={role}
                  capability="webhook:replay"
                  orgId={org.id}
                  targetName={`${selectedDelivery.id}:replay429`}
                  onAllowed={() => void handleReplay(selectedDelivery, '429_rate_limit')}
                  onDenied={onRbacDenied}
                  className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium border border-[var(--amber-border)] bg-[var(--amber-bg)] text-[var(--amber-fg)]"
                >
                  {t.webhooks.replayAs429}
                </GuardedButton>
                <GuardedButton
                  role={role}
                  capability="webhook:replay"
                  orgId={org.id}
                  targetName={`${selectedDelivery.id}:replay500`}
                  onAllowed={() => void handleReplay(selectedDelivery, '500_timeout')}
                  onDenied={onRbacDenied}
                  className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium border border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger-fg)]"
                >
                  {t.webhooks.replayAs500}
                </GuardedButton>
              </div>
            </div>

            {/* HMAC-SHA256 Signature Inspector */}
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                  {t.webhooks.signatureInspector}
                </span>
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={tamperCheckPayload}
                      onChange={(e) => {
                        setTamperCheckPayload(e.target.checked);
                        setVerifyResult(null);
                      }}
                    />
                    <span style={{ color: 'var(--ink-muted)' }}>Simulate 1-byte tamper</span>
                  </label>
                  <button
                    type="button"
                    data-testid="btn-verify-hmac"
                    onClick={handleVerifySignature}
                    className="px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer"
                    style={{
                      backgroundColor: 'var(--brand-tint)',
                      color: 'var(--brand-primary)',
                      border: '1px solid var(--brand-border)',
                    }}
                  >
                    {t.webhooks.verifySignature}
                  </button>
                </div>
              </div>

              <div
                className="p-2.5 rounded-lg font-mono text-[11px] break-all"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  border: '1px solid var(--border-hairline)',
                }}
              >
                <span style={{ color: 'var(--brand-primary)' }}>X-Orbital-Signature: </span>
                {selectedDelivery.signatureHeader}
              </div>

              {verifyResult && (
                <div
                  data-testid="hmac-verify-result"
                  className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium"
                  style={{
                    backgroundColor: verifyResult.valid ? 'var(--emerald-bg)' : 'var(--danger-bg)',
                    color: verifyResult.valid ? 'var(--emerald-fg)' : 'var(--danger-fg)',
                    border: `1px solid ${verifyResult.valid ? 'var(--emerald-border)' : 'var(--danger-border)'}`,
                  }}
                >
                  {verifyResult.valid ? (
                    <CheckCircleIcon className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertTriangleIcon className="w-4 h-4 shrink-0" />
                  )}
                  <span>
                    {verifyResult.valid
                      ? `HMAC-SHA256 verified (constant-time match, t=${verifyResult.timestamp})`
                      : `Verification failed: ${verifyResult.reason}`}
                  </span>
                </div>
              )}

              <pre
                className="p-3 rounded-lg font-mono text-[11px] overflow-x-auto leading-relaxed"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  border: '1px solid var(--border-hairline)',
                }}
              >
                {selectedDelivery.payloadJson}
              </pre>
            </div>

            {/* Exponential Backoff + Jitter Schedule */}
            <div className="space-y-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                {t.webhooks.retryScheduleHeading}
              </h3>

              {selectedDelivery.retrySchedule.length === 0 ? (
                <div
                  className="px-3 py-2.5 rounded-lg text-xs flex items-center gap-2"
                  style={{
                    backgroundColor: 'var(--emerald-bg)',
                    color: 'var(--emerald-fg)',
                    border: '1px solid var(--emerald-border)',
                  }}
                >
                  <CheckCircleIcon className="w-4 h-4 shrink-0" />
                  {t.webhooks.noRetriesNeeded}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs font-mono tabular-nums min-w-[460px]">
                    <thead>
                      <tr
                        className="text-[10px] uppercase font-sans font-semibold"
                        style={{
                          backgroundColor: 'var(--bg-subtle)',
                          color: 'var(--ink-muted)',
                        }}
                      >
                        <th className="py-1.5 px-2.5">{t.webhooks.attempt}</th>
                        <th className="py-1.5 px-2.5">{t.webhooks.expCap}</th>
                        <th className="py-1.5 px-2.5">{t.webhooks.jitteredDelay}</th>
                        <th className="py-1.5 px-2.5">{t.webhooks.cumulative}</th>
                        <th className="py-1.5 px-2.5">{t.webhooks.scheduledUtc}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-hairline)] text-[11px]">
                      {selectedDelivery.retrySchedule.map((step) => (
                        <tr key={step.attempt}>
                          <td className="py-1.5 px-2.5 font-semibold">#{step.attempt}</td>
                          <td className="py-1.5 px-2.5">{step.baseExponentialMs} ms</td>
                          <td className="py-1.5 px-2.5 font-semibold" style={{ color: 'var(--brand-primary)' }}>
                            {step.jitteredDelayMs} ms
                          </td>
                          <td className="py-1.5 px-2.5">+{step.cumulativeDelaySec}s</td>
                          <td className="py-1.5 px-2.5" style={{ color: 'var(--ink-muted)' }}>
                            {step.scheduledAtIso.replace('T', ' ').slice(0, 19)}Z
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Attempt Execution Trace */}
            <div className="space-y-1.5">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                Attempt Trace ({selectedDelivery.attempts.length})
              </h3>
              <div className="space-y-1.5">
                {selectedDelivery.attempts.map((att) => (
                  <div
                    key={att.attemptNumber}
                    className="px-3 py-2 rounded-lg text-[11px] font-mono flex flex-wrap items-center justify-between gap-2"
                    style={{
                      backgroundColor: 'var(--bg-subtle)',
                      border: '1px solid var(--border-hairline)',
                    }}
                  >
                    <span className="font-semibold">
                      #{att.attemptNumber} · HTTP {att.httpStatus} · {att.latencyMs}ms
                    </span>
                    <span className="truncate max-w-[340px]" style={{ color: 'var(--ink-muted)' }}>
                      {att.responseBody}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
