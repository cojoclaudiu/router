import { afterEach, beforeEach, expect, test } from 'vitest'
import { cleanup, render, screen } from '@solidjs/testing-library'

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

    render(() => <RouterProvider router={router} />)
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

  render(() => <RouterProvider router={router} />)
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

  render(() => <RouterProvider router={router} />)
  await router.navigate({ to: '/parent/child' })

  expect(await screen.findByTestId('child-not-found')).toBeInTheDocument()
  expect(screen.queryByTestId('parent-not-found')).not.toBeInTheDocument()
  expect(screen.queryByTestId('root-not-found')).not.toBeInTheDocument()
})

test.each([
  ['bare', 'parent', true],
  ['parent', 'parent', false],
  ['child', 'parent', true],
  ['root', 'root', false],
  ['explicit', 'explicit', true],
] as const)('render notFound: %s target', async (target, owner, keepParent) => {
  const missing = notFound({
    routeId:
      target === 'parent'
        ? '/parent'
        : target === 'child'
          ? '/parent/child'
          : target === 'root'
            ? rootRouteId
            : undefined,
  })
  const rootRoute = createRootRoute({
    component: () => (
      <main>
        Root layout
        <Outlet />
      </main>
    ),
    notFoundComponent: () => <span>root fallback</span>,
  })

  const parentRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/parent',
    component: () => (
      <section>
        Parent layout
        {target === 'explicit' ? (
          <CatchNotFound fallback={() => <span>explicit fallback</span>}>
            <Outlet />
          </CatchNotFound>
        ) : (
          <Outlet />
        )}
      </section>
    ),
    notFoundComponent: ({ routeId }) => (
      <span data-owner={routeId}>parent fallback</span>
    ),
  })

  const childRoute = createRoute({
    getParentRoute: () => parentRoute,
    path: '/child',
    errorComponent: target === 'bare' ? undefined : () => 'Wrong boundary',
    component: () => {
      throw missing
    },
  })

  const sibling = createRoute({
    getParentRoute: () => parentRoute,
    path: '/sibling',
    component: () => <span>Sibling</span>,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      parentRoute.addChildren([childRoute, sibling]),
    ]),
    history,
    notFoundMode: 'fuzzy',
  })

  render(() => <RouterProvider router={router} />)
  await router.navigate({ to: '/parent/child' })

  const fallback = await screen.findByText(`${owner} fallback`)
  if (owner === 'parent') {
    expect(fallback).toHaveAttribute('data-owner', parentRoute.id)
  }
  expect(screen.getByText('Root layout')).toBeInTheDocument()
  expect(!!screen.queryByText('Parent layout')).toBe(keepParent)
  if (target === 'bare') {
    expect(missing.routeId).toBeUndefined()
  }
  await router.navigate({ to: '/parent/sibling' })
  expect(await screen.findByText('Sibling')).toBeInTheDocument()
})

test.each([false, true])(
  'CatchNotFound in InnerWrap handles bare render misses before error UI (global disabled: %s)',
  async (disableGlobalCatchBoundary) => {
    const root = createRootRoute({
      shellComponent: (props) => <main>Root shell{props.children}</main>,
      errorComponent: () => 'Root error',
    })
    const home = createRoute({
      getParentRoute: () => root,
      path: '/',
      component: () => <p>Home</p>,
    })
    const child = createRoute({
      getParentRoute: () => root,
      path: '/bad',
      component: () => {
        throw notFound()
      },
    })
    const router = createRouter({
      history,
      disableGlobalCatchBoundary,
      routeTree: root.addChildren([home, child]),
      InnerWrap: (props) => (
        <CatchNotFound fallback={() => <p>Outer fallback</p>}>
          {props.children}
        </CatchNotFound>
      ),
    })
    render(() => <RouterProvider router={router} />)
    expect(await screen.findByText('Home')).toBeInTheDocument()
    await router.navigate({ to: '/bad' })
    expect(await screen.findByText('Outer fallback')).toBeInTheDocument()
    expect(screen.getByText('Root shell')).toBeInTheDocument()
    history.back()
    expect(await screen.findByText('Home')).toBeInTheDocument()
  },
)

