import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, render, screen } from '@solidjs/testing-library'
import { ErrorBoundary } from 'solid-js'
import {
  RouterProvider,
  createRootRoute,
  createRoute,
  createRouter,
} from '../src'
import type { JSX } from 'solid-js'

function ThrowingComponent() {
  throw new Error('Test error')
}

// Custom error boundary to catch errors that bubble up
function TestErrorBoundary(props: { children: JSX.Element }) {
  return (
    <ErrorBoundary
      fallback={(err) => (
        <div>External Error Boundary Caught: {err.message}</div>
      )}
    >
      {props.children}
    </ErrorBoundary>
  )
}

function createTestRouter(
  disableGlobalCatchBoundary: boolean,
  loader?: () => never,
) {
  const rootRoute = createRootRoute({})
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/',
    loader,
    component: ThrowingComponent,
  })

  const routeTree = rootRoute.addChildren([indexRoute])
  return createRouter({
    routeTree,
    disableGlobalCatchBoundary,
  })
}

afterEach(() => {
  vi.resetAllMocks()
  window.history.replaceState(null, 'root', '/')
  cleanup()
})

describe('disableGlobalCatchBoundary option', () => {
  test('the global fallback does not report an error to a disabled root boundary', async () => {
    const onCatch = vi.fn()
    const root = createRootRoute({ errorComponent: false, onCatch })
    const child = createRoute({
      getParentRoute: () => root,
      path: '/',
      component: ThrowingComponent,
    })
    const router = createRouter({ routeTree: root.addChildren([child]) })
    render(() => <RouterProvider router={router} />)

    expect(await screen.findByText('Something went wrong!')).toBeInTheDocument()
    expect(onCatch).not.toHaveBeenCalled()
  })

  test('catches errors in global boundary when disableGlobalCatchBoundary is false', async () => {
    const router = createTestRouter(false)

    render(() => <RouterProvider router={router} />)

    // The global CatchBoundary shows "Something went wrong!" by default
    const errorElement = await screen.findByText('Something went wrong!')
    expect(errorElement).toBeInTheDocument()
  })

  test.each(['render', 'loader'])(
    '%s errors reach external boundaries when disabled',
    async (source) => {
      const router = createTestRouter(
        true,
        source === 'loader'
          ? () => {
              throw new Error('Loader error')
            }
          : undefined,
      )

      // Wrap RouterProvider in an external error boundary
      render(() => (
        <TestErrorBoundary>
          <RouterProvider router={router} />
        </TestErrorBoundary>
      ))

      // Error should bubble up and be caught by the external error boundary
      const externalErrorElement = await screen.findByText(
        `External Error Boundary Caught: ${source === 'loader' ? 'Loader' : 'Test'} error`,
      )
      expect(externalErrorElement).toBeInTheDocument()
    },
  )
})
