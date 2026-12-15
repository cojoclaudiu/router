---
'@tanstack/vue-router': patch
---

Keep Vue layouts mounted when a child throws `notFound()` during rendering, and hydrate loader errors in the same route boundary that rendered them on the server. `CatchBoundary` and `CatchNotFound` now catch errors thrown directly in their default slots.
