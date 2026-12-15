import { createFileRoute } from '@tanstack/solid-router'
import { CustomError } from '~/CustomError'
import { RenderNestedData, makeNested } from '~/data'

export const Route = createFileRoute('/ssr/nested')({
  beforeLoad: () => {
    return { nested: makeNested() }
  },
  loader: ({ context, location }) => {
    switch (location.searchStr) {
      case '?failure=render':
        throw new Error('failed')
      case '?failure=native':
      case '?failure=custom':
        throw new CustomError('failed', { foo: 'loader', bar: 42n })
      case '?failure=dom':
        throw new DOMException('failed', 'TimeoutError')
    }
    return context
  },
  component: () => {
    const loaderData = Route.useLoaderData()
    return <RenderNestedData nested={loaderData().nested} />
  },
})
