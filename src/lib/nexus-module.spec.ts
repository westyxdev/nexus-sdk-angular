import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ApplicationInitStatus,
  EnvironmentInjector,
  NgZone,
  type EnvironmentProviders,
  PLATFORM_ID,
  type Provider,
  createEnvironmentInjector,
  inject,
  provideAppInitializer,
  provideZoneChangeDetection,
} from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NexusClosedError, NexusConfigError, NexusError, NexusInitError } from '../core';
import { NexusClient } from './nexus-client';
import { NexusDuplicateRegistrationError, NexusNotInitializedError } from './nexus-errors';
import { injectNexus } from './nexus-inject';
import { NEXUS_REGISTRATIONS, NexusModule, NexusRegistration, provideNexus } from './nexus-module';
import { NEXUS_CLIENT, NEXUS_CLIENT_READY } from './nexus-tokens';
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

/**
 * Every client a spec brings up is closed here. Leaving one open lets its
 * reconnect timer fire during a later spec, where it lands in that spec's fetch
 * mock and reads as a defect in code that is behaving correctly.
 */
const opened: NexusClient[] = [];

afterEach(() => {
  for (const client of opened.splice(0)) client.close();
  TestBed.resetTestingModule();
  mock?.restore();
  mock = undefined;
});

function respondSyncOnly(handler: (url: string) => Response | Promise<Response>): FetchMock {
  return installFetch((url) => {
    if (url.endsWith('/v1/stream')) return jsonResponse({}, 503);
    return handler(url);
  });
}

/** Runs the application initializers, the way bootstrapping does. */
async function initialise(): Promise<void> {
  await TestBed.inject(ApplicationInitStatus).donePromise;
}

/** Configures, initialises, and returns the registered client. */
async function bootstrap(
  providers: (Provider | EnvironmentProviders)[] = [],
): Promise<NexusClient> {
  TestBed.configureTestingModule({ providers: [provideNexus(testConfig), ...providers] });
  await initialise();
  const client = TestBed.inject(NEXUS_CLIENT);
  opened.push(client);
  return client;
}

/**
 * `runInitializers()` is what a bootstrap calls on the injector it created. It is
 * not on the published type, so a spec that brings up an injector of its own has
 * to name it.
 */
type Bootstrappable = ApplicationInitStatus & { runInitializers: () => void };

/**
 * Brings up one environment injector from a registration value and runs that
 * injector's own application initializers, the way bootstrapping does. Two of
 * these, alive at once, are what a server render does to a single
 * `provideNexus()` value.
 */
async function bootstrapInjector(
  registration: EnvironmentProviders,
): Promise<{ injector: EnvironmentInjector; client: NexusClient }> {
  const injector = createEnvironmentInjector(
    // Its own ApplicationInitStatus, so it runs its own initializers rather than
    // resolving the root one: the class is `providedIn: 'root'`.
    [registration, ApplicationInitStatus],
    TestBed.inject(EnvironmentInjector),
  );
  const status = injector.get(ApplicationInitStatus) as Bootstrappable;
  status.runInitializers();
  await status.donePromise;

  const client = injector.get(NEXUS_CLIENT);
  opened.push(client);
  return { injector, client };
}

