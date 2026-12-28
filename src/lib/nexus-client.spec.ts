import { afterEach, describe, expect, it, vi } from 'vitest';
import { NgZone } from '@angular/core';
import { HALT_RETRY_INTERVAL_MS, NexusConfigError, NexusServerError } from '../core';
import { NexusClient } from './nexus-client';
import {
  type FetchMock,
  installFetch,
  jsonResponse,
  sleep,
  streamResponse,
  syncBody,
  testConfig,
} from './support.spec-helpers';

let mock: FetchMock | undefined;
let client: NexusClient | undefined;

/**
 * Every client a spec creates is closed here. Leaving one open lets its
 * reconnect timer fire during a later spec, where it lands in that spec's fetch
 * mock and reads as a defect in code that is behaving correctly.
 */
const opened: NexusClient[] = [];

afterEach(() => {
  client?.close();
  client = undefined;
  for (const extra of opened.splice(0)) extra.close();
  mock?.restore();
  mock = undefined;
});

function respondSyncOnly(handler: (url: string) => Response | Promise<Response>): FetchMock {
  return installFetch((url) => {
    if (url.endsWith('/v1/stream')) return jsonResponse({}, 503);
    return handler(url);
  });
}

// ── Signals ──────────────────────────────────────────────────────────────────

describe('signals', () => {
  /** Primed while the snapshot is already stale: the read itself starts the refresh. */
  it('a flag signal refreshes a cache that has aged past its TTL', async () => {
    let syncCalls = 0;
    mock = respondSyncOnly(() => {
      syncCalls += 1;
      return jsonResponse(
        syncBody({ flags: { 'banner.enabled': { is_active: syncCalls > 1, source: 's' } } }),
      );
    });

    client = await NexusClient.create({ ...testConfig, ttlMs: 1 });
    const flag = client.getFlagSignal('banner.enabled', false);
    const after = syncCalls;

    await sleep(20);
    expect(flag()).toBe(false);
    await sleep(60);

    expect(syncCalls).toBeGreaterThan(after);
  });

  /**
   * The shape a real application always has: `provideNexus` syncs before the
   * first render, so the first read happens while the snapshot is still fresh.
   * A memoised `computed` re-evaluates only when a dependency changes, so
   * nothing would ever read again - and the read is what drives freshening.
   */
  it('a flag signal primed while the snapshot is fresh keeps refreshing on the TTL', async () => {
    let syncCalls = 0;
    mock = respondSyncOnly(() => {
      syncCalls += 1;
      return jsonResponse(syncBody());
    });

    client = await NexusClient.create({ ...testConfig, ttlMs: 20 });
    const flag = client.getFlagSignal('banner.enabled', false);
    expect(flag()).toBe(true);
    const after = syncCalls;

    for (let i = 0; i < 10; i += 1) {
      await sleep(20);
      flag();
    }

    expect(syncCalls).toBeGreaterThan(after);
  });

  it('refreshes once per TTL, not every other TTL', async () => {
    let syncCalls = 0;
    // A sync that takes longer than the read after a tick is what exposed every-other-TTL.
    mock = respondSyncOnly(async () => {
      syncCalls += 1;
      await sleep(60);
      return jsonResponse(syncBody());
    });

    client = await NexusClient.create({ ...testConfig, ttlMs: 150 });
    const flag = client.getFlagSignal('banner.enabled', false);
    expect(flag()).toBe(true);
    const after = syncCalls;

    const until = Date.now() + 1_500;
    while (Date.now() < until) {
      await sleep(10);
      flag();
    }

    expect(syncCalls - after).toBeGreaterThanOrEqual(6);
  });

  it('does not re-arm the freshening timer when the client closes during the bump', async () => {
    mock = respondSyncOnly(() => jsonResponse(syncBody()));
    let runs = 0;
    let closeOnRun = false;
    const zone = {
      run: <T>(fn: () => T): T => {
        runs += 1;
        const result = fn();
        // Change detection after the bump tears down the view that owns the client.
        if (closeOnRun) client?.close();
        return result;
      },
    };
    client = await NexusClient.create(
      { ...testConfig, ttlMs: 20 },
      { ngZone: zone, isBrowser: true },
    );
    client.getFlagSignal('banner.enabled');
    runs = 0;
    closeOnRun = true;

    await sleep(120);

    expect(client.isClosed).toBe(true);
    expect(runs).toBe(1);
  });

  it('stops invalidating once the client is closed', async () => {
    mock = respondSyncOnly(() => jsonResponse(syncBody()));

    const created = await NexusClient.create({ ...testConfig, ttlMs: 20 });
    opened.push(created);
    const flag = created.getFlagSignal('banner.enabled', false);
    expect(flag()).toBe(true);
    created.close();

    const before = mock.calls.length;
    await sleep(120);
    expect(mock.calls).toHaveLength(before);
  });

  it('a config signal refreshes a cache that has aged past its TTL', async () => {
    let syncCalls = 0;
    mock = respondSyncOnly(() => {
      syncCalls += 1;
      return jsonResponse(syncBody());
    });

    client = await NexusClient.create({ ...testConfig, ttlMs: 1 });
    const url = client.getConfigSignal<string>('api.url');
    const after = syncCalls;

    await sleep(20);
    expect(url()).toBe('https://api.example.com');
    await sleep(60);

    expect(syncCalls).toBeGreaterThan(after);
  });

  it('re-evaluates a flag signal after a sync changes it', async () => {
    let syncCalls = 0;
    mock = respondSyncOnly(() => {
      syncCalls += 1;
      return jsonResponse(
        syncBody({ flags: { 'banner.enabled': { is_active: syncCalls > 1, source: 's' } } }),
      );
    });

    client = await NexusClient.create(testConfig);
    const flag = client.getFlagSignal('banner.enabled');
    expect(flag()).toBe(false);

    await client.sync();
    expect(flag()).toBe(true);
  });

  it('holds the value of a syncedAt signal when nothing but the stream state changed', async () => {
    mock = respondSyncOnly(() => jsonResponse(syncBody()));

    client = await NexusClient.create(testConfig);
    const syncedAt = client.getSyncedAtSignal();
    const first = syncedAt();

    // A stream state transition notifies without replacing the snapshot, so the
    // recompute must produce the same instant - and `syncedAt` is built per call.
    client.connectStream();
    await sleep(30);

    expect(syncedAt()).toBe(first);
  });

  it('holds the value of an object-valued config signal across an identical sync', async () => {
    mock = respondSyncOnly(() =>
      jsonResponse(
        syncBody({
          configs: { 'ui.theme': { value: { dark: true, accent: 'blue' }, source: 's' } },
        }),
      ),
    );

    client = await NexusClient.create(testConfig);
    const theme = client.getConfigSignal<{ dark: boolean }>('ui.theme');
    const first = theme();

    await client.sync();

    expect(theme()).toBe(first);
  });

  it('exposes the connection and the quarantine as signals', async () => {
    let syncCalls = 0;
    const expiresAt = new Date(Date.now() + 60_000).toISOString();
    mock = installFetch((url) => {
      if (url.endsWith('/v1/stream')) return streamResponse([': keepalive\n\n']);
      syncCalls += 1;
      if (syncCalls === 1) return jsonResponse(syncBody());
      return jsonResponse({ error: 'quarantined', reason: 'abuse', expires_at: expiresAt }, 429);
    });

    client = await NexusClient.create(testConfig);
    const connected = client.getStreamConnectedSignal();
    const quarantined = client.getQuarantinedUntilSignal();

    expect(connected()).toBe(false);
    expect(quarantined()).toBeNull();

    client.connectStream();
    await sleep(60);
    expect(connected()).toBe(true);

    await client.sync().catch(() => undefined);
    expect(quarantined()?.toISOString()).toBe(expiresAt);
    // The instant is the value; a re-evaluation must not report a change.
    const held = quarantined();
    await client.sync().catch(() => undefined);
    expect(quarantined()).toBe(held);
  });

  it('exposes the stream state and the billing state as signals', async () => {
    mock = installFetch((url) => {
      if (url.endsWith('/v1/stream')) return streamResponse([': keepalive\n\n']);
      return jsonResponse(syncBody());
    });

    client = await NexusClient.create(testConfig);
    const state = client.getStreamStateSignal();
    const overdue = client.getBillingOverdueSignal();

    expect(overdue()).toBe(false);
    client.connectStream();
    await sleep(60);
    expect(state()).toBe('connected');
  });
});

