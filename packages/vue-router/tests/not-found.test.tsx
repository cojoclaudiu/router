import { defineComponent, h, onBeforeUnmount, onUnmounted } from 'vue'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/vue'
import { createControlledPromise } from '@tanstack/router-core'

import {
  CatchNotFound,
  Link,
  NotFoundRoute,
  Outlet,
  RouterProvider,
  createBrowserHistory,
  createRootRoute,
  createRoute,
  createRouter,
  isNotFoundMatch,
  notFound,
  rootRouteId,
} from '../src'
import type { NotFoundRouteProps, RouterHistory } from '../src'

let history: RouterHistory

beforeEach(() => {
  history = createBrowserHistory()
  expect(window.location.pathname).toBe('/')
})

afterEach(() => {
  history.destroy()
  window.history.replaceState(null, 'root', '/')
  cleanup()
})

test.each([
  {
    notFoundMode: 'fuzzy' as const,
    expectedNotFoundComponent: 'settings-not-found',
  },
  {
    notFoundMode: 'root' as const,
    expectedNotFoundComponent: 'root-not-found',
  },
])(
  'correct notFoundComponent is rendered for mode=%s',
  async ({ notFoundMode, expectedNotFoundComponent }) => {
    const rootRoute = createRootRoute({
      component: () => (
        <div data-testid="root-component">
          <h1>Root Component</h1>
          <div>
            <Link data-testid="settings-link" to="/settings/">
              link to settings
            </Link>{' '}
            <Link data-testid="non-existing-link" to="/settings/does-not-exist">
              link to non-existing route
            </Link>
          </div>
          <Outlet />
        </div>
      ),
      notFoundComponent: () => (
        <span data-testid="root-not-found">Root Not Found Component</span>
      ),
    })

    const indexRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/',
      component: () => (
        <div data-testid="index-component">
          <h2>Index Page</h2>
        </div>
      ),
    })

    const settingsRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/settings',
      notFoundComponent: () => (
        <span data-testid="settings-not-found">
          Settings Not Found Component
        </span>
      ),
      component: () => (
        <div>
          <p>Settings Page Layout</p>
          <Outlet />
        </div>
      ),
    })

    const settingsIndexRoute = createRoute({
      getParentRoute: () => settingsRoute,
      path: '/',
      component: () => (
        <div data-testid="settings-index-component">Settings Page</div>
      ),
    })

    const router = createRouter({
      routeTree: rootRoute.addChildren([
        indexRoute,
        settingsRoute.addChildren([settingsIndexRoute]),
      ]),
      history,
      notFoundMode,
    })

    render(<RouterProvider router={router} />)
    await router.load()
    await screen.findByTestId('root-component')

    const settingsLink = screen.getByTestId('settings-link')
    settingsLink.click()

    const settingsIndexComponent = await screen.findByTestId(
      'settings-index-component',
    )
    expect(settingsIndexComponent).toBeInTheDocument()

    const nonExistingLink = screen.getByTestId('non-existing-link')
    nonExistingLink.click()

    const notFoundComponent = await screen.findByTestId(
      expectedNotFoundComponent,
      {},
      { timeout: 1000 },
    )
    expect(notFoundComponent).toBeInTheDocument()
  },
)

