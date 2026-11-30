// The Angular packages the real client imports carry partially compiled declarations, linked by JIT here.
import '@angular/compiler';
import { afterEach, describe, expect, it } from 'vitest';
import {
  type EvaluationContext,
  type Logger,
  StandardResolutionReasons,
} from '@openfeature/web-sdk';
import { NexusClient } from '../../src/lib/nexus-client';
import { createOpenFeatureProvider } from './provider.js';

const ctx: EvaluationContext = {};
const logger: Logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
};

/** Kept as text: `JSON.parse` in the test would round the integer before the client ever saw it. */
const SYNC_BODY =
  `{"synced_at":"${new Date().toISOString()}","key_type":"pk","service_kind":"frontend",` +
  '"configs":{"theme":{"value":{"dark":true,"tags":["a"]},"source":"service"},' +
  '"limits":{"value":{"max":9007199254740993},"source":"service"}}}';

const original = globalThis.fetch;
let client: NexusClient | undefined;

afterEach(() => {
  client?.close();
  client = undefined;
  globalThis.fetch = original;
});

async function realClient(): Promise<NexusClient> {
  globalThis.fetch = () =>
    Promise.resolve(
      new Response(SYNC_BODY, { status: 200, headers: { 'Content-Type': 'application/json' } }),
    );
  client = await NexusClient.create(
    { baseUrl: 'https://blue-ocean-a5rx7.westyx.dev', apiKey: 'wxp_test_key' },
    { isBrowser: false },
  );
  return client;
}

/** westyx/nexus/roadmap#170: a resolved object must not be a mutable view into the shared snapshot. */
describe('NexusAngularProvider - cache isolation with a real NexusClient', () => {
  it('a resolved plain object is the frozen snapshot value', async () => {
    const nexus = await realClient();
    const provider = createOpenFeatureProvider(nexus);
    await provider.initialize(ctx);

    const resolved = provider.resolveObjectEvaluation('theme', {}, ctx, logger);
    expect(resolved.reason).toBe(StandardResolutionReasons.STATIC);
    const value = resolved.value as { dark: boolean; tags: string[] };

    expect(() => {
      value.dark = false;
    }).toThrow(TypeError);
    expect(() => value.tags.push('b')).toThrow(TypeError);
    expect(provider.resolveObjectEvaluation('theme', {}, ctx, logger).value).toEqual({
      dark: true,
      tags: ['a'],
    });
    expect(nexus.getConfig('theme')).toEqual({ dark: true, tags: ['a'] });
  });

  it('mutating a resolved object that held a bigint leaves the cache untouched', async () => {
    const nexus = await realClient();
    const provider = createOpenFeatureProvider(nexus);
    await provider.initialize(ctx);

    const value = provider.resolveObjectEvaluation('limits', {}, ctx, logger).value as Record<
      string,
      unknown
    >;
    expect(value).toEqual({ max: '9007199254740993' });
    // A fresh copy: it may or may not be frozen, and either way the snapshot must not move.
    try {
      value['max'] = 'x';
      value['extra'] = 1;
    } catch {
      // A frozen copy refuses in strict mode; that is fine too.
    }

    expect(provider.resolveObjectEvaluation('limits', {}, ctx, logger).value).toEqual({
      max: '9007199254740993',
    });
    const cached = nexus.getConfig('limits') as { max: bigint };
    expect(cached.max).toBe(9007199254740993n);
    expect(Object.isFrozen(cached)).toBe(true);
  });
});
