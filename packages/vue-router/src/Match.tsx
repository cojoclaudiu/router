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
import {
  provideLinkLocation,
  rootScrollScript,
  routeIdContext,
} from './matchContext'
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

export function renderPending(router: AnyRouter, route?: AnyRoute) {
  const Pending =
    route?.options.pendingComponent ?? router.options.defaultPendingComponent
  if (!Pending) {
    return
  }
  return process.env.NODE_ENV !== 'production'
    ? renderInNonRouteComponentContext(Pending, undefined, 'pendingComponent')
    : Vue.h(Pending)
}

function routeErrorComponent(router: AnyRouter, route: AnyRoute) {
  return route.options.errorComponent ?? router.options.defaultErrorComponent
}

function reportError(router: AnyRouter, route: AnyRoute, error: unknown) {
  const onCatch = route.options.onCatch ?? router.options.defaultOnCatch
  onCatch?.(error)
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
      renderRouteNotFound(
        router,
        route,
        error,
        routeNotFoundComponent(router, route),
      ),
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
      (isServer ?? router.isServer) ? undefined : useSelector(store)
    const initial = (isServer ?? router.isServer) ? store.get() : undefined
    const serverRoute =
      (isServer ?? router.isServer) && initial
        ? router.routesById[routeId]!
        : undefined
    // A root fallback replaces the usual Outlet. Without a shell, a sibling
    // script would wrap <html> in a Fragment, so let Body emit it instead.
    let script =
      (isServer ?? router.isServer) &&
      initial &&
      serverRoute &&
      router.options.scrollRestoration &&
      (serverRoute.parentRoute?.id === rootRouteId ||
        (serverRoute.isRoot &&
          routeErrorComponent(router, serverRoute) &&
          (initial.status === 'error'
            ? initial
            : _getBoundaryError(router, initial)
          )?.ssr === true))
        ? getScrollRestorationScriptForRouter(router)
        : null
    if (
      (isServer ?? router.isServer) &&
      script &&
      serverRoute?.isRoot &&
      !(serverRoute.options as RootRouteOptions).shellComponent
    ) {
      Vue.provide(rootScrollScript, script)
      script = null
    }
    Vue.provide(routeIdContext, routeId)
    if (!(isServer ?? router.isServer)) {
      provideLinkLocation(router, routeId)
    }

    return () => {
      const match = (isServer ?? router.isServer) ? initial : activeMatch!.value
      if (!match) {
        return null
      }
      const route: AnyRoute = router.routesById[routeId]
      const Shell =
        route.isRoot && (route.options as RootRouteOptions).shellComponent
      const renderContent = () => {
        const errorComponent = routeErrorComponent(router, route)
        const notFoundComponent = routeNotFoundComponent(router, route)
        let content: VNode
        if (match.ssr === false || match.ssr === 'data-only') {
          const fallback = renderPending(router, route)
          content =
            (isServer ?? router.isServer)
              ? (fallback ?? Vue.h(Vue.Comment))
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
              reportError(router, route, error)
            },
            children: content,
          })
        }

        const rootChild = route.parentRoute?.id === rootRouteId
        // ScriptOnce removes itself before hydration, leaving no placeholder.
        if (!rootChild && !script) {
          return content
        }
        const children = script
          ? [content, Vue.h(ScriptOnce, { children: script })]
          : [content]
        return rootChild ? Vue.h(Vue.Fragment, null, children) : children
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
    const route: AnyRoute = router.routesById[props.match.routeId]

    // Every presented lane, including background recovery, publishes fresh
    // owner matches. No second subscription to the whole branch is needed.
    const descendant =
      !(isServer ?? router.isServer) && routeErrorComponent(router, route)
        ? Vue.computed(() => _getBoundaryError(router, props.match))
        : undefined
    if (descendant) {
      Vue.watch(
        descendant,
        (failure, previous) => {
          if (
            failure &&
            failure.abortController !== previous?.abortController
          ) {
            reportError(router, route, failure.error)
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

      const errorComponent = routeErrorComponent(router, route)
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
        if ((isServer ?? router.isServer) && failure !== match) {
          reportError(router, route, failure.error)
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
  const component =
    route.options.component ?? router.options.defaultComponent ?? Outlet
  if (key !== undefined && Vue.inject(catchNotFoundContext, undefined)) {
    // The Match survives a change of remountDeps. Retire the old view in
    // its own scope before its teardown can affect the enclosing boundary.
    return Vue.h(KeyedView, {
      key,
      component,
      onVnodeBeforeUnmount: retireOutletChild,
    })
  }
  return Vue.h(component, key !== undefined ? { key } : undefined)
}

function KeyedView({ component }: { component: Vue.Component }) {
  return Vue.h(component)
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
    const custom =
      !(isServer ?? router.isServer) &&
      Vue.inject(catchNotFoundContext, undefined) === routeId
    const parentMatch =
      (isServer ?? router.isServer)
        ? undefined
        : useSelector(store, (match) =>
            match?._notFound ||
            (!custom && routeNotFoundComponent(router, route))
              ? match
              : undefined,
          )
    const childRouteId =
      (isServer ?? router.isServer)
        ? undefined
        : useSelector(router.stores.ids, (ids) => {
            const parent = store.get()
            return parent && ids[parent.index + 1]
          })
    return () => {
      const parent =
        (isServer ?? router.isServer) ? store.get() : parentMatch!.value
      if (parent?._notFound) {
        return renderRouteNotFound(router, route, parent.error)
      }
      const child =
        (isServer ?? router.isServer)
          ? router.stores.ids.get()[parent!.index + 1]
          : childRouteId!.value
      if (!child) {
        return null
      }
      const props: Vue.VNodeProps & { routeId: string } = {
        routeId: child,
        key: child,
      }
      if (custom) {
        props.onVnodeBeforeUnmount = retireOutletChild
      }
      const content = Vue.h(Match, props)
      return !(isServer ?? router.isServer) && parent
        ? wrapNotFound(router, route, parent, content, child)
        : content
    }
  },
})
