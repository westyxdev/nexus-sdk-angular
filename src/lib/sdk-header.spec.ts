import { afterEach, describe, expect, it, vi } from 'vitest';
import pkg from '../../package.json';
import { NexusClient } from './nexus-client';
import { SDK_VERSION } from './version';

describe('X-Nexus-SDK header', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps SDK_VERSION in sync with package.json', () => {
    expect(SDK_VERSION).toBe(pkg.version);
  });

  it('sends angular/<version> on sync requests', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ configs: {}, flags: {}, service_kind: 'frontend' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const client = await NexusClient.create({
      baseUrl: 'https://demo.westyx.dev',
      apiKey: 'wxp_testkey123',
    });
    client.close();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>)['X-Nexus-SDK']).toBe(`angular/${pkg.version}`);
  });

  it('forwards non-object config unchanged so resolveConfig rejects it', async () => {
    await expect(NexusClient.create(null as never)).rejects.toThrow(/config/);
  });
});