test('defaultNotFoundComponent and notFoundComponent receives data props via spread operator', async () => {
  const isCustomData = (data: unknown): data is typeof customData => {
    return 'message' in (data as typeof customData)
  }

  const customData = {
    message: 'Custom not found message',
  }

  const DefaultNotFoundComponentWithProps = (props: NotFoundRouteProps) => (
    <div data-testid="default-not-found-with-props">
      <span data-testid="message">
        {isCustomData(props.data) && <span>{props.data.message}</span>}
      </span>
    </div>
  )

  const rootRoute = createRootRoute({
    component: () => (
      <div data-testid="root-component">
        <h1>Root Component</h1>
        <div>
          <Link
            data-testid="default-not-found-route-link"
            to="/default-not-found-route"
          >
            link to default not found route
          </Link>
          <Link data-testid="not-found-route-link" to="/not-found-route">
            link to not found route
          </Link>
        </div>
        <Outlet />
      </div>
    ),
  })

  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    component: () => (
      <div data-testid="index-component">
        <h2>Index Page</h2>
      </div>
    ),
  })

  const defaultNotFoundRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/default-not-found-route',
    loader: () => {
      throw notFound({ data: customData })
    },
    component: () => (
      <div data-testid="default-not-found-route-component">
        Should not render
      </div>
    ),
  })

  const notFoundRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/not-found-route',
    loader: () => {
      throw notFound({ data: customData })
    },
    component: () => (
      <div data-testid="not-found-route-component">Should not render</div>
    ),
    notFoundComponent: (props) => (
      <div data-testid="not-found-with-props">
        <span data-testid="message">
          {isCustomData(props.data) && <span>{props.data.message}</span>}
        </span>
      </div>
    ),
  })

  const router = createRouter({
    routeTree: rootRoute.addChildren([
      indexRoute,
      defaultNotFoundRoute,
      notFoundRoute,
    ]),
    history,
    defaultNotFoundComponent: DefaultNotFoundComponentWithProps,
  })

  render(<RouterProvider router={router} />)
  await router.load()
  await screen.findByTestId('root-component')

  const defaultNotFoundRouteLink = screen.getByTestId(
    'default-not-found-route-link',
  )
  defaultNotFoundRouteLink.click()

  const defaultNotFoundComponent = await screen.findByTestId(
    'default-not-found-with-props',
    {},
    { timeout: 1000 },
  )
  expect(defaultNotFoundComponent).toBeInTheDocument()

  const defaultNotFoundComponentMessage = await screen.findByTestId('message')
  expect(defaultNotFoundComponentMessage).toHaveTextContent(customData.message)

  const notFoundRouteLink = screen.getByTestId('not-found-route-link')
  notFoundRouteLink.click()

  const notFoundComponent = await screen.findByTestId(
    'not-found-with-props',
    {},
    { timeout: 1000 },
  )
  expect(notFoundComponent).toBeInTheDocument()

  const errorMessageComponent = await screen.findByTestId('message')
  expect(errorMessageComponent).toHaveTextContent(customData.message)
})

test('component-thrown bare notFound renders current route notFoundComponent', async () => {
  const rootRoute = createRootRoute({
    component: () => <Outlet />,
    notFoundComponent: () => <span data-testid="root-not-found">Root</span>,
  })

  const parentRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/parent',
    component: () => <Outlet />,
    notFoundComponent: () => (
      <span data-testid="parent-not-found">Parent not found</span>
    ),
  })

  const childRoute = createRoute({
    getParentRoute: () => parentRoute,
    path: '/child',
    notFoundComponent: () => (
      <span data-testid="child-not-found">Child not found</span>
    ),
    component: () => {
      throw notFound()
    },
  })

  const router = createRouter({
    routeTree: rootRoute.addChildren([parentRoute.addChildren([childRoute])]),
    history,
    notFoundMode: 'fuzzy',
  })

  render(<RouterProvider router={router} />)
  await router.navigate({ to: '/parent/child' })

  expect(await screen.findByTestId('child-not-found')).toBeInTheDocument()
  expect(screen.queryByTestId('parent-not-found')).not.toBeInTheDocument()
  expect(screen.queryByTestId('root-not-found')).not.toBeInTheDocument()
})

test.each([
  [undefined, '/parent', true],
  ['/parent', '/parent', false],
  ['/parent/layout', '/parent', true],
  [rootRouteId, rootRouteId, false],
] as const)(
  'render-time notFound targeting %s preserves the right layouts',
  async (routeId, owner, keepParent) => {
    const missing = Object.freeze(notFound({ routeId, data: 'missing' }))
    const onCatch = vi.fn()
    const fallback = (props: NotFoundRouteProps) => (
      <p>{`${props.routeId}: ${props.data}`}</p>
    )
    const root = createRootRoute({
      component: () => (
        <main>
          <Outlet />
        </main>
      ),
      notFoundComponent: fallback,
    })
    const parent = createRoute({
      getParentRoute: () => root,
      path: 'parent',
      component: () => (
        <section>
          <Outlet />
        </section>
      ),
      notFoundComponent: fallback,
    })
    const layout = createRoute({
      getParentRoute: () => parent,
      path: 'layout',
      component: () => (
        <article>
          <Outlet />
        </article>
      ),
    })
    const child = createRoute({
      getParentRoute: () => layout,
      path: 'child',
      component: () => {
        throw missing
      },
    })
    const router = createRouter({
      routeTree: root.addChildren([
        parent.addChildren([layout.addChildren([child])]),
      ]),
      defaultErrorComponent: () => <p>Wrong boundary</p>,
      defaultOnCatch: onCatch,
      history,
    })
    render(<RouterProvider router={router} />)
    await router.navigate({ to: '/parent/layout' })
    const article = await screen.findByRole('article')
    const section = article.closest('section')
    const main = screen.getByRole('main')
    await router.navigate({ to: '/parent/layout/child' })
    const message = await screen.findByText(`${owner}: missing`)
    expect(message.closest('main')).toBe(main)
    expect(message.closest('section')).toBe(keepParent ? section : null)
    expect(screen.queryByRole('article')).toBeNull()
    expect(router.state.matches.some(isNotFoundMatch)).toBe(false)
    expect(onCatch).not.toHaveBeenCalled()
    await router.navigate({ to: '/parent/layout' })
    expect(await screen.findByRole('article')).toBeInTheDocument()
  },
)

