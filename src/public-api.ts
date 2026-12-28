// ── Client ────────────────────────────────────────────────────────────────────
export { NexusClient, nexusEnvironmentFromInjector } from './lib/nexus-client';
export type { NexusAngularEnvironment, NexusConfig } from './lib/nexus-client';

// ── Angular integration ───────────────────────────────────────────────────────
export { NexusModule, provideNexus } from './lib/nexus-module';
export { NEXUS_CLIENT, NEXUS_CLIENT_READY } from './lib/nexus-tokens';
export { injectNexus } from './lib/nexus-inject';
export { NexusDuplicateRegistrationError, NexusNotInitializedError } from './lib/nexus-errors';

// ── Shared core ───────────────────────────────────────────────────────────────
// Re-exported from @westyx-nexus/sdk-internal, which the three browser SDKs
// share, so a consumer's imports stay on one package.

export {
  FALLBACK_REASON_ENVIRONMENT_DISABLED,
  FALLBACK_REASON_MAX_ERRORS,
  FALLBACK_REASON_RATE_LIMITED,
  FALLBACK_REASON_SERVICE_LOCKED,
  FALLBACK_REASON_TRANSPORT,
  HALT_RETRY_INTERVAL_MS,
  NOOP_LOGGER,
  NOOP_STREAM_OBSERVER,
  assertPublicKey,
} from './core';

export type {
  ConfigEntry,
  FlagEntry,
  NexusChangeListener,
  NexusConnectionState,
  NexusHaltReason,
  NexusLogFields,
  NexusLogger,
  NexusStreamObserver,
  NexusStreamState,
  NexusSyncError,
  PublicApiKey,
} from './core';

export {
  NexusAbAddonNotAvailableError,
  NexusApiError,
  NexusBillingError,
  NexusClosedError,
  NexusConfigError,
  NexusDevSessionError,
  NexusEnvironmentDisabledError,
  NexusError,
  NexusInitError,
  NexusNotFoundError,
  NexusQuarantinedError,
  NexusResponseTooLargeError,
  NexusServerError,
  NexusServiceLockedError,
  NexusTimeoutError,
  NexusUnauthorizedError,
} from './core';