// ── Stream lifecycle ─────────────────────────────────────────────────────────

describe('stream lifecycle', () => {
  /**
   * Three consecutive failures, counted across reconnect attempts rather than per
   * attempt - otherwise the fallback is unreachable and a failing server is
   * retried by every open tab indefinitely.
   */
  it('falls back to polling after three consecutive failures', async () => {
    const fallbacks: string[] = [];
    let streamAttempts = 0;
    mock = installFetch((url) => {
      if (url.endsWith('/v1/stream')) {
        streamAttempts += 1;
        return jsonResponse({}, 503);
      }
      return jsonResponse(syncBody());
    });

    client = await NexusClient.create({
      ...testConfig,
      sseReconnectCooldown: 60,
      streamObserver: { onFallback: (reason) => fallbacks.push(reason) },
    });
    client.connectStream();

    // 1 s + 2 s of jittered backoff, so 6 s is comfortable headroom.
    await sleep(6_000);

    expect(fallbacks).toContain('max-errors');
    expect(streamAttempts).toBeLessThanOrEqual(4);
    expect(client.streamState).toBe('polling');
  }, 20_000);

  it('does not open a stream when the platform is not a browser', async () => {
    mock = installFetch((url) => {
      if (url.endsWith('/v1/stream')) return jsonResponse({}, 503);
      return jsonResponse(syncBody());
    });

    client = await NexusClient.create(testConfig, { isBrowser: false });
    client.connectStream();
    await sleep(40);

    expect(mock.streamCalls).toHaveLength(0);
  });

  it('issues no request after close(), including a scheduled retry', async () => {
    let syncCalls = 0;
    mock = respondSyncOnly(() => {
      syncCalls += 1;
      return syncCalls === 1 ? jsonResponse(syncBody()) : jsonResponse({}, 503);
    });

    const created = await NexusClient.create(testConfig);
    opened.push(created);
    await created.sync().catch(() => undefined);
    created.close();

    const before = mock.calls.length;
    await sleep(1500);
    expect(mock.calls).toHaveLength(before);
  });
});

