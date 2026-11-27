import { describe, expect, it, vi } from 'vitest';
import {
  type BroadcastChannelLike,
  type SyncEnvelope,
  createMultiTabSyncClient,
} from '../multiTabSyncEngine';

function createMockChannelHub() {
  const listeners = new Set<BroadcastChannelLike>();

  const factory = (_name: string): BroadcastChannelLike => {
    const instance: BroadcastChannelLike = {
      onmessage: null,
      postMessage(message: unknown) {
        for (const peer of listeners) {
          if (peer !== instance && peer.onmessage) {
            peer.onmessage({ data: message } as MessageEvent);
          }
        }
      },
      close() {
        listeners.delete(instance);
      },
    };
    listeners.add(instance);
    return instance;
  };

  return { factory, activeCount: () => listeners.size };
}

describe('multiTabSyncEngine (BroadcastChannel)', () => {
  it('discovers peers via PRESENCE_PING/PONG and decrements on close', () => {
    const hub = createMockChannelHub();
    const peersA: number[] = [];
    const peersB: number[] = [];

    const tabA = createMultiTabSyncClient({
      tabId: 'tab_A',
      channelFactory: hub.factory,
      onMessage: vi.fn(),
      onPeersChange: (c) => peersA.push(c),
    });

    const tabB = createMultiTabSyncClient({
      tabId: 'tab_B',
      channelFactory: hub.factory,
      onMessage: vi.fn(),
      onPeersChange: (c) => peersB.push(c),
    });

    expect(tabA.supported).toBe(true);
    expect(tabA.getPeerCount()).toBe(1);
    expect(tabB.getPeerCount()).toBe(1);
    expect(peersA[peersA.length - 1]).toBe(1);
    expect(peersB[peersB.length - 1]).toBe(1);

    tabB.close();
    expect(tabA.getPeerCount()).toBe(0);
    expect(hub.activeCount()).toBe(1);
    tabA.close();
  });

  it('delivers TASKS_SYNC and BILLING_SYNC across tabs while filtering self-echoes', () => {
    const hub = createMockChannelHub();
    const receivedA: SyncEnvelope[] = [];
    const receivedB: SyncEnvelope[] = [];

    const tabA = createMultiTabSyncClient({
      tabId: 'tab_A',
      channelFactory: hub.factory,
      onMessage: (env) => receivedA.push(env),
    });
    const tabB = createMultiTabSyncClient({
      tabId: 'tab_B',
      channelFactory: hub.factory,
      onMessage: (env) => receivedB.push(env),
    });

    tabA.broadcast({
      type: 'BILLING_SYNC',
      orgId: 'org-acme',
      summary: 'Upgraded to 28 seats',
      billing: {
        planId: 'growth',
        currentSeats: 18,
        targetSeats: 28,
        daysRemaining: 14,
        apiCallsCount: 1_420_000,
        taxRatePercent: 20,
        taxLabel: 'UK VAT',
        couponCode: 'SCALE10',
      },
    });

    expect(receivedA).toHaveLength(0);
    expect(receivedB).toHaveLength(1);
    expect(receivedB[0].senderTabId).toBe('tab_A');
    expect(receivedB[0].payload.type).toBe('BILLING_SYNC');

    tabA.close();
    tabB.close();
  });

  it('falls back cleanly when BroadcastChannel throws or is unsupported', () => {
    const client = createMultiTabSyncClient({
      channelFactory: () => {
        throw new Error('Blocked by sandbox');
      },
      onMessage: vi.fn(),
    });

    expect(client.supported).toBe(false);
    expect(client.getPeerCount()).toBe(0);
    expect(() => client.broadcast({ type: 'PRESENCE_PING' })).not.toThrow();
    expect(() => client.close()).not.toThrow();
  });
});
