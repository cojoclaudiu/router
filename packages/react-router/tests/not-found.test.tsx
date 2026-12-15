import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { useState } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'

import {
  CatchNotFound,
  Link,
  Outlet,
  RouterProvider,
  Scripts,
  createBrowserHistory,
  createControlledPromise,
  createLazyRoute,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  isNotFoundMatch,
  notFound,
  rootRouteId,
  useMatch,
} from '../src'
import {
  RouterServer,
  createRequestHandler,
  renderRouterToString,
} from '../src/ssr/server'
import type { AnyRouter, NotFoundRouteProps, RouterHistory } from '../src'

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

test('navigating to an actively preloaded missing URL renders the global not-found boundary', async () => {
  const missingLoaderStarted = createControlledPromise<void>()
  const missingLoader = createControlledPromise<void>()
  const rootRoute = createRootRoute({
    component: Outlet,
    notFoundComponent: () => <div>Missing URL boundary</div>,
    loader: ({ location }) => {
      if (location.pathname === '/missing') {
        missingLoaderStarted.resolve()
        return missingLoader
      }
      return
    },
    shouldReload: true,
  })
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    component: () => <div>Home</div>,
  })
  const router = createRouter({
    routeTree: rootRoute.addChildren([indexRoute]),
    history,
  })

  render(<RouterProvider router={router} />)
  expect(await screen.findByText('Home')).toBeInTheDocument()

  const preload = router.preloadRoute({ to: '/missing' } as any)
  await missingLoaderStarted
  const navigation = router.navigate({ to: '/missing' } as any)
  missingLoader.resolve()
  await act(() => Promise.all([preload, navigation]))

  expect(screen.getByText('Missing URL boundary')).toBeInTheDocument()
  expect(screen.queryByText('Home')).not.toBeInTheDocument()
})

test('a lazy route notFoundComponent handles an eager beforeLoad failure', async () => {
  const rootRoute = createRootRoute({
    component: Outlet,
    notFoundComponent: () => <div>Root not found</div>,
  })
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    component: () => <div>Home</div>,
  })
  const failingRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/lazy-not-found',
    beforeLoad: () => {
      throw notFound()
    },
  }).lazy(() =>
    Promise.resolve(
      createLazyRoute('/lazy-not-found')({
        notFoundComponent: () => <div>Lazy route not found</div>,
      }),
    ),
  )
  const router = createRouter({
    routeTree: rootRoute.addChildren([indexRoute, failingRoute]),
    history,
  })

  render(<RouterProvider router={router} />)
  expect(await screen.findByText('Home')).toBeInTheDocument()

  await act(() => router.navigate({ to: '/lazy-not-found' }))

  expect(screen.getByText('Lazy route not found')).toBeInTheDocument()
  expect(screen.queryByText('Root not found')).not.toBeInTheDocument()
})

test('SSR uses a lazy route notFoundComponent for an eager beforeLoad failure', async () => {
  const rootRoute = createRootRoute({
    // Streaming SSR requires the <Scripts /> boundary in the shell.
    shellComponent: ({ children }) => (
      <>
        {children}
        <Scripts />
      </>
    ),
    component: Outlet,
    notFoundComponent: () => <div>Root not found</div>,
  })
  const failingRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/lazy-not-found',
    beforeLoad: () => {
      throw notFound()
    },
  }).lazy(() =>
    Promise.resolve(
      createLazyRoute('/lazy-not-found')({
        notFoundComponent: () => <div>Lazy route not found</div>,
      }),
    ),
  )
  const handler = createRequestHandler({
    request: new Request('http://localhost/lazy-not-found'),
    createRouter: () =>
      createRouter({
        routeTree: rootRoute.addChildren([failingRoute]),
        isServer: true,
      }),
  })

  const response = await handler(({ router, responseHeaders }) =>
    renderRouterToString({
      router,
      responseHeaders,
      children: <RouterServer router={router} />,
    }),
  )

  expect(response.status).toBe(404)
  const html = await response.text()
  expect(html).toContain('Lazy route not found')
  expect(html).not.toContain('Root not found')
})