// ── Zone integration ─────────────────────────────────────────────────────────

describe('zone integration', () => {
  it('runs change notifications through the supplied zone', async () => {
    mock = respondSyncOnly(() => jsonResponse(syncBody()));

    const runs: string[] = [];
    client = await NexusClient.create(testConfig, {
      ngZone: {
        run: <T>(fn: () => T): T => {
          runs.push('run');
          return fn();
        },
      },
    });

    client.subscribe(() => undefined);
    await client.sync();

    expect(runs.length).toBeGreaterThan(0);
  });

  it('works without a zone, for a zoneless application', async () => {
    mock = respondSyncOnly(() => jsonResponse(syncBody()));

    client = await NexusClient.create(testConfig);
    const flag = client.getFlagSignal('banner.enabled');
    await client.sync();

    expect(flag()).toBe(true);
  });
});

// ── Zone stability ───────────────────────────────────────────────────────────

/** zone.js is loaded only by the zoned project. */
const zoned = typeof (globalThis as { Zone?: unknown }).Zone !== 'undefined';

/** A real zone, the one a zoned application's `ApplicationRef.isStable` is computed from. */
function newZone(): NgZone {
  return new NgZone({ enableLongStackTrace: false });
}

describe.runIf(zoned)('zone stability', () => {
  it('stays stable with a bound flag signal and a live stream', async () => {
    mock = installFetch((url) => {
      if (url.endsWith('/v1/stream')) return streamResponse([': keepalive\n\n']);
      return jsonResponse(syncBody());
    });
    const zone = newZone();
    client = await zone.run(() =>
      NexusClient.create({ ...testConfig, ttlMs: 30 }, { ngZone: zone, isBrowser: true }),
    );
    const c = client;
    zone.run(() => {
      c.getFlagSignal('banner.enabled')();
      c.connectStream();
    });
    await sleep(80);

    expect(c.streamConnected).toBe(true);
    expect(zone.hasPendingMacrotasks).toBe(false);
  });

  it('stays stable while the core is halted', async () => {
    let syncCalls = 0;
    mock = respondSyncOnly(() => {
      syncCalls += 1;
      if (syncCalls === 1) return jsonResponse(syncBody());
      return jsonResponse({ error: 'service_locked' }, 423);
    });
    const zone = newZone();
    client = await zone.run(() =>
      NexusClient.create({ ...testConfig, ttlMs: 1 }, { ngZone: zone, isBrowser: true }),
    );
    const c = client;
    await sleep(10);
    zone.run(() => c.getFlagSignal('banner.enabled')());
    await sleep(40);

    expect(c.haltReason).toBe('service_locked');
    expect(zone.hasPendingMacrotasks).toBe(false);
  });

  it('stays stable while a failed sync waits to retry', async () => {
    let syncCalls = 0;
    mock = respondSyncOnly(() => {
      syncCalls += 1;
      if (syncCalls === 1) return jsonResponse(syncBody());
      return jsonResponse({ error: 'unavailable' }, 503);
    });
    const zone = newZone();
    client = await zone.run(() =>
      NexusClient.create({ ...testConfig, ttlMs: 1 }, { ngZone: zone, isBrowser: true }),
    );
    const c = client;
    await sleep(10);
    zone.run(() => c.getFlag('banner.enabled'));
    await sleep(40);
    expect(syncCalls).toBeGreaterThan(1);
    expect(zone.hasPendingMacrotasks).toBe(false);

    await zone.run(() => c.sync().catch(() => undefined));
    expect(zone.hasPendingMacrotasks).toBe(false);
  });
});

