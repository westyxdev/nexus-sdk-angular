import {
  Injector,
  NgZone,
  PLATFORM_ID,
  isDevMode,
  Signal,
  computed,
  inject,
  runInInjectionContext,
  signal,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import {
  NexusConfigError,
  NexusCoreClient,
  hasBrowserGlobals,
  isDevSessionConfig,
  type NexusConnectionState,
  type NexusCoreConfig,
  type NexusHaltReason,
  type NexusStreamState,
  type NexusSyncError,
  type ResolvedConfig,
  type SyncSnapshot,
} from '../core';
import { SDK_VERSION } from './version';

/**
 * Configuration for the Westyx Nexus Angular SDK.
 *
 * Every option is validated once, when the client is created; an invalid option
 * is rejected with `NexusConfigError` naming the option, the reason and the
 * value, rather than being coerced into something that misbehaves later.
 */
export type NexusConfig = NexusCoreConfig;

/** What the Angular layer supplies to the client beyond the configuration. */
export interface NexusAngularEnvironment {
  /**
   * The application's zone. Change listeners and observer callbacks are invoked
   * inside it, so a signal written from a background sync or a stream event
   * triggers change detection. Background syncs, the stream and every timer run
   * outside it when `runOutsideAngular` is present, so they never hold the
   * application unstable.
   */
  readonly ngZone?: Pick<NgZone, 'run'> & Partial<Pick<NgZone, 'runOutsideAngular'>>;
  /**
   * Whether this is a browser. The live stream is opened only in a browser: a
   * server render has no teardown hook that would close it, so it would hold
   * the response open and leak one connection per rendered request. Defaults to
   * whether a real DOM is present; the registration passes `PLATFORM_ID`.
   */
  readonly isBrowser?: boolean;
  /**
   * Whether this is a development build. A production build refuses the keyless
   * developer session, so blank settings never trust what the page's own origin serves.
   */
  readonly devMode?: boolean;
}

/**
 * The Westyx Nexus Angular SDK client.
 *
 * Holds a TTL cache of the service's configs and feature flags, populated by a
 * single bulk `GET /v1/sync` and kept current by a live event stream, with TTL
 * polling as the fallback.
 *
 * Register it with `provideNexus()` (standalone) or `NexusModule.forRoot()`
 * (NgModule) and read it with `injectNexus()`. Either registration owns the
 * client's lifecycle and closes it when the injector is destroyed.
 *
 * @example
 * ```ts
 * @Component({ selector: 'app-banner', template: `@if (showBanner()) { <aside>…</aside> }` })
 * export class BannerComponent {
 *   private readonly nexus = injectNexus();
 *   readonly showBanner = this.nexus.getFlagSignal('banner.enabled', false);
 * }
 * ```
 */
export class NexusClient extends NexusCoreClient {
  private readonly ngZone: NexusAngularEnvironment['ngZone'];
  private readonly isBrowser: boolean;

  /**
   * Bumped whenever anything observable changes. Every signal this client hands
   * out reads it, which is what makes them re-evaluate.
   */
  private readonly revision = signal(0);

  private freshenTimer: ReturnType<typeof setTimeout> | undefined;

  /**
   * Validates the configuration, performs the blocking initial sync, and
   * returns a ready client.
   *
   * The event stream is not opened here; the registration opens it once the
   * client is in the injector, and closes it on destroy.
   *
   * A config with neither `baseUrl` nor `apiKey` uses the developer session `westyx dev run`
   * serves through the dev server, which exists only in a browser.
   *
   * `signal` belongs to the host: aborting it before the initial sync completes cancels the
   * developer-session fetch and the sync, and no client is created.
   *
   * @throws {NexusConfigError} On any invalid configuration option.
   * @throws {NexusClosedError} When `signal` aborted before the initial sync completed.
   * @throws {NexusInitError} When the initial sync cannot be completed.
   */
  static async create(
    config: NexusConfig,
    environment: NexusAngularEnvironment = {},
    signal?: AbortSignal,
  ): Promise<NexusClient> {
    if (environment.devMode === false && isDevSessionConfig(config)) {
      throw new NexusConfigError(
        'baseUrl',
        'neither baseUrl nor apiKey is set, and the developer session is refused in a ' +
          'production build - set both',
      );
    }
    // PLATFORM_ID decides, not the globals: a server render may polyfill window.
    if (environment.isBrowser === false && isDevSessionConfig(config)) {
      throw new NexusConfigError(
        'baseUrl',
        'neither baseUrl nor apiKey is set, and the developer session is available only in a ' +
          'browser - pass both for server-side rendering',
      );
    }
    const bootstrapConfig =
      config !== null && typeof config === 'object' && !Array.isArray(config)
        ? { ...config, sdkHeader: `angular/${SDK_VERSION}` }
        : config;
    const { resolved, snapshot } = await NexusCoreClient.bootstrap(bootstrapConfig, undefined, signal);
    return new NexusClient(resolved, snapshot, environment);
  }

  private constructor(
    resolved: ResolvedConfig,
    snapshot: SyncSnapshot,
    environment: NexusAngularEnvironment,
  ) {
    super(resolved, snapshot);
    this.ngZone = environment.ngZone;
    this.isBrowser = environment.isBrowser ?? hasBrowserGlobals();

    // One listener drives every signal. Registering it here rather than per
    // signal means a component that asks for twenty flags adds no listeners at
    // all, and there is nothing per-signal to unregister.
    this.subscribe(() => {
      this.revision.update((v) => v + 1);
    });
  }

  // ── Signals ───────────────────────────────────────────────────────────────

  /**
   * A `Signal` for the named feature flag.
   *
   * Reading it participates in the cache's TTL exactly as `getFlag()` does, so a
   * template bound to a signal keeps its data current while the live stream is
   * unavailable.
   *
   * @example
   * ```ts
   * readonly showBanner = this.nexus.getFlagSignal('banner.enabled', false);
   * // template: @if (showBanner()) { <aside>…</aside> }
   * ```
   */
  getFlagSignal(key: string, defaultValue = false): Signal<boolean> {
    this.armFreshening();
    return computed(() => {
      this.revision();
      return this.getFlag(key, defaultValue);
    });
  }

  /**
   * A `Signal` for the named config value.
   *
   * @example
   * ```ts
   * readonly apiUrl = this.nexus.getConfigSignal<string>('api.url');
   * ```
   */
  getConfigSignal<T = unknown>(key: string): Signal<T | undefined> {
    this.armFreshening();
    return computed(
      () => {
        this.revision();
        return this.getConfigAs<T>(key);
      },
      // Each sync parses a fresh snapshot, so an object-valued config changes
      // identity even when the data is identical. Comparing by value keeps a
      // template bound to one from re-rendering on every background sync.
      { equal: sameValue },
    );
  }

  /** A `Signal` for the live stream's state. */
  getStreamStateSignal(): Signal<NexusStreamState> {
    return computed(() => {
      this.revision();
      return this.streamState;
    });
  }

  /**
   * A `Signal` that is `true` while the server is answering HTTP 402.
   *
   * Reads keep working from the cache; the refresh loop slows down rather than
   * stopping, so the banner clears on its own once the invoice is settled.
   */
  getBillingOverdueSignal(): Signal<boolean> {
    return computed(() => {
      this.revision();
      return this.billingOverdue;
    });
  }

  /** A `Signal` that is `true` while the live stream is connected. */
  getStreamConnectedSignal(): Signal<boolean> {
    return computed(() => {
      this.revision();
      return this.streamConnected;
    });
  }

  /**
   * A `Signal` for the moment the current quarantine expires, or `null` when the
   * service is not quarantined.
   */
  getQuarantinedUntilSignal(): Signal<Date | null> {
    return computed(
      () => {
        this.revision();
        return this.quarantinedUntil;
      },
      { equal: (a, b) => a?.getTime() === b?.getTime() },
    );
  }

  /**
   * A `Signal` for the timestamp of the last successful sync.
   *
   * The remaining state - `hasFlag`, `getFlagKeys`, `snapshotRevision` and
   * `isClosed` - has no signal form on purpose: the first two are answered by a
   * flag signal with a default, and the last two describe the client's own
   * lifecycle, which the registration owns rather than a template.
   */
  getSyncedAtSignal(): Signal<Date> {
    return computed(
      () => {
        this.revision();
        return this.syncedAt;
      },
      // `syncedAt` is constructed per call, so the default `Object.is` reports a
      // change on every re-evaluation. The value is the instant, not the object.
      { equal: (a, b) => a.getTime() === b.getTime() },
    );
  }

  /**
   * A `Signal` that is `true` while reads are served from a snapshot the client
   * cannot currently refresh: a halt, a lockdown, a quarantine, an overdue
   * invoice or a switched-off environment. It clears on the next successful sync.
   */
  getDegradedSignal(): Signal<boolean> {
    return computed(() => {
      this.revision();
      return this.degraded;
    });
  }

  /**
   * A `Signal` for why background refresh has stopped, or `null`. One attempt per
   * halt window still runs, so a lifted lockdown or a fixed key recovers by itself.
   */
  getHaltReasonSignal(): Signal<NexusHaltReason | null> {
    return computed(() => {
      this.revision();
      return this.haltReason;
    });
  }

  /**
   * A `Signal` for what the server left out of the last payload, such as a config
   * whose secret is not set. Kept across a 304; it never carries a value.
   */
  getSyncErrorsSignal(): Signal<readonly NexusSyncError[]> {
    return computed(() => {
      this.revision();
      return this.syncErrors;
    });
  }

  /**
   * A `Signal` for the most recent transport, timeout, 5xx, oversized, or
   * invalid-JSON sync error, or `null`.
   */
  getLastSyncErrorSignal(): Signal<Error | null> {
    return computed(() => {
      this.revision();
      return this.lastSyncError;
    });
  }

  /**
   * A `Signal` for overall sync connectivity state (`'online' | 'offline' | 'degraded'`).
   */
  getConnectionStateSignal(): Signal<NexusConnectionState> {
    return computed(() => {
      this.revision();
      return this.connectionState;
    });
  }

  // ── Freshening ────────────────────────────────────────────────────────────

  /**
   * Marks the signals dirty when the snapshot reaches its TTL, so that a read
   * re-reaches the cache's freshness check.
   *
   * A `computed` re-evaluates only when a dependency changes, and the only
   * dependency here is `revision`, which a refresh bumps - so a value first read
   * while the snapshot is fresh would never ask again. This only invalidates:
   * the request still comes from a read, so an application that binds nothing
   * makes no requests. Armed by the first signal handed out, released by
   * `close()`.
   */
  private armFreshening(): void {
    // A server render is a single pass with no timers to release afterwards.
    if (this.freshenTimer !== undefined || this.isClosed || !this.isBrowser) return;
    this.scheduleFreshening(this.freshenDelay());
  }

  /** When the snapshot reaches the TTL, or a TTL away while a refresh is pending. */
  private freshenDelay(): number {
    const ttl = this.resolved.ttlMs;
    // Floored at zero: a clock stepped back would otherwise push the tick past the TTL.
    const age = Math.max(0, Date.now() - this.syncedAt.getTime());
    return age < ttl ? ttl - age : ttl;
  }

  private scheduleFreshening(delayMs: number): void {
    this.freshenTimer = this.outside(() =>
      setTimeout(() => {
        this.freshenTimer = undefined;
        // A connected stream pushes its own changes, and the core lengthens the
        // effective TTL while it is up, so a bump there would only cost work.
        if (!this.streamConnected) {
          this.runInHostContext(() => {
            this.revision.update((v) => v + 1);
          });
        }
        // Change detection inside the bump can destroy the owner, and close() found no timer to clear.
        if (this.isClosed) return;
        this.scheduleFreshening(this.freshenDelay());
      }, delayMs),
    );
  }

  override close(): void {
    if (this.freshenTimer !== undefined) {
      clearTimeout(this.freshenTimer);
      this.freshenTimer = undefined;
    }
    super.close();
  }

  // ── Zone isolation ────────────────────────────────────────────────────────
  // Every core fetch and timer is started from one of these, and zone.js binds a task to the zone
  // current when it is scheduled. `evaluateAB` stays in the caller's zone: it is awaited, not background.

  override getConfig(key: string): unknown {
    return this.outside(() => super.getConfig(key));
  }

  override getFlag(key: string, defaultValue = false): boolean {
    return this.outside(() => super.getFlag(key, defaultValue));
  }

  override hasFlag(key: string): boolean {
    return this.outside(() => super.hasFlag(key));
  }

  override getFlagKeys(): string[] {
    return this.outside(() => super.getFlagKeys());
  }

  override sync(): Promise<void> {
    return this.outside(() => super.sync());
  }

  override connectStream(): void {
    this.outside(() => {
      super.connectStream();
    });
  }

  private outside<T>(fn: () => T): T {
    const zone = this.ngZone;
    return zone?.runOutsideAngular ? zone.runOutsideAngular(fn) : fn();
  }

  // ── Extension points ──────────────────────────────────────────────────────

  /**
   * Re-enters the Angular zone so a signal written from a background sync or a
   * stream event triggers change detection. Without a zone - a zoneless
   * application - the call runs inline, which is correct there: signal writes
   * schedule their own change detection.
   */
  protected override runInHostContext(fn: () => void): void {
    if (this.ngZone) this.ngZone.run(fn);
    else fn();
  }

  protected override isStreamingSupported(): boolean {
    return this.isBrowser && super.isStreamingSupported();
  }
}

/**
 * Structural equality for config values, `bigint` included. They are frozen and acyclic, and the
 * core drops a config nested past 64 levels, so the recursion is bounded. A false negative only
 * costs the re-render that would happen without this.
 */
function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a)) {
    return Array.isArray(b) && a.length === b.length && a.every((item, i) => sameValue(item, b[i]));
  }
  if (Array.isArray(b)) return false;
  const aRecord = a as Record<string, unknown>;
  const bRecord = b as Record<string, unknown>;
  const keys = Object.keys(aRecord);
  return (
    keys.length === Object.keys(bRecord).length &&
    keys.every((k) => Object.hasOwn(bRecord, k) && sameValue(aRecord[k], bRecord[k]))
  );
}

/**
 * Builds the environment from the current injection context.
 *
 * Called by `provideNexus()` and `NexusModule.forRoot()`; exported so an
 * application that constructs the client itself can supply the same wiring.
 */
export function nexusEnvironmentFromInjector(injector: Injector): NexusAngularEnvironment {
  return runInInjectionContext(injector, () => ({
    ngZone: inject(NgZone),
    isBrowser: isPlatformBrowser(inject(PLATFORM_ID)),
    devMode: isDevMode(),
  }));
}
