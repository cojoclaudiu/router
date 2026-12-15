import type { AnyRouteMatch, AnyRouter } from '@tanstack/router-core'

export function normalizeError(value: unknown) {
  return value instanceof Error
    ? value
    : new Error(typeof value === 'string' ? value : 'Unknown error', {
        cause: value,
      })
}

// Application boundaries between the failed match and its owner must catch
// the original error. Key the throw by the request's match, even when Solid
// renders the router directly without the router's SSR transport.
const pending = /* @__PURE__ */ new WeakMap<AnyRouteMatch, Error>()

export function throwLoaderError(match: AnyRouteMatch): never {
  const error = normalizeError(match.error)
  pending.set(match, error)
  throw error
}

export function isLoaderError(router: AnyRouter, error: unknown) {
  const match = router.stores.terminal
  return !!match && error instanceof Error && pending.get(match) === error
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
    return isLoaderError(this.#router, this.#original)
      ? this.#router.stores.terminal
      : undefined
  }

  handled() {
    const source = this.source
    if (source) {
      pending.delete(source)
    }
  }
}