// ── Values and platform ──────────────────────────────────────────────────────

describe('config equality and platform', () => {
  const bigConfig = (n: string): string =>
    `{"synced_at":"${new Date().toISOString()}","key_type":"pk","service_kind":"frontend",` +
    `"configs":{"cfg":{"value":{"ids":[${n}],"name":"x"},"source":"service"}}}`;

  it('an object config holding a bigint survives a sync', async () => {
    let body = bigConfig('9007199254740993');
    mock = respondSyncOnly(() => jsonResponse(body));

    client = await NexusClient.create(testConfig);
    const cfg = client.getConfigSignal<{ ids: bigint[] }>('cfg');
    const first = cfg();
    expect(first?.ids[0]).toBe(BigInt('9007199254740993'));

    await client.sync();
    expect(() => cfg()).not.toThrow();
    expect(cfg()).toBe(first);

    body = bigConfig('9007199254740995');
    await client.sync();
    expect(cfg()?.ids[0]).toBe(BigInt('9007199254740995'));
  });

  it('an object config replaced by an array, or by another shape, updates the signal', async () => {
    let value: unknown = { a: 1 };
    mock = respondSyncOnly(() =>
      jsonResponse(syncBody({ configs: { cfg: { value, source: 'service' } } })),
    );
    client = await NexusClient.create(testConfig);
    const cfg = client.getConfigSignal('cfg');
    expect(cfg()).toEqual({ a: 1 });

    value = [1];
    await client.sync();
    expect(cfg()).toEqual([1]);

    value = { a: 1 };
    await client.sync();
    expect(cfg()).toEqual({ a: 1 });

    value = { a: 1, b: 2 };
    await client.sync();
    expect(cfg()).toEqual({ a: 1, b: 2 });

    value = { a: 1, c: 2 };
    await client.sync();
    expect(cfg()).toEqual({ a: 1, c: 2 });
  });

  it('arms one freshening timer however many value signals are handed out', async () => {
    mock = respondSyncOnly(() => jsonResponse(syncBody()));
    client = await NexusClient.create(testConfig);
    vi.useFakeTimers();
    try {
      client.getFlagSignal('banner.enabled');
      client.getFlagSignal('other');
      client.getConfigSignal('api.url');
      expect(vi.getTimerCount()).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not open a stream when isBrowser is omitted and there is no DOM', async () => {
    mock = installFetch((url) => {
      if (url.endsWith('/v1/stream')) return streamResponse([': keepalive\n\n']);
      return jsonResponse(syncBody());
    });
    vi.stubGlobal('document', undefined);
    try {
      client = await NexusClient.create(testConfig);
      client.connectStream();
      await sleep(30);
    } finally {
      vi.unstubAllGlobals();
    }

    expect(mock.streamCalls).toHaveLength(0);
  });

  it('answers hasFlag and getFlagKeys from the snapshot', async () => {
    mock = respondSyncOnly(() => jsonResponse(syncBody()));
    client = await NexusClient.create(testConfig);

    expect(client.hasFlag('banner.enabled')).toBe(true);
    expect(client.hasFlag('missing')).toBe(false);
    expect(client.getFlagKeys()).toEqual(['banner.enabled']);
  });

  it('status signals do not arm the freshening timer', async () => {
    mock = respondSyncOnly(() => jsonResponse(syncBody()));
    client = await NexusClient.create(testConfig);
    vi.useFakeTimers();
    try {
      client.getStreamStateSignal();
      client.getBillingOverdueSignal();
      client.getStreamConnectedSignal();
      client.getQuarantinedUntilSignal();
      client.getSyncedAtSignal();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

// ── Degraded state ───────────────────────────────────────────────────────────

describe('degraded state signals', () => {
  it('reports a lockdown through the degraded and halt signals and recovers', async () => {
    let locked = false;
    mock = respondSyncOnly(() =>
      locked ? jsonResponse({ error: 'service_locked' }, 423) : jsonResponse(syncBody()),
    );
    client = await NexusClient.create(testConfig);
    const degraded = client.getDegradedSignal();
    const halt = client.getHaltReasonSignal();
    expect(degraded()).toBe(false);
    expect(halt()).toBeNull();

    locked = true;
    await client.sync().catch(() => undefined);
    expect(degraded()).toBe(true);
    expect(halt()).toBe('service_locked');

    locked = false;
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now + HALT_RETRY_INTERVAL_MS + 1_000);
    try {
      await client.sync();
    } finally {
      clock.mockRestore();
    }
    expect(degraded()).toBe(false);
    expect(halt()).toBeNull();
  });

  it('exposes the resources the server left out, across a 304', async () => {
    let calls = 0;
    const omitted = {
      code: 'config_unresolved_secret',
      resource_type: 'config',
      key: 'db.url',
      detail: 'secret not set',
    };
    mock = respondSyncOnly(() => {
      calls += 1;
      if (calls === 1) return jsonResponse(syncBody({ errors: [omitted] }), 200, { ETag: '"a"' });
      return new Response(null, { status: 304 });
    });
    client = await NexusClient.create(testConfig);
    const errors = client.getSyncErrorsSignal();
    expect(errors()).toEqual([
      {
        code: 'config_unresolved_secret',
        resourceType: 'config',
        key: 'db.url',
        detail: 'secret not set',
      },
    ]);

    await client.sync();
    expect(calls).toBe(2);
    expect(errors()).toHaveLength(1);
  });

  it('a resolved config object is frozen, so a caller cannot poison the cache', async () => {
    mock = respondSyncOnly(() =>
      jsonResponse(
        syncBody({ configs: { theme: { value: { dark: true, tags: ['a'] }, source: 's' } } }),
      ),
    );
    client = await NexusClient.create(testConfig);
    const theme = client.getConfigSignal<{ dark: boolean; tags: string[] }>('theme');
    const value = client.getConfig('theme') as { dark: boolean; tags: string[] };

    expect(() => {
      value.dark = false;
    }).toThrow(TypeError);
    expect(() => value.tags.push('b')).toThrow(TypeError);
    expect(client.getConfig('theme')).toEqual({ dark: true, tags: ['a'] });
    expect(theme()).toEqual({ dark: true, tags: ['a'] });
  });

  it('degraded-state signals do not arm the freshening timer', async () => {
    mock = respondSyncOnly(() => jsonResponse(syncBody()));
    client = await NexusClient.create(testConfig);
    vi.useFakeTimers();
    try {
      client.getDegradedSignal();
      client.getHaltReasonSignal();
      client.getSyncErrorsSignal();
      client.getLastSyncErrorSignal();
      client.getConnectionStateSignal();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('tracks lastSyncError and connectionState signals in zone and zoneless modes', async () => {
    vi.useFakeTimers();
    try {
      let mode: 'ok' | 'err1' | 'err2' | '423' = 'ok';
      mock = respondSyncOnly(() => {
        if (mode === 'err1') return Promise.reject(new TypeError('offline 1'));
        if (mode === 'err2') return Promise.reject(new TypeError('offline 2'));
        if (mode === '423') {
          return jsonResponse({ error: 'service_locked' }, 423);
        }
        return jsonResponse(syncBody());
      });

      const envs = zoned
        ? [
            { ngZone: newZone(), isBrowser: true },
            { isBrowser: true },
          ]
        : [{ isBrowser: true }];

      for (const env of envs) {
        mode = 'ok';
        const c = await NexusClient.create(testConfig, env);
        try {
          const errSig = c.getLastSyncErrorSignal();
          const stateSig = c.getConnectionStateSignal();
          const degradedSig = c.getDegradedSignal();

          expect(stateSig()).toBe('online');
          expect(errSig()).toBeNull();
          expect(degradedSig()).toBe(false);

          mode = 'err1';
          await expect(c.sync()).rejects.toBeInstanceOf(TypeError);
          expect(stateSig()).toBe('offline');
          expect(degradedSig()).toBe(false);
          expect(errSig()?.message).toBe('offline 1');

          mode = 'err2';
          await expect(c.sync()).rejects.toBeInstanceOf(TypeError);
          expect(errSig()?.message).toBe('offline 2');

          mode = '423';
          await expect(c.sync()).rejects.toThrow();
          expect(stateSig()).toBe('degraded');
          expect(degradedSig()).toBe(true);
          expect(errSig()).toBeNull();

          mode = 'ok';
          await c.sync();
          expect(stateSig()).toBe('online');
          expect(degradedSig()).toBe(false);
          expect(errSig()).toBeNull();
        } finally {
          c.close();
        }
      }
    } finally {
      vi.useRealTimers();
    }
  });
});

// ── AB evaluation ────────────────────────────────────────────────────────────

describe('evaluateAB', () => {
  /** A 402 applies to the whole client, whichever endpoint surfaced it. */
  it('records the billing state when evaluate-ab answers 402', async () => {
    mock = installFetch((url) => {
      if (url.endsWith('/v1/stream')) return jsonResponse({}, 503);
      if (url.endsWith('/v1/flags/evaluate-ab')) return jsonResponse({}, 402);
      return jsonResponse(syncBody());
    });

    client = await NexusClient.create(testConfig);
    await client.evaluateAB(['a'], 'u', {}).catch(() => undefined);

    expect(client.billingOverdue).toBe(true);
  });

  it('honours a 429 from evaluate-ab rather than reporting a generic failure', async () => {
    mock = installFetch((url) => {
      if (url.endsWith('/v1/stream')) return jsonResponse({}, 503);
      if (url.endsWith('/v1/flags/evaluate-ab')) {
        return jsonResponse({}, 429, { 'Retry-After': '42' });
      }
      return jsonResponse(syncBody());
    });

    client = await NexusClient.create(testConfig);

    await expect(client.evaluateAB(['a'], 'u', {})).rejects.toBeInstanceOf(NexusServerError);
  });
});

// ── Configuration ────────────────────────────────────────────────────────────

describe('configuration', () => {
  it('rejects an invalid option instead of coercing it', async () => {
    mock = respondSyncOnly(() => jsonResponse(syncBody()));
    await expect(
      NexusClient.create({ ...testConfig, sseReconnectCooldown: [] }),
    ).rejects.toBeInstanceOf(NexusConfigError);
  });

  it('rejects a secret key', async () => {
    mock = respondSyncOnly(() => jsonResponse(syncBody()));
    await expect(
      NexusClient.create({ ...testConfig, apiKey: 'wxs_secret' }),
    ).rejects.toBeInstanceOf(NexusConfigError);
  });
});

// ── Developer session ────────────────────────────────────────────────────────

describe('developer session', () => {
  const session = {
    endpoint: 'https://neon-ocean.westyx.dev',
    token: 'dev-session-token',
    expires_at: new Date(Date.now() + 3_600_000).toISOString(),
  };

  it('a config with neither baseUrl nor apiKey syncs with the session from /__westyx', async () => {
    mock = installFetch((url) => {
      if (url === '/__westyx/session') return jsonResponse(session);
      if (url.endsWith('/v1/stream')) return jsonResponse({}, 503);
      return jsonResponse(syncBody());
    });
    client = await NexusClient.create({});

    expect(client.getFlag('banner.enabled')).toBe(true);
    expect(mock.syncCalls[0]!.url).toBe('https://neon-ocean.westyx.dev/v1/sync');
    const headers = mock.syncCalls[0]!.init?.headers as Record<string, string>;
    expect(headers['Authorization']).toBe('Bearer dev-session-token');
  });

  it('refuses a keyless config in a production build before any request', async () => {
    mock = installFetch(() => jsonResponse(syncBody()));

    await expect(
      NexusClient.create({}, { isBrowser: true, devMode: false }),
    ).rejects.toBeInstanceOf(NexusConfigError);
    expect(mock.calls).toHaveLength(0);
  });

  it('refuses a keyless config on the server before any request', async () => {
    mock = installFetch(() => jsonResponse(session));
    await expect(NexusClient.create({}, { isBrowser: false })).rejects.toBeInstanceOf(
      NexusConfigError,
    );
    expect(mock.calls).toHaveLength(0);
  });
});
