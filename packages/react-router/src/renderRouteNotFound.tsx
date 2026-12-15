import * as React from 'react'
import { DefaultGlobalNotFound } from './not-found'
import { wrapInNonRouteComponentContext } from './nonRouteComponentContext'
import type { AnyRoute, AnyRouter, NotFoundError } from '@tanstack/router-core'

export function getNotFoundComponent(router: AnyRouter, route: AnyRoute) {
  return (
    route.options.notFoundComponent ??
    (route.isRoot ? router.options.notFoundRoute?.options.component : undefined)
  )
}

export function renderRouteNotFound(
  router: AnyRouter,
  route: AnyRoute,
  data: unknown,
  Component = getNotFoundComponent(router, route) ??
    router.options.defaultNotFoundComponent,
) {
  const routeId = route.id
  if (process.env.NODE_ENV !== 'production' && !Component) {
    console.warn(
      `Warning: A notFoundError was encountered on the route with ID "${routeId}", but a notFoundComponent option was not configured, nor was a router level defaultNotFoundComponent configured. Consider configuring at least one of these to avoid TanStack Router's overly generic defaultNotFoundComponent (<p>Not Found</p>)`,
    )
  }

  const NotFound = Component ?? DefaultGlobalNotFound
  const element = (
    <NotFound {...(data as NotFoundError)} isNotFound routeId={routeId} />
  )
  return process.env.NODE_ENV !== 'production'
    ? wrapInNonRouteComponentContext(element, 'notFoundComponent')
    : element
}
