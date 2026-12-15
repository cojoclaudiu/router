import * as React from 'react'
import { rootRouteId } from '@tanstack/router-core'
import { DefaultGlobalNotFound } from './not-found'
import { matchContext } from './matchContext'
import { wrapInNonRouteComponentContext } from './nonRouteComponentContext'
import type { AnyRoute, AnyRouter, NotFoundError } from '@tanstack/router-core'

export function catchRouteNotFound(
  router: AnyRouter,
  route: AnyRoute,
  error: NotFoundError,
) {
  const target: AnyRoute = error.routeId
    ? router.routesById[
        router.stores.byRoute.get(error.routeId)?.get()?.routeId ?? rootRouteId
      ]
    : route
  let owner: AnyRoute | undefined = target
  while (
    owner &&
    !owner.options.notFoundComponent &&
    !(owner.isRoot && router.options.notFoundRoute)
  ) {
    owner = owner.parentRoute
  }
  owner ??= target
  // Catch at the child in the owner's outlet to keep the layout mounted.
  // A directly targeted non-root route replaces its own component instead.
  if (owner === route.parentRoute && (owner.isRoot || owner !== target)) {
    return (
      <matchContext.Provider value={owner.id}>
        <React.Suspense fallback={null}>
          {renderRouteNotFound(router, owner, error)}
        </React.Suspense>
      </matchContext.Provider>
    )
  }
  if (owner !== route) {
    throw error
  }
  return renderRouteNotFound(router, route, error)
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
    route.options.notFoundComponent ??
    (route.isRoot
      ? router.options.notFoundRoute?.options.component
      : undefined) ??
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
