# Changelog

## [0.23.0] - 2026-12-28

Shared core `@westyx-nexus/sdk-internal` `0.25.0`. Both packages share the version (`@westyx-nexus/openfeature-provider-angular` requires `@westyx-nexus/sdk-angular` `>=0.23.0`).

### Added
- Transport sync error observability: `getLastSyncErrorSignal()`, `getConnectionStateSignal()`, and re-exported `NexusConnectionState` (`'online' | 'offline' | 'degraded'`). `degraded` remains strictly server-refusal-only.

### Fixed
- Transport and oversized-response sync failures now notify `subscribe()` listeners and hold background reads during retry backoff (`syncRetryAfter`) and the oversized-response window.

## [0.22.0] - 2026-12-23

Shared core `@westyx-nexus/sdk-internal` `0.24.0`.

### Added
- Keyless developer sessions accept the relative `/__westyx/api` endpoint, for `westyx dev run` against a `wxnet`-tunneled Nexus instance.

## [0.21.3] - 2026-12-10

### Changed
- Publish to npmjs.com through OIDC Trusted Publishing; no runtime changes.

## [0.21.2] - 2026-11-30

### Changed
- Migrated repository to GitHub (`westyxdev/nexus-sdk-angular`) and published `@westyx-nexus/sdk-angular` and `@westyx-nexus/openfeature-provider-angular` to npmjs.com.

## [0.21.1] - 2026-11-27

Shared core `sdk-internal` `0.22.3`.

### Added
- Send `X-Nexus-SDK: angular/<version>` telemetry header on `/v1/sync`, `/v1/flags/evaluate-ab`, and `/v1/stream` requests.

## [0.21.0] - 2026-11-25

Shared core `sdk-internal` 0.22.2. `@westyx-nexus/openfeature-provider-angular` 0.21.0 requires
`@westyx-nexus/sdk-angular` `>=0.21.0` and `@openfeature/web-sdk` `^1.10.0` (now a peer dependency).
Upgrade notes: `baseUrl` must be `https:` except for loopback hosts; `provideNexus()` in a lazy
route's injector now throws `NexusConfigError` (register it in the application providers); a
production build refuses the keyless developer session.

### Added
- `getDegradedSignal()`, `getHaltReasonSignal()`, `getSyncErrorsSignal()`; exports
  `NexusHaltReason`, `NexusSyncError`, `ConfigEntry`, `FlagEntry`, `HALT_RETRY_INTERVAL_MS`.
- `NexusClient.create(config, environment?, signal?)`; `NexusAngularEnvironment.devMode`.

### Fixed
- Background syncs, the stream and timers run outside the Angular zone, so `isStable` is reached.
- Object-valued config signals compare structurally and no longer throw on a `bigint`.
- `isBrowser` defaults to whether a DOM is present; status signals no longer arm the freshening timer.
- `injectNexus()` read before initialisation can be retried; a duplicate registration rejects
  `NEXUS_CLIENT_READY`; destroying the injector cancels the initial sync and the developer-session
  fetch and adopts no client.
- Halt and throttle on 423 and permanent refusals, one deadline across headers and body, bounded
  timers and quarantine, typed and validated `/v1/sync`, deeply frozen config values, fetch isolation
  and loopback-only `http:` (shared core).
- OpenFeature provider: `domainScoped`, `Stale` / `Ready`, reason `STALE` while degraded,
  `ConfigurationChanged` once per revision after the targeted refresh, synchronous `onContextChange`
  when nothing is fetched, abortable `evaluate-ab`, attribute-aware targeted lookup,
  `FLAG_NOT_FOUND` with reason `ERROR`.

### Changed
- CI: publish needs every verify job, a trivy scan and the bridge's peer-floor job; the bridge is
  published after the SDK; immutable installs; strict `vX.Y.Z` tags; blocking SonarQube. Vitest 4,
  jsdom 29.

## [0.20.0] - 2026-11-19

- **HTTP 423 `service_locked`:** exports `NexusServiceLockedError` and `FALLBACK_REASON_SERVICE_LOCKED`; stops SSE reconnects immediately and halts background sync retries until an explicit sync succeeds.
- **OpenFeature provider:** suppresses repeated `evaluate-ab` requests while the service is locked down, serving the cached snapshot as `STALE`.

