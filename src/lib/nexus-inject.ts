import { inject } from '@angular/core';
import { NexusClient } from './nexus-client';
import { NexusNotInitializedError } from './nexus-errors';
import { NexusRegistration } from './nexus-module';

/**
 * Convenience function that injects the `NexusClient` from the Angular DI tree.
 *
 * Safe to call before the application initializer completes: it throws
 * `NexusNotInitializedError` and can be called again once the client exists. A
 * direct `inject(NEXUS_CLIENT)` that throws cannot, because Angular's injector
 * keeps a factory that threw marked as mid-resolution (NG0200 on every later read).
 *
 * Must be called within an injection context (constructor, field initialiser,
 * `runInInjectionContext`, etc.).
 *
 * @example
 * ```ts
 * import { Component } from '@angular/core';
 * import { injectNexus } from '@westyx-nexus/sdk-angular';
 *
 * @Component({ ... })
 * export class AppComponent {
 *   private nexus = injectNexus();
 *
 *   isNewCheckout = this.nexus.getFlag('new.checkout', false);
 * }
 * ```
 */
export function injectNexus(): NexusClient {
  const client = inject(NexusRegistration, { optional: true })?.client;
  if (!client) throw new NexusNotInitializedError();
  return client;
}
