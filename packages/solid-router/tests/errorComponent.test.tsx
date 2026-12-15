import { afterEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library'
import { createControlledPromise } from '@tanstack/router-core'
import { ErrorBoundary, createResource, createSignal } from 'solid-js'

import {
  CatchBoundary,
  ErrorComponent,
  Link,
  Outlet,
  RouterProvider,
  createLazyRoute,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  useRouterState,
} from '../src'
import type { ErrorComponentProps } from '../src'

function MyErrorComponent(props: ErrorComponentProps) {
  return <div>Error: {getErrorMessage(props.error)}</div>
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

async function asyncToThrowFn() {
  await new Promise((resolve) => setTimeout(resolve, 500))
  throw new Error('error thrown')
}

function throwFn() {
  throw new Error('error thrown')
}

afterEach(() => {
  vi.resetAllMocks()
  window.history.replaceState(null, 'root', '/')
  cleanup()
})

describe.each([true, false])(
  'with lazy errorComponent=%s',
  (isUsingLazyError) => {
    describe.each([{ preload: false }, { preload: 'intent' }] as const)(
      'errorComponent is rendered when the preload=$preload',
      (options) => {
        describe.each([true, false])('with async=%s', (isAsync) => {
          const throwableFn = isAsync ? asyncToThrowFn : throwFn

          const callers = [
            { caller: 'beforeLoad', testFn: throwableFn },
            { caller: 'loader', testFn: throwableFn },
          ]

          test.each(callers)(
            'an Error is thrown on navigate in the route $caller function',
            async ({ caller, testFn }) => {
              const rootRoute = createRootRoute()
              const indexRoute = createRoute({
                getParentRoute: () => rootRoute,
                path: '/',
                component: function Home() {
                  return (
                    <div>
                      <Link to="/about">link to about</Link>
                    </div>
                  )
                },
              })
              const aboutRoute = createRoute({
                getParentRoute: () => rootRoute,
                path: '/about',
                beforeLoad: caller === 'beforeLoad' ? testFn : undefined,
                loader: caller === 'loader' ? testFn : undefined,
                component: function Home() {
                  return <div>About route content</div>
                },
                errorComponent: isUsingLazyError ? undefined : MyErrorComponent,
              })

              if (isUsingLazyError) {
                aboutRoute.lazy(() =>
                  Promise.resolve(
                    createLazyRoute('/about')({
                      errorComponent: MyErrorComponent,
                    }),
                  ),
                )
              }

              const routeTree = rootRoute.addChildren([indexRoute, aboutRoute])

              const router = createRouter({
                routeTree,
                defaultPreload: options.preload,
              })

              render(() => <RouterProvider router={router} />)

              const linkToAbout = await screen.findByRole('link', {
                name: 'link to about',
              })

              expect(linkToAbout).toBeInTheDocument()
              fireEvent.mouseOver(linkToAbout)
              fireEvent.focus(linkToAbout)
              fireEvent.click(linkToAbout)

              const errorComponent = await screen.findByText(
                `Error: error thrown`,
                undefined,
                { timeout: 1500 },
              )
              await expect(
                screen.findByText('About route content'),
              ).rejects.toThrow()
              expect(errorComponent).toBeInTheDocument()
            },
          )

          test.each(callers)(
            'an Error is thrown on first load in the route $caller function',
            async ({ caller, testFn }) => {
              const rootRoute = createRootRoute()
              const indexRoute = createRoute({
                getParentRoute: () => rootRoute,
                path: '/',
                beforeLoad: caller === 'beforeLoad' ? testFn : undefined,
                loader: caller === 'loader' ? testFn : undefined,
                component: function Home() {
                  return <div>Index route content</div>
                },
                errorComponent: isUsingLazyError ? undefined : MyErrorComponent,
              })

              if (isUsingLazyError) {
                indexRoute.lazy(() =>
                  Promise.resolve(
                    createLazyRoute('/')({
                      errorComponent: MyErrorComponent,
                    }),
                  ),
                )
              }

              const routeTree = rootRoute.addChildren([indexRoute])

              const router = createRouter({
                routeTree,
                defaultPreload: options.preload,
              })

              render(() => <RouterProvider router={router} />)

              const errorComponent = await screen.findByText(
                `Error: error thrown`,
                undefined,
                { timeout: 750 },
              )
              await expect(
                screen.findByText('Index route content'),
              ).rejects.toThrow()
              expect(errorComponent).toBeInTheDocument()
            },
          )
        })
      },
    )
  },
)

test('global catch boundary resets when a background child generation recovers', async () => {
  const refresh = createControlledPromise<number>()
  let loaderCalls = 0
  const rootRoute = createRootRoute({ component: Outlet })
  const childRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    loader: {
      staleReloadMode: 'background',
      handler: () => (++loaderCalls === 1 ? 1 : refresh),
    },
    component: () => {
      const revision = childRoute.useLoaderData()
      if (revision() === 1) {
        throw new Error('stale child render failed')
      }
      return <div>Recovered child revision {revision()}</div>
    },
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([childRoute]),
  })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})

  render(() => <RouterProvider router={router} />)
  expect(
    await screen.findByText('stale child render failed'),
  ).toBeInTheDocument()

  const invalidation = router.invalidate()
  await vi.waitFor(() => expect(loaderCalls).toBe(2))
  expect(screen.getByText('stale child render failed')).toBeInTheDocument()
  expect(screen.queryByText(/Recovered child revision/)).not.toBeInTheDocument()
  refresh.resolve(2)
  await invalidation

  expect(
    await screen.findByText('Recovered child revision 2'),
  ).toBeInTheDocument()
  expect(
    screen.queryByText('stale child render failed'),
  ).not.toBeInTheDocument()
})

