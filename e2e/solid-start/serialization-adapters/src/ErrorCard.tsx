import { ClientOnly } from '@tanstack/solid-router'
import { createSignal } from 'solid-js'
import { CustomError } from './CustomError'
import type { ErrorComponentProps } from '@tanstack/solid-router'

export function ErrorCard({ error, reset }: ErrorComponentProps) {
  const [clicked, setClicked] = createSignal('')
  const detail =
    error instanceof CustomError
      ? `${error.foo}:${error.bar}`
      : error instanceof DOMException
        ? `DOMException:${error.name}`
        : `${error instanceof TypeError ? 'TypeError' : 'Error'}:${error.message}`
  return (
    <section>
      <button data-error={detail} onClick={() => setClicked(detail)}>
        {clicked() || 'Show details'}
      </button>
      <button onClick={reset}>Retry</button>
      <ClientOnly>
        <span data-testid="error-ready" />
      </ClientOnly>
    </section>
  )
}
