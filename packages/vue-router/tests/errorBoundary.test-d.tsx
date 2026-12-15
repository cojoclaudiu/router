import { expectTypeOf, test } from 'vitest'
import { h } from 'vue'
import {
  CatchBoundary,
  CatchNotFound,
  createRootRoute,
  createRouter,
} from '../src'
import type { ErrorComponentProps, NotFoundError } from '../src'

test('boundaries infer callbacks with slots or legacy children', () => {
  const getResetKey = () => 'key'
  const slots = { default: () => [h('p')] }
  h(
    CatchBoundary,
    {
      getResetKey,
      onCatch: (error) => expectTypeOf(error).toEqualTypeOf<unknown>(),
    },
    slots,
  )
  h(
    CatchNotFound,
    {
      fallback: (error) => {
        expectTypeOf(error).toEqualTypeOf<NotFoundError>()
        return h('p')
      },
    },
    slots,
  )
  CatchBoundary({ getResetKey }, { slots: { default: () => h('p') } })
  return (
    <CatchBoundary getResetKey={getResetKey}>
      <CatchNotFound
        onCatch={(error) => expectTypeOf(error).toEqualTypeOf<NotFoundError>()}
      >
        <CatchBoundary getResetKey={getResetKey} children={<p />} />
        <CatchNotFound children={<p />} />
      </CatchNotFound>
    </CatchBoundary>
  )
})

test('only boundary errors default to unknown', () => {
  expectTypeOf<ErrorComponentProps['error']>().toEqualTypeOf<unknown>()
  expectTypeOf<ErrorComponentProps<Error>['error']>().toEqualTypeOf<Error>()
  const routeTree = createRootRoute({
    errorComponent: ({ error }) => {
      expectTypeOf(error).toEqualTypeOf<unknown>()
      return <div />
    },
    onCatch: (error) => {
      expectTypeOf(error).toEqualTypeOf<unknown>()
    },
    onError: (error) => {
      expectTypeOf(error).toBeAny()
    },
  })
  createRouter({
    routeTree,
    defaultErrorComponent: ({ error }) => {
      expectTypeOf(error).toEqualTypeOf<unknown>()
      return <div />
    },
    defaultOnCatch: (error) => {
      expectTypeOf(error).toEqualTypeOf<unknown>()
    },
  })
})
