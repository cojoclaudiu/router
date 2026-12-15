---
'@tanstack/router-core': patch
---

Keep parent layouts mounted when a child's `loader` or `beforeLoad` throws `notFound()`. The fallback renders in the parent's outlet unless the error explicitly targets that non-root parent.