describe('provideNexus', () => {
  it('populates the cache before anything can read it', async () => {
    mock = respondSyncOnly(() => jsonResponse(syncBody()));

    const client = await bootstrap();

    expect(client).toBeInstanceOf(NexusClient);
    expect(client.getFlag('banner.enabled')).toBe(true);
    expect(client.getConfigAs<string>('api.url')).toBe('https://api.example.com');
  });

  it('injectNexus(), the token and the class all resolve the same client', async () => {
    mock = respondSyncOnly(() => jsonResponse(syncBody()));

    const viaToken = await bootstrap();
    const viaHelper = TestBed.runInInjectionContext(() => injectNexus());
    const viaClass = TestBed.inject(NexusClient);

    expect(viaHelper).toBe(viaToken);
    expect(viaClass).toBe(viaToken);
  });

  it('reports a directed error when the token is read before initialisation', () => {
    mock = respondSyncOnly(() => jsonResponse(syncBody()));

    TestBed.configureTestingModule({ providers: [provideNexus(testConfig)] });

    // One injection only: a factory that threw leaves the token mid-resolution,
    // so a second read reports a circular dependency instead.
    let caught: unknown;
    try {
      TestBed.inject(NEXUS_CLIENT);
    } catch (err: unknown) {
      caught = err;
    }

    // Catchable by type: it is the SDK's own error, not a bare Error.
    expect(caught).toBeInstanceOf(NexusNotInitializedError);
    expect(caught).toBeInstanceOf(NexusError);
    expect((caught as Error).message).toMatch(/is not initialised/);
  });

  it('injectNexus() without a registration reports a directed error', () => {
    TestBed.configureTestingModule({ providers: [] });
    expect(() => TestBed.runInInjectionContext(() => injectNexus())).toThrow(
      NexusNotInitializedError,
    );
  });

  it('injectNexus() read before initialisation can be retried', async () => {
    mock = respondSyncOnly(() => jsonResponse(syncBody()));
    TestBed.configureTestingModule({ providers: [provideNexus(testConfig)] });

    expect(() => TestBed.runInInjectionContext(() => injectNexus())).toThrow(
      NexusNotInitializedError,
    );
    await initialise();

    const client = TestBed.runInInjectionContext(() => injectNexus());
    opened.push(client);
    expect(client).toBeInstanceOf(NexusClient);
    expect(client).toBe(TestBed.inject(NEXUS_CLIENT));
  });

  it('a second registration rejects NEXUS_CLIENT_READY', async () => {
    mock = respondSyncOnly(() => jsonResponse(syncBody()));
    TestBed.configureTestingModule({
      providers: [provideNexus(testConfig), provideNexus(testConfig)],
    });
    const ready = TestBed.inject(NEXUS_CLIENT_READY);

    await initialise().catch(() => undefined);

    await expect(ready).rejects.toBeInstanceOf(NexusDuplicateRegistrationError);
  });

  it('refuses a registration in an injector created after bootstrap', async () => {
    mock = respondSyncOnly(() => jsonResponse(syncBody()));
    await bootstrap();
    const before = mock.syncCalls.length;

    // A lazy route's injector: the root ApplicationInitStatus has already run.
    expect(() =>
      createEnvironmentInjector([provideNexus(testConfig)], TestBed.inject(EnvironmentInjector)),
    ).toThrow(NexusConfigError);
    expect(() =>
      createEnvironmentInjector([provideNexus(testConfig)], TestBed.inject(EnvironmentInjector)),
    ).toThrow(/application providers/);
    await sleep(10);
    expect(mock.syncCalls).toHaveLength(before);
  });

  it('refuses a second registration in the same injector', async () => {
    let streamCalls = 0;
    mock = installFetch((url) => {
      if (url.endsWith('/v1/stream')) {
        streamCalls += 1;
        return jsonResponse({}, 503);
      }
      return jsonResponse(syncBody());
    });

    TestBed.configureTestingModule({
      providers: [provideNexus(testConfig), provideNexus(testConfig)],
    });

    await expect(initialise()).rejects.toThrow(NexusDuplicateRegistrationError);
    expect(mock.syncCalls).toHaveLength(0);
    expect(streamCalls).toBe(0);
  });

  /**
   * The shape the OpenFeature sample teaches. Angular starts every initializer
   * before awaiting any of them, so reading `NEXUS_CLIENT` here would run while
   * the registration's own initializer is still syncing.
   */
  it('hands the client to a later application initializer through NEXUS_CLIENT_READY', async () => {
    mock = respondSyncOnly(() => jsonResponse(syncBody()));

    let seen: unknown;
    let direct: unknown;
    TestBed.configureTestingModule({
      providers: [
        provideNexus(testConfig),
        provideAppInitializer(async () => {
          try {
            direct = inject(NexusClient);
          } catch (err: unknown) {
            direct = err;
          }
          seen = await inject(NEXUS_CLIENT_READY);
        }),
      ],
    });
    await initialise();

    expect(seen).toBeInstanceOf(NexusClient);
    expect(direct).toBeInstanceOf(NexusNotInitializedError);
  });

  it('rejects NEXUS_CLIENT_READY when the initial sync fails', async () => {
    mock = respondSyncOnly(() => jsonResponse({}, 500));

    let caught: unknown;
    TestBed.configureTestingModule({
      providers: [
        provideNexus({ ...testConfig, requestTimeoutMs: 200 }),
        provideAppInitializer(async () => {
          try {
            await inject(NEXUS_CLIENT_READY);
          } catch (err: unknown) {
            caught = err;
          }
        }),
      ],
    });
    await initialise().catch(() => undefined);

    expect(caught).toBeInstanceOf(NexusInitError);
  });

  /**
   * The guard counts registrations in one injector, so it must not fire for a
   * child injector that registers a client of its own with its own
   * ApplicationInitStatus - a micro-frontend, or a server render.
   */
  it('does not count a parent registration against a child injector', async () => {
    mock = respondSyncOnly(() => jsonResponse(syncBody()));

    await bootstrap();
    const child = createEnvironmentInjector(
      [provideNexus(testConfig), ApplicationInitStatus],
      TestBed.inject(EnvironmentInjector),
    );

    expect(child.get(NEXUS_REGISTRATIONS)).toHaveLength(1);
    child.destroy();
  });

  /**
   * The registration owns the client, so destroying the injector releases
   * everything it holds - including the retry timer of a failed sync.
   */
  it('closes the client when the injector is destroyed', async () => {
    let syncCalls = 0;
    mock = respondSyncOnly(() => {
      syncCalls += 1;
      return syncCalls === 1 ? jsonResponse(syncBody()) : jsonResponse({}, 503);
    });

    const client = await bootstrap();
    await client.sync().catch(() => undefined);

    TestBed.resetTestingModule();
    expect(client.isClosed).toBe(true);

    const seen = mock.calls.length;
    await sleep(1500);
    expect(mock.calls).toHaveLength(seen);
  });

  it('gives each registration its own client', async () => {
    mock = respondSyncOnly(() => jsonResponse(syncBody()));

    const first = await bootstrap();
    TestBed.resetTestingModule();
    const second = await bootstrap();

    expect(second).not.toBe(first);
  });

  /**
   * The server-rendering shape: `provideNexus()` is called once, as an `appConfig`
   * constant, and every request bootstraps from that one value. State kept in the
   * call's closure would be shared by every concurrent render.
   */
  it('gives each injector its own client from one provideNexus() value', async () => {
    mock = respondSyncOnly(() => jsonResponse(syncBody()));
    const registration = provideNexus(testConfig);

    const first = await bootstrapInjector(registration);
    const second = await bootstrapInjector(registration);

    expect(second.client).not.toBe(first.client);
    expect(mock.syncCalls).toHaveLength(2);

    // One request finishing must not close the client another is still rendering
    // with, and the destroy must reach its own.
    first.injector.destroy();
    expect(first.client.isClosed).toBe(true);
    expect(second.client.isClosed).toBe(false);

    second.injector.destroy();
  });

  it('settles NEXUS_CLIENT_READY with the awaiting injector own client', async () => {
    mock = respondSyncOnly(() => jsonResponse(syncBody()));
    const registration = provideNexus(testConfig);

    const first = await bootstrapInjector(registration);
    const second = await bootstrapInjector(registration);

    await expect(first.injector.get(NEXUS_CLIENT_READY)).resolves.toBe(first.client);
    await expect(second.injector.get(NEXUS_CLIENT_READY)).resolves.toBe(second.client);

    first.injector.destroy();
    second.injector.destroy();
  });

  it.runIf(typeof (globalThis as { Zone?: unknown }).Zone !== 'undefined')(
    'leaves the application stable with a bound signal and a live stream',
    async () => {
      mock = installFetch((url) => {
        if (url.endsWith('/v1/stream')) return streamResponse([': keepalive\n\n']);
        return jsonResponse(syncBody());
      });
      // Angular 22 defaults to zoneless; this is the zone.js application the finding is about.
      const client = await bootstrap([provideZoneChangeDetection()]);
      const zone = TestBed.inject(NgZone);
      expect(zone).toBeInstanceOf(NgZone);
      zone.run(() => client.getFlagSignal('banner.enabled')());
      await sleep(80);

      expect(client.streamConnected).toBe(true);
      expect(zone.hasPendingMacrotasks).toBe(false);
    },
  );

  it('opens no stream when the platform is the server', async () => {
    mock = installFetch((url) => {
      if (url.endsWith('/v1/stream')) return jsonResponse({}, 503);
      return jsonResponse(syncBody());
    });

    await bootstrap([{ provide: PLATFORM_ID, useValue: 'server' }]);
    await sleep(40);

    expect(mock.streamCalls).toHaveLength(0);
  });

  it('fails initialisation when the configuration is invalid', async () => {
    mock = respondSyncOnly(() => jsonResponse(syncBody()));

    TestBed.configureTestingModule({ providers: [provideNexus({ ...testConfig, ttlMs: 0 })] });

    await expect(initialise()).rejects.toThrow(/ttlMs/);
  });
});

