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
import { throwLoaderError } from './ssrBoundaryErrors'
import { ScrollRestoration } from './scroll-restoration'
import { ClientOnly } from './ClientOnly'
import {
  nonRouteComponentContext,
  renderInNonRouteComponentContext,
} from './nonRouteComponentContext'
import type {
  AnyRoute,
  AnyRouter,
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

// Keep the client constant undefined so the server-only script can be dropped.
const renderScrollRestoration =
  isServer === false
    ? undefined
    : (router: AnyRouter, route: AnyRoute) =>
        (isServer ?? router.isServer) &&
        route.parentRoute?.id === rootRouteId &&
        router.options.scrollRestoration ? (
          <ScrollRestoration />
        ) : null

export const Match = (props: { routeId: string }) => {
  const router = useRouter()

  const store = router.stores.byRoute.get(props.routeId)!
  const currentMatch = () => store.get()!
  const parentMatch = Solid.useContext(nearestMatchContext)
  const nearestMatch = [() => props.routeId, currentMatch] as const
  const route: AnyRoute = router.routesById[props.routeId]
  const parentId = !route.isRoot && parentMatch[0]()
  const parent =
    parentId && Solid.useContext(catchNotFoundContext) !== parentId
      ? router.routesById[parentId]
      : undefined

  const pending = () => {
    currentMatch()
    return (
      route.options.pendingComponent ?? router.options.defaultPendingComponent
    )
  }

  const resolvedNoSsr = () =>
    currentMatch().ssr === false || currentMatch().ssr === 'data-only'

  const errorComponent = () => {
    const configured =
      route.options.errorComponent ?? router.options.defaultErrorComponent
    if (configured || router.options.disableGlobalCatchBoundary) {
      return configured
    }
    if (route.isRoot) {
      return ErrorComponent
    }
    // Without a separate shell, the root component can own the document
    // and <Scripts>. Keep the implicit SSR fallback inside that document.
    if (
      ((isServer ?? router.isServer) || Solid.sharedConfig.context) &&
      currentMatch().status === 'error' &&
      !resolvedNoSsr() &&
      !router.routesById[rootRouteId].options.shellComponent
    ) {
      const ids = router.stores.ids.get()
      for (let i = currentMatch().index - 1; i >= 0; i--) {
        if (
          router.routesById[ids[i]!].options.errorComponent ??
          router.options.defaultErrorComponent
        ) {
          return
        }
      }
      return ErrorComponent
    }
    return undefined
  }

  const boundary = () => {
    // Lazy options are published with the match, not as separate signals.
    currentMatch()
    return errorComponent() ||
      getNotFoundComponent(router, route) ||
      (parent && getNotFoundComponent(router, parent))
      ? CatchBoundary
      : SafeFragment
  }

  const fallback = ({ error, reset }: ErrorComponentProps) => {
    const missing = getNotFound(error)
    const match = currentMatch()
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
          (router.stores.byRoute.get(target)?.get()?.index ?? 0) >= match.index)
      ) {
        return (
          <nearestMatchContext.Provider value={parentMatch}>
            {renderRouteNotFound(router, parent, missing)}
          </nearestMatchContext.Provider>
        )
      }
      if (!route.isRoot || !errorComponent()) {
        throw error
      }
    }
    const failure = router.stores.terminal
    const Component = errorComponent() || ErrorComponent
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

  const ShellComponent = route.isRoot
    ? ((route.options as RootRouteOptions).shellComponent ?? SafeFragment)
    : SafeFragment

  const componentKey = () => {
    const match = currentMatch()
    const remount =
      route.options.remountDeps ?? router.options.defaultRemountDeps
    if (!remount) {
      return route.id
    }
    return (
      JSON.stringify(
        remount({
          routeId: route.id,
          loaderDeps: match.loaderDeps,
          params: match._strictParams,
          search: match._strictSearch,
        }),
      ) ?? route.id
    )
  }

  const content = () => (
    <Solid.Show when={currentMatch().status} keyed>
      {(status) => {
        switch (status) {
          case 'pending':
            return renderPending(pending)
          case 'notFound':
            return renderRouteNotFound(router, route, currentMatch().error)
          case 'error':
            if (isServer ?? router.isServer) {
              throwLoaderError(router, currentMatch().error)
            }
            throw currentMatch().error
          case 'success':
            return (
              <Solid.Show when={componentKey()} keyed>
                {(_key) => {
                  const Component =
                    route.options.component ??
                    router.options.defaultComponent ??
                    Outlet
                  return <Component />
                }}
              </Solid.Show>
            )
        }
      }}
    </Solid.Show>
  )

  return (
    <ShellComponent>
      <nearestMatchContext.Provider value={nearestMatch}>
        <Solid.Suspense
          fallback={
            (
              (isServer ?? router.isServer)
                ? resolvedNoSsr()
                : currentMatch().ssr === 'data-only'
            )
              ? undefined
              : renderPending(pending)
          }
        >
          <Dynamic
            component={boundary()}
            getResetKey={() => {
              const matches = router.stores.matches.get()
              const failure = router.stores.terminal
              return failure?.status === 'error'
                ? failure.abortController
                : matches
            }}
            onCatch={(error: Error) => {
              if (!getNotFound(error)) {
                if (!errorComponent()) {
                  throw error
                }
                if (!(isServer ?? router.isServer)) {
                  if (process.env.NODE_ENV !== 'production') {
                    console.warn(`Warning: Error in route match: ${route.id}`)
                  }
                  ;(route.options.onCatch ?? router.options.defaultOnCatch)?.(
                    error,
                  )
                }
              }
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

      {renderScrollRestoration?.(router, route)}
    </ShellComponent>
  )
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
    if (parentMatch()!._notFound) {
      return
    }
    const ids = router.stores.ids.get()
    return ids[ids.indexOf(routeId()!) + 1]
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
