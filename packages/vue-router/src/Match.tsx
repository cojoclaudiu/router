import * as Vue from 'vue'
import {
  _getBoundaryError,
  isNotFound,
  rootRouteId,
} from '@tanstack/router-core'
import { isServer } from '@tanstack/router-core/isServer'
import { getScrollRestorationScriptForRouter } from '@tanstack/router-core/scroll-restoration-script'
import { useSelector } from '@tanstack/vue-store'
import { VueErrorBoundary } from './CatchBoundary'
import { ClientOnly } from './ClientOnly'
import { useRouter } from './useRouter'
import { catchNotFoundContext } from './not-found'
import { provideLinkLocation, routeIdContext } from './matchContext'
import {
  renderRouteNotFound,
  routeNotFoundComponent,
} from './renderRouteNotFound'
import { ScriptOnce } from './ScriptOnce'
import {
  nonRouteComponentContext,
  renderInNonRouteComponentContext,
} from './nonRouteComponentContext'
import type { VNode } from 'vue'
import type {
  AnyRoute,
  AnyRouteMatch,
  AnyRouter,
  ErrorComponentProps,
  RootRouteOptions,
} from '@tanstack/router-core'

function renderPending(router: AnyRouter, route: AnyRoute) {
  const Pending =
    route.options.pendingComponent ?? router.options.defaultPendingComponent
  if (!Pending) {
    return
  }
  return process.env.NODE_ENV !== 'production'
    ? renderInNonRouteComponentContext(Pending, undefined, 'pendingComponent')
    : Vue.h(Pending)
}

function wrapNotFound(
  router: AnyRouter,
  route: AnyRoute,
  match: AnyRouteMatch,
  children: VNode,
  childRouteId?: string,
) {
  return Vue.h(VueErrorBoundary, {
    key: childRouteId,
    children,
    resetKey: match,
    onError(error: unknown) {
      if (!isNotFound(error)) {
        throw error
      }
      // A targeted layout is replaced at Match. Only ancestors above the
      // target (and the root shell) should handle the throw inside Outlet.
      if (error.routeId) {
        if (childRouteId) {
          const target = router.stores.byRoute.get(error.routeId)?.get()
          if (!route.isRoot && (target?.index ?? 0) <= match.index) {
            throw error
          }
        } else if (error.routeId !== route.id) {
          throw error
        }
      }
    },
    errorComponent: ({ error }: ErrorComponentProps) =>
      renderRouteNotFound(router, route, error),
  })
}

export const Match = Vue.defineComponent({
  name: 'Match',
  props: {
    routeId: {
      type: String,
      required: true,
    },
  },
  setup({ routeId }) {
    const router = useRouter()
    const store = router.stores.getMatchStore(routeId)
    const activeMatch =
      (isServer ?? router.isServer)
        ? { value: store.get() }
        : useSelector(store)
    Vue.provide(routeIdContext, routeId)
    if (!(isServer ?? router.isServer)) {
      provideLinkLocation(router, routeId)
    }

    return () => {
      const match = activeMatch.value
      if (!match) {
        return null
      }
      const route: AnyRoute = router.routesById[routeId]
      const Shell =
        route.isRoot && (route.options as RootRouteOptions).shellComponent
      const renderContent = () => {
        const errorComponent =
          route.options.errorComponent ?? router.options.defaultErrorComponent
        const notFoundComponent = routeNotFoundComponent(router, route)
        let content: VNode
        if (match.ssr === false || match.ssr === 'data-only') {
          const fallback = renderPending(router, route)
          content =
            (isServer ?? router.isServer)
              ? (fallback ?? Vue.createCommentVNode())
              : Vue.h(
                  ClientOnly,
                  { fallback },
                  {
                    default: () => Vue.h(MatchInner, { match }),
                  },
                )
        } else if (
          match.status === 'success' &&
          !errorComponent &&
          !notFoundComponent
        ) {
          content = renderComponent(router, route, match)
        } else {
          content = Vue.h(MatchInner, { match })
        }

        if (notFoundComponent) {
          content = wrapNotFound(router, route, match, content)
        }
        if (errorComponent) {
          content = Vue.h(VueErrorBoundary, {
            resetKey: match,
            errorComponent,
            onError(error: unknown) {
              if (isNotFound(error)) {
                throw error
              }
              if (process.env.NODE_ENV !== 'production') {
                console.warn(`Warning: Error in route match: ${match.id}`)
              }
              ;(route.options.onCatch ?? router.options.defaultOnCatch)?.(error)
            },
            children: content,
          })
        }

        const rootChild = route.parentRoute?.id === rootRouteId
        // A root-owned error replaces the outlet that normally emits the
        // script. In a shell, use the shell's slot instead.
        if (
          (isServer ?? router.isServer) &&
          router.options.scrollRestoration &&
          (rootChild ||
            (Shell &&
              errorComponent &&
              (match.status === 'error'
                ? match
                : _getBoundaryError(router, match)
              )?.ssr === true))
        ) {
          const script = getScrollRestorationScriptForRouter(router)
          if (script) {
            const children = [content, Vue.h(ScriptOnce, { children: script })]
            return rootChild ? Vue.h(Vue.Fragment, null, children) : children
          }
        }
        // ScriptOnce removes itself before hydration, leaving no placeholder.
        return rootChild ? Vue.h(Vue.Fragment, null, [content]) : content
      }
      return Shell
        ? Vue.h(Shell as Vue.Component, null, { default: renderContent })
        : renderContent()
    }
  },
})

