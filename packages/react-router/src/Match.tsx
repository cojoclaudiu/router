'use client'

import * as React from 'react'
import { useSelector } from '@tanstack/react-store'
import {
  _getBoundaryError,
  isNotFound,
  rootRouteId,
} from '@tanstack/router-core'
import { isServer } from '@tanstack/router-core/isServer'
import { CatchBoundary, ErrorComponent } from './CatchBoundary'
import { useRouter } from './useRouter'
import { matchContext } from './matchContext'
import {
  getNotFoundComponent,
  renderRouteNotFound,
} from './renderRouteNotFound'
import { catchNotFoundContext } from './not-found'
import { ScrollRestoration } from './scroll-restoration'
import { ClientOnly } from './ClientOnly'
import {
  nonRouteComponentContext,
  wrapInNonRouteComponentContext,
} from './nonRouteComponentContext'
import type {
  AnyRoute,
  AnyRouteMatch,
  ErrorComponentProps,
  RootRouteOptions,
} from '@tanstack/router-core'
import type { ErrorRouteComponent } from './route'

export function renderPending(
  router: ReturnType<typeof useRouter>,
  route?: AnyRoute,
) {
  const PendingComponent =
    route?.options.pendingComponent ?? router.options.defaultPendingComponent
  if (!PendingComponent) {
    return null
  }

  const pendingElement = <PendingComponent />
  return process.env.NODE_ENV !== 'production'
    ? wrapInNonRouteComponentContext(pendingElement, 'pendingComponent')
    : pendingElement
}

const canWrapInSuspense = (
  router: ReturnType<typeof useRouter>,
  route: AnyRoute,
  ssr: AnyRouteMatch['ssr'],
) =>
  !route.isRoot ||
  (route.options as RootRouteOptions).shellComponent ||
  route.options.wrapInSuspense ||
  ssr === false ||
  ssr === 'data-only' ||
  !((isServer ?? router.isServer) || router.ssr)

export const Match = React.memo(function MatchImpl({
  routeId,
}: {
  routeId: string
}) {
  const router = useRouter()

  const match =
    (isServer ?? router.isServer)
      ? router.stores.byRoute.get(routeId)!.get()!
      : // eslint-disable-next-line react-hooks/rules-of-hooks -- condition is static
        useSelector(router.stores.getMatchStore(routeId))!
  const { ssr, index } = match
  const route: AnyRoute = router.routesById[routeId]

  const { errorComponent, onCatch, wrapInSuspense } = route.options
  const defaults = router.options
  const pendingElement = renderPending(router, route)
  const routeErrorComponent = errorComponent ?? defaults.defaultErrorComponent
  const routeOnCatch = onCatch ?? defaults.defaultOnCatch

  const resolvedNoSsr = ssr === false || ssr === 'data-only'
  // A root component may render the document itself. Only place its Suspense
  // boundary in pure CSR, inside an explicit shell, or when explicitly opted in.
  const suspense =
    canWrapInSuspense(router, route, ssr) &&
    (wrapInSuspense ??
      pendingElement ??
      // A resolved lazy component clears the value, not the property. The
      // Suspense boundary must be identical on the server and during hydration.
      (resolvedNoSsr || (errorComponent && 'preload' in errorComponent)))

  // React cannot catch during SSR. Hydrate the same fallback without throwing
  // through markup that React would otherwise have to discard.
  const failure =
    match.status === 'error'
      ? match
      : routeErrorComponent && _getBoundaryError(router, match)
  let content: React.ReactElement
  if (
    failure &&
    ((isServer ?? router.isServer)
      ? failure.ssr === true
      : routeErrorComponent ||
        (router._handoff && !defaults.disableGlobalCatchBoundary))
  ) {
    content = (
      <MatchError
        match={failure}
        component={routeErrorComponent || ErrorComponent}
        onCatch={routeErrorComponent ? routeOnCatch : undefined}
      />
    )
  } else {
    content = <MatchInner match={match} />
    if (!(isServer ?? router.isServer)) {
      // A legacy notFoundRoute can be appended below a nested layout.
      const parent =
        route === defaults.notFoundRoute
          ? router.routesById[router.stores.ids.get()[index - 1]!]
          : route.parentRoute
      if (
        routeErrorComponent ||
        getNotFoundComponent(router, route) ||
        (parent && getNotFoundComponent(router, parent))
      ) {
        const boundary = (
          children: React.ReactElement,
          renderingNotFound = false,
        ): React.ReactElement => (
          <CatchBoundary
            getResetKey={() => match}
            errorComponent={function Fallback(props: ErrorComponentProps) {
              const explicit = React.useContext(catchNotFoundContext)
              const { error } = props
              if (!isNotFound(error)) {
                if (!routeErrorComponent) {
                  throw error
                }
                return React.createElement(routeErrorComponent, props)
              }

              // A not-found component cannot catch itself.
              if (renderingNotFound) {
                throw error
              }
              const target = error.routeId
              const local =
                (!target || target === routeId) &&
                renderRouteNotFound(router, routeId, error)
              if (local) {
                return routeErrorComponent ? boundary(local, true) : local
              }

              // Only strict ancestors of the source and target keep their
              // layout, except for the root's outlet.
              const parentId = parent?.id
              const outlet =
                parentId &&
                explicit !== parentId &&
                (parentId === rootRouteId ||
                  !target ||
                  (router.stores.byRoute.get(target)?.get()?.index ?? 0) >=
                    index) &&
                renderRouteNotFound(router, parentId, error)
              if (!outlet) {
                throw error
              }
              return (
                <matchContext.Provider value={parentId}>
                  <React.Suspense fallback={null}>{outlet}</React.Suspense>
                </matchContext.Provider>
              )
            }}
            onCatch={(error, info) => {
              if (!isNotFound(error)) {
                if (process.env.NODE_ENV !== 'production') {
                  console.warn(`Warning: Error in route match: ${match.id}`)
                }
                routeOnCatch?.(error, info)
              }
            }}
          >
            {children}
          </CatchBoundary>
        )
        content = boundary(content)
      }
    }
  }
  if (resolvedNoSsr) {
    content = <ClientOnly fallback={pendingElement}>{content}</ClientOnly>
  }
  if (suspense) {
    content = (
      <React.Suspense fallback={pendingElement}>{content}</React.Suspense>
    )
  }

  const scrollRestoration =
    (isServer ?? router.isServer) &&
    route.parentRoute?.id === rootRouteId &&
    defaults.scrollRestoration ? (
      <ScrollRestoration />
    ) : null

  const ShellComponent =
    route.isRoot && (route.options as RootRouteOptions).shellComponent

  // Keep scroll restoration in its own child slot for stable hydration IDs.
  return ShellComponent ? (
    <matchContext.Provider value={routeId}>
      <ShellComponent>
        {content}
        {scrollRestoration}
      </ShellComponent>
    </matchContext.Provider>
  ) : (
    <matchContext.Provider value={routeId}>
      {content}
      {scrollRestoration}
    </matchContext.Provider>
  )
})

