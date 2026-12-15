import { isNotFound } from '@tanstack/router-core'
import * as Solid from 'solid-js'
import { RouteBoundary } from './CatchBoundary'
import { nearestMatchContext } from './matchContext'
import { useRouter } from './useRouter'
import type { NotFoundError } from '@tanstack/router-core'

// Solid wraps non-Error throws in an Error and stores the original thrown value
// on `cause`, so component-thrown `notFound()` needs one extra unwrapping step.
export function getNotFound(error: Error) {
  return isNotFound(error)
    ? error
    : isNotFound(error.cause)
      ? error.cause
      : undefined
}

// A catch outside the route tree must render inside the root document.
export const catchNotFoundContext = Solid.createContext<
  string | ((missing: NotFoundError) => () => Solid.JSX.Element)
>()

export function CatchNotFound(props: {
  fallback?: (error: NotFoundError) => Solid.JSX.Element
  onCatch?: (error: NotFoundError) => void
  children: Solid.JSX.Element
}) {
  const router = useRouter()
  const [routeId] = Solid.useContext(nearestMatchContext)
  const fallback = (missing: NotFoundError) => {
    props.onCatch?.(missing)
    return () => props.fallback?.(missing)
  }

  return (
    <RouteBoundary
      getResetKey={() => router.stores.matches.get()[0]?.abortController}
      fallback={(error, _reset, failure) => {
        const missing = !failure && getNotFound(error)
        if (!missing) {
          throw error
        }
        return fallback(missing)
      }}
    >
      <catchNotFoundContext.Provider value={routeId() ?? fallback}>
        {props.children}
      </catchNotFoundContext.Provider>
    </RouteBoundary>
  )
}

export function DefaultGlobalNotFound() {
  return <p>Not Found</p>
}
