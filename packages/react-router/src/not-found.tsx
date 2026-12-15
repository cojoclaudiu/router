'use client'

import * as React from 'react'
import { isNotFound } from '@tanstack/router-core'
import { isServer } from '@tanstack/router-core/isServer'
import { useSelector } from '@tanstack/react-store'
import { CatchBoundary } from './CatchBoundary'
import { matchContext } from './matchContext'
import { useRouter } from './useRouter'
import type { ErrorInfo } from 'react'
import type { NotFoundError } from '@tanstack/router-core'

export const catchNotFoundContext = React.createContext<string | undefined>(
  undefined,
)

export function CatchNotFound(props: {
  fallback?: (error: NotFoundError) => React.ReactElement
  onCatch?: (error: NotFoundError, errorInfo: ErrorInfo) => void
  children: React.ReactNode
}) {
  const router = useRouter()

  if (isServer ?? router.isServer) {
    return <>{props.children}</>
  }

  // Reset on publication, not again when that navigation becomes idle.
  // eslint-disable-next-line react-hooks/rules-of-hooks -- condition is static
  const generation = useSelector(
    router.stores.matches,
    (matches) => matches[0]?.abortController,
  )
  // eslint-disable-next-line react-hooks/rules-of-hooks -- condition is static
  const routeId = React.useContext(matchContext)
  return (
    <CatchBoundary
      getResetKey={() => generation}
      errorComponent={({ error }) => {
        if (!isNotFound(error)) {
          throw error
        }
        return props.fallback?.(error)
      }}
      onCatch={(error, errorInfo) => {
        if (isNotFound(error)) {
          props.onCatch?.(error, errorInfo)
        }
      }}
    >
      <catchNotFoundContext.Provider value={routeId}>
        {props.children}
      </catchNotFoundContext.Provider>
    </CatchBoundary>
  )
}

export function DefaultGlobalNotFound() {
  return <p>Not Found</p>
}
