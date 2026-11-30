import { InjectionToken } from '@angular/core';
import { NexusClient } from './nexus-client';

/**
 * Angular injection token for the `NexusClient` instance.
 *
 * Provide this token via `provideNexus(config)` or `NexusModule.forRoot(config)`.
 *
 * Read it only once the application initializer has completed. Before that, await
 * `NEXUS_CLIENT_READY` or call `injectNexus()`, which can be retried: a direct read
 * that throws `NexusNotInitializedError` leaves this token unreadable (NG0200) for
 * the injector's lifetime.
 *
 * @example
 * ```ts
 * import { inject } from '@angular/core';
 * import { NEXUS_CLIENT } from '@westyx-nexus/sdk-angular';
 *
 * const nexus = inject(NEXUS_CLIENT);
 * const port = nexus.getConfigAs<number>('server.port');
 * ```
 */
export const NEXUS_CLIENT = new InjectionToken<NexusClient>('NEXUS_CLIENT');

/**
 * The client, as a promise that settles when the registration's initial sync has
 * completed.
 *
 * Angular starts every application initializer before awaiting any of them, so a
 * second initializer that reads `NEXUS_CLIENT` directly runs while the first is
 * still syncing. Await this instead from anything that must hold the client
 * during bootstrap - registering an OpenFeature provider, for example.
 *
 * @example
 * ```ts
 * provideAppInitializer(async () => {
 *   const nexus = await inject(NEXUS_CLIENT_READY);
 *   return OpenFeature.setProviderAndWait(createOpenFeatureProvider(nexus));
 * }),
 * ```
 */
export const NEXUS_CLIENT_READY = new InjectionToken<Promise<NexusClient>>('NEXUS_CLIENT_READY');