test.each(['same cause', 'same error'])(
  'a render retry does not invalidate a child loader with the %s',
  async (kind) => {
    const error = new Error('Shell unavailable', { cause: 'offline' })
    const loader = vi.fn(() => {
      throw kind === 'same cause' ? error.cause : error
    })
    let unavailable = true
    const root = createRootRoute({
      component: () => {
        if (unavailable) {
          throw error
        }
        return <p>Shell recovered</p>
      },
      errorComponent: ({ reset }) => <button onClick={reset}>Retry</button>,
    })
    const index = createRoute({ getParentRoute: () => root, path: '/', loader })
    const router = createRouter({ routeTree: root.addChildren([index]) })
    render(() => <RouterProvider router={router} />)
    const retry = await screen.findByText('Retry')
    unavailable = false
    fireEvent.click(retry)
    expect(await screen.findByText('Shell recovered')).toBeInTheDocument()
    expect(loader).toHaveBeenCalledOnce()
  },
)

test.each(['route', 'native', 'public'])(
  'a loader error handled by a %s boundary can be thrown again by a parent render',
  async (owner) => {
    const error = new Error('shared')
    const fallback = () => <p>Loader fallback</p>
    const loader = vi.fn(() => {
      throw error
    })
    const [broken, setBroken] = createSignal(false)
    const root = createRootRoute({
      component: () => {
        const content = () => {
          if (broken()) {
            throw error
          }
          if (owner === 'native') {
            return (
              <ErrorBoundary fallback={fallback}>
                <Outlet />
              </ErrorBoundary>
            )
          }
          if (owner === 'public') {
            return (
              <CatchBoundary getResetKey={() => 0} errorComponent={fallback}>
                <Outlet />
              </CatchBoundary>
            )
          }
          return <Outlet />
        }
        return <main>{content()}</main>
      },
      errorComponent: ({ reset }) => (
        <button onClick={reset}>Retry render</button>
      ),
    })
    const index = createRoute({
      getParentRoute: () => root,
      path: '/',
      loader,
      errorComponent: owner === 'route' ? fallback : undefined,
    })
    const router = createRouter({ routeTree: root.addChildren([index]) })
    render(() => <RouterProvider router={router} />)
    await screen.findByText('Loader fallback')
    setBroken(true)
    const retry = await screen.findByText('Retry render')
    setBroken(false)
    fireEvent.click(retry)
    await screen.findByText('Loader fallback')
    expect(loader).toHaveBeenCalledOnce()
  },
)

test('retry reaches the failed loader after a layout suspends the transition', async () => {
  const started = createControlledPromise<void>()
  const gate = createControlledPromise<void>()
  const root = createRootRoute({
    component: () => {
      const path = useRouterState({ select: (s) => s.matches.at(-1)?.pathname })
      const [ready] = createResource(path, async (pathname) => {
        if (pathname === '/bad') {
          started.resolve()
          await gate
        }
        return pathname
      })
      return (
        <main>
          {ready()}
          <Outlet />
        </main>
      )
    },
    errorComponent: ({ reset }) => <button onClick={reset}>Retry</button>,
  })
  const home = createRoute({
    getParentRoute: () => root,
    path: '/',
    component: () => <p>Home</p>,
  })
  const child = createRoute({
    getParentRoute: () => root,
    path: '/bad',
    loader: vi.fn().mockRejectedValueOnce(new Error('failed')),
    component: () => <p>Recovered</p>,
  })
  const router = createRouter({
    history: createMemoryHistory(),
    routeTree: root.addChildren([home, child]),
  })
  render(() => <RouterProvider router={router} />)
  await screen.findByText('Home')
  const navigation = router.navigate({ to: '/bad' })
  await started
  expect(screen.getByText('Home')).toBeInTheDocument()
  gate.resolve()
  await navigation
  fireEvent.click(await screen.findByText('Retry'))
  expect(await screen.findByText('Recovered')).toBeInTheDocument()
})

