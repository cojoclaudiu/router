import * as React from 'react'
import { DefaultGlobalNotFound } from './not-found'
import { wrapInNonRouteComponentContext } from './nonRouteComponentContext'
import type { AnyRoute, AnyRouter, NotFoundError } from '@tanstack/router-core'

export function getNotFoundComponent(router: AnyRouter, route: AnyRoute) {
  return (
    route.options.notFoundComponent ??
    (route.isRoot && router.options.notFoundRoute?.options.component)
  )
}

export function renderRouteNotFound(
  router: AnyRouter,
  routeId: string,
  data: unknown,
  recorded?: boolean,
) {
  // The route tree can change while the previous outlet is still mounted.
  const route = router.routesById[routeId]
  const Component = recorded
    ? (route?.options.notFoundComponent ??
      router.options.defaultNotFoundComponent)
    : route && getNotFoundComponent(router, route)
  // Only recorded misses get the router's default or built-in fallback.
  if (!Component && !recorded) {
    return
  }
  if (process.env.NODE_ENV !== 'production' && !Component) {
    console.warn(
      `Warning: A notFoundError was encountered on the route with ID "${routeId}", but a notFoundComponent option was not configured, nor was a router level defaultNotFoundComponent configured. Consider configuring at least one of these to avoid TanStack Router's overly generic defaultNotFoundComponent (<p>Not Found</p>)`,
    )
  }

  const NotFound = Component || DefaultGlobalNotFound
  const element = (
    <NotFound {...(data as NotFoundError)} isNotFound routeId={routeId} />
  )
  return process.env.NODE_ENV !== 'production'
    ? wrapInNonRouteComponentContext(element, 'notFoundComponent')
    : element
}