## [v0.19.2] - 2026-11-12

### Fixed

- While the environment is switched off, the OpenFeature provider stops calling `evaluate-ab`: a 403
  `environment_disabled` keeps the targeted values it already had, logs one warning, and holds every
  further request - for any identity - for the `addonSuppressionMs` window; a successful evaluation
  clears it. It sent a new request for every new identity or context (shared core `0.20.1`).

### Changed

- CI images pinned to patch tags; the default image is Node 26.
- `@westyx-nexus/openfeature-provider-angular` requires `@westyx-nexus/sdk-angular` `>=0.19.2`

## [v0.19.1] - 2026-11-11

### Fixed

- The freshening timer ticks when the snapshot reaches the TTL rather than a fixed TTL after the
  previous tick, so a bound signal refreshes once per TTL even when a sync takes longer than the read
  that follows a tick (it refreshed every other TTL)
- `@westyx-nexus/openfeature-provider-angular` requires `@westyx-nexus/sdk-angular` `>=0.19.1`

## [v0.19.0] - 2026-11-11

### Added

- `NexusEnvironmentDisabledError` for HTTP 403 `environment_disabled`; while it holds, the refresh
  waits five minutes between attempts and the stream moves to the polling schedule with
  `onFallback('environment-disabled')` (`FALLBACK_REASON_ENVIRONMENT_DISABLED`), counting no failure
- `NexusApiError` with `status` and `code` for any status with no dedicated class
- The `client ready` log record carries `config_keys` and `flag_keys` (names, never values)
- CI runs the suite on Node 20, 22, 24 and 26

### Changed

- A 403 outside AB evaluation, and any other unmapped non-5xx status, throws `NexusApiError` instead
  of a plain `NexusError`
- `@westyx-nexus/openfeature-provider-angular` requires `@westyx-nexus/sdk-angular` `>=0.19.0`

## [v0.18.0] - 2026-10-02

### Added

- A configuration with neither `baseUrl` nor `apiKey` uses the developer session `westyx dev run`
  serves at `/__westyx/session`
- `NexusDevSessionError`

### Changed

- `baseUrl` and `apiKey` are optional together; exactly one of them is still a `NexusConfigError`
- A keyless configuration in a server render is a `NexusConfigError`

## [v0.17.0] - 2026-08-30

### Removed

- **Breaking: `getSecret()` removed**, along with `NexusPublicKeyError` and
  `NexusSecretNotFoundError`. This SDK only ever holds a public key, and the backend
  never sends a secret to one, so the method could only ever throw. Configs and
  flags are unaffected; secrets belong in a backend SDK.

## [v0.16.0] - 2026-08-13

### Fixed

- **The client belongs to the injector that registered it.** `provideNexus()` returns a
  value that can register any number of environment injectors - which is what a
  server-rendered application does, since `appConfig` is built once and every request
  bootstraps from it - and each injector now gets its own client, its own
  `NEXUS_CLIENT_READY` promise and its own teardown. Previously one injector's destroy
  could close a client another was still rendering with, whose `sync()` then threw
  `NexusClosedError`, and `NEXUS_CLIENT_READY` settled with whichever client was created
  first. Reads were unaffected, so a server-rendered page produced correct output
  throughout. Nothing changes for a browser application, which has one injector.

### Changed

- **The OpenFeature provider moves to `v0.16.0`**, with its peer range on this package
  raised to `>=0.16.0`. The provider is registered from an application initializer that
  awaits `NEXUS_CLIENT_READY`, so on a server it has to be the promise belonging to the
  request being rendered.

## [v0.15.0] - 2026-08-11

Shared browser core `v0.17.0`. Two changes to how the live stream behaves when it
cannot be established.

### Added

- **A stream that never connects is announced once.** A client that gives up before
  its first successful connection reports it through the configured logger, or on
  `console.warn` when no logger was supplied. Reads keep succeeding on the TTL and
  the default logger discards every level, so this state previously left no trace:
  the application looked healthy and its values never changed. A connection lost
  *after* connecting is not announced this way - `getStreamConnectedSignal()` and
  the stream observer report that.

