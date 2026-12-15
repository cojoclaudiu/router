import * as Vue from 'vue'
import { isPromise } from '@tanstack/router-core'
import { isServer } from '@tanstack/router-core/isServer'
import { renderInNonRouteComponentContext } from './nonRouteComponentContext'
import { routerContext } from './routerContext'
import type { ErrorRouteComponent } from './route'

type CatchBoundaryProps = {
  getResetKey: () => unknown
  children?: Vue.VNode
  errorComponent?: ErrorRouteComponent | Vue.Component
  onCatch?: (error: unknown) => void
}

// Vue starts error capture at the throwing component's parent. Evaluate user
// slots below the boundary, without adding a Fragment around a single root.
function BoundarySlot(_: unknown, { slots }: { slots: Vue.Slots }) {
  const children = slots.default!()
  return children.length === 1 ? children[0] : children
}

export const VueErrorBoundary = Vue.defineComponent({
  name: 'VueErrorBoundary',
  props: ['onError', 'resetKey', 'children', 'errorComponent'],
  setup(props, { slots }) {
    const renderChildren = () =>
      slots.default
        ? Vue.h(BoundarySlot, null, slots)
        : props.children && Vue.cloneVNode(props.children)

    const captured =
      (isServer ??
      Vue.inject(routerContext, null)?.isServer ??
      typeof document === 'undefined')
        ? undefined
        : Vue.shallowRef<[unknown] | 0>(0)
    let rendered: [unknown] | 0 = 0
    Vue.onErrorCaptured((err: unknown, instance) => {
      if (isPromise(err)) {
        return false
      }
      // Outgoing children can still throw while Vue patches the fallback.
      // Only the fallback subtree received this boundary's reset callback.
      if (rendered) {
        if (!instance) {
          return true
        }
        let source: Vue.ComponentInternalInstance | null = instance.$
        while (source) {
          if (source.vnode.props?.reset === reset) {
            return true
          }
          source = source.parent
        }
      }
      try {
        props.onError?.(err)
      } catch (cause) {
        // Let Vue continue up the original capture chain, exactly once.
        if (Object.is(cause, err)) {
          return true
        }
        throw cause
      }
      if (captured && !rendered) {
        captured.value = [err]
      }
      return false
    })

    if (!captured) {
      return renderChildren
    }
    const reset = () => {
      captured.value = 0
    }
    Vue.watch(() => props.resetKey, reset)

    return () => {
      rendered = captured.value
      if (!rendered) {
        return renderChildren()
      }

      const errorComponent = props.errorComponent
      const errorProps = {
        error: rendered[0],
        reset,
      }

      return process.env.NODE_ENV !== 'production'
        ? renderInNonRouteComponentContext(
            errorComponent,
            errorProps,
            'errorComponent',
          )
        : Vue.h(errorComponent, errorProps)
    }
  },
})

export const CatchBoundary = /* @__PURE__ */ Object.assign(
  function CatchBoundary(
    props: CatchBoundaryProps,
    ctx?: { slots?: { default?: () => Vue.VNodeChild } },
  ) {
    return Vue.h(
      VueErrorBoundary,
      {
        resetKey: props.getResetKey(),
        onError: props.onCatch,
        children: props.children,
        errorComponent: props.errorComponent ?? ErrorComponent,
      },
      ctx?.slots,
    )
  },
  {
    inheritAttrs: false,
    props: ['getResetKey', 'children', 'errorComponent', 'onCatch'],
  },
)

export const ErrorComponent = /* @__PURE__ */ Vue.defineComponent({
  name: 'ErrorComponent',
  props: {
    error: null as unknown as Vue.PropType<unknown>,
    reset: Function,
  },
  setup(props) {
    const show = Vue.ref(process.env.NODE_ENV !== 'production')

    const toggleShow = () => {
      show.value = !show.value
    }

    return () =>
      Vue.h('div', { style: { padding: '.5rem', maxWidth: '100%' } }, [
        Vue.h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: '.5rem' } },
          [
            Vue.h(
              'strong',
              { style: { fontSize: '1rem' } },
              'Something went wrong!',
            ),
            Vue.h(
              'button',
              {
                style: {
                  appearance: 'none',
                  fontSize: '.6em',
                  border: '1px solid currentColor',
                  padding: '.1rem .2rem',
                  fontWeight: 'bold',
                  borderRadius: '.25rem',
                },
                onClick: toggleShow,
              },
              show.value ? 'Hide Error' : 'Show Error',
            ),
          ],
        ),
        Vue.h('div', { style: { height: '.25rem' } }),
        show.value
          ? Vue.h('div', {}, [
              Vue.h(
                'pre',
                {
                  style: {
                    fontSize: '.7em',
                    border: '1px solid red',
                    borderRadius: '.25rem',
                    padding: '.3rem',
                    color: 'red',
                    overflow: 'auto',
                  },
                },
                [
                  (props.error as { message?: string } | null)?.message
                    ? Vue.h(
                        'code',
                        {},
                        (props.error as { message: string }).message,
                      )
                    : null,
                ],
              ),
            ])
          : null,
      ])
  },
})
