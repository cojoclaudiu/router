import { ErrorBoundary, Suspense, onCleanup } from 'solid-js'
import { renderToStringAsync } from 'solid-js/web'
import { describe, expect, it, vi } from 'vitest'
import {
  Await,
  NotFoundRoute,
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  createSerializationAdapter,
  lazyRouteComponent,
  notFound,
} from '../../src'
import {
  RouterServer,
  createRequestHandler,
  renderRouterToStream,
  renderRouterToString,
} from '../../src/ssr/server'
import type {
  AnyRoute,
  AnyRouter,
  AnySerializationAdapter,
} from '@tanstack/router-core'

async function render(
  mode: 'string' | 'stream',
  routeTree: AnyRoute,
  options?: {
    notFoundRoute?: AnyRoute
    defaultNotFoundComponent?: () => string
    disableGlobalCatchBoundary?: boolean
    defaultErrorComponent?: () => string
    defaultOnCatch?: (error: Error) => void
    serializationAdapters?: Array<AnySerializationAdapter>
  },
) {
  const request = new Request('http://localhost/')
  const handler = createRequestHandler({
    request,
    createRouter: () => createRouter({ ...options, routeTree, isServer: true }),
  })
  const response = await handler(({ router, responseHeaders }) => {
    const children = () => <RouterServer router={router} />
    return mode === 'stream'
      ? renderRouterToStream({ request, router, responseHeaders, children })
      : renderRouterToString({ router, responseHeaders, children })
  })
  return response.text()
}

function createLazyErrorComponent() {
  return lazyRouteComponent(
    () =>
      Promise.resolve({
        ErrorComponent: ({ error }: { error: Error }) => (
          <div data-testid="error-component">Route error: {error.message}</div>
        ),
      }),
    'ErrorComponent',
  )
}

