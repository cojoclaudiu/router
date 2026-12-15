import * as Vue from 'vue'
import { DefaultGlobalNotFound } from './not-found'
import { renderInNonRouteComponentContext } from './nonRouteComponentContext'
import type { AnyRoute, AnyRouter, NotFoundError } from '@tanstack/router-core'

export function routeNotFoundComponent(router: AnyRouter, route: AnyRoute) {
  return (
    route.options.notFoundComponent ??
    (route.isRoot ? router.options.notFoundRoute?.options.component : undefined)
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
): Vue.VNode {
  const Component =
    routeNotFoundComponent(router, route) ??
    router.options.defaultNotFoundComponent
  if (!Component) {
    if (process.env.NODE_ENV !== 'production') {
      console.warn(
        `Warning: A notFoundError was encountered on the route with ID "${route.id}", but a notFoundComponent option was not configured, nor was a router level defaultNotFoundComponent configured. Consider configuring at least one of these to avoid TanStack Router's overly generic defaultNotFoundComponent (<p>Not Found</p>)`,
      )
    }

    return Vue.h(DefaultGlobalNotFound)
  }

  const props = {
    ...(data as NotFoundError),
    isNotFound: true,
    routeId: route.id,
  }
  return process.env.NODE_ENV !== 'production'
    ? renderInNonRouteComponentContext(Component, props, 'notFoundComponent')
    : Vue.h(Component, props)
}