test('a loader failure with a notFound cause still reaches its error component', async () => {
  const root = createRootRoute({
    errorComponent: ({ error }) => <p>{error.message}</p>,
  })
  const child = createRoute({
    getParentRoute: () => root,
    path: '/',
    loader: () => {
      throw new Error('Load failed', { cause: notFound() })
    },
  })
  const router = createRouter({
    history,
    routeTree: root.addChildren([child]),
    InnerWrap: (props) => (
      <CatchNotFound fallback={() => <p>Render miss</p>}>
        {props.children}
      </CatchNotFound>
    ),
  })
  render(() => <RouterProvider router={router} />)
  expect(await screen.findByText('Load failed')).toBeInTheDocument()
})

test('a recorded root miss uses the default while render misses and unmatched URLs use the legacy route', async () => {
  const root = createRootRoute({
    beforeLoad: ({ location }) => {
      if (location.pathname === '/') {
        throw notFound()
      }
    },
  })
  const child = createRoute({
    getParentRoute: () => root,
    path: '/render',
    component: () => {
      throw notFound()
    },
  })
  const router = createRouter({
    history,
    routeTree: root.addChildren([child]),
    defaultNotFoundComponent: () => <p>Default fallback</p>,
    notFoundRoute: new NotFoundRoute({
      getParentRoute: () => root,
      component: () => <p>Legacy fallback</p>,
    }),
  })
  render(() => <RouterProvider router={router} />)
  expect(await screen.findByText('Default fallback')).toBeInTheDocument()
  await router.navigate({ to: '/render' })
  expect(await screen.findByText('Legacy fallback')).toBeInTheDocument()
  await router.navigate({ to: '/unmatched' })
  expect(await screen.findByText('Legacy fallback')).toBeInTheDocument()
})

test('a render miss without an explicit catch reaches error handling inside the root shell', async () => {
  const root = createRootRoute({
    shellComponent: (props) => <main>Root shell{props.children}</main>,
  })
  const index = createRoute({
    getParentRoute: () => root,
    path: '/',
    component: () => {
      throw notFound()
    },
  })
  const router = createRouter({
    history,
    routeTree: root.addChildren([index]),
    defaultNotFoundComponent: () => 'Loader fallback',
  })
  render(() => <RouterProvider router={router} />)
  expect(await screen.findByText('Something went wrong!')).toBeInTheDocument()
  expect(screen.getByText('Root shell')).toBeInTheDocument()
})

test('beforeLoad notFound with routeId targets parent notFoundComponent', async () => {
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
      throw notFound({ routeId: parentRoute.id })
    },
    component: () => <span data-testid="child-component">Child</span>,
  })

  const router = createRouter({
    routeTree: rootRoute.addChildren([parentRoute.addChildren([childRoute])]),
    history,
  })

  render(() => <RouterProvider router={router} />)
  await router.navigate({ to: '/parent/child' })

  expect(await screen.findByTestId('parent-not-found')).toBeInTheDocument()
  expect(screen.queryByTestId('child-component')).not.toBeInTheDocument()
})

test('beforeLoad notFound with routeId targets parent boundary and preserves parent loader data', async () => {
  const rootRoute = createRootRoute({
    component: () => <Outlet />,
    notFoundComponent: () => (
      <span data-testid="root-not-found">Root not found</span>
    ),
  })

  const parentRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/parent',
    loader: () => ({ message: 'ready' }),
    component: () => <Outlet />,
    notFoundComponent: () => {
      const loaderData = parentRoute.useLoaderData()
      return (
        <span data-testid="parent-not-found-with-loader-data">
          {loaderData().message}
        </span>
      )
    },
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
  })

  render(() => <RouterProvider router={router} />)
  await router.navigate({ to: '/parent/child' })

  expect(
    await screen.findByTestId('parent-not-found-with-loader-data'),
  ).toHaveTextContent('ready')
  expect(screen.queryByTestId('child-component')).not.toBeInTheDocument()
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
  })

  render(() => <RouterProvider router={router} />)
  await router.navigate({ to: '/parent/child' })

  expect(await screen.findByTestId('root-not-found')).toBeInTheDocument()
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

  render(() => <RouterProvider router={router} />)
  await router.navigate({ to: '/parent/child' })

  expect(await screen.findByTestId('root-not-found')).toBeInTheDocument()
  expect(screen.queryByTestId('parent-not-found')).not.toBeInTheDocument()
  expect(screen.queryByTestId('child-component')).not.toBeInTheDocument()
})