test('a custom CatchNotFound around Outlet takes precedence and resets on navigation', async () => {
  const onCatch = vi.fn()
  const root = createRootRoute({
    component: () =>
      h(CatchNotFound, {
        children: h(Outlet),
        onCatch,
        fallback: () => <p>Custom fallback</p>,
      }),
    notFoundComponent: () => <p>Route fallback</p>,
  })

  const index = createRoute({
    getParentRoute: () => root,
    path: '/',
    component: () => {
      throw notFound()
    },
  })
  const next = createRoute({
    getParentRoute: () => root,
    path: 'next',
    component: () => <p>Next</p>,
  })
  const router = createRouter({
    routeTree: root.addChildren([index, next]),
    history,
  })
  render(<RouterProvider router={router} />)
  expect(await screen.findByText('Custom fallback')).toBeInTheDocument()
  await router.navigate({ to: '/next' })
  expect(await screen.findByText('Next')).toBeInTheDocument()
  expect(onCatch).toHaveBeenCalledOnce()
})

test.each([
  ['route', 'beforeUnmount', false],
  ['custom', 'beforeUnmount', false],
  ['custom', 'unmounted', true],
] as const)(
  'a departing 404 cannot replace the destination (%s boundary, %s, destination throws: %s)',
  async (boundary, hook, missing) => {
    const onTeardown = hook === 'beforeUnmount' ? onBeforeUnmount : onUnmounted
    const onCatch = vi.fn()
    const root = createRootRoute({
      component:
        boundary === 'custom'
          ? () => (
              <CatchNotFound
                onCatch={onCatch}
                fallback={(error) => <p>{String(error.data)}</p>}
              >
                <Outlet />
              </CatchNotFound>
            )
          : Outlet,
      notFoundComponent: () => <p>Missing</p>,
    })
    const index = createRoute({
      getParentRoute: () => root,
      path: '/',
      component: defineComponent({
        setup() {
          onTeardown(() => {
            throw notFound({ data: 'Departing' })
          })
          return () => <p>Leaving</p>
        },
      }),
    })
    const next = createRoute({
      getParentRoute: () => root,
      path: 'next',
      component: () => {
        if (missing) {
          throw notFound({ data: 'Destination' })
        }
        return <p>Next</p>
      },
    })
    const router = createRouter({
      routeTree: root.addChildren([index, next]),
      history,
    })
    render(<RouterProvider router={router} />)
    await screen.findByText('Leaving')
    await router.navigate({ to: '/next' })
    expect(
      await screen.findByText(missing ? 'Destination' : 'Next'),
    ).toBeInTheDocument()
    expect(onCatch).toHaveBeenCalledTimes(missing ? 1 : 0)
  },
)

test('CatchNotFound catches throws directly in the default slot', async () => {
  const root = createRootRoute({
    component: () =>
      h(
        CatchNotFound,
        {
          fallback: (error) => <p>{String(error.data)}</p>,
        },
        {
          default: () => {
            throw notFound({ data: 'Direct slot' })
          },
        },
      ),
  })

  const router = createRouter({ routeTree: root, history })
  render(<RouterProvider router={router} />)
  expect(await screen.findByText('Direct slot')).toBeInTheDocument()
})

test('CatchNotFound retries its outlet when the pending child settles', async () => {
  const loader = createControlledPromise<void>()
  const root = createRootRoute({
    component: () => (
      <CatchNotFound fallback={() => <p>Missing</p>}>
        <Outlet />
      </CatchNotFound>
    ),
  })
  const child = createRoute({
    getParentRoute: () => root,
    path: '/',
    loader: () => loader,
    pendingMs: 0,
    pendingMinMs: 0,
    pendingComponent: () => {
      throw notFound()
    },
    component: () => <p>Ready</p>,
  })
  const router = createRouter({
    routeTree: root.addChildren([child]),
    history,
  })
  render(<RouterProvider router={router} />)
  try {
    await screen.findByText('Missing')
  } finally {
    loader.resolve()
  }
  expect(await screen.findByText('Ready')).toBeInTheDocument()
})

