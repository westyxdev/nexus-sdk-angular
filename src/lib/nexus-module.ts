import {
  ApplicationInitStatus,
  DestroyRef,
  EnvironmentProviders,
  InjectionToken,
  Injector,
  ModuleWithProviders,
  NgModule,
  inject,
  makeEnvironmentProviders,
  provideAppInitializer,
  provideEnvironmentInitializer,
} from '@angular/core';
import { NexusClosedError, NexusConfigError } from '../core';
import { NexusClient, type NexusConfig, nexusEnvironmentFromInjector } from './nexus-client';
import { NexusDuplicateRegistrationError, NexusNotInitializedError } from './nexus-errors';
import { NEXUS_CLIENT, NEXUS_CLIENT_READY } from './nexus-tokens';

/**
 * One entry per registration in the same injector. A child injector with its own
 * `ApplicationInitStatus` (a server render, a micro-frontend) shadows the token
 * rather than extending it, so it still sees a single entry.
 */
export const NEXUS_REGISTRATIONS = new InjectionToken<true[]>('NEXUS_REGISTRATIONS');

/** The client as a promise, with the settlers the registration keeps. */
interface PendingClient {
  readonly promise: Promise<NexusClient>;
  readonly settle: (client: NexusClient) => void;
  readonly fail: (reason: unknown) => void;
}

/**
 * Built by the provider factory rather than by the registration's constructor: a
 * constructor cannot await, so asynchronous work started there has no caller to
 * report a failure to.
 */
function pendingClient(): PendingClient {
  let settle!: (client: NexusClient) => void;
  let fail!: (reason: unknown) => void;
  const promise = new Promise<NexusClient>((resolve, reject) => {
    settle = resolve;
    fail = reject;
  });
  // Nothing is obliged to await the token, and a rejection nobody handles is an
  // unhandled rejection.
  promise.catch(() => undefined);
  return { promise, settle, fail };
}

/**
 * The registration's state, held per environment injector.
 *
 * A server render calls `provideNexus()` once - `appConfig` is a module constant -
 * and bootstraps every request from that one value, so anything kept in the call's
 * closure is shared by every concurrent render. Angular instantiates this once per
 * injector that resolves it, which is the lifetime the client and its readiness
 * promise need.
 */
export class NexusRegistration {
  client: NexusClient | null = null;

  constructor(private readonly pending: PendingClient) {}

  get ready(): Promise<NexusClient> {
    return this.pending.promise;
  }

  resolve(client: NexusClient): void {
    this.client = client;
    this.pending.settle(client);
  }

  /** A no-op once the client has been handed out. */
  reject(reason: unknown): void {
    this.pending.fail(reason);
  }
}

/**
 * Creates the client before the application renders and provides it to the
 * injector.
 *
 * The initial sync runs as an application initializer, so the first component to
 * read a flag reads a populated cache rather than a default it will immediately
 * replace. The client is closed when the environment injector is destroyed,
 * which releases the live stream, every pending timer and every listener.
 *
 * The client belongs to the injector, not to this call, so one returned value can
 * register any number of injectors - which is what a server render does with an
 * `appConfig` constant - and each gets its own client and its own teardown.
 *
 * Register it where application initializers run: the application providers, or
 * an injector that brings its own `ApplicationInitStatus`. A lazy route's injector
 * is created after bootstrap, runs no initializer and inherits the root client, so
 * a registration there throws `NexusConfigError`.
 *
 * @example
 * ```ts
 * // app.config.ts
 * export const appConfig: ApplicationConfig = {
 *   providers: [
 *     provideNexus({
 *       baseUrl: 'https://blue-ocean-a5rx7.westyx.dev',
 *       apiKey: 'wxp_...',
 *     }),
 *   ],
 * };
 * ```
 */