describe('errorComponent (server)', () => {
  it.each(['loader', 'render'])(
    'does not repeat %s reports while the error component suspends',
    async (kind) => {
      const error = new Error('failed')
      const onCatch = vi.fn()
      const fail = () => {
        throw error
      }
      const root = createRootRoute({
        loader: kind === 'loader' ? fail : undefined,
        component: fail,
        errorComponent: () => (
          <Await promise={Promise.resolve('ready')}>
            {(value) => <p>{value}</p>}
          </Await>
        ),
        onCatch,
      })
      const html = await render('stream', root)
      expect(html).toContain('ready')
      expect(onCatch).toHaveBeenCalledTimes(kind === 'loader' ? 0 : 1)
    },
  )

  it('does not report loader errors again during direct Solid SSR', async () => {
    const onCatch = vi.fn()
    const root = createRootRoute({
      loader: () => {
        throw new Error('loader failed')
      },
      errorComponent: ({ error }) => <p>{error.message}</p>,
      onCatch,
    })
    const router = createRouter({
      routeTree: root,
      history: createMemoryHistory(),
      isServer: true,
    })
    await router.load()
    const html = await renderToStringAsync(() => (
      <RouterProvider router={router} />
    ))
    expect(html).toContain('loader failed')
    expect(onCatch).not.toHaveBeenCalled()
  })

  describe.each(['string', 'stream'] as const)('%s rendering', (mode) => {
    it.each(['route', 'default', 'built-in'])(
      'a matched root guard uses the %s fallback before the legacy route',
      async (owner) => {
        const root = createRootRoute({
          beforeLoad: () => {
            throw notFound()
          },
          notFoundComponent:
            owner === 'route' ? () => 'Route fallback' : undefined,
        })
        const html = await render(mode, root, {
          defaultNotFoundComponent:
            owner === 'built-in' ? undefined : () => 'Default fallback',
          notFoundRoute: new NotFoundRoute({
            getParentRoute: () => root,
            component: () => 'Legacy fallback',
          }),
        })
        expect(html).toContain(
          owner === 'route'
            ? 'Route fallback'
            : owner === 'default'
              ? 'Default fallback'
              : 'Not Found',
        )
        expect(html).not.toContain('Legacy fallback')
      },
    )

    it('reports render errors to the catching route or the router default', async () => {
      const failure = new Error('render failed')
      const onCatch = vi.fn()
      const defaultOnCatch = vi.fn()
      const root = createRootRoute({
        errorComponent: () => 'Root fallback',
        onCatch,
      })
      const child = createRoute({
        getParentRoute: () => root,
        path: '/',
        component: () => {
          throw failure
        },
      })
      const tree = root.addChildren([child])
      expect(await render(mode, tree, { defaultOnCatch })).toContain(
        'Root fallback',
      )
      expect(onCatch).toHaveBeenCalledExactlyOnceWith(failure)
      expect(defaultOnCatch).not.toHaveBeenCalled()
      root.update({ onCatch: undefined })
      await render(mode, tree, { defaultOnCatch })
      expect(defaultOnCatch).toHaveBeenCalledExactlyOnceWith(failure)
    })

    it('respects a disabled default and preloads the catching ancestor', async () => {
      const onCatch = vi.fn()
      const root = createRootRoute({
        errorComponent: createLazyErrorComponent(),
        notFoundComponent: () => 'Wrong fallback',
        onCatch,
      })
      const child = createRoute({
        getParentRoute: () => root,
        path: '/',
        errorComponent: false,
        loader: () => {
          throw new Error('failed')
        },
      })
      const html = await render(mode, root.addChildren([child]), {
        defaultErrorComponent: () => 'Wrong fallback',
      })
      expect(html).toContain('data-testid="error-component"')
      expect(html).not.toContain('Wrong fallback')
      expect(onCatch).not.toHaveBeenCalled()
    })

    it('passes the original loader error to a user boundary around the outlet', async () => {
      const error = Object.assign(new TypeError('invalid post'), { retry() {} })
      const caught = vi.fn((e: Error) => <span>{e.message}</span>)
      const root = createRootRoute({
        component: () => (
          <ErrorBoundary fallback={caught}>
            <Outlet />
          </ErrorBoundary>
        ),
      })
      const child = createRoute({
        getParentRoute: () => root,
        path: '/',
        loader: () => {
          throw error
        },
      })
      const html = await render(mode, root.addChildren([child]), {
        disableGlobalCatchBoundary: true,
      })
      expect(caught.mock.calls[0]?.[0]).toBe(error)
      expect(html).toContain('invalid post')
      expect(html).not.toContain('Wrong fallback')
    })

    it('keeps the root document for an unhandled child loader error', async () => {
      const root = createRootRoute({
        component: () => (
          <main>
            Root layout
            <Outlet />
          </main>
        ),
      })
      const child = createRoute({
        getParentRoute: () => root,
        path: '/',
        loader: () => {
          throw new Error('failed')
        },
      })
      const html = await render(mode, root.addChildren([child]))
      expect(html).toContain('Root layout')
      expect(html).toContain('Something went wrong!')
      expect(html).toContain('$_TSR')
    })

    it('keeps a data-only loader error behind the pending UI', async () => {
      const root = createRootRoute({ errorComponent: () => 'Parent error' })
      const child = createRoute({
        getParentRoute: () => root,
        path: '/',
        ssr: 'data-only',
        pendingComponent: () => 'Child pending',
        loader: () => {
          throw new Error('failed')
        },
      })
      const html = await render(mode, root.addChildren([child]))
      expect(html).toContain('Child pending')
      expect(html).not.toContain('Parent error')
    })

    it('keeps the root layout but not 404 headers in the hydration script', async () => {
      const root = createRootRoute({
        component: () => (
          <main>
            Root layout
            <Outlet />
          </main>
        ),
        notFoundComponent: ({ data }) => <span>{String(data)}</span>,
      })
      const child = createRoute({
        getParentRoute: () => root,
        path: '/',
        errorComponent: () => 'Wrong fallback',
        component: () => {
          throw notFound({
            data: 'missing post',
            headers: { 'x-private': 'secret-header' },
          })
        },
      })
      const html = await render(mode, root.addChildren([child]))
      expect(html).toContain('Root layout')
      expect(html).toContain('missing post')
      expect(html).not.toContain('secret-header')
    })

    it('does not transport private render error fields or causes', async () => {
      const cause = { details: { code: 'private-cause' } }
      const error = Object.assign(new Error('failed', { cause }), {
        secret: 'private-field',
      })
      const root = createRootRoute({
        component: () => {
          throw error
        },
        errorComponent: (props) => (
          <span>{props.error === error ? 'caught' : 'wrong'}</span>
        ),
      })
      const html = await render(mode, root)
      expect(html).toContain('caught')
      expect(html).not.toContain('private-')
      expect(html).not.toContain('errorComponent.test.tsx')
    })
  })

  it('serializes an adapted loader error once without affecting later resource data', async () => {
    class AppError extends Error {}
    const error = new AppError('shared')
    const toSerializable = vi.fn((value: AppError) => value.message)
    const adapter = createSerializationAdapter({
      key: 'app-error',
      test: (value) => value instanceof AppError,
      toSerializable,
      fromSerializable: (message) => new AppError(message),
    })
    const options = { serializationAdapters: [adapter] }
    const root = createRootRoute({ errorComponent: () => 'caught' })
    const child = createRoute({
      getParentRoute: () => root,
      path: '/',
      loader: () => {
        throw error
      },
    })
    expect(
      await render('stream', root.addChildren([child]), options),
    ).toContain('caught')
    expect(toSerializable).toHaveBeenCalledOnce()
    toSerializable.mockClear()

    const next = createRootRoute({
      component: () => (
        <Await promise={Promise.resolve({ error })} fallback="Pending">
          {(data) => <span>{data.error.message}</span>}
        </Await>
      ),
    })
    expect(await render('stream', next, options)).toContain('shared')
    expect(toSerializable).toHaveBeenCalledWith(error)
  })

  it('cleans up components and router state after a synchronous string-render error', async () => {
    vi.useFakeTimers()
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined)

    try {
      const rootRoute = createRootRoute()
      const handler = createRequestHandler({
        request: new Request('http://localhost/'),
        createRouter: () =>
          createRouter({ routeTree: rootRoute, isServer: true }),
      })
      let requestRouter: AnyRouter | undefined
      const componentCleanup = vi.fn()

      const response = await handler(({ router, responseHeaders }) => {
        requestRouter = router
        return renderRouterToString({
          router,
          responseHeaders,
          children: () => {
            onCleanup(componentCleanup)
            throw new Error('render boom')
          },
        })
      })

      expect(response.status).toBe(500)
      expect(requestRouter?.serverSsr).toBeUndefined()
      // Solid's synchronous renderer schedules disposal for the next task.
      await vi.runOnlyPendingTimersAsync()
      expect(componentCleanup).toHaveBeenCalledOnce()
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      consoleError.mockRestore()
      vi.clearAllTimers()
      vi.useRealTimers()
    }
  })

  it.each([
    ['Error', new Error('loader boom')],
    ['Error with cause', new Error('loader boom', { cause: false })],
    ['string', 'loader boom'],
    ['empty string', ''],
    ['false', false],
    ['zero', 0],
    ['negative zero', -0],
    ['bigint zero', 0n],
    ['null', null],
    ['undefined', undefined],
    ['NaN', NaN],
    ['object', { message: 'loader boom' }],
  ])(
    'normalizes a thrown %s for the SSR error component',
    async (_, thrown) => {
      const onError = vi.fn()
      let renderedError: Error | undefined
      const rootRoute = createRootRoute()

      const indexRoute = createRoute({
        getParentRoute: () => rootRoute,
        path: '/',
        loader: () => {
          throw thrown
        },
        component: () => <div>Index route</div>,
        onError,
        errorComponent: ({ error }) => {
          renderedError = error
          return (
            <div data-testid="error-component">
              Route error: {error.message}
            </div>
          )
        },
      })

      const routeTree = rootRoute.addChildren([indexRoute])
      const handler = createRequestHandler({
        request: new Request('http://localhost/'),
        createRouter: () => createRouter({ routeTree, isServer: true }),
      })

      const response = await handler(async ({ router, responseHeaders }) => {
        const result = await renderRouterToString({
          router,
          responseHeaders,
          children: () => <RouterServer router={router} />,
        })
        const match = router.stores.matches
          .get()
          .find((match) => match.routeId === indexRoute.id)
        expect(match?.status).toBe('error')
        expect(match?.error).toBe(thrown)
        return result
      })

      expect(response.status).toBe(500)
      const html = await response.text()
      expect(html).toContain('data-testid="error-component"')
      expect(renderedError).toBeInstanceOf(Error)
      if (thrown instanceof Error) {
        expect(renderedError).toBe(thrown)
      } else {
        expect(renderedError?.message).toBe(
          typeof thrown === 'string' ? thrown : 'Unknown error',
        )
        expect(renderedError?.cause).toBe(thrown)
      }
      expect(onError).toHaveBeenCalledWith(thrown)
      expect(html).not.toContain('Index route')
    },
  )

  it.each(['string', 'stream'] as const)(
    'handles a lazy error component during %s rendering',
    async (mode) => {
      const rootRoute = createRootRoute()
      const indexRoute = createRoute({
        getParentRoute: () => rootRoute,
        path: '/',
        component: () => {
          throw new Error('render boom')
        },
        errorComponent: createLazyErrorComponent(),
      })
      const routeTree = rootRoute.addChildren([indexRoute])
      const request = new Request('http://localhost/')
      const handler = createRequestHandler({
        request,
        createRouter: () => createRouter({ routeTree, isServer: true }),
      })

      const response = await handler(({ router, responseHeaders }) => {
        const children = () => <RouterServer router={router} />
        return mode === 'stream'
          ? renderRouterToStream({ request, router, responseHeaders, children })
          : renderRouterToString({ router, responseHeaders, children })
      })
      const html = await response.text()

      if (mode === 'stream') {
        expect(html).toContain('data-testid="error-component"')
        expect(html).toContain('render boom')
      } else {
        // The error boundary's Suspense fallback is blank during string rendering.
        expect(html.startsWith('<!DOCTYPE html>')).toBe(true)
        expect(html).not.toContain('data-testid="error-component"')
      }
    },
  )

  it('renders the route error component when a streamed Await rejects', async () => {
    let rejectDeferred!: (error: Error) => void
    const deferred = new Promise<string>((_resolve, reject) => {
      rejectDeferred = reject
    })
    const rootRoute = createRootRoute()
    const indexRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/',
      loader: () => ({ deferred }),
      component: () => {
        const data = indexRoute.useLoaderData()
        return (
          <Suspense fallback={<span>pending</span>}>
            <Await promise={data().deferred}>
              {() => <span>resolved</span>}
            </Await>
          </Suspense>
        )
      },
      errorComponent: createLazyErrorComponent(),
    })
    const routeTree = rootRoute.addChildren([indexRoute])
    const request = new Request('http://localhost/')
    const handler = createRequestHandler({
      request,
      createRouter: () => createRouter({ routeTree, isServer: true }),
    })
    const response = await handler(({ router, responseHeaders }) =>
      renderRouterToStream({
        request,
        router,
        responseHeaders,
        children: () => <RouterServer router={router} />,
      }),
    )
    const htmlPromise = response.text()

    rejectDeferred(new Error('deferred boom'))
    const html = await htmlPromise

    expect(html).toContain('data-testid="error-component"')
    expect(html).toContain('deferred boom')
    expect(html).not.toContain('pending')
  })
})