### Changed

- **The OpenFeature provider moves to `v0.15.0`**, with its peer range on this
  package raised to `>=0.15.0`. A provider paired with an older SDK would resolve
  a client that does not report an unestablished stream.
- **The stream request sends only the API key and `Accept`.** It also sent
  `Cache-Control: no-cache`, which is not a CORS-safelisted request header, so a
  browser sends it only when the deployment's `Access-Control-Allow-Headers` names
  it - while the response's own `Cache-Control: no-cache` is what keeps the stream
  uncached. One fewer name a CORS configuration has to allow, and no change to what
  the server does.

## [v0.14.0] - 2026-08-11

The round-3 audit of this SDK. One behavioural fix a consumer will notice, one
relocation that is a breaking change, and a wiring correction in the documented
OpenFeature sample.

### Breaking

- **`evaluateABStream` moved to the `@westyx-nexus/sdk-angular/rxjs` entry point and
  is now a function rather than a method.** Change
  `this.nexus.evaluateABStream(keys, userId, attributes)` to
  `evaluateABStream(this.nexus, keys, userId, attributes)`, imported from
  `@westyx-nexus/sdk-angular/rxjs`. `rxjs` is declared as an optional peer
  dependency, and the primary entry point no longer imports it: a consumer who does
  not use the RxJS-shaped API ships 6 366 fewer bytes (2 147 gzipped) of this
  package. `evaluateAB`, the promise-shaped call, is unchanged and still on the
  client.

### Fixed

- **A flag or config signal now keeps refreshing on the TTL when the live stream is
  unavailable.** A signal first read while the snapshot was still fresh - which is
  every signal in an application using `provideNexus`, because its initial sync
  completes before the first render - never re-read afterwards, so its value was
  frozen for the life of the page whenever the stream could not be established.
  Measured: 30 reads over 10 TTL periods produced 0 refreshes, against 10 for the
  same client's `getFlag()`. The registration now invalidates the signals when the
  snapshot reaches its TTL; the request itself still comes from a read, so an
  application that binds no signal makes no requests.
- **The documented OpenFeature registration works.** It taught
  `inject(NexusClient)`, which failed with `NG0201`, and even with the class
  provided it would have run before `provideNexus`'s own initializer had finished -
  Angular starts every application initializer before awaiting any of them. Await
  the new `NEXUS_CLIENT_READY` token instead; `inject(NexusClient)` now also
  resolves, as an alias of `NEXUS_CLIENT`, for everything outside bootstrap.
- **A second `provideNexus()` in one injector is refused** with
  `NexusDuplicateRegistrationError` instead of silently creating a second client
  that nothing could reach while it held a live stream open. A child injector
  registering its own client is unaffected.
- **Reading the client before initialisation throws `NexusNotInitializedError`**, a
  `NexusError` subclass, rather than a bare `Error` no consumer could catch by type.
- **An object-valued config signal and `getSyncedAtSignal()` no longer report a
  change when their value is unchanged.** Each sync parses a fresh snapshot and
  `syncedAt` is constructed per read, so both changed identity on every
  re-evaluation and re-rendered whatever was bound to them.

### Added

- `getStreamConnectedSignal()` and `getQuarantinedUntilSignal()`, for a connection
  indicator and a quarantine banner.
- `NEXUS_CLIENT_READY` - the client as a promise that settles when the registration's
  initial sync completes.

## [v0.13.0] - 2026-08-06

A numeric-exactness fix in the OpenFeature bridge; the SDK package is unchanged
apart from the version.

### Changed

- **An object or array evaluation carries an integer beyond `Number.MAX_SAFE_INTEGER`
  as its exact decimal string.** The client decodes such an integer losslessly as a
  `bigint`, and OpenFeature's `JsonValue` has no `bigint` member, so a resolved value
  holding one threw from `JSON.stringify`. Inside a composite resolution the field is
  now the string of its digits - at any depth, in objects and arrays alike; parse it
  with `BigInt(value)` where the magnitude matters. Everything else is untouched:
  ordinary numbers stay numbers, and a config without such an integer resolves to the
  identical object as before. The scalar number resolution still answers
  `TYPE_MISMATCH` for the same value, deliberately - there the caller asked for a
  `number` and cannot have one exactly, while the object exists and failing the whole
  structure over one field would lose the rest of it.

