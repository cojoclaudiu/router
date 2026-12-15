import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createMemoryHistory } from '@tanstack/history'
import {
  BaseRootRoute,
  BaseRoute,
  createControlledPromise,
  isNotFound,
  isNotFoundMatch,
  notFound,
} from '../src'
import { hydrate } from '../src/ssr/client'
import { createTestRouter, dehydrateToBootstrap } from './routerTestUtils'
import type { AnyRouter } from '../src'
import type { TsrSsrGlobal } from '../src/ssr/types'
import type { ServerManifest } from '../src/manifest'

const testManifest: ServerManifest = { routes: {} }

describe('hydration route chunks below a server boundary', () => {
  let mockWindow: { $_TSR?: TsrSsrGlobal }

  beforeEach(() => {
    mockWindow = {}
    vi.stubGlobal('window', mockWindow)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  async function roundTrip(makeRouter: (isServer: boolean) => AnyRouter) {
    mockWindow.$_TSR = await dehydrateToBootstrap(
      makeRouter(true),
      testManifest,
    )
    const router = makeRouter(false)
    await hydrate(router)
    return router
  }

  test.each([
    ['/missing', false, true],
    ['/app/missing', true, true],
    ['/app/invalid', true, true],
    ['/app/known', true, false],
  ] as const)(
    'runs client-only hooks once on %s and keeps the SSR prefix',
    async (path, nested, missing) => {
      const beforeLoad = vi.fn(() => ({ name: 'client' }))
      const context = vi.fn(() => ({ source: 'client' }))
      const loader = vi.fn(() => 'ready')
      const rootLoader = vi.fn(() => 'server')
      const router = await roundTrip((isServer) => {
        const boundary = {
          context: isServer ? undefined : context,
          beforeLoad,
          loader,
          notFoundComponent: () => null,
        }
        const root = new BaseRootRoute(
          nested ? { loader: rootLoader } : boundary,
        )
        const app = new BaseRoute({
          getParentRoute: () => root,
          path: 'app',
          ssr: false,
          ...boundary,
        })
        const known = new BaseRoute({
          getParentRoute: () => app,
          path: 'known',
        })
        const invalid = new BaseRoute({
          getParentRoute: () => app,
          path: 'invalid',
          params: {
            parse: (): Record<string, string> => {
              throw notFound()
            },
          },
        })
        const router = createTestRouter({
          routeTree: root.addChildren([app.addChildren([known, invalid])]),
          history: createMemoryHistory({ initialEntries: [path] }),
          isServer,
        })
        router.options.defaultSsr = nested
        return router
      })

      const index = nested ? 1 : 0
      expect(router.state.matches[index]?.status).toBe('pending')
      expect(beforeLoad).not.toHaveBeenCalled()
      expect(loader).not.toHaveBeenCalled()
      await router.load()
      expect(context).toHaveBeenCalledOnce()
      expect(beforeLoad).toHaveBeenCalledOnce()
      expect(loader).toHaveBeenCalledOnce()
      expect(router.state.matches[index]).toMatchObject({
        status: 'success',
        context: { name: 'client' },
        loaderData: 'ready',
      })
      expect(router.state.matches.some(isNotFoundMatch)).toBe(missing)
      if (nested) {
        expect(rootLoader).toHaveBeenCalledOnce()
        expect(router.state.matches[0]?.loaderData).toBe('server')
      }
    },
  )

  test('keeps a server-only outlet failure while loading the client layout', async () => {
    const loader = vi.fn(() => 'layout')
    const hidden = vi.fn()
    const router = await roundTrip((isServer) => {
      const root = new BaseRootRoute({
        ssr: () => {
          throw notFound({ data: 'unavailable' })
        },
        loader,
        notFoundComponent: () => null,
      })
      const page = new BaseRoute({
        getParentRoute: () => root,
        path: 'page',
        loader: hidden,
      })
      const router = createTestRouter({
        routeTree: root.addChildren([page]),
        history: createMemoryHistory({ initialEntries: ['/page'] }),
        isServer,
      })
      router.options.defaultSsr = false
      return router
    })
    await router.load()
    expect(loader).toHaveBeenCalledOnce()
    expect(router.state.matches[0]).toMatchObject({
      status: 'success',
      _notFound: true,
      error: { data: 'unavailable' },
      loaderData: 'layout',
    })
    expect(hidden).not.toHaveBeenCalled()
  })

  test('retains a root failure on a rematch but not on another missing URL', async () => {
    const loader = vi
      .fn(() => 'recovered')
      .mockImplementationOnce(() => {
        throw notFound({ data: 'first miss' })
      })
    const router = await roundTrip((isServer) => {
      const root = new BaseRootRoute({ loader, shouldReload: false })
      const valid = new BaseRoute({ getParentRoute: () => root, path: 'valid' })
      return createTestRouter({
        routeTree: root.addChildren([valid]),
        history: createMemoryHistory({ initialEntries: ['/missing'] }),
        isServer,
      })
    })
    await router.load()
    expect(router.state.matches[0]?.error).toMatchObject({ data: 'first miss' })
    await router.navigate({ href: '/other' })
    expect(loader).toHaveBeenCalledOnce()
    expect(router.state.matches[0]).toMatchObject({
      _notFound: true,
      error: undefined,
    })
    await router.navigate({ to: '/valid' })
    expect(router.state.matches[0]?.loaderData).toBe('recovered')
  })

  test.each([false, true])(
    'retries a failed outlet chunk and loader (previous undefined: %s)',
    async (hasPrevious) => {
      const fallback = vi.fn(() => Promise.reject(new Error('chunk failed')))
      const loader = vi.fn<() => string | undefined>(() => 'recovered')
      const makeRouter = (isServer: boolean) =>
        createTestRouter({
          routeTree: new BaseRootRoute({
            loader,
            shouldReload: false,
            notFoundComponent: Object.assign(() => null, {
              preload: isServer ? undefined : fallback,
            }),
          }),
          history: createMemoryHistory({ initialEntries: ['/'] }),
          isServer,
        })
      const server = makeRouter(true)
      if (hasPrevious) {
        loader.mockReturnValueOnce(undefined)
        await server.load()
      }
      loader.mockImplementationOnce(() => {
        throw notFound()
      })
      mockWindow.$_TSR = await dehydrateToBootstrap(server, testManifest)
      const router = makeRouter(false)
      await hydrate(router)
      expect(fallback).toHaveBeenCalledOnce()
      expect(router.state.resolvedLocation).toBeUndefined()
      await router.load({ sync: true })
      expect(router.state.matches[0]?.loaderData).toBe('recovered')
    },
  )

  test.each(['none', 'undefined', 'value'])(
    'retries a failed ancestor with prior loader result: %s',
    async (prior) => {
      const previous = prior === 'value' ? 'previous' : undefined
      const loader = vi.fn<() => string | undefined | Promise<string>>(
        () =>
          new Promise((resolve) => setTimeout(() => resolve('recovered'), 0)),
      )
      const makeRouter = (isServer: boolean) => {
        const root = new BaseRootRoute({ loader, shouldReload: false })
        const missing = new BaseRoute({
          getParentRoute: () => root,
          path: 'missing',
          notFoundComponent: () => null,
        })
        const valid = new BaseRoute({
          getParentRoute: () => root,
          path: 'valid',
        })
        return createTestRouter({
          routeTree: root.addChildren([missing, valid]),
          history: createMemoryHistory({ initialEntries: ['/missing'] }),
          defaultStaleReloadMode: prior === 'none' ? undefined : 'blocking',
          isServer,
        })
      }
      const server = makeRouter(true)
      if (prior !== 'none') {
        loader.mockReturnValueOnce(previous)
        await server.load()
      }
      loader.mockImplementationOnce(() => {
        throw notFound({ routeId: '/missing' })
      })
      mockWindow.$_TSR = await dehydrateToBootstrap(server, testManifest)
      const router = makeRouter(false)
      await hydrate(router)
      expect(router.state.matches[1]?.status).toBe('notFound')
      expect(router.state.matches[0]?.loaderData).toBe(previous)
      expect('loaderData' in router.state.matches[0]!).toBe(prior !== 'none')

      await router.navigate({ to: '/valid' })
      expect(router.state.matches[0]?.loaderData).toBe('recovered')
    },
  )

  test.each([true, 'data-only'] as const)(
    'loads both outlet chunks once for a bubbled ssr=%s failure',
    async (ssr) => {
      const layout = vi.fn(() => Promise.resolve())
      const fallback = vi.fn(() => Promise.resolve())
      const hidden = vi.fn(() => Promise.reject(new Error('hidden chunk')))
      const parentLoader = vi.fn(() => 'parent data')
      const childLoader = vi.fn(() => {
        throw notFound({ data: 'missing child' })
      })
      const path = '/parent/child/edit'
      const router = await roundTrip((isServer) => {
        const component = (preload: () => Promise<void>) =>
          Object.assign(() => null, { preload: isServer ? undefined : preload })
        const root = new BaseRootRoute({})
        const parent = new BaseRoute({
          getParentRoute: () => root,
          path: 'parent',
          ssr,
          loader: parentLoader,
          component: component(layout),
          notFoundComponent: component(fallback),
        })
        const child = new BaseRoute({
          getParentRoute: () => parent,
          path: 'child',
          loader: childLoader,
          component: component(hidden),
        })
        const edit = new BaseRoute({
          getParentRoute: () => child,
          path: 'edit',
          notFoundComponent: () => null,
        })
        return createTestRouter({
          routeTree: root.addChildren([
            parent.addChildren([child.addChildren([edit])]),
          ]),
          history: createMemoryHistory({ initialEntries: [path] }),
          isServer,
        })
      })

      if (ssr === 'data-only') {
        expect(router.state.matches[1]?.status).toBe('pending')
        await router.load()
      }
      expect(router.state.resolvedLocation?.pathname).toBe(path)
      expect(router.state.matches[1]).toMatchObject({
        status: 'success',
        _notFound: true,
        loaderData: 'parent data',
        error: { routeId: '/parent', data: 'missing child' },
      })
      expect(router.state.matches[3]?._notFound).toBeFalsy()
      expect(parentLoader).toHaveBeenCalledOnce()
      expect(childLoader).toHaveBeenCalledOnce()
      expect(layout).toHaveBeenCalledOnce()
      expect(fallback).toHaveBeenCalledOnce()
      expect(hidden).not.toHaveBeenCalled()
    },
  )

  test.each([
    [true, 'success'],
    [false, 'success'],
    ['data-only', 'success'],
    [true, 'notFound'],
    ['data-only', 'error'],
  ] as const)(
    'hydrates the lazy ssr=%s boundary with its %s outcome on a fuzzy miss',
    async (ssr, status) => {
      const loader = vi.fn(() => {
        if (status !== 'success') {
          throw status === 'notFound' ? notFound() : new Error('failed')
        }
        return 'about data'
      })
      const pending = vi.fn(() => Promise.resolve())
      const router = await roundTrip((isServer) => {
        const root = new BaseRootRoute({ notFoundComponent: () => null })
        const about = new BaseRoute({
          getParentRoute: () => root,
          path: 'about',
          ssr,
          loader,
        }).lazy(async () => ({
          options: {
            id: '/about',
            pendingComponent: Object.assign(() => null, { preload: pending }),
            notFoundComponent: () => null,
          },
        }))
        return createTestRouter({
          routeTree: root.addChildren([about]),
          history: createMemoryHistory({ initialEntries: ['/about/missing'] }),
          isServer,
        })
      })
      if (ssr === false) {
        expect(pending).toHaveBeenCalledOnce()
        expect(loader).not.toHaveBeenCalled()
      }
      if (ssr !== true) {
        await router.load()
      }
      expect(router.state.matches[0]?._notFound).toBeFalsy()
      expect(router.state.matches[1]?.status).toBe(status)
      if (status === 'success') {
        expect(router.state.matches[1]).toMatchObject({
          _notFound: true,
          loaderData: 'about data',
        })
      }
      expect(loader).toHaveBeenCalledOnce()
    },
  )

  test('keeps an undiscovered client-only pending component out of the first render', async () => {
    const lazy = vi.fn(async () => ({
      options: { id: '/app', pendingComponent: () => null },
    }))
    const router = await roundTrip((isServer) => {
      const root = new BaseRootRoute({})
      const app = new BaseRoute({
        getParentRoute: () => root,
        path: 'app',
        ssr: false,
      }).lazy(lazy)
      return createTestRouter({
        routeTree: root.addChildren([app]),
        history: createMemoryHistory({ initialEntries: ['/app'] }),
        isServer,
      })
    })
    expect(lazy).not.toHaveBeenCalled()
    await router.load()
    expect(lazy).toHaveBeenCalledOnce()
  })

  test('clears the displaced fuzzy miss below a lazy layout', async () => {
    const router = await roundTrip((isServer) => {
      const root = new BaseRootRoute({})
      const shop = new BaseRoute({
        getParentRoute: () => root,
        path: 'shop',
      }).lazy(async () => ({
        options: { id: '/shop', notFoundComponent: () => null },
      }))
      const items = new BaseRoute({ getParentRoute: () => shop, path: 'items' })
      const item = new BaseRoute({ getParentRoute: () => items, path: 'known' })
      return createTestRouter({
        routeTree: root.addChildren([
          shop.addChildren([items.addChildren([item])]),
        ]),
        history: createMemoryHistory({
          initialEntries: ['/shop/items/missing'],
        }),
        isServer,
      })
    })
    expect(
      router.state.matches.filter(isNotFoundMatch).map((m) => m.routeId),
    ).toEqual(['/shop'])
  })

  test.each([
    { ssr: true, disabled: false },
    { ssr: true, disabled: true },
    { ssr: 'data-only', disabled: true },
  ] as const)(
    'loads only the catching error component (ssr=$ssr, default disabled=$disabled)',
    async ({ ssr, disabled }) => {
      const preloaded: Array<string> = []
      const loader = vi.fn(() => {
        throw new Error('child failed')
      })
      const router = await roundTrip((isServer) => {
        const boundary = (name: string) =>
          Object.assign(() => null, {
            preload: async () => {
              preloaded.push(`${isServer ? 'server' : 'client'}:${name}`)
            },
          })
        const root = new BaseRootRoute({})
        const parent = new BaseRoute({
          getParentRoute: () => root,
          path: 'parent',
        }).lazy(async () => ({
          options: { id: '/parent', errorComponent: boundary('parent') },
        }))
        const child = new BaseRoute({
          getParentRoute: () => parent,
          path: 'child',
          ssr,
          loader,
        }).lazy(async () => ({
          options: {
            id: '/parent/child',
            errorComponent: disabled ? false : undefined,
          },
        }))
        const options = {
          routeTree: root.addChildren([parent.addChildren([child])]),
          history: createMemoryHistory({ initialEntries: ['/parent/child'] }),
          isServer,
          defaultErrorComponent: boundary('default'),
        }
        return createTestRouter(options)
      })

      if (ssr === 'data-only') {
        await router.load()
      }
      const name = disabled ? 'parent' : 'default'
      expect(preloaded).toEqual(
        ssr === true
          ? [`server:${name}`, `client:${name}`]
          : [`client:${name}`],
      )
      expect(loader).toHaveBeenCalledOnce()
      expect(router.state.matches[1]?.status).toBe('success')
      expect(router.state.matches[2]?.status).toBe('error')
    },
  )

  test('a late lazy route cannot preload an error boundary after an earlier chunk failed', async () => {
    const gate = createControlledPromise<void>()
    const preload = vi.fn(() => Promise.resolve())
    const router = await roundTrip((isServer) => {
      const root = new BaseRootRoute({
        component: Object.assign(() => null, {
          preload: isServer
            ? undefined
            : () => Promise.reject(new Error('layout unavailable')),
        }),
        errorComponent: Object.assign(() => null, {
          preload: isServer ? undefined : preload,
        }),
      })
      const child = new BaseRoute({
        getParentRoute: () => root,
        path: 'child',
        loader: () => {
          throw new Error('child failed')
        },
      }).lazy(async () => {
        if (!isServer) {
          await gate
        }
        return { options: { id: '/child' } }
      })
      return createTestRouter({
        routeTree: root.addChildren([child]),
        history: createMemoryHistory({ initialEntries: ['/child'] }),
        isServer,
      })
    })
    expect(router.state.resolvedLocation).toBeUndefined()
    gate.resolve()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(preload).not.toHaveBeenCalled()
  })

  test('hydrates an error boundary without requiring its normal component chunk', async () => {
    const serverError = new Error('server beforeLoad failed')
    const serverBeforeLoad = vi.fn(() => {
      throw serverError
    })
    const serverRootRoute = new BaseRootRoute({})
    const serverAppRoute = new BaseRoute({
      getParentRoute: () => serverRootRoute,
      path: '/app',
      beforeLoad: serverBeforeLoad,
      errorComponent: () => null,
    })
    const serverRouter = createTestRouter({
      routeTree: serverRootRoute.addChildren([serverAppRoute]),
      history: createMemoryHistory({ initialEntries: ['/app'] }),
      isServer: true,
    })

    const bootstrap = await dehydrateToBootstrap(serverRouter, testManifest)

    expect(serverBeforeLoad).toHaveBeenCalledTimes(1)
    expect(serverRouter.state.location.pathname).toBe('/app')
    expect(serverRouter.state.matches.map((match) => match.routeId)).toEqual([
      serverRootRoute.id,
      serverAppRoute.id,
    ])
    expect(serverRouter.state.matches.at(-1)).toMatchObject({
      status: 'error',
      error: serverError,
    })
    const transportedError = bootstrap.router?.matches.at(-1)?.e
    expect(transportedError).not.toBe(serverError)
    expect(transportedError).toMatchObject({
      name: serverError.name,
      message: serverError.message,
    })

    const normalChunkError = new Error('normal component chunk unavailable')
    const normalComponentPreload = vi.fn(() => Promise.reject(normalChunkError))
    const errorComponentPreload = vi.fn(() => Promise.resolve())
    const clientBeforeLoad = vi.fn(() => {
      throw new Error('client beforeLoad should not run')
    })
    const NormalComponent = Object.assign(() => null, {
      preload: normalComponentPreload,
    })
    const ErrorComponent = Object.assign(() => null, {
      preload: errorComponentPreload,
    })

    const rootRoute = new BaseRootRoute({})
    const appRoute = new BaseRoute({
      getParentRoute: () => rootRoute,
      path: '/app',
      beforeLoad: clientBeforeLoad,
      component: NormalComponent,
      errorComponent: ErrorComponent,
    })
    const router = createTestRouter({
      routeTree: rootRoute.addChildren([appRoute]),
      history: createMemoryHistory({ initialEntries: ['/app'] }),
      isServer: false,
    })
    mockWindow.$_TSR = bootstrap

    await expect(hydrate(router)).resolves.toBeUndefined()

    const appMatch = router.state.matches.find(
      (match) => match.routeId === appRoute.id,
    )
    expect(appMatch?.status).toBe('error')
    expect(appMatch?.error).toBe(transportedError)
    expect(appMatch?.error).toMatchObject({
      name: serverError.name,
      message: serverError.message,
    })
    expect(router.state.location.pathname).toBe('/app')
    expect(router.state.resolvedLocation?.pathname).toBe('/app')
    expect(clientBeforeLoad).not.toHaveBeenCalled()
    expect(normalComponentPreload).not.toHaveBeenCalled()
    expect(errorComponentPreload).toHaveBeenCalledTimes(1)
  })

  test.each([
    { ssr: undefined, hydratedStatus: 'notFound', resolved: true },
    {
      ssr: 'data-only' as const,
      hydratedStatus: 'pending',
      resolved: false,
    },
  ])(
    'hydrates an ancestor notFound boundary with ssr=$ssr without loading an omitted descendant chunk',
    async ({ ssr, hydratedStatus, resolved }) => {
      const serverRootRoute = new BaseRootRoute({})
      const serverParentRoute = new BaseRoute({
        getParentRoute: () => serverRootRoute,
        path: '/parent',
        ssr,
        notFoundComponent: () => 'not found',
      })
      const serverChildLoader = vi.fn(() => {
        throw notFound({ routeId: serverParentRoute.id })
      })
      const serverChildRoute = new BaseRoute({
        getParentRoute: () => serverParentRoute,
        path: '/child',
        loader: serverChildLoader,
      })
      const serverRouter = createTestRouter({
        routeTree: serverRootRoute.addChildren([
          serverParentRoute.addChildren([serverChildRoute]),
        ]),
        history: createMemoryHistory({ initialEntries: ['/parent/child'] }),
        isServer: true,
      })

      const bootstrap = await dehydrateToBootstrap(serverRouter, testManifest)

      expect(serverChildLoader).toHaveBeenCalledTimes(1)
      expect(serverRouter.state.matches.map((match) => match.routeId)).toEqual([
        serverRootRoute.id,
        serverParentRoute.id,
        serverChildRoute.id,
      ])
      expect(serverRouter.state.matches[1]?.status).toBe('notFound')
      expect(isNotFound(serverRouter.state.matches[1]?.error)).toBe(true)
      const childChunkError = new Error('omitted child chunk unavailable')
      const childComponentPreload = vi.fn(() => Promise.reject(childChunkError))
      const ChildComponent = Object.assign(() => null, {
        preload: childComponentPreload,
      })

      const rootRoute = new BaseRootRoute({})
      const parentRoute = new BaseRoute({
        getParentRoute: () => rootRoute,
        path: '/parent',
        ssr,
        notFoundComponent: () => 'not found',
      })
      const childLoader = vi.fn(() => {
        throw new Error('client child loader should not run')
      })
      const childRoute = new BaseRoute({
        getParentRoute: () => parentRoute,
        path: '/child',
        loader: childLoader,
        component: ChildComponent,
      })
      const router = createTestRouter({
        routeTree: rootRoute.addChildren([
          parentRoute.addChildren([childRoute]),
        ]),
        history: createMemoryHistory({ initialEntries: ['/parent/child'] }),
        isServer: false,
      })
      mockWindow.$_TSR = bootstrap

      await expect(hydrate(router)).resolves.toBeUndefined()

      expect(router.state.matches.map((match) => match.routeId)).toEqual([
        rootRoute.id,
        parentRoute.id,
        childRoute.id,
      ])
      expect(router.state.matches[1]?.status).toBe(hydratedStatus)
      expect(isNotFound(router.state.matches[1]?.error)).toBe(true)
      expect(router.state.matches[2]?.status).toBe('pending')
      expect(router.state.location.pathname).toBe('/parent/child')
      expect(router.state.resolvedLocation?.pathname).toBe(
        resolved ? '/parent/child' : undefined,
      )
      expect(childComponentPreload).not.toHaveBeenCalled()
      expect(childLoader).not.toHaveBeenCalled()

      if (ssr === 'data-only') {
        await router.load()

        expect(router.state.resolvedLocation?.pathname).toBe('/parent/child')
        expect(router.state.matches[1]?.status).toBe('notFound')
        expect(isNotFound(router.state.matches[1]?.error)).toBe(true)
        expect(childComponentPreload).not.toHaveBeenCalled()
        expect(childLoader).not.toHaveBeenCalled()
      }
    },
  )
})
