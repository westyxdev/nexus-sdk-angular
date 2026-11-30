import { NexusError } from '../core';

/**
 * Thrown when the client is read before the application initializer that creates
 * it has completed - a read from a construction-time path that runs ahead of the
 * initializer, or a registration that is missing altogether.
 */
export class NexusNotInitializedError extends NexusError {
  static override readonly errorName = 'NexusNotInitializedError';

  constructor() {
    super(
      'nexus: the client is not initialised. Ensure provideNexus() is in the ' +
        'application providers and the application initializer has completed.',
    );
    this.name = 'NexusNotInitializedError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/**
 * Thrown when a second `provideNexus()` or `NexusModule.forRoot()` reaches one
 * injector. The last registration wins the token, so the earlier client would
 * hold a live stream nothing can reach.
 */
export class NexusDuplicateRegistrationError extends NexusError {
  static override readonly errorName = 'NexusDuplicateRegistrationError';

  constructor() {
    super(
      'nexus: registered twice in one injector. Call provideNexus() (or ' +
        'NexusModule.forRoot()) once, in the root providers; a lazy-loaded route ' +
        'inherits the root client and needs no registration of its own.',
    );
    this.name = 'NexusDuplicateRegistrationError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
