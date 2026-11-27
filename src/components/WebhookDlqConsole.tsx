import React, { useMemo, useState } from 'react';
import type { OrganizationProfile } from '../data/seedData';
import type { PolicyEvaluation, RbacRole } from '../engines/rbacEngine';
import {
  type DlqQueueStatus,
  type WebhookDlqEvent,
  type WebhookProvider,
  filterDlqEvents,
  summarizeDlqMetrics,
  verifyDlqEventSignature,
} from '../engines/webhookDlqEngine';
import type { Translations } from '../i18n/translations';
import {
  AlertTriangleIcon,
  CheckCircleIcon,
  CopyIcon,
  DlqQueueIcon,
  RefreshIcon,
  ShieldAuditIcon,
} from './Icons';
import { GuardedButton } from './PermissionGuard';

interface WebhookDlqConsoleProps {
  t: Translations;
  org: OrganizationProfile;
  role: RbacRole;
  events: WebhookDlqEvent[];
  onReplaySingle: (event: WebhookDlqEvent) => void;
  onReplayAllDlq: () => void;
  onRbacDenied: (evaluation: PolicyEvaluation, target: string) => void;
}

const PROVIDER_META: Record<WebhookProvider, { label: string; bg: string; fg: string; border: string }> = {
  stripe: {
    label: 'STRIPE',
    bg: 'var(--brand-tint)',
    fg: 'var(--brand-primary)',
    border: 'var(--brand-border)',
  },
  slack: {
    label: 'SLACK',
    bg: 'var(--amber-bg)',
    fg: 'var(--amber-fg)',
    border: 'var(--amber-border)',
  },
  github: {
    label: 'GITHUB',
    bg: 'var(--bg-subtle)',
    fg: 'var(--ink-primary)',
    border: 'var(--border-strong)',
  },
};

function outcomeTone(outcome: WebhookDlqEvent['latestOutcome']): {
  bg: string;
  fg: string;
  border: string;
} {
  if (outcome === '200_ok') {
    return {
      bg: 'var(--emerald-bg)',
      fg: 'var(--emerald-fg)',
      border: 'var(--emerald-border)',
    };
  }
  if (outcome === '429_rate_limited') {
    return {
      bg: 'var(--amber-bg)',
      fg: 'var(--amber-fg)',
      border: 'var(--amber-border)',
    };
  }
  return {
    bg: 'var(--danger-bg)',
    fg: 'var(--danger-fg)',
    border: 'var(--danger-border)',
  };
}