## [v0.12.1] - 2026-08-04

A targeting fix in the OpenFeature bridge, and the accessor the bridge needs to
make it.

### Fixed

- **The bridge no longer re-fetches targeted values, or announces a configuration
  change, for a client notification that changed no configuration.** `subscribe`
  fires for everything observable - a stream state transition, a 304, the billing
  and quarantine flags - as a status indicator needs. The bridge acted on all of
  them, so every stream connect, reconnect and fall-back-to-polling cost one
  `evaluate-ab` round trip per user and re-rendered every component bound to a flag,
  for a change that had not happened.
- **`TargetingStore.clear()` now voids a refresh that was requested but has not yet
  issued its request**, so a provider closed immediately after triggering one holds
  no identity afterwards. The refresh runs its request from a microtask, so the clear
  landed first and the run then wrote a targeting key into a store that had just been
  emptied.

### Added

- `NexusClient.snapshotRevision` - how many times the snapshot's *contents* have been
  replaced. `subscribe` cannot answer whether the configuration changed, and this is
  what distinguishes that from a stream state transition or a 304.

### Changed

- The bridge's `require` and `import` conditions in the export map name their own type
  entry points, so types resolve correctly for a CommonJS consumer. `engines.node`
  and `sideEffects` are declared, and the published package shape is checked in CI.
- The bridge's peer range on this SDK is `>=0.12.1`: it reads `snapshotRevision`,
  which earlier versions do not carry. A CI job now asserts that the peer floor is the
  version being released.
- The bridge's targeting store and provider options are compiled in from the
  repository where they are written and tested, rather than kept as a copy here. Four
  provider packages resolve one contract against that store; three of them held
  byte-identical hand-kept copies with nothing checking that they stayed identical.

## [v0.12.0] - 2026-08-03

Per-user targeting in the OpenFeature provider, and a set of resolution fixes in
it. The SDK itself gains the two accessors the provider needed.

### Added

- **Per-user targeting in `@westyx-nexus/openfeature-provider-angular`.** When the
  evaluation context carries a `targetingKey`, a boolean evaluation answers with
  the flag's value for that user - AB tests, cohort rules and percentage rollouts
  apply - and reports `TARGETING_MATCH`. The provider fetches when the context
  changes and when the client reports a configuration change, so an evaluation
  stays a synchronous local read; one round trip covers every flag in the
  snapshot. An evaluation with no targeting key is unchanged.
- `NexusProviderOptions` for the provider: `logger` (where its diagnostics go) and
  `addonSuppressionMs` (how long it stops asking after the service reports the AB
  Testing add-on inactive).
- `NexusClient.hasFlag(key)` - whether the service defines a flag at all, which
  `getFlag` cannot express, and `NexusClient.getFlagKeys()` - every flag key in the
  current snapshot.

### Changed

- **Breaking:** `evaluateAB()` and `evaluateABStream()` take
  `Record<string, string>` attributes rather than `Record<string, unknown>`. The
  endpoint's request type has always been string-to-string and answers anything
  else with a 400, so a call passing a number or a boolean was already failing at
  runtime; it is now a compile error.
- The provider's peer range on this SDK is `>=0.12.0`, because it uses the two new
  accessors.

### Fixed

- A boolean evaluation of a flag the service does not define reports `DEFAULT` with
  `FLAG_NOT_FOUND` instead of the caller's default with a `STATIC` reason, which was
  indistinguishable from a flag that exists and is off.
- A number resolution rejects a value that is not a number with `TYPE_MISMATCH`. A
  boolean, a numeric string, an empty string and an empty array were converted:
  `Number(true)` is 1 and `Number("")` and `Number([])` are both 0, so a
  confident-looking value came back as a successful resolution.
