import * as Solid from 'solid-js'
import { isServer } from '@tanstack/router-core/isServer'
import { routerContext } from './routerContext'
import { normalizeError } from './ssrBoundaryErrors'
import { SafeFragment } from './SafeFragment'
import { Matches } from './Matches'
import type {
  AnyRouter,
  RegisteredRouter,
  RouterOptions,
} from '@tanstack/router-core'

export function RouterContextProvider<
  TRouter extends AnyRouter = RegisteredRouter,
  TDehydrated extends Record<string, any> = Record<string, any>,
>({
  router,
  children,
  ...rest
}: RouterProps<TRouter, TDehydrated> & {
  children: () => Solid.JSX.Element
}) {
  // Allow the router to update options on the router instance
  router.update({
    ...router.options,
    ...rest,
    context: {
      ...router.options.context,
      ...rest.context,
    },
  })

  const OptionalWrapper = router.options.Wrap || SafeFragment

  // Install before Wrap, which may itself be a native error boundary. Solid
  // flushes mount effects only after lazy components finish hydrating.
  if (
    !(isServer ?? router.isServer) &&
    Solid.sharedConfig.context &&
    router.stores.terminal?.status === 'error'
  ) {
    const load = Solid.sharedConfig.load!
    const resolve = (key: string) => {
      const value = load(key)
      const failure = router.stores.terminal
      return typeof value === 'symbol' &&
        failure?.status === 'error' &&
        value.description === failure.id
        ? normalizeError(failure.error)
        : value
    }
    const restore = () => {
      if (Solid.sharedConfig.load === resolve) {
        Solid.sharedConfig.load = load
      }
    }
    Solid.sharedConfig.load = resolve
    Solid.onMount(restore)
    Solid.onCleanup(restore)
  }

  return (
    <OptionalWrapper>
      <routerContext.Provider value={router as AnyRouter}>
        {children()}
      </routerContext.Provider>
    </OptionalWrapper>
  )
}

export function RouterProvider<
  TRouter extends AnyRouter = RegisteredRouter,
  TDehydrated extends Record<string, any> = Record<string, any>,
>({ router, ...rest }: RouterProps<TRouter, TDehydrated>) {
  return (
    <RouterContextProvider router={router} {...rest}>
      {() => <Matches />}
    </RouterContextProvider>
  )
}

export type RouterProps<
  TRouter extends AnyRouter = RegisteredRouter,
  TDehydrated extends Record<string, any> = Record<string, any>,
> = Omit<
  RouterOptions<
    TRouter['routeTree'],
    NonNullable<TRouter['options']['trailingSlash']>,
    false,
    TRouter['history'],
    TDehydrated
  >,
  'context' | 'pathParamsAllowedCharacters'
> & {
  router: TRouter
  context?: Partial<
    RouterOptions<
      TRouter['routeTree'],
      NonNullable<TRouter['options']['trailingSlash']>,
      false,
      TRouter['history'],
      TDehydrated
    >['context']
  >
}