test.each(['client', 'server'] as const)(
  'a lazy child boundary handles a fuzzy URL miss on the %s',
  async (environment) => {
    const rootRoute = createRootRoute({
      // Streaming SSR requires the <Scripts /> boundary in the shell; the
      // client render outputs no scripts here.
      shellComponent: ({ children }) => (
        <>
          {children}
          <Scripts />
        </>
      ),
      component: Outlet,
      notFoundComponent: () => <div>Root fuzzy boundary</div>,
    })
    const parentRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/parent',
      component: Outlet,
      notFoundComponent: () => <div>Parent fuzzy boundary</div>,
    })
    const childRoute = createRoute({
      getParentRoute: () => parentRoute,
      path: '/child',
    }).lazy(() =>
      Promise.resolve(
        createLazyRoute('/parent/child')({
          notFoundComponent: () => <div>Lazy child fuzzy boundary</div>,
        }),
      ),
    )
    const routeTree = rootRoute.addChildren([
      parentRoute.addChildren([childRoute]),
    ])

    if (environment === 'client') {
      const router = createRouter({ routeTree, history })
      render(<RouterProvider router={router} />)
      await act(() => router.navigate({ to: '/parent/child/missing' as any }))

      expect(screen.getByText('Lazy child fuzzy boundary')).toBeInTheDocument()
      expect(
        screen.queryByText('Parent fuzzy boundary'),
      ).not.toBeInTheDocument()
      return
    }

    const response = await createRequestHandler({
      request: new Request('http://localhost/parent/child/missing'),
      createRouter: () => createRouter({ routeTree, isServer: true }),
    })(({ router, responseHeaders }) =>
      renderRouterToString({
        router,
        responseHeaders,
        children: <RouterServer router={router} />,
      }),
    )

    expect(response.status).toBe(404)
    const html = await response.text()
    expect(html).toContain('Lazy child fuzzy boundary')
    expect(html).not.toContain('Parent fuzzy boundary')
  },
)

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

test.each(['Root fallback', 'Default fallback', 'Not Found'])(
  'a root guard 404 renders %s instead of the legacy notFoundRoute',
  async (expected) => {
    const root = createRootRoute({
      beforeLoad: () => {
        throw notFound()
      },
      notFoundComponent:
        expected === 'Root fallback' ? () => <p>Root fallback</p> : undefined,
    })
    const index = createRoute({ getParentRoute: () => root, path: '/' })
    const router = createRouter({
      history,
      routeTree: root.addChildren([index]),
      defaultNotFoundComponent:
        expected === 'Not Found' ? undefined : () => <p>Default fallback</p>,
      notFoundRoute: createRoute({
        getParentRoute: () => root,
        path: '/404',
        component: () => <p>Legacy fallback</p>,
      }),
    })

    render(<RouterProvider router={router} />)
    expect(await screen.findByText(expected)).toBeInTheDocument()
  },
)

test.each([true, false])(
  'CatchNotFound around the outlet wins before the layout fallback (configured: %s)',
  async (configured) => {
    const onCatch = vi.fn()
    const pending = createControlledPromise<void>()
    function Fallback() {
      const match = useMatch({ strict: false })
      return <p>Custom fallback for {match.routeId}</p>
    }
    const root = createRootRoute({
      beforeLoad: ({ location }) =>
        location.pathname === '/next' ? pending : undefined,
      notFoundComponent: configured ? () => <p>Layout fallback</p> : undefined,
      component: () => (
        <CatchNotFound fallback={Fallback} onCatch={onCatch}>
          <Outlet />
        </CatchNotFound>
      ),
    })
    const child = createRoute({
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
      routeTree: root.addChildren([child, next]),
      history,
    })
    render(<RouterProvider router={router} />)
    expect(
      await screen.findByText(`Custom fallback for ${rootRouteId}`),
    ).toBeInTheDocument()
    const navigation = router.navigate({ to: '/next' })
    await act(async () => {
      pending.resolve()
      await navigation
    })
    expect(screen.getByText('Next')).toBeInTheDocument()
    expect(onCatch).toHaveBeenCalledOnce()
  },
)

test('a removed layout cannot intercept a render-time notFound', async () => {
  const root = createRootRoute({
    component: () => (
      <CatchNotFound fallback={() => <p>Explicit fallback</p>}>
        <Outlet />
      </CatchNotFound>
    ),
  })
  const layout = createRoute({
    getParentRoute: () => root,
    path: 'parent',
    notFoundComponent: () => <p>Old layout fallback</p>,
  })
  const child = createRoute({
    getParentRoute: () => layout,
    path: 'child',
    component: function Child() {
      const [missing, setMissing] = useState(false)
      if (missing) {
        throw notFound()
      }
      return <button onClick={() => setMissing(true)}>Show missing</button>
    },
  })
  const router: AnyRouter = createRouter({
    routeTree: root.addChildren([layout.addChildren([child])]),
    history: createMemoryHistory({ initialEntries: ['/parent/child'] }),
  })
  render(<RouterProvider router={router} />)
  const button = await screen.findByText('Show missing')

  const next = createRootRoute()
  const flat = createRoute({ getParentRoute: () => next, path: 'parent/child' })
  router.update({ routeTree: next.addChildren([flat]) })
  fireEvent.click(button)
  expect(await screen.findByText('Explicit fallback')).toBeInTheDocument()
})

