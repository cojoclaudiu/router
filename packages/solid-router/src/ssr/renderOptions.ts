import { isNotFound, isPromise } from '@tanstack/router-core'
import { makeSsrSerovalPlugin } from '@tanstack/router-core/ssr/server'
import { BoundaryError, loaderSource } from '../ssrBoundaryErrors'
import type { renderToStream } from 'solid-js/web'
import type { AnyRouter, AnySerializationAdapter } from '@tanstack/router-core'

type RenderPlugin = ReturnType<typeof makeSsrSerovalPlugin>
type Adapters = ReadonlyArray<AnySerializationAdapter>
const builtInErrors = [
  TypeError,
  RangeError,
  ReferenceError,
  SyntaxError,
  URIError,
  EvalError,
]

// Solid's script runs before the router installs the adapter registry. Only
// plain, acyclic data can be replayed here, not arbitrary error properties.
function isPlainData(
  value: unknown,
  adapters: Adapters | undefined,
  seen = new Map<object, boolean>(),
): boolean {
  if (value === null || typeof value !== 'object') {
    return typeof value !== 'function' && typeof value !== 'symbol'
  }
  const valid = seen.get(value)
  if (valid !== undefined) {
    return valid
  }
  if (isPromise(value) || adapters?.some((adapter) => adapter.test(value))) {
    return false
  }
  if (value instanceof Date) {
    return true
  }
  const proto = Object.getPrototypeOf(value)
  if (proto !== Object.prototype && proto !== null && !Array.isArray(value)) {
    return false
  }
  seen.set(value, false)
  for (const key of Object.keys(value)) {
    const prop = Object.getOwnPropertyDescriptor(value, key)!
    if (!('value' in prop) || !isPlainData(prop.value, adapters, seen)) {
      return false
    }
  }
  seen.set(value, true)
  return true
}

function notFoundCause(error: Error, adapters?: Adapters) {
  try {
    const cause = error.cause
    if (isNotFound(cause)) {
      const { routeId, global, _global, data } = cause
      return {
        isNotFound: true,
        routeId,
        global,
        _global,
        data: isPlainData(data, adapters) ? data : undefined,
      }
    }
  } catch {
    // A throwing cause getter or adapter must not mask the original failure.
  }
  return undefined
}

function createBoundaryPlugin(router?: AnyRouter): RenderPlugin {
  return {
    tag: '$TSR/SolidBoundary',
    test: (value) =>
      value instanceof BoundaryError ||
      (!!router && value instanceof Error && !!loaderSource(router, value)),
    parse: {
      stream(caught: Error, ctx) {
        const boundary = caught instanceof BoundaryError ? caught : undefined
        const error = boundary?.original ?? caught
        const source = boundary ? boundary.source : router?.stores.terminal
        // The router already serialized the loader failure, including any
        // adapter. Do not expose causes that its serializer left private.
        if (source) {
          const id = ctx.parse(source.id)
          return { v: id, id }
        }
        const node: Parameters<RenderPlugin['serialize']>[0] = {
          v: ctx.parse(String(error.message)),
        }
        if (error instanceof DOMException) {
          node.dom = ctx.parse(error.name)
        } else if (error.name !== 'Error') {
          const type = builtInErrors.find((ctor) => error.constructor === ctor)
          if (type) {
            node.type = ctx.parse(type.name)
          } else {
            node.name = ctx.parse(String(error.name))
          }
        }
        if ('cause' in error) {
          const cause = notFoundCause(error, boundary?.adapters)
          if (cause !== undefined) {
            node.cause = ctx.parse(cause)
          }
        }
        return node
      },
    },
    serialize(node, ctx) {
      const value = ctx.serialize(node.v)
      if (node.id) {
        return `Symbol(${value})`
      }
      if (node.dom) {
        return `new DOMException(${value},${ctx.serialize(node.dom)})`
      }
      const cause = node.cause ? `,{cause:${ctx.serialize(node.cause)}}` : ''
      const type = node.type ? `self[${ctx.serialize(node.type)}]` : 'Error'
      const error = `new ${type}(${value}${cause})`
      return node.name
        ? `Object.assign(${error},{name:${ctx.serialize(node.name)}})`
        : error
    },
    deserialize: undefined as never,
  }
}

const boundaryPlugin = createBoundaryPlugin()
const defaultPlugins = [boundaryPlugin]

// Adapters are module-level singletons, so their SSR plugins are cached per
// adapter rather than rebuilt for every request.
const pluginCache = new WeakMap<
  AnySerializationAdapter,
  ReturnType<typeof makeSsrSerovalPlugin>
>()

function getPlugin(adapter: AnySerializationAdapter) {
  let plugin = pluginCache.get(adapter)
  if (!plugin) {
    plugin = makeSsrSerovalPlugin(adapter)
    pluginCache.set(adapter, plugin)
  }
  return plugin
}

/** Solid renderer options shared by the stream and string paths. */
export function getSolidRenderOptions(router: AnyRouter) {
  const adapters = router.options.serializationAdapters
  const plugin =
    router.stores.terminal?.status === 'error'
      ? createBoundaryPlugin(router)
      : boundaryPlugin
  return {
    nonce: router.options.ssr?.nonce,
    // `plugins` is honoured by Solid's server runtime but absent from its
    // public option type.
    plugins: adapters?.length
      ? [plugin, ...adapters.map(getPlugin)]
      : plugin === boundaryPlugin
        ? defaultPlugins
        : [plugin],
  } as Parameters<typeof renderToStream>[1]
}
