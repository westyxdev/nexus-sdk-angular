# @westyx-nexus/sdk-angular

Official Angular SDK for [Westyx Nexus](https://westyx.dev) - configs and feature flags delivered
to the browser and kept current: one sync fills an in-memory snapshot, a live stream pushes every
change, and Angular signals update components automatically.

**Documentation: [docs.westyx.dev/sdks/angular](https://docs.westyx.dev/sdks/angular)** - start
with [Getting started](https://docs.westyx.dev/sdks/angular/getting-started).

## Packages

| Package | What it gives you |
|---|---|
| `@westyx-nexus/sdk-angular` | `provideNexus`, `injectNexus`, reactive signals, `NexusClient`, and optional `/rxjs` entry point |
| `@westyx-nexus/openfeature-provider-angular` | The OpenFeature provider for `@openfeature/web-sdk` / `@openfeature/angular-sdk` |

Both require **Angular 20 or newer** (tested on 20, 21 and 22) and share one version number.
Latest release: **v0.23.0**.

## Install

```bash
npm install @westyx-nexus/sdk-angular
```

The SDK accepts only a **public key** (`wxp_...`), created on a frontend service in the Nexus
console. A public key never receives a secret; read secrets on the server with a backend SDK.

## Angular (standalone + signals)

```ts
// src/app/app.config.ts
import { ApplicationConfig } from '@angular/core';
import { provideNexus } from '@westyx-nexus/sdk-angular';
import { environment } from '../environments/environment';

export const appConfig: ApplicationConfig = {
  providers: [
    provideNexus({
      baseUrl: environment.nexusBaseUrl,
      apiKey: environment.nexusApiKey,
    }),
  ],
};
```

```ts
// src/app/app.ts
import { ChangeDetectionStrategy, Component, computed } from '@angular/core';
import { injectNexus } from '@westyx-nexus/sdk-angular';

@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<p>{{ newCheckout() ? 'New checkout' : 'Classic checkout' }} - {{ currency() }}</p>`,
})
export class App {
  private readonly nexus = injectNexus();
  protected readonly newCheckout = this.nexus.getFlagSignal('new.checkout');
  protected readonly currencySignal = this.nexus.getConfigSignal<string>('checkout.currency');
  protected readonly currency = computed(() => this.currencySignal() ?? 'EUR');
}
```

The [walkthrough](https://docs.westyx.dev/sdks/angular/getting-started) covers environment setup,
keyless local development with `westyx dev run`, error handling and OpenFeature integration.

## What to know

- **Zoneless & SSR-safe.** Background refreshes and SSE timers run outside `NgZone` (and inline in
  zoneless apps); no timers or streams open on the server during SSR.
- **No RxJS in the primary entry point.** `rxjs` is an optional peer dependency used only if you
  import `evaluateABStream` from `@westyx-nexus/sdk-angular/rxjs`.
- **Status signals.** `getDegradedSignal()`, `getHaltReasonSignal()`, `getSyncErrorsSignal()`,
  `getLastSyncErrorSignal()`, `getConnectionStateSignal()` and `getStreamConnectedSignal()` expose
  live health, transport errors and stream state.
- **Config values are deeply frozen.** Copy an object or array from `getConfig` / `getConfigSignal`
  before mutating it.
- **`http:` only on loopback.** Remote `baseUrl` values must use `https:`; keyless local
  development (`provideNexus({})`) works only on loopback origins in dev mode.
- **OpenFeature.** `@westyx-nexus/openfeature-provider-angular` requires
  `@westyx-nexus/sdk-angular >=0.23.0` and `@openfeature/web-sdk ^1.10.0` as peer dependencies.

## Version history

Each release, with migration steps for breaking changes: [CHANGELOG.md](CHANGELOG.md) and the
[version history](https://docs.westyx.dev/sdks/angular/version-history) page.

## Building from source

```bash
npm ci
npm run lint && npm run typecheck
npm test
npm run build
```

The OpenFeature bridge lives in `openfeature/`, with its own `package.json`. The browser client is
vendored from the shared core; `npm run verify:core` checks its digest against `CORE.manifest.json`.

## License

MIT
