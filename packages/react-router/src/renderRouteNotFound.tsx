import * as React from 'react'
import { DefaultGlobalNotFound, catchNotFoundContext } from './not-found'
import { matchContext } from './matchContext'
import { useRouter } from './useRouter'
import { wrapInNonRouteComponentContext } from './nonRouteComponentContext'
import type {
  AnyRoute,
  AnyRouteMatch,
  AnyRouter,
  NotFoundError,
} from '@tanstack/router-core'

export function getNotFoundComponent(router: AnyRouter, route: AnyRoute) {
  return (
    route.options.notFoundComponent ??
    (route.isRoot ? router.options.notFoundRoute?.options.component : undefined)
  )
}

export function RouteNotFound({
  match,
  parent,
  error,
}: {
  match: AnyRouteMatch
  parent: AnyRoute | undefined
  error: NotFoundError
}) {
  const router = useRouter()
  const explicit = React.useContext(catchNotFoundContext)
  const route = router.routesById[match.routeId]
  if (
    (!error.routeId || error.routeId === match.routeId) &&
    getNotFoundComponent(router, route)
  ) {
    return renderRouteNotFound(router, route, error)
  }

  // A child can render its parent's fallback in the outlet. Directly
  // targeting a non-root parent instead replaces that parent.
  if (
    !parent ||
    explicit === parent.id ||
    !getNotFoundComponent(router, parent) ||
    (!parent.isRoot &&
      error.routeId &&
      (router.stores.byRoute.get(error.routeId)?.get()?.index ?? 0) <
        match.index)
  ) {
    throw error
  }
  return (
    <matchContext.Provider value={parent.id}>
      <React.Suspense fallback={null}>
        {renderRouteNotFound(router, parent, error)}
      </React.Suspense>
    </matchContext.Provider>
  )
}

/**
 * Renders a not found component for a route when no matching route is found.
 *
 * @param router - The router instance containing the route configuration
 * @param route - The route that triggered the not found state
 * @param data - Additional data to pass to the not found component
 * @returns The rendered not found component or a default fallback component
 */
export function renderRouteNotFound(
  router: AnyRouter,
  route: AnyRoute,
  data: unknown,
) {
  const Component =
    getNotFoundComponent(router, route) ??
    router.options.defaultNotFoundComponent
  if (process.env.NODE_ENV !== 'production' && !Component) {
    console.warn(
      `Warning: A notFoundError was encountered on the route with ID "${route.id}", but a notFoundComponent option was not configured, nor was a router level defaultNotFoundComponent configured. Consider configuring at least one of these to avoid TanStack Router's overly generic defaultNotFoundComponent (<p>Not Found</p>)`,
    )
  }

  const NotFound = Component ?? DefaultGlobalNotFound
  const notFoundElement = (
    <NotFound {...(data as NotFoundError)} isNotFound routeId={route.id} />
  )
  return process.env.NODE_ENV !== 'production'
    ? wrapInNonRouteComponentContext(notFoundElement, 'notFoundComponent')
    : notFoundElement
}
