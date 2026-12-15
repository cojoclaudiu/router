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

export function RouteNotFound({
  match,
  error,
}: {
  match: AnyRouteMatch
  error: NotFoundError
}) {
  const router = useRouter()
  const explicit = React.useContext(catchNotFoundContext)
  const ids = router.stores.ids.get()
  const target = error.routeId
    ? (router.stores.byRoute.get(error.routeId)?.get()?.index ?? 0)
    : match.index
  let index = target
  while (
    index >= 0 &&
    !router.routesById[ids[index]!].options.notFoundComponent
  ) {
    index--
  }
  // A user boundary around the outlet sits inside that route's own boundary.
  if (explicit !== undefined && (index < 0 || ids[index] === explicit)) {
    throw error
  }
  if (index < 0) {
    index = router.options.notFoundRoute ? 0 : target
  }
  const owner = router.routesById[ids[index]!]
  // Catch at the child in the owner's outlet to keep the layout mounted.
  // A directly targeted non-root route replaces its own component instead.
  if (index === match.index - 1 && (!index || index !== target)) {
    return (
      <matchContext.Provider value={owner.id}>
        <React.Suspense fallback={null}>
          {renderRouteNotFound(router, owner, error)}
        </React.Suspense>
      </matchContext.Provider>
    )
  }
  if (index !== match.index) {
    throw error
  }
  return renderRouteNotFound(router, owner, error)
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
