import { Observable } from 'rxjs';

/**
 * The part of `NexusClient` this entry point uses.
 *
 * Structural rather than an import of the primary entry point, so nothing here
 * pulls the client - or RxJS - into a bundle that does not ask for it.
 */
export interface NexusEvaluator {
  evaluateAB(
    keys: string[],
    userId: string,
    attributes?: Record<string, string>,
    signal?: AbortSignal,
  ): Promise<Record<string, boolean>>;
}

/**
 * Evaluates flags through the AB Testing endpoint as an `Observable` that emits
 * the results map once and completes. Unsubscribing aborts the in-flight request.
 *
 * Attribute values are strings, because that is what the service's cohort matcher
 * compares; see `NexusClient.evaluateAB`.
 *
 * @example
 * ```ts
 * import { evaluateABStream } from '@westyx-nexus/sdk-angular/rxjs';
 *
 * evaluateABStream(this.nexus, ['checkout-v2'], user.id, { plan: user.plan })
 *   .subscribe((results) => { this.newCheckout = results['checkout-v2'] ?? false; });
 * ```
 */
export function evaluateABStream(
  client: NexusEvaluator,
  keys: string[],
  userId: string,
  attributes: Record<string, string> = {},
): Observable<Record<string, boolean>> {
  return new Observable<Record<string, boolean>>((subscriber) => {
    const controller = new AbortController();

    client.evaluateAB(keys, userId, attributes, controller.signal).then(
      (results) => {
        if (controller.signal.aborted) return;
        subscriber.next(results);
        subscriber.complete();
      },
      (err: unknown) => {
        if (controller.signal.aborted) return;
        subscriber.error(err);
      },
    );

    return () => {
      controller.abort();
    };
  });
}
