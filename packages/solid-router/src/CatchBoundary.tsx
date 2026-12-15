import * as Solid from 'solid-js'
import { isServer } from '@tanstack/router-core/isServer'
import { Dynamic } from 'solid-js/web'
import { renderInNonRouteComponentContext } from './nonRouteComponentContext'
import { routerContext } from './routerContext'
import { BoundaryError, loaderSource } from './ssrBoundaryErrors'
import type { AnyRouteMatch } from '@tanstack/router-core'
import type { ErrorRouteComponent } from './route'

type BoundaryProps = {
  getResetKey: () => unknown
  children: Solid.JSX.Element
}

export function CatchBoundary(
  props: BoundaryProps & {
    errorComponent?: ErrorRouteComponent
    onCatch?: (error: Error) => void
  } & Solid.ParentProps,
) {
  return RouteBoundary({
    get children() {
      return props.children
    },
    get getResetKey() {
      return props.getResetKey
    },
    fallback(error, reset) {
      props.onCatch?.(error)
      return () => (
        <Dynamic
          component={props.errorComponent ?? ErrorComponent}
          error={error}
          reset={reset}
        />
      )
    },
  })
}

export function RouteBoundary(
  props: BoundaryProps & {
    fallback: (
      error: Error,
      reset: () => void,
      failure?: AnyRouteMatch,
    ) => () => Solid.JSX.Element
  },
) {
  return (
    <Solid.ErrorBoundary
      fallback={(caught, reset) => {
        // Classify and report the throw once. Suspense can rerender just the UI.
        const error =
          (isServer ?? typeof window === 'undefined') &&
          caught instanceof BoundaryError
            ? caught.original
            : caught
        const router = Solid.useContext(routerContext)
        const failure = router && loaderSource(router, error)
        const fallback = props.fallback(error, reset, failure)
        if (!(isServer ?? typeof window === 'undefined')) {
          Solid.createEffect(
            Solid.on(Solid.createMemo(props.getResetKey), () => reset(), {
              defer: true,
            }),
          )
        }

        // A lazy error component can suspend after the route enters its
        // error state. Keep that suspension here so it does not render the
        // route's pending fallback again.
        if (process.env.NODE_ENV !== 'production') {
          return (
            <Solid.Suspense>
              {renderInNonRouteComponentContext(fallback, 'errorComponent')}
            </Solid.Suspense>
          )
        }
        return <Solid.Suspense>{fallback()}</Solid.Suspense>
      }}
    >
      {(isServer ?? typeof window === 'undefined')
        ? Solid.catchError(
            () => props.children,
            (error) => {
              const router = Solid.useContext(routerContext)
              if (!router?.serverSsr || error instanceof BoundaryError) {
                throw error
              }
              throw new BoundaryError(error, router)
            },
          )
        : props.children}
    </Solid.ErrorBoundary>
  )
}

export function ErrorComponent({ error }: { error: Error }) {
  const [show, setShow] = Solid.createSignal(
    process.env.NODE_ENV !== 'production',
  )

  return (
    <div style={{ padding: '.5rem', 'max-width': '100%' }}>
      <div style={{ display: 'flex', 'align-items': 'center', gap: '.5rem' }}>
        <strong style={{ 'font-size': '1rem' }}>Something went wrong!</strong>
        <button
          style={{
            appearance: 'none',
            'font-size': '.6em',
            border: '1px solid currentColor',
            padding: '.1rem .2rem',
            'font-weight': 'bold',
            'border-radius': '.25rem',
          }}
          onClick={() => setShow((d) => !d)}
        >
          {show() ? 'Hide Error' : 'Show Error'}
        </button>
      </div>
      <div style={{ height: '.25rem' }} />
      {show() ? (
        <div>
          <pre
            style={{
              'font-size': '.7em',
              border: '1px solid red',
              'border-radius': '.25rem',
              padding: '.3rem',
              color: 'red',
              overflow: 'auto',
            }}
          >
            {error.message ? <code>{error.message}</code> : null}
          </pre>
        </div>
      ) : null}
    </div>
  )
}
