import * as Vue from 'vue'
import { renderToString } from 'vue/server-renderer'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { hydrate as hydrateRouter } from '@tanstack/router-core/ssr/client'
import {
  NotFoundRoute,
  Outlet,
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  lazyRouteComponent,
  notFound,
} from '../src'
import { dehydrateToBootstrap } from './ssr-test-utils'
import type { TsrSsrGlobal } from '@tanstack/router-core/ssr/client'
import type { ErrorComponentProps } from '../src'

declare global {
  interface Window {
    $_TSR?: TsrSsrGlobal
  }
}

const testCleanups: Array<() => void | Promise<void>> = []

afterEach(async () => {
  while (testCleanups.length) {
    await testCleanups.pop()!()
  }
  vi.restoreAllMocks()
  window.$_TSR = undefined
  document.body.innerHTML = ''
})

describe('hydrating a server-capped boundary lane', () => {
  test.each([
    ['recorded', 'Default: missing'],
    ['built-in', 'Not Found'],
    ['unmatched', 'Legacy'],
  ] as const)(
    'keeps the %s 404 with a legacy notFoundRoute',
    async (kind, expected) => {
      const makeRouter = (isServer: boolean) => {
        const root = createRootRoute({
          beforeLoad: () => {
            if (kind !== 'unmatched') {
              throw notFound({ data: 'missing' })
            }
          },
        })
        const index = createRoute({ getParentRoute: () => root, path: '/' })
        return createRouter({
          routeTree: root.addChildren([index]),
          history: createMemoryHistory({
            initialEntries: [kind === 'unmatched' ? '/missing' : '/'],
          }),
          notFoundRoute: new NotFoundRoute({
            getParentRoute: () => root,
            component: () => <p>Legacy</p>,
          }),
          defaultNotFoundComponent:
            kind === 'built-in'
              ? undefined
              : ({ data }) => <p>Default: {String(data)}</p>,
          isServer,
        })
      }
      const server = makeRouter(true)
      testCleanups.push(() => server.serverSsr?.cleanup())
      window.$_TSR = await dehydrateToBootstrap(server)
      const container = document.createElement('div')
      container.innerHTML = await renderToString(
        Vue.createSSRApp(() => <RouterProvider router={server} />),
      )
      const original = container.querySelector('p')
      expect(original).toHaveTextContent(expected)
      const client = makeRouter(false)
      await hydrateRouter(client)
      const app = Vue.createSSRApp(() => <RouterProvider router={client} />)
      app.mount(container)
      testCleanups.push(() => app.unmount())
      await Vue.nextTick()
      expect(container.querySelector('p')).toBe(original)
      expect(container).toHaveTextContent(expected)
    },
  )

  test.each([
    ['ancestor', true, 'Ancestor: Error: failed'],
    ['root', true, 'Root'],
    ['root-loader', true, 'Root'],
    ['default', false, 'Default'],
    ['global', true, ''],
    ['notFound', false, 'Missing'],
    ['data-only', true, 'Pending'],
  ] as const)(
    'hydrates the correct fallback for a route failure (%s) without a mismatch',
    async (owner, restore, expected) => {
      const makeRouter = (isServer: boolean) => {
        const root = createRootRoute({
          shellComponent: Vue.defineComponent(
            (_, { slots }) =>
              () =>
                Vue.h('main', [...slots.default!(), Vue.h('footer', 'End')]),
          ),
          loader:
            owner === 'root-loader'
              ? () => {
                  throw new Error('root failed')
                }
              : undefined,
          errorComponent:
            owner === 'root' || owner === 'root-loader'
              ? () => <p>Root</p>
              : undefined,
          notFoundComponent: () => <p>Root 404</p>,
        })
        const parent = createRoute({
          getParentRoute: () => root,
          path: 'parent',
          component: () => (
            <section>
              <Outlet />
            </section>
          ),
          notFoundComponent: () => <p>Missing</p>,
          errorComponent:
            owner === 'global' || owner === 'root'
              ? undefined
              : lazyRouteComponent(async () => ({
                  default: ({ error }: ErrorComponentProps) => (
                    <p>Ancestor: {String(error)}</p>
                  ),
                })),
        })
        const child = createRoute({
          getParentRoute: () => parent,
          path: 'child',
          ssr: owner === 'data-only' ? 'data-only' : true,
          pendingComponent: () => <p>Pending</p>,
          errorComponent: owner === 'ancestor' ? false : undefined,
          loader:
            owner === 'root-loader'
              ? undefined
              : () => {
                  throw owner === 'notFound' ? notFound() : new Error('failed')
                },
          component: () => <p>Child</p>,
        })
        return createRouter({
          routeTree: root.addChildren([parent.addChildren([child])]),
          history: createMemoryHistory({ initialEntries: ['/parent/child'] }),
          defaultPendingMinMs: 0,
          defaultErrorComponent:
            owner === 'ancestor' || owner === 'default'
              ? () => <p>Default</p>
              : undefined,
          scrollRestoration: restore || (() => false),
          isServer,
        })
      }
      const server = makeRouter(true)
      testCleanups.push(() => server.serverSsr?.cleanup())
      window.$_TSR = await dehydrateToBootstrap(server)
      const container = document.createElement('div')
      container.innerHTML = await renderToString(
        Vue.createSSRApp(() => <RouterProvider router={server} />),
      )
      expect(container.firstChild).toBe(container.querySelector('main'))
      expect(container.querySelector('section') !== null).toBe(
        owner !== 'ancestor' && owner !== 'root' && owner !== 'root-loader',
      )
      // The inline restoration script removes itself before Vue hydrates.
      expect(container.querySelectorAll('script')).toHaveLength(restore ? 1 : 0)
      container.querySelector('script')?.remove()
      expect(container.textContent).toBe(`${expected}End`)
      const original = container.querySelector('p')
      const client = makeRouter(false)
      await hydrateRouter(client)
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const error = vi.spyOn(console, 'error').mockImplementation(() => {})
      const app = Vue.createSSRApp(() => <RouterProvider router={client} />)
      app.mount(container)
      testCleanups.push(() => app.unmount())
      await Vue.nextTick()
      if (owner === 'global') {
        expect(container.querySelector('.error h1')).toHaveTextContent('Error')
        expect(container).toHaveTextContent('failed')
      } else if (owner === 'data-only') {
        await vi.waitFor(() =>
          expect(container).toHaveTextContent('Ancestor: Error: failed'),
        )
      } else {
        expect(container.querySelector('p')).toBe(original)
        expect(container.textContent).toBe(`${expected}End`)
      }
      expect([error.mock.calls, warn.mock.calls].flat(2).join(' ')).not.toMatch(
        /hydration|mismatch/i,
      )
    },
  )

  test.each([
    ['error', 'parent'],
    ['notFound', 'parent'],
    ['error', 'root'],
    ['notFound', 'root'],
  ] as const)(
    'keeps the server-rendered %s %s boundary visible through hydration',
    async (outcome, boundary) => {
      const childLoader = vi.fn(() => 'child data')
      const makeRouteTree = () => {
        const boundaryOptions = {
          beforeLoad: () => {
            throw outcome === 'notFound'
              ? notFound()
              : new Error('server route failure')
          },
          pendingComponent: () => (
            <div data-testid="boundary-pending">Boundary pending</div>
          ),
          errorComponent: () => (
            <div data-testid="boundary-error">Boundary error</div>
          ),
          notFoundComponent: () => (
            <div data-testid="boundary-not-found">Boundary not found</div>
          ),
        }
        const rootRoute = createRootRoute({
          component: Outlet,
          ...(boundary === 'root' ? boundaryOptions : {}),
        })
        const parentRoute = createRoute({
          getParentRoute: () => rootRoute,
          path: '/parent',
          component: Outlet,
          ...(boundary === 'parent' ? boundaryOptions : {}),
        })
        const childRoute = createRoute({
          getParentRoute: () => parentRoute,
          path: '/child',
          loader: childLoader,
          component: () => <div>Child</div>,
        })
        return rootRoute.addChildren([parentRoute.addChildren([childRoute])])
      }

      const serverRouter = createRouter({
        routeTree: makeRouteTree(),
        history: createMemoryHistory({
          initialEntries: ['/parent/child'],
        }),
      })
      serverRouter.isServer = true
      testCleanups.push(() => serverRouter.serverSsr?.cleanup())
      window.$_TSR = await dehydrateToBootstrap(serverRouter)

      const serverMatches = serverRouter.stores.matches.get()
      expect(serverMatches).toHaveLength(3)
      const serverBoundary = serverMatches[boundary === 'root' ? 0 : 1]!
      if (outcome === 'notFound' && boundary === 'root') {
        expect(serverBoundary).toMatchObject({
          status: 'success',
          _notFound: true,
        })
      } else {
        expect(serverBoundary.status).toBe(outcome)
      }

      const serverApp = Vue.createSSRApp(
        Vue.defineComponent({
          setup: () => () => <RouterProvider router={serverRouter} />,
        }),
      )
      const serverHtml = await renderToString(serverApp)
      const expectedBoundary =
        outcome === 'notFound' ? 'Boundary not found' : 'Boundary error'
      expect(serverHtml).toContain(expectedBoundary)

      const clientRouter = createRouter({
        routeTree: makeRouteTree(),
        history: createMemoryHistory({
          initialEntries: ['/parent/child'],
        }),
      })

      await hydrateRouter(clientRouter)

      const container = document.createElement('div')
      container.innerHTML = serverHtml
      document.body.appendChild(container)
      const consoleError = vi
        .spyOn(console, 'error')
        .mockImplementation(() => {})
      const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const clientApp = Vue.createSSRApp(
        Vue.defineComponent({
          setup: () => () => <RouterProvider router={clientRouter} />,
        }),
      )
      let clientAppMounted = false
      testCleanups.push(() => {
        if (clientAppMounted) {
          clientApp.unmount()
        }
        container.remove()
      })

      clientApp.mount(container)
      clientAppMounted = true
      await Vue.nextTick()

      expect(container).toHaveTextContent(expectedBoundary)
      expect(container).not.toHaveTextContent('Boundary pending')
      expect(
        [consoleError.mock.calls, consoleWarn.mock.calls].flat(2).join(' '),
      ).not.toMatch(/hydration|mismatch/i)
      expect(childLoader).not.toHaveBeenCalled()
    },
  )
})
