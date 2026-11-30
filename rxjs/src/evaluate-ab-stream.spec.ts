import { afterEach, describe, expect, it } from 'vitest';
import { NexusClient } from '../../src/lib/nexus-client';
import {
  type FetchMock,
  installFetch,
  jsonResponse,
  sleep,
  syncBody,
  testConfig,
} from '../../src/lib/support.spec-helpers';
import { evaluateABStream } from './evaluate-ab-stream';

let mock: FetchMock | undefined;
let client: NexusClient | undefined;

afterEach(() => {
  client?.close();
  client = undefined;
  mock?.restore();
  mock = undefined;
});

describe('evaluateABStream', () => {
  it('emits the results map once and completes', async () => {
    mock = installFetch((url) => {
      if (url.endsWith('/v1/stream')) return jsonResponse({}, 503);
      if (url.endsWith('/v1/flags/evaluate-ab')) {
        return jsonResponse({ results: { 'checkout-v2': true } });
      }
      return jsonResponse(syncBody());
    });

    client = await NexusClient.create(testConfig);

    const emissions: Record<string, boolean>[] = [];
    await new Promise<void>((resolve, reject) => {
      evaluateABStream(client!, ['checkout-v2'], 'user-1', { plan: 'pro' }).subscribe({
        next: (r) => emissions.push(r),
        error: reject,
        complete: resolve,
      });
    });

    expect(emissions).toEqual([{ 'checkout-v2': true }]);
  });

  it('aborts the request when the subscription is dropped', async () => {
    let aborted = false;
    mock = installFetch(async (url, init) => {
      if (url.endsWith('/v1/stream')) return jsonResponse({}, 503);
      if (url.endsWith('/v1/flags/evaluate-ab')) {
        init?.signal?.addEventListener('abort', () => {
          aborted = true;
        });
        await sleep(2_000);
        return jsonResponse({ results: {} });
      }
      return jsonResponse(syncBody());
    });

    client = await NexusClient.create(testConfig);
    const subscription = evaluateABStream(client, ['x'], 'u', {}).subscribe({
      error: () => undefined,
    });
    await sleep(30);
    subscription.unsubscribe();
    await sleep(30);

    expect(aborted).toBe(true);
  });

  it('reports a failed evaluation as an error notification', async () => {
    mock = installFetch((url) => {
      if (url.endsWith('/v1/stream')) return jsonResponse({}, 503);
      if (url.endsWith('/v1/flags/evaluate-ab')) return jsonResponse({}, 500);
      return jsonResponse(syncBody());
    });

    client = await NexusClient.create(testConfig);

    const err = await new Promise<unknown>((resolve) => {
      evaluateABStream(client!, ['x'], 'u').subscribe({
        error: resolve,
        complete: () => {
          resolve(undefined);
        },
      });
    });

    expect(err).toBeInstanceOf(Error);
  });

  /** A client that settles regardless of the abort, so only the guard keeps a late answer out. */
  function settlingClient(settle: 'resolve' | 'reject'): {
    evaluateAB: () => Promise<Record<string, boolean>>;
    finish: () => void;
  } {
    let finish!: () => void;
    const pending = new Promise<Record<string, boolean>>((resolve, reject) => {
      finish = () => {
        if (settle === 'resolve') resolve({ x: true });
        else reject(new Error('late failure'));
      };
    });
    return { evaluateAB: () => pending, finish };
  }

  it.each(['resolve', 'reject'] as const)(
    'delivers nothing after unsubscribe when the request %ss late',
    async (settle) => {
      const late = settlingClient(settle);
      const seen: string[] = [];
      const subscription = evaluateABStream(late, ['x'], 'user-1').subscribe({
        next: () => seen.push('next'),
        error: () => seen.push('error'),
        complete: () => seen.push('complete'),
      });
      subscription.unsubscribe();
      late.finish();
      await sleep(10);

      expect(seen).toEqual([]);
    },
  );
});