test('retry at an ancestor follows only the failing loader through repeated failures', async () => {
  let attempts = 0
  const onCatch = vi.fn()
  const parentLoader = vi.fn(() => 'parent')
  const root = createRootRoute({
    loader: parentLoader,
    staleTime: Infinity,
    onCatch,
    errorComponent: ({ error, reset }) => (
      <button onClick={reset}>{error.message}</button>
    ),
  })
  const child = createRoute({
    getParentRoute: () => root,
    path: '/',
    loader: () => {
      if (++attempts === 1) {
        throw 'Retry 1'
      }
      if (attempts === 2) {
        throw new Error('Retry 2')
      }
    },
    errorComponent: ({ error }) => {
      throw error
    },
    component: () => <div>Recovered</div>,
  })
  const router = createRouter({ routeTree: root.addChildren([child]) })
  render(() => <RouterProvider router={router} />)
  const retry = await screen.findByText('Retry 1')
  expect(router.state.matches.find((m) => m.status === 'error')?.routeId).toBe(
    child.id,
  )
  fireEvent.click(retry)
  fireEvent.click(await screen.findByText('Retry 2'))
  expect(await screen.findByText('Recovered')).toBeInTheDocument()
  expect(parentLoader).toHaveBeenCalledOnce()
  expect(onCatch).toHaveBeenCalledTimes(2)
})

test('ancestor route errorComponent resets when a background child generation recovers', async () => {
  const refresh = createControlledPromise<number>()
  let loaderCalls = 0
  const rootRoute = createRootRoute({
    component: Outlet,
    errorComponent: ({ error }) => (
      <div>Ancestor error: {getErrorMessage(error)}</div>
    ),
  })
  const childRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    loader: {
      staleReloadMode: 'background',
      handler: () => (++loaderCalls === 1 ? 1 : refresh),
    },
    component: () => {
      const revision = childRoute.useLoaderData()
      if (revision() === 1) {
        throw new Error('stale child render failed')
      }
      return <div>Recovered child revision {revision()}</div>
    },
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([childRoute]),
  })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})

  render(() => <RouterProvider router={router} />)
  expect(
    await screen.findByText('Ancestor error: stale child render failed'),
  ).toBeInTheDocument()

  const invalidation = router.invalidate({
    filter: (match) => match.routeId === childRoute.id,
  })
  onTestFinished(async () => {
    refresh.resolve(2)
    await Promise.allSettled([invalidation])
  })

  await vi.waitFor(() => expect(loaderCalls).toBe(2))
  expect(
    screen.getByText('Ancestor error: stale child render failed'),
  ).toBeInTheDocument()
  refresh.resolve(2)
  await invalidation

  expect(
    await screen.findByText('Recovered child revision 2'),
  ).toBeInTheDocument()
})

test.each([
  ['false', false],
  ['zero', 0],
  ['negative zero', -0],
  ['bigint zero', 0n],
  ['empty string', ''],
  ['null', null],
  ['undefined', undefined],
  ['NaN', NaN],
] as const)('CatchBoundary renders falsy thrown value %s', (_, thrown) => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  let caught: unknown

  function ThrowFalsy(): never {
    throw thrown
  }

  render(() => (
    <CatchBoundary
      getResetKey={() => 0}
      errorComponent={({ error }) => (
        <div>
          {error instanceof Error && Object.is(error.cause, thrown)
            ? 'Caught value'
            : 'Wrong value'}
        </div>
      )}
      onCatch={(error) => {
        caught = error
      }}
    >
      <ThrowFalsy />
    </CatchBoundary>
  ))

  expect(screen.getByText('Caught value')).toBeInTheDocument()
  expect(screen.queryByText('Wrong value')).not.toBeInTheDocument()
  expect(caught).toBeInstanceOf(Error)
  expect(Object.is((caught as Error).cause, thrown)).toBe(true)
})

test.each([
  [new Error('Error message'), 'Error message'],
  [new Error('Wrapped error', { cause: false }), 'Wrapped error'],
  [new Error(''), undefined],
])('default error details render %s', (error, expected) => {
  const { container } = render(() => <ErrorComponent error={error} />)

  expect(screen.getByText('Something went wrong!')).toBeInTheDocument()
  expect(container.querySelector('code')?.textContent).toBe(expected)
})
