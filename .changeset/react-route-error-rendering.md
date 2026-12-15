---
'@tanstack/router-core': patch
'@tanstack/react-router': patch
---

Hydrate route errors in the same React boundary that rendered them on the server. Keep parent layouts mounted when a child throws `notFound()` during rendering, unless it targets the parent for replacement.