- A config value of JSON `null` is reported as `FLAG_NOT_FOUND` on every resolution
  type. Only `undefined` was checked, so a null reached the number path and
  resolved as 0.
- A config integer above 2^53 - decoded as a `bigint`, losslessly - is reported as
  `TYPE_MISMATCH` on a number resolution rather than rounded into a `number`.
- A type mismatch names the type that arrived, so the message is actionable without
  opening the configuration.

## [v0.11.0] - 2026-07-30

Rebuilt on a core shared with the React and Vue SDKs. The core is compiled into
this package, so installation is unchanged: one package, one registry.

### Added

- `getConfigSignal()`, `getStreamStateSignal()`, `getBillingOverdueSignal()` and
  `getSyncedAtSignal()`.
- `requestTimeoutMs`, `streamConnectTimeoutMs` and `streamIdleTimeoutMs` options.
- `NexusConfigError`, `NexusResponseTooLargeError`, `NexusClosedError` and
  `NexusServerError` to the public API.
- `NexusClient.close()`, which is final: it releases the stream, every timer and
  every listener. `provideNexus()` calls it when the injector is destroyed.

### Changed

- **The peer range is now `>=20.0.0`.** Angular 17, 18 and 19 have reached end of
  support upstream; the floor is the oldest release Angular itself still supports,
  and both ends of the range are exercised in CI.
- `provideAppInitializer()` replaces `APP_INITIALIZER`, deprecated in Angular 19.
- Signal reads participate in the cache's TTL, so a component bound to a signal
  keeps its data current.
- The stream's failure counter is owned by the disconnect path, so three
  consecutive failures reach the polling fallback and the backoff advances.
- Configuration is validated once at construction. `ttlMs: 0` and an empty
  `sseReconnectCooldown` array are rejected rather than coerced into a zero delay.
- `NexusLogger` methods take `(message, fields?)`; values travel in `fields`.
- `evaluateAB()` returns a promise and takes an optional `AbortSignal`;
  `evaluateABStream()` is the `Observable` form and aborts on unsubscribe.
- Reconnection backoff is jittered.
- Tested against Angular 20 and 22, on Node 20, 22 and 24.

### Removed

- `evaluateABPromise()`, replaced by `evaluateAB()`.

### Fixed

- Every HTTP request carries a deadline. A request that never settles no longer
  holds the in-flight guard, which previously stopped background refresh for the
  life of the page.
- Refreshes are coalesced and ordered. Concurrent triggers share one request, and
  a slow response is never applied over a newer snapshot.
- A successful sync clears the billing state, including a `304 Not Modified`.
- Integers above 2^53 are decoded losslessly as `bigint`. Values of that size were
  previously rounded; check any config value holding an id, an amount in minor
  units, or a nanosecond timestamp.
- Teardown releases the retry timer of a failed sync along with the stream.
- The response body is bounded; exceeding the cap raises
  `NexusResponseTooLargeError` rather than parsing a truncated document.
- HTTP 429 is handled identically on every endpoint, including `evaluate-ab`,
  honouring `Retry-After` and quarantine windows.
- The stream carries a connect deadline and a liveness deadline that every
  received byte resets.

### Security

- A public key (`wxp_`) is required; any other key is rejected at construction,
  and the rejection message carries the key's prefix rather than its material.
- Requests are issued with `redirect: 'error'`, so a credential-bearing request is
  never replayed against an endpoint the caller did not address.

## [v0.10.0] - 2026-07-05

- Version alignment across the Westyx Nexus SDK suite.

## v0.8.0 - 2026-06-16

### Added
- `subscribe(listener)` method on `NexusClient` for non-Angular consumers (e.g. the OpenFeature bridge). Returns an unsubscribe function. The listener is called after every snapshot replacement (both TTL poll and SSE push).
- `@westyx-nexus/openfeature-provider-angular` sub-package: OpenFeature bridge provider that wraps an existing `NexusClient` - no second SSE connection opened. Install separately; see the README for usage.

### Breaking changes
None.

## [v0.6.2] - 2026-06-13

