import type { AnyRouteMatch, AnyRouter } from '@tanstack/router-core'

function normalizeError(value: unknown) {
  return value instanceof Error
    ? value
    : new Error(typeof value === 'string' ? value : 'Unknown error', {
        cause: value,
      })
}

// Application boundaries between the failed match and its owner must catch
// the original error. Only a replay from the failing match can retry its loader.
const pending = /* @__PURE__ */ new WeakMap<AnyRouteMatch, Error>()

export function loaderError(
  match: AnyRouteMatch,
  error = normalizeError(match.error),
) {
  pending.set(match, error)
  // Keep the source through synchronous rethrows, including native fallbacks.
  queueMicrotask(() => pending.delete(match))
  return error
}

export function loaderSource(router: AnyRouter, error: Error) {
  const match = router.stores.terminal
  return match && pending.get(match) === error ? match : undefined
}

// Solid serializes the throw before calling fallback. Keep the application
// error separate from the value Solid records for this particular boundary.
export class BoundaryError extends Error {
  readonly #original: Error
  readonly #router: AnyRouter

  constructor(original: Error, router: AnyRouter) {
    super()
    this.#original = original
    this.#router = router
  }

  get original() {
    return this.#original
  }

  get adapters() {
    return this.#router.options.serializationAdapters
  }

  get source() {
    return loaderSource(this.#router, this.#original)
  }
}