/**
 * westyx/nexus/roadmap#131 / #231: an injector destroyed before the initial sync completes cancels
 * the requests instead of leaving them open for the request timeout, and adopts no client.
 */
describe('provideNexus - destroyed during bootstrap', () => {
  /** A peer that never answers, so only the abort can end the request. */
  const never = (): Promise<Response> => new Promise<Response>(() => undefined);

  async function destroyMidBootstrap(registration: EnvironmentProviders): Promise<{
    ready: Promise<NexusClient>;
    registrationState: NexusRegistration;
    done: Promise<unknown>;
  }> {
    const injector = createEnvironmentInjector(
      [registration, ApplicationInitStatus],
      TestBed.inject(EnvironmentInjector),
    );
    const status = injector.get(ApplicationInitStatus) as Bootstrappable;
    const ready = injector.get(NEXUS_CLIENT_READY);
    const registrationState = injector.get(NexusRegistration);
    status.runInitializers();
    const done = status.donePromise.then(
      () => 'resolved',
      (err: unknown) => err,
    );
    await sleep(10);
    injector.destroy();
    return { ready, registrationState, done };
  }

  it('aborts the initial sync and adopts no client', async () => {
    mock = installFetch(never);

    const { ready, registrationState, done } = await destroyMidBootstrap(
      provideNexus({ ...testConfig, requestTimeoutMs: 10_000 }),
    );

    await expect(ready).rejects.toBeInstanceOf(NexusClosedError);
    expect(mock.syncCalls).toHaveLength(1);
    expect(mock.syncCalls[0]!.init?.signal?.aborted).toBe(true);
    await sleep(10);
    expect(await done).toBe('resolved');
    expect(registrationState.client).toBeNull();
    expect(mock.streamCalls).toHaveLength(0);
  });

  it('closes a client that resolves after the injector was destroyed', async () => {
    mock = respondSyncOnly(() => jsonResponse(syncBody()));
    const injector = createEnvironmentInjector(
      [provideNexus(testConfig), ApplicationInitStatus],
      TestBed.inject(EnvironmentInjector),
    );
    const create = NexusClient.create.bind(NexusClient);
    let created: NexusClient | undefined;
    const spy = vi.spyOn(NexusClient, 'create').mockImplementation(async (...args) => {
      created = await create(...args);
      // The host goes away after the core finished, before the registration adopts the client.
      injector.destroy();
      return created;
    });
    try {
      const status = injector.get(ApplicationInitStatus) as Bootstrappable;
      const registrationState = injector.get(NexusRegistration);
      status.runInitializers();
      await status.donePromise.catch(() => undefined);

      expect(created?.isClosed).toBe(true);
      expect(registrationState.client).toBeNull();
      expect(mock.streamCalls).toHaveLength(0);
    } finally {
      spy.mockRestore();
    }
  });

  it('aborts the developer-session fetch and makes no sync', async () => {
    mock = installFetch(never);

    const { ready, registrationState } = await destroyMidBootstrap(
      provideNexus({ requestTimeoutMs: 10_000 }),
    );

    await expect(ready).rejects.toBeInstanceOf(NexusClosedError);
    expect(mock.calls.map((c) => c.url)).toEqual(['/__westyx/session']);
    expect(mock.calls[0]!.init?.signal?.aborted).toBe(true);
    expect(mock.syncCalls).toHaveLength(0);
    expect(registrationState.client).toBeNull();
  });
});

describe('NexusModule.forRoot', () => {
  it('behaves exactly as provideNexus', async () => {
    mock = respondSyncOnly(() => jsonResponse(syncBody()));

    TestBed.configureTestingModule({ imports: [NexusModule.forRoot(testConfig)] });
    await initialise();
    const client = TestBed.inject(NEXUS_CLIENT);
    opened.push(client);

    expect(client).toBeInstanceOf(NexusClient);
    expect(client.getFlag('banner.enabled')).toBe(true);
  });
});