export function provideNexus(config: NexusConfig): EnvironmentProviders {
  // The configuration is the one thing that is shared on purpose: it is a literal
  // describing the same service for every injector this value registers.
  return makeEnvironmentProviders([
    // A factory: the instance is per injector rather than per call, and the
    // promise is built outside the constructor.
    {
      provide: NexusRegistration,
      useFactory: (): NexusRegistration => new NexusRegistration(pendingClient()),
    },
    { provide: NEXUS_REGISTRATIONS, multi: true, useValue: true },
    // Runs when the injector is created. Its initializers having already run means
    // it was created after bootstrap, so the initializer below would never run.
    provideEnvironmentInitializer(() => {
      if (!inject(ApplicationInitStatus).done) return;
      const err = new NexusConfigError(
        'provideNexus',
        'must be in the application providers (or an injector with its own ' +
          'ApplicationInitStatus); a lazy route inherits the root client',
      );
      inject(NexusRegistration).reject(err);
      throw err;
    }),
    provideAppInitializer(async () => {
      // Before anything is created: the token the second registration would win
      // is the same one, so the first client would be unreachable while holding
      // a live stream for the application's lifetime.
      if (inject(NEXUS_REGISTRATIONS).length > 1) {
        const err = new NexusDuplicateRegistrationError();
        inject(NexusRegistration).reject(err);
        throw err;
      }

      const registration = inject(NexusRegistration);
      const injector = inject(Injector);
      const destroyRef = inject(DestroyRef);

      // Registered before the initial sync is awaited, not after. An injector can
      // be destroyed while the sync is still in flight - a navigation away during
      // startup, a failed bootstrap, a test that tears down - and a hook
      // registered afterwards would be registered on an injector that no longer
      // accepts one, leaving the client running with nothing able to close it.
      let destroyed = false;
      const bootstrapping = new AbortController();
      destroyRef.onDestroy(() => {
        destroyed = true;
        // Cancels an initial sync or developer-session fetch still in flight.
        bootstrapping.abort();
        registration.client?.close();
        registration.client = null;
        // Before the client is handed out this stops an initializer awaiting the
        // token from hanging on a bootstrap that failed.
        registration.reject(new NexusClosedError());
      });

      let client: NexusClient;
      try {
        client = await NexusClient.create(
          config,
          nexusEnvironmentFromInjector(injector),
          bootstrapping.signal,
        );
      } catch (err: unknown) {
        // The application went away; the destroy hook has already rejected the token.
        if (destroyed) return;
        registration.reject(err);
        throw err;
      }

      if (destroyed) {
        // The application went away while the sync was running.
        client.close();
        return;
      }

      registration.resolve(client);
      client.connectStream();
    }),
    {
      provide: NEXUS_CLIENT,
      useFactory: (): NexusClient => {
        const client = inject(NexusRegistration).client;
        if (!client) throw new NexusNotInitializedError();
        return client;
      },
    },
    {
      provide: NEXUS_CLIENT_READY,
      useFactory: (): Promise<NexusClient> => inject(NexusRegistration).ready,
    },
    // An alias, not a second instance: `inject(NexusClient)` is what an Angular
    // developer writes first, and it must reach the one client the token holds.
    { provide: NexusClient, useExisting: NEXUS_CLIENT },
  ]);
}

/**
 * The NgModule form, for applications that are not on standalone APIs.
 *
 * Behaves exactly as `provideNexus()`; import it once, in the root module.
 *
 * @example
 * ```ts
 * @NgModule({
 *   imports: [
 *     NexusModule.forRoot({
 *       baseUrl: 'https://blue-ocean-a5rx7.westyx.dev',
 *       apiKey: 'wxp_...',
 *     }),
 *   ],
 * })
 * export class AppModule {}
 * ```
 */
@NgModule({})
export class NexusModule {
  static forRoot(config: NexusConfig): ModuleWithProviders<NexusModule> {
    return {
      ngModule: NexusModule,
      providers: [provideNexus(config)],
    };
  }
}