### Fixed
- **SSE events were silently ignored, breaking all live updates.** The stream parser required a space after the colon in event lines (`event: flag.toggled`), but the Nexus backend (Gin `c.SSEvent`) emits them without one (`event:flag.toggled`), which is equally valid per the SSE specification - the space is optional. As a result the SDK recognized no events, never ran the event-triggered sync, and `getFlagSignal()` never updated after the initial sync. The parser now matches on `event:` and trims the optional space, identical to the React, Vue, and Node SDKs. Added a regression test that feeds a no-space `event:flag.toggled` frame and asserts the triggered sync runs.

### Breaking changes
None.

## [v0.6.1] - 2026-06-13

### Added
- **`getFlagSignal(key, defaultValue): Signal<boolean>`** - reactive Angular Signal for feature flags. The signal is backed by a monotonic version counter bumped inside `NgZone` after every snapshot replacement (TTL poll or SSE push), so components and `computed()` expressions that read the signal re-evaluate automatically - no manual subscription, `subscribe()`, or `effect()` boilerplate needed.

### Breaking changes
None.

## [v0.6.0] - 2026-06-11

### Added
- **SSE reconnect after polling fallback (R8)** - after the SSE stream falls back to TTL polling (3 consecutive transport errors, or a non-quarantine 429 with no `Retry-After`), the SDK now schedules an automatic reconnect attempt instead of staying on polling indefinitely. The delay schedule is controlled by `sseReconnectCooldown`, expressed in **minutes** (default `[5, 10, 20, 40, 60]`; accepts a single number or an array, advancing one step per attempt and holding at the last value). When the timer fires, the failure counter resets and `connectStream()` is called again.
- **`DestroyRef` teardown** - the client disconnects the stream and clears all pending timers on injector destruction.

### Fixed
- Defensive timer guards so a pending reconnect timer is cleared before a new one is scheduled; `pollingReconnectAttempts` resets on a successful connect.

### Breaking changes
None.

## [v0.4.1] - 2026-06-03