export const WebhookDlqConsole: React.FC<WebhookDlqConsoleProps> = ({
  t,
  org,
  role,
  events,
  onReplaySingle,
  onReplayAllDlq,
  onRbacDenied,
}) => {
  const [providerFilter, setProviderFilter] = useState<'all' | WebhookProvider>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | DlqQueueStatus>('all');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string>('');
  const [simulateTamper, setSimulateTamper] = useState(false);
  const [copiedPayload, setCopiedPayload] = useState(false);

  const metrics = useMemo(() => summarizeDlqMetrics(events, org.id), [events, org.id]);

  const filteredEvents = useMemo(
    () =>
      filterDlqEvents(events, {
        orgId: org.id,
        provider: providerFilter,
        queueStatus: statusFilter,
        search,
      }),
    [events, org.id, providerFilter, statusFilter, search]
  );

  const selectedEvent = useMemo(() => {
    const match = filteredEvents.find((e) => e.id === selectedId);
    return match ?? filteredEvents[0] ?? null;
  }, [filteredEvents, selectedId]);

  const liveVerification = useMemo(() => {
    if (!selectedEvent) return null;
    const payload = simulateTamper
      ? `${selectedEvent.payloadJson} `
      : selectedEvent.payloadJson;
    return verifyDlqEventSignature(selectedEvent, payload);
  }, [selectedEvent, simulateTamper]);

  const handleCopyPayload = async () => {
    if (!selectedEvent) return;
    try {
      await navigator.clipboard.writeText(selectedEvent.payloadJson);
      setCopiedPayload(true);
      setTimeout(() => setCopiedPayload(false), 1600);
    } catch {
      setCopiedPayload(true);
    }
  };

  return (
    <div className="space-y-5" data-testid="webhook-dlq-console">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg sm:text-xl font-semibold tracking-tight">{t.dlq.title}</h1>
            <span
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold"
              style={{
                backgroundColor: metrics.dlqCount > 0 ? 'var(--danger-bg)' : 'var(--emerald-bg)',
                color: metrics.dlqCount > 0 ? 'var(--danger-fg)' : 'var(--emerald-fg)',
                border: `1px solid ${metrics.dlqCount > 0 ? 'var(--danger-border)' : 'var(--emerald-border)'}`,
              }}
            >
              <DlqQueueIcon className="w-3 h-3" />
              {metrics.dlqCount} DLQ
            </span>
          </div>
          <p className="text-xs sm:text-sm mt-0.5" style={{ color: 'var(--ink-secondary)' }}>
            {t.dlq.subtitle}
          </p>
        </div>

        <GuardedButton
          role={role}
          capability="webhook:dlq_replay"
          orgId={org.id}
          targetName={`dlq:replay_all:${org.slug}`}
          testId="btn-replay-all-dlq"
          disabled={metrics.dlqCount === 0}
          onAllowed={onReplayAllDlq}
          onDenied={onRbacDenied}
          className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#4F46E5] text-white hover:bg-[#4338CA] shrink-0 self-start sm:self-auto"
        >
          <RefreshIcon className="w-3.5 h-3.5" />
          {t.dlq.replayAllBtn} ({metrics.dlqCount})
        </GuardedButton>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="surface-card rounded-xl p-3.5">
          <div className="text-[11px] font-medium" style={{ color: 'var(--ink-muted)' }}>
            {t.dlq.kpiTotal}
          </div>
          <div className="mt-1 text-xl font-semibold font-mono tabular-nums">{metrics.total}</div>
          <div className="text-[10.5px] font-mono mt-0.5" style={{ color: 'var(--ink-muted)' }}>
            Stripe {metrics.byProvider.stripe} · Slack {metrics.byProvider.slack} · GitHub{' '}
            {metrics.byProvider.github}
          </div>
        </div>

        <div className="surface-card rounded-xl p-3.5">
          <div className="text-[11px] font-medium" style={{ color: 'var(--ink-muted)' }}>
            {t.dlq.kpiDlq}
          </div>
          <div
            data-testid="dlq-pending-count"
            className="mt-1 text-xl font-semibold font-mono tabular-nums"
            style={{ color: metrics.dlqCount > 0 ? 'var(--danger-fg)' : 'var(--emerald-fg)' }}
          >
            {metrics.dlqCount}
          </div>
          <div className="text-[10.5px] font-mono mt-0.5" style={{ color: 'var(--ink-muted)' }}>
            {metrics.failedRatePercent}% failure rate
          </div>
        </div>

        <div className="surface-card rounded-xl p-3.5">
          <div className="text-[11px] font-medium" style={{ color: 'var(--ink-muted)' }}>
            {t.dlq.kpiReplayed}
          </div>
          <div
            data-testid="dlq-replayed-count"
            className="mt-1 text-xl font-semibold font-mono tabular-nums"
            style={{ color: 'var(--emerald-fg)' }}
          >
            {metrics.replayedCount}
          </div>
          <div className="text-[10.5px] font-mono mt-0.5" style={{ color: 'var(--ink-muted)' }}>
            {metrics.deliveredCount} initial 200 OK
          </div>
        </div>

        <div className="surface-card rounded-xl p-3.5">
          <div className="text-[11px] font-medium" style={{ color: 'var(--ink-muted)' }}>
            {t.dlq.kpiAvgLatency}
          </div>
          <div className="mt-1 text-xl font-semibold font-mono tabular-nums">
            {metrics.avgLatencyMs} ms
          </div>
          <div className="text-[10.5px] font-mono mt-0.5" style={{ color: 'var(--brand-primary)' }}>
            POST /api/v1/webhooks/dlq/&#123;id&#125;/replay
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="surface-card rounded-xl p-3 grid grid-cols-1 sm:grid-cols-12 gap-2.5 text-xs items-center">
        <input
          type="text"
          data-testid="dlq-search-input"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t.dlq.searchPlaceholder}
          className="sm:col-span-5 rounded-lg px-3 py-2 outline-none"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--ink-primary)',
          }}
        />
        <select
          data-testid="dlq-provider-filter"
          value={providerFilter}
          onChange={(e) => setProviderFilter(e.target.value as 'all' | WebhookProvider)}
          className="sm:col-span-3 rounded-lg px-3 py-2 outline-none cursor-pointer"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--ink-primary)',
          }}
        >
          <option value="all">{t.dlq.allProviders}</option>
          <option value="stripe">Stripe</option>
          <option value="slack">Slack</option>
          <option value="github">GitHub</option>
        </select>
        <select
          data-testid="dlq-status-filter"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | DlqQueueStatus)}
          className="sm:col-span-4 rounded-lg px-3 py-2 outline-none cursor-pointer"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            border: '1px solid var(--border-hairline)',
            color: 'var(--ink-primary)',
          }}
        >
          <option value="all">{t.dlq.allStatuses}</option>
          <option value="dlq">{t.dlq.statusDlq}</option>
          <option value="delivered">{t.dlq.statusDelivered}</option>
          <option value="replayed">{t.dlq.statusReplayed}</option>
        </select>
      </div>

      {/* Master-Detail Split: Delivery Feed (Left) + Event Inspector & Backoff Trace (Right) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left Feed */}
        <div className="xl:col-span-5 surface-card rounded-xl overflow-hidden">
          <div
            className="px-4 py-2.5 flex items-center justify-between text-xs font-semibold"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderBottom: '1px solid var(--border-hairline)',
            }}
          >
            <span>Outgoing Webhook Stream ({filteredEvents.length})</span>
            <span className="font-mono text-[10.5px]" style={{ color: 'var(--ink-muted)' }}>
              {org.slug}
            </span>
          </div>

          {filteredEvents.length === 0 ? (
            <div className="p-6 text-center text-xs" style={{ color: 'var(--ink-muted)' }}>
              {t.dlq.emptyQueue}
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-hairline)]">
              {filteredEvents.map((ev) => {
                const active = selectedEvent?.id === ev.id;
                const providerStyle = PROVIDER_META[ev.provider];
                const tone = outcomeTone(ev.latestOutcome);
                return (
                  <button
                    key={ev.id}
                    type="button"
                    data-testid={`dlq-event-row-${ev.id}`}
                    onClick={() => {
                      setSelectedId(ev.id);
                      setSimulateTamper(false);
                    }}
                    className="w-full text-left px-4 py-3 flex items-start justify-between gap-2.5 transition-colors cursor-pointer"
                    style={{
                      backgroundColor: active ? 'var(--brand-tint)' : 'transparent',
                    }}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className="px-1.5 py-0.5 rounded font-mono text-[10px] font-bold"
                          style={{
                            backgroundColor: providerStyle.bg,
                            color: providerStyle.fg,
                            border: `1px solid ${providerStyle.border}`,
                          }}
                        >
                          {providerStyle.label}
                        </span>
                        <span className="font-mono text-xs font-semibold truncate">
                          {ev.eventType}
                        </span>
                      </div>
                      <div className="font-mono text-[10.5px] truncate" style={{ color: 'var(--ink-muted)' }}>
                        {ev.id} · {ev.attempts.length} attempt(s)
                        {ev.queueStatus === 'replayed' ? ' · REPLAYED' : ''}
                      </div>
                    </div>

                    <span
                      data-testid={`dlq-row-status-${ev.id}`}
                      className="px-2 py-0.5 rounded font-mono text-[10.5px] font-bold shrink-0 whitespace-nowrap"
                      style={{
                        backgroundColor: tone.bg,
                        color: tone.fg,
                        border: `1px solid ${tone.border}`,
                      }}
                    >
                      {ev.statusLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Event Inspector */}
        {selectedEvent && (
          <div className="xl:col-span-7 surface-card rounded-xl p-4 sm:p-5 space-y-4">
            {/* Inspector Header + 1-Click Replay */}
            <div
              className="flex flex-wrap items-start justify-between gap-3 pb-3.5"
              style={{ borderBottom: '1px solid var(--border-hairline)' }}
            >
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="px-2 py-0.5 rounded font-mono text-[10.5px] font-bold"
                    style={{
                      backgroundColor: PROVIDER_META[selectedEvent.provider].bg,
                      color: PROVIDER_META[selectedEvent.provider].fg,
                      border: `1px solid ${PROVIDER_META[selectedEvent.provider].border}`,
                    }}
                  >
                    {PROVIDER_META[selectedEvent.provider].label}
                  </span>
                  <span className="font-mono text-sm font-bold">{selectedEvent.eventType}</span>
                  <span
                    data-testid="dlq-selected-status"
                    className="px-2 py-0.5 rounded font-mono text-[11px] font-bold"
                    style={{
                      backgroundColor: outcomeTone(selectedEvent.latestOutcome).bg,
                      color: outcomeTone(selectedEvent.latestOutcome).fg,
                      border: `1px solid ${outcomeTone(selectedEvent.latestOutcome).border}`,
                    }}
                  >
                    {selectedEvent.statusLabel} · {selectedEvent.queueStatus.toUpperCase()}
                  </span>
                </div>
                <div className="text-[11px] font-mono break-all" style={{ color: 'var(--ink-muted)' }}>
                  {selectedEvent.id} → POST {selectedEvent.endpointUrl}
                </div>
                {selectedEvent.failureReason && (
                  <p className="text-xs pt-0.5" style={{ color: 'var(--danger-fg)' }}>
                    {selectedEvent.failureReason}
                  </p>
                )}
              </div>

              <GuardedButton
                role={role}
                capability="webhook:dlq_replay"
                orgId={org.id}
                targetName={`dlq:replay:${selectedEvent.id}`}
                testId="btn-replay-single-dlq"
                onAllowed={() => onReplaySingle(selectedEvent)}
                onDenied={onRbacDenied}
                className="px-3 py-2 rounded-lg text-xs font-semibold bg-[#059669] text-white hover:bg-[#047857] shrink-0"
              >
                <RefreshIcon className="w-3.5 h-3.5" />
                {t.dlq.replaySingleBtn}
              </GuardedButton>
            </div>

            <div className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
              {t.dlq.rbacGateHint}
            </div>

            {/* Live HMAC-SHA256 Signature Verification Badge */}
            <div
              className="rounded-xl p-3.5 space-y-2.5"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                border: '1px solid var(--border-hairline)',
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <ShieldAuditIcon className="w-4 h-4" />
                  <span>{t.dlq.hmacTitle}</span>
                </div>

                <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                  <input
                    type="checkbox"
                    data-testid="dlq-tamper-toggle"
                    checked={simulateTamper}
                    onChange={(e) => setSimulateTamper(e.target.checked)}
                  />
                  <span style={{ color: 'var(--ink-secondary)' }}>{t.dlq.simulateTamper}</span>
                </label>
              </div>

              {liveVerification && (
                <div
                  data-testid="dlq-hmac-badge"
                  data-hmac-valid={liveVerification.valid ? 'true' : 'false'}
                  className="flex items-center justify-between flex-wrap gap-2 px-3 py-2 rounded-lg text-xs font-semibold"
                  style={{
                    backgroundColor: liveVerification.valid ? 'var(--emerald-bg)' : 'var(--danger-bg)',
                    color: liveVerification.valid ? 'var(--emerald-fg)' : 'var(--danger-fg)',
                    border: `1px solid ${liveVerification.valid ? 'var(--emerald-border)' : 'var(--danger-border)'}`,
                  }}
                >
                  <span className="inline-flex items-center gap-1.5">
                    {liveVerification.valid ? (
                      <CheckCircleIcon className="w-4 h-4 shrink-0" />
                    ) : (
                      <AlertTriangleIcon className="w-4 h-4 shrink-0" />
                    )}
                    {liveVerification.valid
                      ? `${t.dlq.hmacVerified} (t=${liveVerification.timestamp})`
                      : `${t.dlq.hmacFailed}: ${liveVerification.reason}`}
                  </span>
                  <span className="font-mono text-[10.5px]">RFC 2104 · SHA-256</span>
                </div>
              )}

              <div
                data-testid="dlq-signature-header"
                className="p-2.5 rounded-lg font-mono text-[11px] break-all"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  border: '1px solid var(--border-hairline)',
                }}
              >
                <span style={{ color: 'var(--brand-primary)' }}>X-Orbital-Signature: </span>
                {selectedEvent.signatureHeader}
              </div>
            </div>

            {/* Full JSON Payload */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                  {t.dlq.payloadHeading}
                </h3>
                <button
                  type="button"
                  onClick={() => void handleCopyPayload()}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium cursor-pointer"
                  style={{
                    backgroundColor: 'var(--bg-subtle)',
                    border: '1px solid var(--border-hairline)',
                    color: 'var(--ink-secondary)',
                  }}
                >
                  <CopyIcon className="w-3 h-3" />
                  {copiedPayload ? 'Copied' : 'Copy JSON'}
                </button>
              </div>
              <pre
                data-testid="dlq-payload-json"
                className="p-3 rounded-lg font-mono text-[11px] overflow-x-auto leading-relaxed"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  border: '1px solid var(--border-hairline)',
                }}
              >
                {selectedEvent.payloadJson}
              </pre>
            </div>

            {/* Exponential Backoff Attempt Trace */}
            <div className="space-y-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                {t.dlq.backoffTraceHeading} ({selectedEvent.attempts.length})
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-[11.5px] min-w-[540px]">
                  <thead>
                    <tr
                      className="text-[10px] uppercase tracking-wider font-semibold"
                      style={{
                        backgroundColor: 'var(--bg-subtle)',
                        borderBottom: '1px solid var(--border-hairline)',
                        color: 'var(--ink-muted)',
                      }}
                    >
                      <th className="py-2 px-2.5">#</th>
                      <th className="py-2 px-2.5">Status</th>
                      <th className="py-2 px-2.5">Backoff</th>
                      <th className="py-2 px-2.5">Latency</th>
                      <th className="py-2 px-2.5">Response / Signature</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)]">
                    {selectedEvent.attempts.map((att) => {
                      const tone = outcomeTone(att.outcome);
                      return (
                        <tr key={att.attempt}>
                          <td className="py-2 px-2.5 font-mono font-bold tabular-nums">
                            #{att.attempt}
                          </td>
                          <td className="py-2 px-2.5 whitespace-nowrap">
                            <span
                              className="px-1.5 py-0.5 rounded font-mono text-[10.5px] font-semibold"
                              style={{
                                backgroundColor: tone.bg,
                                color: tone.fg,
                              }}
                            >
                              {att.statusLabel}
                            </span>
                          </td>
                          <td className="py-2 px-2.5 font-mono tabular-nums whitespace-nowrap" style={{ color: 'var(--ink-secondary)' }}>
                            {att.backoffDelayMs === 0 ? 'Initial / Live' : `+${(att.backoffDelayMs / 1000).toFixed(0)}s exp`}
                          </td>
                          <td className="py-2 px-2.5 font-mono tabular-nums whitespace-nowrap">
                            {att.latencyMs}ms
                          </td>
                          <td className="py-2 px-2.5 font-mono text-[10.5px]">
                            <div className="truncate max-w-[260px]" title={att.responseSnippet}>
                              {att.responseSnippet}
                            </div>
                            <div className="text-[10px]" style={{ color: 'var(--ink-muted)' }}>
                              {att.timestampIso.replace('T', ' ').slice(0, 19)}Z · {att.signatureHeader.slice(0, 24)}…
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default WebhookDlqConsole;
