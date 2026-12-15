import { isNotFound } from '@tanstack/router-core'
import * as Solid from 'solid-js'
import { CatchBoundary } from './CatchBoundary'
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

export const catchNotFoundContext = Solid.createContext<string>()

export function CatchNotFound(props: {
  fallback?: (error: NotFoundError) => Solid.JSX.Element
  onCatch?: (error: NotFoundError) => void
  children: Solid.JSX.Element
}) {
  const router = useRouter()
  const [routeId] = Solid.useContext(nearestMatchContext)

  return (
    <CatchBoundary
      getResetKey={() => router.stores.matches.get()[0]?.abortController}
      onCatch={(error) => {
        const notFoundError = getNotFound(error)

        if (!notFoundError) {
          throw error
        }
        props.onCatch?.(notFoundError)
      }}
      errorComponent={({ error }) => props.fallback?.(getNotFound(error)!)}
    >
      <catchNotFoundContext.Provider value={routeId()}>
        {props.children}
      </catchNotFoundContext.Provider>
    </CatchBoundary>
  )
}

export function DefaultGlobalNotFound() {
  return <p>Not Found</p>
}