### Security
- **SSE API key moved out of URL**: the stream connection now uses `X-Nexus-API-Key` header instead of `?key=<apiKey>` query parameter, eliminating exposure in server access logs, browser history, and proxy logs.
- **SSR crash fixed**: `connectStream()` is now skipped in server-side rendering and Node.js environments (detected via Angular's `PLATFORM_ID`, injected by `provideNexus()` / `NexusModule.forRoot()`).
- Raw server response body removed from non-`NexusServerError` error messages to prevent credential leakage to external telemetry.
- `NexusSecretNotFoundError` message truncates the key name to 128 characters.
- `tslib` runtime dependency pinned to an exact version to prevent silent supply-chain upgrades.

### Added
- **`NexusTimeoutError`** - new public error class thrown when a `sync` or `evaluate-ab` HTTP request exceeds the 30-second timeout. The `operation` field (`'sync'` | `'evaluate-ab'`) identifies which call timed out. `NexusTimeoutError` propagates directly from `NexusClient.create()` without being wrapped in `NexusInitError`.
- **30-second fetch timeout** on `/sync` and `/flags/evaluate-ab` calls. The timeout fires a typed `NexusTimeoutError` instead of hanging indefinitely; streaming connections are intentionally not time-bounded.
- **SSE buffer cap** - the in-memory line buffer is capped at 64 KiB; a misbehaving server that sends data without newlines triggers an automatic reconnect rather than unbounded memory growth.
- **CI test stage** - a `test` stage now runs before `build` on every MR push and `main` branch push, so the test suite always executes before a publish can happen.
- **Publish guard** - the `publish:npm` CI job verifies the tag commit is reachable from `origin/main`, refusing to publish packages built from feature or fix branches.

### Fixed
- `provideNexus()` module-level `_client` singleton replaced with a closure-local variable, preventing state leakage across parallel test runs and micro-frontend instances.
- `NexusModule.forRoot()` return type corrected to `ModuleWithProviders<NexusModule>`.
- `disconnectStream()` now cancels `syncRetryTimer` in addition to `streamReconnectTimer` and resets `syncAttempt`, so the next session always starts with a clean backoff state.
- `streamFailedAttempts` reset at the top of `connectStream()` so a manual reconnect after the 3-error fallback actually schedules a retry instead of immediately falling back again.
- `NexusBillingError` and `NexusQuarantinedError` no longer logged as unexpected background sync failures in `ensureFresh()`.
- `validateApiKey()` presence guards moved before key-format check; uses `NexusLogger` instead of `console.warn`.
- `response.json()` responses validated for expected shape before use in `fetchSnapshot` and `evaluateAB`.
- `detectedKeyType` getter and `detectKeyType()` return `'sk' | 'pk'` union instead of `string`.
- `SyncSnapshot.keyType` narrowed to the `KeyType` union.
- `platformId` field typed as `string` (was `object`); SSR guard comparison is now direct without unsafe double-cast.
- `sync()` triggered by SSE events now checks `isSyncing` guard to avoid a redundant concurrent HTTP call when a background sync is already in flight.
- `onDisconnected` observer callback now fires only after a successful connection (`streamActive === true`) - not during the HTTP connect phase.
- `AbortSignal.any()` fallback relays the caller's cancellation signal to the timeout controller on older runtimes (Node < 20, Safari < 17), so unsubscribing from `evaluateAB()` correctly cancels the in-flight request.
- `NexusTimeoutError` false positive fixed: a deliberate `evaluateAB()` cancellation on older runtimes no longer incorrectly reports itself as a timeout.
- Buffer overflow exit now passes the overflow error to `handleFetchStreamError` with the correct label instead of "stream closed by server".
- `NexusServerError` removed from the public API exports (internal-only error; consumers use the typed errors thrown by the SDK).

### CI / Tooling
- `vitest` upgraded to `^3.0.0`.
- `peerDependencies` set to `>=17.0.0` (Angular 17+ minimum; SDK uses only stable DI primitives available since Angular 14.2).
- Pipeline trigger regex hardened with end anchor (`$`).
- Manual `declare const` stubs removed from spec files; vitest globals used directly.
- 44 tests across 6 spec files (was 18).

### Additional fixes (post-release scan)
- `validateApiKey()` uses `warn?.()` instead of `warn!()` to prevent `TypeError` when a consumer's custom logger omits the optional `warn` method.
- `response.text()` calls in sync error paths capped at 64 KiB to prevent unbounded memory accumulation from unexpectedly large server responses.
- `NexusServerError.bodySnippet` property now stores at most 256 characters, consistent with the error message truncation.
- CI `--legacy-peer-deps` flag documented with a comment explaining the ng-packagr peer dependency constraint.

### Breaking changes
None.

## [v0.4.0] - 2026-05-28

### Added
- `NexusQuarantinedError` - thrown by `sync()` when the server returns HTTP 429 with `{"error":"quarantined"}`. Carries `reason: string` and `expiresAt: Date`.
- `onQuarantined(reason, expiresAt)` callback on `NexusStreamObserver` - fires for both sync and stream quarantine responses.
- `quarantineUntil` guard in `ensureFresh` - background sync is suspended until the quarantine window expires.
- Stream pre-flight quarantine detection - a quarantined 429 on the SSE pre-flight fires `onQuarantined` and schedules reconnect after `expiresAt` (minimum 5 s) without incrementing the failure counter.

### Changed
- **Breaking**: API path prefix changed from `/api/v1/` to `/v1/`. All SDK endpoints are now:
  - `GET /v1/sync`
  - `GET /v1/stream`
  - `POST /v1/flags/evaluate-ab`
- `ConfigEntry` internal type: `is_public` field removed (no longer returned by the backend).

## [v0.3.1] - 2026-05-12

### Added
- 5xx sync responses now retry with exponential backoff (1 → 30 s) and emit `FALLBACK_REASON_TRANSPORT` instead of failing silently until the next TTL tick.
- 429 responses on the SSE stream pre-flight now emit `FALLBACK_REASON_RATE_LIMITED` with `Retry-After`-honoring reconnect (clamped 5–300 s), distinct from generic transport errors.

### Changed
- `FALLBACK_REASON_TRANSPORT` constant is now exported alongside the existing `FALLBACK_REASON_MAX_ERRORS` and `FALLBACK_REASON_RATE_LIMITED`.