test.each(['unhandled', 'default', 'legacy'] as const)(
  'a render-time notFound without a route notFoundComponent reaches the %s boundary',
  async (mode) => {
    const root = createRootRoute({
      component: () => (
        <main>
          <Outlet />
        </main>
      ),
    })
    const child = createRoute({
      getParentRoute: () => root,
      path: '/',
      component: () => {
        throw notFound()
      },
    })
    const router = createRouter({
      history,
      routeTree: root.addChildren([child]),
      defaultNotFoundComponent:
        mode === 'unhandled' ? undefined : () => <p>Loader fallback</p>,
      defaultErrorComponent:
        mode === 'default' ? () => <p>Ordinary error</p> : undefined,
      notFoundRoute:
        mode === 'legacy'
          ? createRoute({
              getParentRoute: () => root,
              path: '/404',
              component: () => <p>Legacy fallback</p>,
            })
          : undefined,
    })
    render(<RouterProvider router={router} />)
    if (mode === 'legacy') {
      expect(await screen.findByRole('main')).toHaveTextContent(
        'Legacy fallback',
      )
    } else {
      expect(
        await screen.findByText('Something went wrong!'),
      ).toBeInTheDocument()
    }
    expect(router.state.matches.some(isNotFoundMatch)).toBe(false)
  },
)

test('the route error boundary catches a failing local not-found component', async () => {
  const onCatch = vi.fn()
  const root = createRootRoute()
  const child = createRoute({
    getParentRoute: () => root,
    path: '/',
    component: () => {
      throw notFound()
    },
    notFoundComponent: () => {
      throw new Error('Missing page failed')
    },
    errorComponent: ({ error }) => <p>Local: {String(error)}</p>,
    onCatch,
  })
  const router = createRouter({ routeTree: root.addChildren([child]), history })
  render(<RouterProvider router={router} />)
  expect(
    await screen.findByText('Local: Error: Missing page failed'),
  ).toBeInTheDocument()
  expect(onCatch).toHaveBeenCalledOnce()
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
  'render-time notFound targeting %s uses the correct layout and leaves matches alone',
  async (routeId, owner, keepParent) => {
    const onCatch = vi.fn()
    const missing = Object.freeze(notFound({ routeId, data: 'missing' }))
    function Missing(props: NotFoundRouteProps) {
      const match = useMatch({ strict: false })
      return (
        <p>
          {match.routeId}: {props.routeId}: {String(props.data)}
        </p>
      )
    }
    const root = createRootRoute({
      component: () => (
        <main>
          <Outlet />
        </main>
      ),
      notFoundComponent: Missing,
    })
    const parent = createRoute({
      getParentRoute: () => root,
      path: 'parent',
      component: () => (
        <section>
          <Outlet />
        </section>
      ),
      notFoundComponent: Missing,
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
      errorComponent: () => <p>Wrong error boundary</p>,
      component: () => {
        throw missing
      },
    })
    const router = createRouter({
      routeTree: root.addChildren([
        parent.addChildren([layout.addChildren([child])]),
      ]),
      history,
      defaultErrorComponent: () => <p>Wrong default boundary</p>,
      defaultNotFoundComponent: Missing,
      defaultOnCatch: onCatch,
    })
    render(<RouterProvider router={router} />)
    await act(() => router.navigate({ to: '/parent/layout' }))
    const article = await screen.findByRole('article')
    const section = article.closest('section')
    await act(() => router.navigate({ to: '/parent/layout/child' }))
    const fallback = await screen.findByText(`${owner}: ${owner}: missing`)
    expect(fallback.closest('main')).not.toBeNull()
    expect(fallback.closest('section')).toBe(keepParent ? section : null)
    expect(fallback.closest('article')).toBeNull()
    expect(router.state.matches.some(isNotFoundMatch)).toBe(false)
    expect(onCatch).not.toHaveBeenCalled()
    await act(() => router.navigate({ to: '/parent/layout' }))
    expect(screen.getByRole('article')).toBeInTheDocument()
  },
)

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

  const parentRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/parent',
    loader: () => ({ message: 'ready' }),
    component: () => <Outlet />,
    notFoundComponent: () => {
      const loaderData = parentRoute.useLoaderData()
      return (
        <span data-testid="parent-not-found-with-loader-data">
          {loaderData.message}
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
