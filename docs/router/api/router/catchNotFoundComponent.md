---
id: catchNotFoundComponent
title: CatchNotFound Component
---

`CatchNotFound` catches not-found errors thrown by its children, renders a fallback and optionally calls `onCatch`. In React, it resets when the router publishes a new root match. Wrap an `<Outlet />` to handle a child's render-time `notFound()` before the layout's own fallback.

## CatchNotFound props

The `CatchNotFound` component accepts the following props:

### `props.children` prop

- Type: `React.ReactNode`
- Required
- The component's children to render when there is no error

### `props.fallback` prop

- Type: `(error: NotFoundError) => React.ReactElement`
- Optional
- The component to render when there is an error

### `props.onCatch` prop

- Type: `(error: any) => void`
- Optional
- A callback that will be called with the error that was thrown by the component's children

## CatchNotFound returns

- Returns the component's children if there is no error.
- Returns the `fallback` if there is an error.

## Examples

```tsx
import { CatchNotFound } from '@tanstack/react-router'

function Component() {
  return (
    <CatchNotFound
      fallback={(error) => <p>Not found error! {JSON.stringify(error)}</p>}
    >
      <ComponentThatMightThrowANotFoundError />
    </CatchNotFound>
  )
}
```
