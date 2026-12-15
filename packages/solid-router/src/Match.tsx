import * as Solid from 'solid-js'
import { rootRouteId } from '@tanstack/router-core'
import { isServer } from '@tanstack/router-core/isServer'
import { Dynamic } from 'solid-js/web'
import { CatchBoundary, ErrorComponent } from './CatchBoundary'
import { useRouter } from './useRouter'
import { catchNotFoundContext, getNotFound } from './not-found'
import { nearestMatchContext } from './matchContext'
import { SafeFragment } from './SafeFragment'
import {
  getNotFoundComponent,
  renderRouteNotFound,
} from './renderRouteNotFound'
import { isLoaderError, throwLoaderError } from './ssrBoundaryErrors'
import { ScrollRestoration } from './scroll-restoration'
import { ClientOnly } from './ClientOnly'
import {
  nonRouteComponentContext,
  renderInNonRouteComponentContext,
} from './nonRouteComponentContext'
import type {
  AnyRoute,
  ErrorComponentProps,
  RootRouteOptions,
} from '@tanstack/router-core'
import type { RouteComponent } from './route'

function renderPending(component: () => RouteComponent | undefined) {
  return process.env.NODE_ENV !== 'production' ? (
    renderInNonRouteComponentContext(
      () => <Dynamic component={component()} />,
      'pendingComponent',
    )
  ) : (
    <Dynamic component={component()} />
  )
}

