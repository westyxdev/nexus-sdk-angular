# @westyx-nexus/sdk-angular

Official Angular SDK for [Westyx Nexus](https://westyx.dev) - configuration and
feature flags, delivered to the browser and kept current.

```ts
// app.config.ts
import { ApplicationConfig } from '@angular/core';
import { provideNexus } from '@westyx-nexus/sdk-angular';

export const appConfig: ApplicationConfig = {
  providers: [
    provideNexus({
      baseUrl: 'https://blue-ocean-a5rx7.westyx.dev',
      apiKey: 'wxp_...',
    }),
  ],
};
```

```ts
// checkout.component.ts
import { Component } from '@angular/core';
import { injectNexus } from '@westyx-nexus/sdk-angular';

@Component({
  selector: 'app-checkout',
  template: `
    @if (showNewCheckout()) {
      <app-checkout-v2 [endpoint]="apiUrl()" />
    } @else {
      <app-checkout-v1 />
    }
  `,
})
export class CheckoutComponent {
  private readonly nexus = injectNexus();

  readonly showNewCheckout = this.nexus.getFlagSignal('checkout.v2');
  readonly apiUrl = this.nexus.getConfigSignal<string>('api.url');
}
```

## What's new in v0.21.0

- **Halt and recovery:** on HTTP 423 and on refusals retrying cannot fix (401, 404, 410, 400, a 403
  other than `environment_disabled`, a failed developer session) background refresh makes one attempt
  every five minutes, and the stream follows the same holds. A successful sync clears them. New
  signals: `getDegradedSignal()`, `getHaltReasonSignal()` and `getSyncErrorsSignal()` (what the server
  left out of the last payload, kept across a 304).
- **Typed config values** (backend v0.4.1): numbers, booleans, objects and `null` arrive as
  themselves; integers above 2^53 arrive as `bigint`. Config values are deeply frozen, so mutating an
  object from `getConfig()` throws instead of changing what every other reader sees.
- **Zone.js applications reach `isStable`:** background syncs, the stream and every timer run outside
  the Angular zone; listeners re-enter it. Object-valued config signals compare structurally,
  `bigint` included.
- **Registration scope:** `provideNexus()` belongs in the application providers (or an injector with
  its own `ApplicationInitStatus`, such as a server render). A registration in a lazy route's injector
  throws `NexusConfigError`; a duplicate registration rejects `NEXUS_CLIENT_READY`. `injectNexus()`
  read before initialisation can be retried. Destroying the injector during the initial sync cancels
  it and the developer-session fetch.
- **Transport:** every request sends `credentials: 'omit'`, `cache: 'no-store'` and
  `referrerPolicy: 'no-referrer'`; `http:` is accepted only for loopback hosts. The keyless developer
  session runs only in a development build on a loopback origin.
- **Requests and parsing:** one deadline covers the headers and the body of every request, and
  timers and quarantine windows are bounded (quarantine between 5 s and 24 h).
- **OpenFeature provider:** `domainScoped`, `Stale` / `Ready` events and reason `STALE` while the
  client is degraded, one `ConfigurationChanged` per snapshot change after the targeted values are in
  place, targeted answers matched on attributes as well as the targeting key, `FLAG_NOT_FOUND` with
  reason `ERROR`, and `@openfeature/web-sdk` `^1.10.0` as a peer dependency.

## What's new in v0.20.0

- **HTTP 423 `service_locked` handling:** exports `NexusServiceLockedError` and `FALLBACK_REASON_SERVICE_LOCKED`, stops SSE reconnects immediately on `423`, halts background sync retries, and suppresses repeated OpenFeature `evaluate-ab` calls while locked.

## What's new in v0.19.2

- **A switched-off environment is not asked again.** While the environment is switched off in the
  console, the OpenFeature provider keeps the targeted values it already had and sends no
  `evaluate-ab` request - for any identity - for the add-on suppression window (five minutes by
  default), with one warning; the first successful evaluation clears it.

## What's new in v0.19.1

- **A bound signal refreshes once per TTL while the stream is down.** The freshening timer ticks
  when the snapshot reaches the TTL, so a sync that takes longer than the read after a tick no
  longer halves the refresh rate.

## What's new in v0.19.0

- **A switched-off environment has its own error.** `NexusEnvironmentDisabledError` (HTTP 403
  `environment_disabled`): the refresh waits five minutes between attempts and the stream moves to
  its polling schedule (`FALLBACK_REASON_ENVIRONMENT_DISABLED`) until the environment is switched on.
- `NexusApiError` carries `status` and `code` for any status with no dedicated class.
- The `client ready` log record names the configs and flags the first sync delivered.
- CI runs the suite on Node 20, 22, 24 and 26.

## What's new in v0.18.0

- **Local development without a key.** With neither `baseUrl` nor `apiKey`, the client takes the
  endpoint and a developer session from `westyx dev run`. See "Local development" below.
- `NexusDevSessionError` reports why the developer session could not be obtained.

## What's new in v0.17.0

- **Breaking: `getSecret()` removed.** This SDK only ever holds a public key, and the
  backend never sends a secret to one, so the method could only ever throw. See
  "Migrating to v0.17.0" below.

## Migrating to v0.17.0

`NexusClient.getSecret()`, `NexusPublicKeyError` and `NexusSecretNotFoundError` no
longer exist. If nothing in your code called `getSecret()` - the common case, since it
never returned a value - there is nothing to change. Secrets are read from a backend
SDK, never from the browser.

## What's new in v0.16.0

- **The client belongs to the injector that registered it.** One `provideNexus()`
  value can register any number of environment injectors - which is what a
  server-rendered application does, since `appConfig` is built once and every request
  bootstraps from it - and each injector gets its own client, its own
  `NEXUS_CLIENT_READY` promise and its own teardown. A request finishing releases
  only what it created.

## What's new in v0.15.0

- **A live stream that never connects is reported.** When the client gives up
  before its first successful connection, it says so once - through the logger you
  configured, or on `console.warn` if you configured none. Reads keep succeeding on
  the TTL in that state, so without this the application looks healthy and its
  values simply stop changing.
- **The stream request carries only the API key and `Accept`.** Both are all the
  server needs, which is one fewer name your deployment's CORS configuration has to
  allow.

## What's new in v0.14.0

- **A signal bound in a template stays current while the live stream is
  unavailable.** The TTL drives the refresh in that state, and the registration
  invalidates the signals when the snapshot reaches it, so a template keeps seeing
  new values. The request is still made by a read: an application that binds no
  signal makes no requests, and an idle tab makes none either.
- **The RxJS-shaped AB evaluation lives in its own entry point**,
  `@westyx-nexus/sdk-angular/rxjs`, so the package costs 6 366 bytes (2 147 gzipped)
  less for a consumer who does not use it. `rxjs` is an optional peer dependency,
  needed only by that entry point. See [Migrating to v0.14.0](#migrating-to-v0140).
- **`NEXUS_CLIENT_READY`** - the client as a promise, for an application initializer
  that has to hold it during bootstrap. Angular starts every initializer before
  awaiting any of them, so this is what orders yours after the SDK's.
- **`getStreamConnectedSignal()` and `getQuarantinedUntilSignal()`**, for a
  connection indicator and a quarantine banner.
- **Two typed errors:** `NexusNotInitializedError` when the client is read before its
  initializer has completed, and `NexusDuplicateRegistrationError` when one injector
  receives two registrations. Both are `NexusError` subclasses.

## Migrating to v0.14.0

`evaluateABStream` moved out of the client and into the `/rxjs` entry point:

```ts
// before
import { injectNexus } from '@westyx-nexus/sdk-angular';
this.nexus.evaluateABStream(['checkout-v2'], user.id, { plan: user.plan });

// after
import { evaluateABStream } from '@westyx-nexus/sdk-angular/rxjs';
evaluateABStream(this.nexus, ['checkout-v2'], user.id, { plan: user.plan });
```

The emitted observable behaves identically, unsubscribing still aborts the request,
and `evaluateAB` - the promise-shaped call - is unchanged and still on the client.
Applications that never used the observable form need no change beyond the upgrade.

## What's new in v0.13.0

- **A composite (object or array) resolution carries an integer beyond
  `Number.MAX_SAFE_INTEGER` as its exact decimal string.** The client decodes such an
  integer losslessly, and OpenFeature's `JsonValue` has no numeric slot that holds it;
  the decimal string is the lossless one, so the resolved value survives
  `JSON.stringify`. Parse it with `BigInt(value)` where the magnitude matters. Ordinary
  numbers are untouched, and the scalar number resolution still answers `TYPE_MISMATCH`
  for the same value - the two paths differ on purpose.

## What's new in v0.12.1

- **The OpenFeature provider re-fetches targeted values only when the configuration
  actually changed.** The client reports every observable change, a stream state
  transition included; the provider tells the two apart through
  `NexusClient.snapshotRevision`, so a reconnect or a fall-back-to-polling costs no
  request and triggers no re-render.
- **`NexusClient.snapshotRevision`** - how many times the snapshot's contents have
  been replaced. `subscribe` also fires for connection state and for the billing and
  quarantine flags, and this is what distinguishes a configuration change from those.
- Closing the provider releases the identity it was holding, including from a refresh
  that had been requested but not yet sent.
- The bridge requires this SDK at `>=0.12.1`, and its published type entry points
  resolve correctly from both ESM and CommonJS consumers.

## What's new in v0.12.0

- **The OpenFeature provider resolves per user.** An evaluation context carrying a
  `targetingKey` selects a per-user boolean evaluation through the Nexus AB Testing
  add-on, so rollout percentages and cohort rules apply. The provider fetches when
  the context changes and when the client reports a configuration change, so an
  evaluation stays a synchronous local read, and one request covers every flag in
  the snapshot. See [Per-user targeting](#per-user-targeting).
- **The provider takes options**: `logger` and `addonSuppressionMs`, validated at
  construction.
- **The provider's resolutions were corrected**: an unknown flag reports
  `FLAG_NOT_FOUND` rather than a static default, a number resolution no longer
  converts a boolean or a string into a number, and a JSON `null` is reported as a
  missing value rather than as `0`. See the [CHANGELOG](CHANGELOG.md).
- **`hasFlag(key)` and `getFlagKeys()`** - whether the service defines a flag at
  all, and every flag key in the snapshot.

### Breaking changes

- **`evaluateAB()` and `evaluateABStream()` take string attribute values**
  (`Record<string, string>`). The endpoint's request type is string-to-string and
  answers anything else with a 400, so a call passing a number or a boolean was
  already failing; it is a compile error now. Format the value at the call site -
  `String(age)` rather than `age` - and you know what the cohort rule is matched
  against.

## What's new in v0.11.0

This release rebuilds the client on a core shared with the React and Vue SDKs,
so the three behave identically.

- **Signals participate in the cache's TTL.** A component bound to
  `getFlagSignal()` keeps its data current; reading through a signal previously
  bypassed the freshness check that `getFlag()` performs.
- **`getConfigSignal()`, `getStreamStateSignal()`, `getBillingOverdueSignal()`
  and `getSyncedAtSignal()`** join `getFlagSignal()`.
- **The stream reaches its fallback.** Three consecutive failures now hand over
  to polling and the backoff advances, rather than the failure counter being
  reset on the way into each attempt.
- **`provideAppInitializer()` replaces `APP_INITIALIZER`**, deprecated in Angular
  19.
- **Destroying the injector releases everything**: the live stream, every timer,
  every listener - including when the injector is destroyed while the initial
  sync is still running.
- **Every request has a deadline**, and the stream carries both a connect
  deadline and a liveness deadline that every received byte resets.
- **A refresh is coalesced.** A burst of live-update events, a TTL expiry and a
  manual `sync()` arriving together produce a single request, and a slow response
  can never be applied over a newer one.
- **Large integers survive the decode.** An integer above 2^53 - an order id, an
  amount in minor units, a nanosecond timestamp - arrives as a `bigint`. Every
  value a double holds exactly stays a `number`.
- **Configuration is validated at construction**, naming the option, the reason
  and the value.
- **Tested on Angular 20 and 22**, on Node 20, 22 and 24.

### Breaking changes

- **The peer range is now `>=20.0.0`.** Angular 17, 18 and 19 have reached end of
  support upstream; the floor is the oldest release Angular itself still
  supports, and both ends of the range are exercised in CI.
- **A public key (`wxp_`) is now required.** Any other key is rejected at
  construction with `NexusConfigError`.
- **`evaluateAB()` returns a promise**; `evaluateABStream()` is the `Observable`
  form and aborts the request when the subscription is dropped.
  `evaluateABPromise()` is gone.
- **`NexusLogger` takes structured fields**: `(message, fields?)` at `debug`,
  `info`, `warn` and `error`.
- **`ttlMs: 0` and an empty `sseReconnectCooldown` array are rejected** rather
  than silently becoming a zero delay.

## Installation

```bash
npm install @westyx-nexus/sdk-angular
```

Requires Angular 20 or newer, and Node 20.19 or newer for server-side rendering.
`rxjs` is an optional peer dependency, needed only by the
`@westyx-nexus/sdk-angular/rxjs` entry point.

## Design decisions and deviations

**Public keys only, by design.** A browser SDK ships inside a bundle any visitor
can read, so it accepts only a public key (`wxp_`). Public keys cannot read
secrets, and the backend's Double-Gate check ties them to one service host. No
configuration makes a secret key work here, and that is deliberate. This SDK has
no secret-reading method at all; secrets belong in a backend SDK.

**The shared core is compiled in, not installed.** The client - cache, sync,
event stream, error mapping - lives in one repository shared with the React and
Vue SDKs and is compiled into this package. You install one package: there is no
second dependency to resolve, no extra registry to configure, and the three SDKs
cannot drift into different behaviour.

**Zones and zoneless.** Change listeners and observer callbacks run inside the
application's `NgZone` when there is one, so a signal written from a background
sync triggers change detection. In a zoneless application they run inline, which
is correct there: signal writes schedule their own change detection.

**Server-side rendering.** The client works during SSR: the initializer performs
its sync and reads serve from the resulting snapshot. The live stream is not
opened when `PLATFORM_ID` reports the server - a long-lived connection there has
no teardown hook and would hold the response open - and opens on the browser.

**Two entry points.** The primary one carries the client, the registration and the
signals. `@westyx-nexus/sdk-angular/rxjs` carries the `Observable`-shaped AB
evaluation, and is the only part that needs RxJS - so an application that does not
use it ships none of it, and the dependency is declared optional.

**Freshening is driven by reads, and the signals are invalidated for it.** The cache
refreshes from two places: an event on the live stream, and a read whose snapshot has
aged past the TTL. A `computed` memoises, so the registration marks the signals dirty
when the snapshot reaches its TTL and the re-read reaches the freshness check. What
follows from that: an application binding no signal, and a tab with nothing to
re-render, still make no requests.

**Tested framework versions.** Angular 20, 21 and 22 - every major the peer range
admits, each type-checked as well as tested - on Node 20, 22 and 24. The suite runs
twice, once with `zone.js` and once zoneless.

## API

### Registration

| | |
|---|---|
| `provideNexus(config)` | Standalone. Runs the initial sync as an application initializer and closes the client when the injector is destroyed. |
| `NexusModule.forRoot(config)` | The NgModule form; identical behaviour. |
| `injectNexus()` | The client, from an injection context. Before initialisation it throws `NexusNotInitializedError` and can be called again. |
| `NEXUS_CLIENT` | The injection token, if you prefer `inject(NEXUS_CLIENT)`. `inject(NexusClient)` resolves the same instance. Read it only after initialisation: Angular keeps a token whose factory threw unreadable (NG0200). |
| `NEXUS_CLIENT_READY` | The client as a `Promise`, for an application initializer that needs it during bootstrap. |

### Reading values

| Member | Returns |
|---|---|
| `getFlagSignal(key, defaultValue?)` | `Signal<boolean>` |
| `getConfigSignal<T>(key)` | `Signal<T \| undefined>` |
| `getStreamStateSignal()` | `Signal<NexusStreamState>` |
| `getBillingOverdueSignal()` | `Signal<boolean>` |
| `getSyncedAtSignal()` | `Signal<Date>` |
| `getStreamConnectedSignal()` | `Signal<boolean>` |
| `getQuarantinedUntilSignal()` | `Signal<Date \| null>` |
| `getDegradedSignal()` | `Signal<boolean>` - reads are served from a snapshot that cannot be refreshed right now |
| `getHaltReasonSignal()` | `Signal<NexusHaltReason \| null>` |
| `getSyncErrorsSignal()` | `Signal<readonly NexusSyncError[]>` - resources the server left out; never a value |
| `getFlag(key, defaultValue?)` | `boolean` |
| `hasFlag(key)` | `boolean` - whether the flag exists at all |
| `getFlagKeys()` | `string[]` |
| `getConfig(key)` / `getConfigAs<T>(key)` | `unknown` / `T \| undefined` |

### Actions

| Member | Returns |
|---|---|
| `sync()` | `Promise<void>`, coalesced |
| `evaluateAB(keys, userId, attributes?, signal?)` | `Promise<Record<string, boolean>>`; attributes are `Record<string, string>` |
| `evaluateABStream(client, keys, userId, attributes?)` | `Observable<Record<string, boolean>>`, from `@westyx-nexus/sdk-angular/rxjs` |
| `connectStream()` / `disconnectStream()` | the live stream |
| `close()` | final; releases everything |

### Configuration

| Option | Default | Notes |
|---|---|---|
| `baseUrl` | required with `apiKey` | absolute `https:` URL (`http:` only for loopback hosts); a path prefix is preserved |
| `apiKey` | required with `baseUrl` | must start with `wxp_` |
| `ttlMs` | `60000` | positive finite number |
| `requestTimeoutMs` | `30000` | deadline for sync and evaluate-ab |
| `streamConnectTimeoutMs` | `15000` | deadline for opening the stream |
| `streamIdleTimeoutMs` | `90000` | liveness deadline, reset by every byte |
| `sseReconnectCooldown` | `[5, 10, 20, 40, 60]` | minutes; a number or a non-empty array |
| `logger` | none | `debug`/`info`/`warn`/`error`, each `(message, fields?)` |
| `streamObserver` | none | stream lifecycle callbacks |

`baseUrl` and `apiKey` are given together. With both omitted (absent, `null` or blank), the client
uses the developer session described under "Local development"; exactly one of them is a
`NexusConfigError`.

## Local development

Start the app with `westyx dev run` and give the SDK no `baseUrl` and no `apiKey`:

```ts
provideNexus({});
```

`westyx dev run` starts a local session broker and passes its address as `WESTYX_DEV_BROKER`. The dev
server forwards `/__westyx` to it, and the SDK reads the service endpoint and a Developer WIF session
from `/__westyx/session` on the page's own origin, renewing the session before it expires. Only the
dev server forwards that path, and the SDK accepts a session only in a development build
(`isDevMode()`) on a loopback origin; a production build with neither option set fails with
`NexusConfigError` before any request. Production keeps `baseUrl` and `apiKey`.

`westyx dev setup` writes the proxy for an Angular project: `proxy.conf.mjs` at the project root,

```js
export default process.env.WESTYX_DEV_BROKER
  ? { '/__westyx': { target: process.env.WESTYX_DEV_BROKER } }
  : {};
```

and `"proxyConfig": "proxy.conf.mjs"` in the application's `serve` target options in `angular.json`.

The developer session exists only in a browser: a keyless configuration in a server render is a
`NexusConfigError`. When the session cannot be obtained, `NexusInitError` carries a
`NexusDevSessionError` that says why - most often that the app was not started with
`westyx dev run`, or that the proxy entry is missing.

## How data reaches your components

One bulk `GET /v1/sync` populates an in-memory snapshot before the application
renders. A live event stream pushes changes as they happen; when it is
unavailable the TTL drives polling instead, and reads keep being served from the
last snapshot throughout.

A read never blocks. A stale snapshot is served while a refresh runs in the
background, so change detection never waits on the network.

**When the server pushes back.** HTTP 402 slows the refresh loop to one attempt
every five minutes rather than stopping it, so the client recovers on its own
once the invoice is settled. A 429 carrying `Retry-After` is honoured within a
5-300 second window, and a quarantine until it expires. Three consecutive stream
failures fall back to polling, with the stream retried on the cooldown schedule.
Lockdown (423) and refusals that retrying cannot fix hold background refresh to
one attempt every five minutes; `getDegradedSignal()` and `getHaltReasonSignal()`
report it, and the next successful sync clears it.

**Change detection.** Background work runs outside the Angular zone, so a zone.js
application reaches `isStable` (hydration, `@defer (on idle)`, the service worker)
while the stream is open. A server render opens no stream; neither does a process
without a DOM when `isBrowser` is not supplied. The SDK is not meant for a Web
Worker.

## Errors

`NexusConfigError`, `NexusUnauthorizedError`, `NexusNotFoundError`,
`NexusBillingError`, `NexusQuarantinedError`, `NexusServerError`, `NexusApiError`,
`NexusEnvironmentDisabledError`, `NexusServiceLockedError`,
`NexusTimeoutError`, `NexusInitError`, `NexusAbAddonNotAvailableError`,
`NexusResponseTooLargeError`, `NexusClosedError`, `NexusDevSessionError`,
`NexusNotInitializedError` and `NexusDuplicateRegistrationError`, all extending
`NexusError`.

## OpenFeature

```bash
npm install @westyx-nexus/openfeature-provider-angular @openfeature/web-sdk
```

`@openfeature/web-sdk` `^1.10.0` is a peer dependency (the first release whose core enforces
`domainScoped`); an installation with `--legacy-peer-deps` adds `@openfeature/core` `^1.12.0`
itself.

```ts
import { OpenFeature } from '@openfeature/web-sdk';
import { createOpenFeatureProvider } from '@westyx-nexus/openfeature-provider-angular';
import { NEXUS_CLIENT_READY, provideNexus } from '@westyx-nexus/sdk-angular';

export const appConfig: ApplicationConfig = {
  providers: [
    provideNexus({ baseUrl: '...', apiKey: 'wxp_...' }),
    provideAppInitializer(async () => {
      const nexus = await inject(NEXUS_CLIENT_READY);
      return OpenFeature.setProviderAndWait(createOpenFeatureProvider(nexus));
    }),
  ],
};

const enabled = OpenFeature.getClient().getBooleanValue('checkout.v2', false);
```

`NEXUS_CLIENT_READY` is the client as a promise. Angular starts every application
initializer before awaiting any of them, so an initializer that reads the client
directly runs while `provideNexus()` is still performing its initial sync; awaiting
this token is what orders the two. Everywhere else - components, services, guards -
read the client with `injectNexus()`.

The provider wraps the client you already have: no second connection, no second
cache. Boolean evaluations map to feature flags; string, number and object
evaluations map to config values. Inside an object or array resolution, an integer
beyond `Number.MAX_SAFE_INTEGER` is carried as its exact decimal string -
OpenFeature's `JsonValue` has no numeric slot that holds it exactly, and the
decimal string is the lossless one, so the resolved value survives
`JSON.stringify`; a scalar number resolution of the same value answers
`TYPE_MISMATCH` instead.

### Per-user targeting

When the evaluation context carries a `targetingKey`, a boolean evaluation is
resolved per user through the Nexus AB Testing add-on: the flag's rollout
percentage and cohort rules are applied to that identity, and the resolution
reports `TARGETING_MATCH`. Without a targeting key the provider reads the synced
snapshot, which is a pure in-memory lookup.

```ts
await OpenFeature.setContext({ targetingKey: user.id, plan: 'pro', region: 'eu' });

// resolved for user.id, synchronously, from what setContext fetched
const enabled = OpenFeature.getClient().getBooleanValue('checkout.v2', false);
```

`setContext` is where the request happens, and the Web SDK awaits it - so
evaluation itself stays synchronous and free of I/O, and one round trip covers
every flag in the snapshot however many are read afterwards. The targeted answers
are refreshed again whenever the client reports a configuration change, so a flag
edited in the console reaches a targeted evaluation as well as a plain one.

Cohort attribute values are compared as strings, so pass strings: a non-string
context field is left out of the evaluation and reported once, at `warn` level,
through the provider's `logger` option.

If the AB Testing add-on is not active for the project, evaluations serve the
snapshot with a `STATIC` reason and the provider stops asking for five minutes at a
time, so an inactive add-on costs one request per window rather than one per
context change.

## Documentation

- [Public documentation](https://docs.westyx.dev/sdks/angular)

## Development

```bash
npm ci
npm test              # vitest + TestBed
npm run lint          # eslint, typescript-eslint strictTypeChecked + angular-eslint
npm run typecheck     # tsc --noEmit, specs included
npm run verify:core   # the vendored core matches its manifest
npm run build         # ng-packagr
npm run check:package # build + publint --strict + attw
```

`src/core/` is generated from the `sdk/internal` repository and is not edited
here; `verify:core` fails the pipeline if it has been.

## Licence

MIT
