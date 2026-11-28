/**
 * Real-Time Multi-Tab Sync Engine (BroadcastChannel API)
 * Synchronizes Sprint tasks, Issue comments, Billing seats/usage, and SHA-256 Audit Ledger
 * instantaneously across open browser tabs with zero backend round-trip latency.
 */

import type { AuditLedgerEntry } from './auditLedgerEngine';
import type { BillingPlanId } from './billingMeterEngine';
import type { SprintTask } from './sprintGanttEngine';

export const ORBITAL_SYNC_CHANNEL = 'orbitalflow-enterprise-v2-sync';

export interface SyncBillingPayload {
  planId: BillingPlanId;
  currentSeats: number;
  targetSeats: number;
  daysRemaining: number;
  apiCallsCount: number;
  taxRatePercent: number;
  taxLabel: string;
  couponCode: string | null;
}

export type SyncMessagePayload =
  | {
      type: 'TASKS_SYNC';
      orgId: string;
      tasks: SprintTask[];
      summary: string;
    }
  | {
      type: 'BILLING_SYNC';
      orgId: string;
      billing: SyncBillingPayload;
      summary: string;
    }
  | {
      type: 'AUDIT_SYNC';
      entries: AuditLedgerEntry[];
    }
  | {
      type: 'WARROOM_CANARY_SYNC';
      orgId: string;
      rolloutPct: number;
      canaryErrorPct: number;
      canaryP99Ms: number;
      circuitState: 'CLOSED_HEALTHY' | 'DEGRADED_WARN' | 'OPEN_AUTO_ROLLED_BACK';
      spikeInjected: boolean;
      summary: string;
    }
  | {
      type: 'WARROOM_CURSOR_SYNC';
      peerLabel: string;
      xNorm: number;
      yNorm: number;
      actionBadge: string;
    }
  | {
      type: 'PRESENCE_PING';
    }
  | {
      type: 'PRESENCE_PONG';
    }
  | {
      type: 'PRESENCE_LEAVE';
    };

export interface SyncEnvelope {
  senderTabId: string;
  sentAtIso: string;
  payload: SyncMessagePayload;
}

export interface BroadcastChannelLike {
  postMessage: (message: unknown) => void;
  close: () => void;
  onmessage: ((event: MessageEvent) => void) | null;
}

export interface MultiTabSyncClient {
  tabId: string;
  supported: boolean;
  broadcast: (payload: SyncMessagePayload) => void;
  getPeerCount: () => number;
  close: () => void;
}

export function generateTabId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `tab_${Date.now().toString(36)}_${rand}`;
}

export function createMultiTabSyncClient(options: {
  channelName?: string;
  tabId?: string;
  channelFactory?: (name: string) => BroadcastChannelLike;
  onMessage: (envelope: SyncEnvelope) => void;
  onPeersChange?: (peerCount: number) => void;
}): MultiTabSyncClient {
  const tabId = options.tabId ?? generateTabId();
  const channelName = options.channelName ?? ORBITAL_SYNC_CHANNEL;
  const knownPeers = new Set<string>();

  let channel: BroadcastChannelLike | null = null;
  try {
    if (options.channelFactory) {
      channel = options.channelFactory(channelName);
    } else if (typeof globalThis !== 'undefined' && typeof globalThis.BroadcastChannel === 'function') {
      channel = new globalThis.BroadcastChannel(channelName);
    }
  } catch {
    channel = null;
  }

  const notifyPeers = () => {
    options.onPeersChange?.(knownPeers.size);
  };

  const broadcast = (payload: SyncMessagePayload) => {
    if (!channel) return;
    const envelope: SyncEnvelope = {
      senderTabId: tabId,
      sentAtIso: new Date().toISOString(),
      payload,
    };
    try {
      channel.postMessage(envelope);
    } catch {
      // Ignore closed-channel races during teardown
    }
  };

  if (channel) {
    channel.onmessage = (event: MessageEvent) => {
      const data = event.data as SyncEnvelope | undefined;
      if (!data || typeof data !== 'object' || !data.senderTabId || !data.payload) {
        return;
      }
      // Never echo messages back into the originating tab
      if (data.senderTabId === tabId) {
        return;
      }

      if (data.payload.type === 'PRESENCE_PING') {
        knownPeers.add(data.senderTabId);
        notifyPeers();
        broadcast({ type: 'PRESENCE_PONG' });
        return;
      }

      if (data.payload.type === 'PRESENCE_PONG') {
        knownPeers.add(data.senderTabId);
        notifyPeers();
        return;
      }

      if (data.payload.type === 'PRESENCE_LEAVE') {
        knownPeers.delete(data.senderTabId);
        notifyPeers();
        return;
      }

      // Any state sync message also confirms peer presence
      if (!knownPeers.has(data.senderTabId)) {
        knownPeers.add(data.senderTabId);
        notifyPeers();
      }
      options.onMessage(data);
    };

    // Announce presence immediately to discover already-open tabs
    broadcast({ type: 'PRESENCE_PING' });
  }

  return {
    tabId,
    supported: channel !== null,
    broadcast,
    getPeerCount: () => knownPeers.size,
    close: () => {
      if (!channel) return;
      broadcast({ type: 'PRESENCE_LEAVE' });
      channel.onmessage = null;
      channel.close();
      channel = null;
    },
  };
}
