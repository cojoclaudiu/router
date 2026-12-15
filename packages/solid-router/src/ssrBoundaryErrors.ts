import type { AnyRouter } from '@tanstack/router-core'

export function normalizeError(value: unknown) {
  return value instanceof Error
    ? value
    : new Error(typeof value === 'string' ? value : 'Unknown error', {
        cause: value,
      })
}

// Application boundaries between the failed match and its owner must catch
// the original error. Only mark the throw for this render, never the Error.
type RequestSsr = NonNullable<AnyRouter['serverSsr']>
const pending = /* @__PURE__ */ new WeakMap<RequestSsr, Error>()

export function throwLoaderError(router: AnyRouter, value: unknown): never {
  const error = normalizeError(value)
  if (router.serverSsr) {
    pending.set(router.serverSsr, error)
  }
  throw error
}

export function isLoaderError(router: AnyRouter, error: unknown) {
  return (
    error instanceof Error &&
    !!router.serverSsr &&
    pending.get(router.serverSsr) === error
  )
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
    if (this.source) {
      pending.delete(this.#router.serverSsr!)
    }
  }
}
