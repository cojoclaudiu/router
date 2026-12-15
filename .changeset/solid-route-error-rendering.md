---
'@tanstack/solid-router': patch
---

Hydrate Solid route errors in the same boundary that rendered them on the server so controls work after hydration. Keep the catching layout mounted when a child throws `notFound()` during rendering.