test('a render-time notFound can still reach the legacy root boundary', async () => {
  const root = createRootRoute()
  const index = createRoute({
    getParentRoute: () => root,
    path: '/',
    component: () => {
      throw notFound()
    },
  })
  const router = createRouter({
    routeTree: root.addChildren([index]),
    history,
    notFoundRoute: new NotFoundRoute({
      getParentRoute: () => root,
      component: () => <p>Legacy</p>,
    }),
    defaultNotFoundComponent: () => <p>Loader fallback</p>,
  })
  render(<RouterProvider router={router} />)
  expect(await screen.findByText('Legacy')).toBeInTheDocument()
})

test('an unhandled render-time notFound reaches error handling, not the loader fallback', async () => {
  const root = createRootRoute({
    component: () => {
      throw notFound()
    },
  })
  const router = createRouter({
    routeTree: root,
    history,
    defaultNotFoundComponent: () => <p>Loader fallback</p>,
  })
  render(<RouterProvider router={router} />)
  expect(
    await screen.findByRole('heading', { name: 'Error' }),
  ).toBeInTheDocument()
})

test('beforeLoad notFound with routeId targets root notFoundComponent', async () => {
  const rootRoute = createRootRoute({
    component: () => <Outlet />,
    notFoundComponent: () => (
      <span data-testid="root-not-found">Root not found</span>
    ),
  })

  const parentRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/parent',
    component: () => <Outlet />,
    notFoundComponent: () => (
      <span data-testid="parent-not-found">Parent not found</span>
    ),
  })

  const childRoute = createRoute({
    getParentRoute: () => parentRoute,
    path: '/child',
    beforeLoad: () => {
      throw notFound({ routeId: rootRouteId })
    },
    component: () => <span data-testid="child-component">Child</span>,
  })

  const router = createRouter({
    routeTree: rootRoute.addChildren([parentRoute.addChildren([childRoute])]),
    history,
    notFoundMode: 'fuzzy',
  })

  render(<RouterProvider router={router} />)
  await router.navigate({ to: '/parent/child' })

  expect(await screen.findByTestId('root-not-found')).toBeInTheDocument()
  expect(screen.queryByTestId('child-component')).not.toBeInTheDocument()
})

test('beforeLoad notFound with routeId targets parent boundary and preserves parent loader data', async () => {
  const rootRoute = createRootRoute({
    component: () => <Outlet />,
    notFoundComponent: () => (
      <span data-testid="root-not-found">Root not found</span>
    ),
  })

  const ParentNotFoundComponent = defineComponent({
    setup() {
      const loaderData = parentRoute.useLoaderData()
      return () => (
        <span data-testid="parent-not-found-with-loader-data">
          {loaderData.value.message}
        </span>
      )
    },
  })

  const parentRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/parent',
    loader: () => ({ message: 'ready' }),
    component: () => <Outlet />,
    notFoundComponent: ParentNotFoundComponent,
  })

  const childRoute = createRoute({
    getParentRoute: () => parentRoute,
    path: '/child',
    beforeLoad: () => {
      throw notFound({ routeId: parentRoute.id })
    },
    component: () => <span data-testid="child-component">Child</span>,
  })

  const router = createRouter({
    routeTree: rootRoute.addChildren([parentRoute.addChildren([childRoute])]),
    history,
    notFoundMode: 'fuzzy',
  })

  render(<RouterProvider router={router} />)
  await router.navigate({ to: '/parent/child' })

  expect(
    await screen.findByTestId('parent-not-found-with-loader-data'),
  ).toHaveTextContent('ready')
  expect(screen.queryByTestId('child-component')).not.toBeInTheDocument()
})

test('beforeLoad notFound with non-exact routeId falls back to root notFoundComponent', async () => {
  const rootRoute = createRootRoute({
    component: () => <Outlet />,
    notFoundComponent: () => (
      <span data-testid="root-not-found">Root not found</span>
    ),
  })

  const parentRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/parent',
    component: () => <Outlet />,
    notFoundComponent: () => (
      <span data-testid="parent-not-found">Parent not found</span>
    ),
  })

  const childRoute = createRoute({
    getParentRoute: () => parentRoute,
    path: '/child',
    beforeLoad: () => {
      throw notFound({ routeId: `${parentRoute.id}/` as never })
    },
    component: () => <span data-testid="child-component">Child</span>,
  })

  const router = createRouter({
    routeTree: rootRoute.addChildren([parentRoute.addChildren([childRoute])]),
    history,
    notFoundMode: 'fuzzy',
  })

  render(<RouterProvider router={router} />)
  await router.navigate({ to: '/parent/child' })

  expect(await screen.findByTestId('root-not-found')).toBeInTheDocument()
  expect(screen.queryByTestId('parent-not-found')).not.toBeInTheDocument()
  expect(screen.queryByTestId('child-component')).not.toBeInTheDocument()
})