const MatchInner = Vue.defineComponent({
  name: 'MatchInner',
  props: {
    match: { type: Object as Vue.PropType<AnyRouteMatch>, required: true },
  },
  setup(props) {
    const router = useRouter()
    const routeId = props.match.routeId
    const route: AnyRoute = router.routesById[routeId]

    // A child can fail or recover without publishing a new parent match.
    // Only mounted error boundaries need to observe those publications.
    const descendant =
      !(isServer ?? router.isServer) &&
      (route.options.errorComponent ?? router.options.defaultErrorComponent)
        ? useSelector(router.stores.matches, () =>
            _getBoundaryError(router, props.match),
          )
        : undefined
    if (descendant) {
      Vue.watch(
        descendant,
        (failure, previous) => {
          if (
            failure &&
            failure.abortController !== previous?.abortController
          ) {
            const onCatch =
              route.options.onCatch ?? router.options.defaultOnCatch
            onCatch?.(failure.error)
          }
        },
        { immediate: true },
      )
    }

    return (): VNode | null => {
      const match = props.match
      if (match.status === 'notFound') {
        return renderRouteNotFound(router, route, match.error)
      }

      const errorComponent =
        route.options.errorComponent ?? router.options.defaultErrorComponent
      const failure =
        match.status === 'error'
          ? match
          : (isServer ?? router.isServer)
            ? errorComponent && _getBoundaryError(router, match)
            : descendant?.value
      if (failure && (!(isServer ?? router.isServer) || failure.ssr === true)) {
        if (!errorComponent) {
          throw failure.error
        }
        const errorProps = {
          error: failure.error,
          reset: () =>
            router.invalidate({ filter: (m) => m.id === failure.id }),
          info: { componentStack: '' },
        }
        return process.env.NODE_ENV !== 'production'
          ? renderInNonRouteComponentContext(
              errorComponent,
              errorProps,
              'errorComponent',
            )
          : Vue.h(errorComponent, errorProps)
      }
      if (match.status === 'pending') {
        return renderPending(router, route) ?? null
      }

      return renderComponent(router, route, match)
    }
  },
})

function renderComponent(
  router: AnyRouter,
  route: AnyRoute,
  match: AnyRouteMatch,
): VNode {
  const remount = route.options.remountDeps ?? router.options.defaultRemountDeps
  const key = remount
    ? JSON.stringify(
        remount({
          routeId: match.routeId,
          loaderDeps: match.loaderDeps,
          params: match._strictParams,
          search: match._strictSearch,
        }),
      )
    : undefined
  return Vue.h(
    route.options.component ?? router.options.defaultComponent ?? Outlet,
    key !== undefined ? { key } : undefined,
  )
}

function retireOutletChild(child: VNode) {
  // A user boundary around Outlet outlives this child. Stop teardown 404s at
  // the departing match, without intercepting errors from its replacement.
  Vue.onErrorCaptured((err) => !isNotFound(err), child.component)
}

export const Outlet = Vue.defineComponent({
  name: 'Outlet',
  setup() {
    const router = useRouter()
    if (process.env.NODE_ENV !== 'production') {
      const context = Vue.inject(nonRouteComponentContext!, undefined)
      if (context) {
        const warn = () => {
          console.warn(
            `Warning: An <Outlet /> was rendered inside a ${context.value}. <Outlet /> should only be rendered inside a route component.`,
          )
        }
        if (isServer ?? router.isServer) {
          warn()
        } else {
          Vue.watch(() => context.value, warn, { immediate: true })
        }
      }
    }

    const routeId = Vue.inject(routeIdContext)!
    const route = router.routesById[routeId]!
    const store = router.stores.getMatchStore(routeId)
    if (isServer ?? router.isServer) {
      const parent = store.get()!
      const child = router.stores.ids.get()[parent.index + 1]
      return () =>
        parent._notFound
          ? renderRouteNotFound(router, route, parent.error)
          : child
            ? Vue.h(Match, { routeId: child })
            : null
    }

    const custom = Vue.inject(catchNotFoundContext, undefined) === routeId
    const parentMatch = useSelector(store, (match) =>
      match?._notFound || (!custom && routeNotFoundComponent(router, route))
        ? match
        : undefined,
    )
    const childRouteId = useSelector(router.stores.ids, (ids) => {
      const index = ids.indexOf(routeId)
      return index < 0 ? undefined : ids[index + 1]
    })
    return () => {
      const parent = parentMatch.value
      if (parent?._notFound) {
        return renderRouteNotFound(router, route, parent.error)
      }
      const child = childRouteId.value
      if (!child) {
        return null
      }
      if (custom) {
        return Vue.h(Match, {
          routeId: child,
          key: child,
          onVnodeBeforeUnmount: retireOutletChild,
        })
      }
      const content = Vue.h(Match, { routeId: child, key: child })
      return parent
        ? wrapNotFound(router, route, parent, content, child)
        : content
    }
  },
})