export const Match = (props: { routeId: string }) => {
  const router = useRouter()
  const { stores, routesById } = router
  const currentMatch = stores.byRoute.get(props.routeId)!.get
  const parentMatch = Solid.useContext(nearestMatchContext)
  const nearestMatch = [() => props.routeId, currentMatch] as const
  const route: AnyRoute = routesById[props.routeId]
  const parentId = !route.isRoot && parentMatch[0]()
  const parent =
    parentId && Solid.useContext(catchNotFoundContext) !== parentId
      ? routesById[parentId]
      : undefined

  const pending = () => {
    currentMatch()
    return (
      route.options.pendingComponent ?? router.options.defaultPendingComponent
    )
  }

  const resolvedNoSsr = () => {
    const ssr = currentMatch()!.ssr
    return ssr === false || ssr === 'data-only'
  }

  const errorComponent = (owner: AnyRoute) =>
    owner.options.errorComponent ?? router.options.defaultErrorComponent

  const ShellComponent =
    route.isRoot && (route.options as RootRouteOptions).shellComponent

  // A root component without a shell can own the document and <Scripts>.
  // Only keep its implicit child fallback while retrying the same failure.
  let serverErrorLocation: typeof router.history.location | undefined
  if ((isServer ?? router.isServer) || Solid.sharedConfig.context) {
    const failure = stores.terminal
    if (
      failure?.status === 'error' &&
      failure.routeId === route.id &&
      !resolvedNoSsr() &&
      !router.routeTree.options.shellComponent
    ) {
      serverErrorLocation = router.history.location
      const ids = stores.ids.get()
      for (let i = failure.index; i >= 0; i--) {
        if (errorComponent(router.routesById[ids[i]!])) {
          serverErrorLocation = undefined
          break
        }
      }
    }
  }
  const implicitError = () =>
    !router.options.disableGlobalCatchBoundary &&
    (ShellComponent || serverErrorLocation)

  const boundary = () => {
    // A fetching clone still displays the previous error. Only a published
    // replacement can transfer ownership to another history entry.
    const match = currentMatch()!
    if (
      serverErrorLocation &&
      ((match === stores.terminal &&
        router.history.location !== serverErrorLocation) ||
        (match.status !== 'pending' && match.status !== 'error'))
    ) {
      serverErrorLocation = undefined
    }
    return getNotFoundComponent(router, route) ||
      (parent && getNotFoundComponent(router, parent)) ||
      errorComponent(route) ||
      implicitError()
      ? CatchBoundary
      : SafeFragment
  }

  const fallback = ({ error, reset }: ErrorComponentProps) => {
    const missing = getNotFound(error)
    if (missing) {
      const target = missing.routeId
      if (
        (!target || target === route.id) &&
        getNotFoundComponent(router, route)
      ) {
        return renderRouteNotFound(router, route, missing)
      }
      // The immediate child owns the outlet. A direct non-root target must
      // instead replace that route, not its outlet.
      if (
        parent &&
        getNotFoundComponent(router, parent) &&
        (parent.isRoot ||
          !target ||
          (stores.byRoute.get(target)?.get()?.index ?? 0) >=
            currentMatch()!.index)
      ) {
        return (
          <nearestMatchContext.Provider value={parentMatch}>
            {renderRouteNotFound(router, parent, missing)}
          </nearestMatchContext.Provider>
        )
      }
      if (!route.isRoot || (!errorComponent(route) && !implicitError())) {
        throw error
      }
    }
    const failure = stores.terminal
    const Component = errorComponent(route) || ErrorComponent
    return (
      <Component
        error={error}
        reset={
          failure?.status === 'error' &&
          (failure.error === error ||
            (!(failure.error instanceof Error) &&
              'cause' in error &&
              Object.is(failure.error, error.cause)))
            ? () => router.invalidate({ filter: (m) => m.id === failure.id })
            : reset
        }
      />
    )
  }

  const contentKey = () => {
    const match = currentMatch()!
    const remount =
      route.options.remountDeps ?? router.options.defaultRemountDeps
    if (match.status !== 'success' || !remount) {
      return match.status
    }
    // Serialized deps cannot collide with the other (unquoted) statuses.
    return (
      JSON.stringify(
        remount({
          routeId: route.id,
          loaderDeps: match.loaderDeps,
          params: match._strictParams,
          search: match._strictSearch,
        }),
      ) ?? match.status
    )
  }

  const content = () => (
    <Solid.Show when={contentKey()} keyed>
      {(_key) => {
        const match = currentMatch()!
        switch (match.status) {
          case 'pending':
            return renderPending(pending)
          case 'notFound':
            return renderRouteNotFound(router, route, match.error)
          case 'error':
            if (isServer ?? router.isServer) {
              throwLoaderError(match)
            }
            throw match.error
          case 'success': {
            const Component =
              route.options.component ??
              router.options.defaultComponent ??
              Outlet
            return <Component />
          }
        }
      }}
    </Solid.Show>
  )

  const render = () => {
    const match = (
      <nearestMatchContext.Provider value={nearestMatch}>
        <Solid.Suspense
          fallback={
            (
              (isServer ?? router.isServer)
                ? resolvedNoSsr()
                : currentMatch()!.ssr === 'data-only'
            )
              ? undefined
              : renderPending(pending)
          }
        >
          <Dynamic
            component={boundary()}
            getResetKey={() => {
              const matches = stores.matches.get()
              const failure = stores.terminal
              return failure?.status === 'error'
                ? failure.abortController
                : matches
            }}
            onCatch={(error: Error) => {
              if (getNotFound(error)) {
                return
              }
              if (!errorComponent(route)) {
                if (!implicitError()) {
                  throw error
                }
                return
              }
              if (
                (isServer ?? router.isServer) &&
                isLoaderError(router, error)
              ) {
                return
              }
              if (process.env.NODE_ENV !== 'production') {
                console.warn(`Warning: Error in route match: ${route.id}`)
              }
              ;(route.options.onCatch ?? router.options.defaultOnCatch)?.(error)
            }}
            errorComponent={fallback}
          >
            <Solid.Show when={resolvedNoSsr()} fallback={content()}>
              <ClientOnly fallback={renderPending(pending)}>
                {content()}
              </ClientOnly>
            </Solid.Show>
          </Dynamic>
        </Solid.Suspense>
      </nearestMatchContext.Provider>
    )
    return (isServer ?? router.isServer) &&
      route.parentRoute?.id === rootRouteId &&
      router.options.scrollRestoration
      ? [match, <ScrollRestoration />]
      : match
  }

  return ShellComponent ? <ShellComponent>{render()}</ShellComponent> : render()
}

export const Outlet = () => {
  if (process.env.NODE_ENV !== 'production') {
    const nonRouteComponent = Solid.useContext(nonRouteComponentContext!)
    if (nonRouteComponent) {
      console.warn(
        `Warning: An <Outlet /> was rendered inside a ${nonRouteComponent}. <Outlet /> should only be rendered inside a route component.`,
      )
    }
  }

  const router = useRouter()
  const [routeId, parentMatch] = Solid.useContext(nearestMatchContext)
  const route = router.routesById[routeId()!]!

  const childRouteId = () => {
    const parent = parentMatch()!
    return parent._notFound
      ? undefined
      : router.stores.ids.get()[parent.index + 1]
  }

  return (
    <Solid.Show
      when={childRouteId()}
      keyed
      fallback={
        parentMatch()!._notFound
          ? renderRouteNotFound(router, route, parentMatch()!.error)
          : undefined
      }
    >
      {(childId: string) =>
        route.isRoot ? (
          <Solid.Suspense
            fallback={renderPending(
              () => router.options.defaultPendingComponent,
            )}
          >
            <Match routeId={childId} />
          </Solid.Suspense>
        ) : (
          <Match routeId={childId} />
        )
      }
    </Solid.Show>
  )
}
