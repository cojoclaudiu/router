import { ClientOnly } from '@tanstack/solid-router'
import { createSignal } from 'solid-js'
import { CustomError } from './CustomError'

export function ErrorCard({ error }: { error: Error }) {
  const [clicked, setClicked] = createSignal('')
  const detail =
    error instanceof CustomError
      ? `${error.foo}:${error.bar}`
      : error instanceof DOMException
        ? `DOMException:${error.name}`
        : `${error.message}:${String(error.cause)}`
  return (
    <section>
      <button data-error={detail} onClick={() => setClicked(detail)}>
        {clicked() || 'Show details'}
      </button>
      <ClientOnly>
        <span data-testid="error-ready" />
      </ClientOnly>
    </section>
  )
}