function MatchError({
  match,
  component: Component,
  onCatch,
}: {
  match: AnyRouteMatch
  component: ErrorRouteComponent
  onCatch?: (error: unknown, info: React.ErrorInfo) => void
}) {
  const router = useRouter()
  const { abortController, error, id } = match
  if (!(isServer ?? router.isServer)) {
    // Fetching updates clone matches, and StrictMode replays mount effects.
    // Neither starts a new loader generation.
    // eslint-disable-next-line react-hooks/rules-of-hooks -- condition is static
    const reported = React.useRef<AbortController | undefined>(undefined)
    // eslint-disable-next-line react-hooks/rules-of-hooks -- condition is static
    React.useEffect(() => {
      if (reported.current !== abortController) {
        reported.current = abortController
        onCatch?.(error, { componentStack: '' })
      }
    }, [abortController, error, onCatch])
  }
  const element = (
    <Component
      error={error}
      reset={() => router.invalidate({ filter: (m) => m.id === id })}
      info={{ componentStack: '' }}
    />
  )
  return process.env.NODE_ENV !== 'production'
    ? wrapInNonRouteComponentContext(element, 'errorComponent')
    : element
}

export const MatchInner = React.memo(function MatchInnerImpl({
  match,
}: {
  match: AnyRouteMatch
}): any {
  const router = useRouter()
  const {
    routeId,
    loaderDeps,
    _strictParams: params,
    _strictSearch: search,
  } = match
  const route = router.routesById[routeId] as AnyRoute
  const remountFn =
    route.options.remountDeps ?? router.options.defaultRemountDeps
  const Comp = route.options.component ?? router.options.defaultComponent
  const key = React.useMemo(() => {
    const deps = remountFn?.({ routeId, loaderDeps, params, search })
    return deps ? JSON.stringify(deps) : undefined
  }, [routeId, loaderDeps, params, search, remountFn])
  const out = React.useMemo(() => {
    return Comp ? <Comp key={key} /> : <Outlet />
  }, [key, Comp])

  if (match.status === 'pending') {
    if (router.ssr && !canWrapInSuspense(router, route, match.ssr)) {
      // Replacing an SSR document root with pending UI would remove <html>.
      // Hydrated matches retain their prior data, so keep rendering it.
      return out
    }
    if (router._tx) {
      throw router._tx[5]
    }
    return renderPending(router, route)
  }

  if (match.status === 'notFound') {
    return renderRouteNotFound(router, routeId, match.error, true)
  }

  if (match.status === 'error') {
    throw match.error
  }

  return out
})

/**
 * Render the next child match in the route tree. Typically used inside
 * a route component to render nested routes.
 *
 * @link https://tanstack.com/router/latest/docs/framework/react/api/router/outletComponent
 */
export const Outlet = React.memo(function OutletImpl() {
  if (process.env.NODE_ENV !== 'production') {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    const nonRouteComponent = React.useContext(nonRouteComponentContext!)
    if (nonRouteComponent) {
      console.warn(
        `Warning: An <Outlet /> was rendered inside a ${nonRouteComponent}. <Outlet /> should only be rendered inside a route component.`,
      )
    }
  }

  const router = useRouter()
  const routeId = React.useContext(matchContext)!

  let notFound: AnyRouteMatch | undefined
  let childRouteId: string | undefined

  if (isServer ?? router.isServer) {
    const parent = router.stores.byRoute.get(routeId)!.get()!
    notFound = parent._notFound ? parent : undefined
    childRouteId = router.stores.ids.get()[parent.index + 1]
  } else {
    const parentMatchStore = router.stores.getMatchStore(routeId)

    // eslint-disable-next-line react-hooks/rules-of-hooks
    notFound = useSelector(parentMatchStore, (match) =>
      match?._notFound ? match : undefined,
    )

    // eslint-disable-next-line react-hooks/rules-of-hooks
    childRouteId = useSelector(router.stores.ids, (ids) => {
      return ids[ids.indexOf(routeId) + 1]
    })
  }

  if (notFound) {
    return renderRouteNotFound(router, routeId, notFound.error, true)
  }

  if (!childRouteId) {
    return null
  }

  const nextMatch = <Match routeId={childRouteId} />

  if (routeId === rootRouteId) {
    return (
      <React.Suspense fallback={renderPending(router)}>
        {nextMatch}
      </React.Suspense>
    )
  }

  return nextMatch
})
