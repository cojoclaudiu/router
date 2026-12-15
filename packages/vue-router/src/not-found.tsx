import * as Vue from 'vue'
import { isNotFound } from '@tanstack/router-core'
import { isServer } from '@tanstack/router-core/isServer'
import { useSelector } from '@tanstack/vue-store'
import { VueErrorBoundary } from './CatchBoundary'
import { useRouter } from './useRouter'
import { routeIdContext } from './matchContext'
import type { ErrorComponentProps, NotFoundError } from '@tanstack/router-core'

export const catchNotFoundContext = Symbol() as Vue.InjectionKey<
  string | undefined
>

export const CatchNotFound = /* @__PURE__ */ Vue.defineComponent({
  name: 'CatchNotFound',
  inheritAttrs: false,
  props: {
    fallback: Function as Vue.PropType<(error: NotFoundError) => Vue.VNode>,
    onCatch: Function as Vue.PropType<(error: NotFoundError) => void>,
    children: Object as Vue.PropType<Vue.VNode>,
  },
  setup(props, { slots }) {
    const router = useRouter()
    Vue.provide(catchNotFoundContext, Vue.inject(routeIdContext, undefined))
    // Reset on publication, not again when the navigation becomes idle.
    const matches =
      (isServer ?? router.isServer)
        ? undefined
        : useSelector(router.stores.matches)
    const fallback = ({ error }: ErrorComponentProps) =>
      props.fallback?.(error as NotFoundError) ?? renderDefaultNotFound()
    const onError = (error: unknown) => {
      if (!isNotFound(error)) {
        throw error
      }
      props.onCatch?.(error)
    }

    return () =>
      Vue.h(
        VueErrorBoundary,
        {
          resetKey: matches?.value,
          onError,
          errorComponent: fallback,
          children: props.children,
        },
        slots,
      )
  },
})

export function renderDefaultNotFound() {
  return Vue.h('p', 'Not Found')
}

export const DefaultGlobalNotFound = /* @__PURE__ */ Vue.defineComponent({
  name: 'DefaultGlobalNotFound',
  render: renderDefaultNotFound,
})
