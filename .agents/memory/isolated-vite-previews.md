---
name: Isolated Vite component previews
description: Raw file previews need their own development bootstrap and are not signed-in UAT.
---

An isolated HTML file served through Vite's raw `@fs` path does not receive the
same React Refresh bootstrap as the application's transformed entry HTML.
Provide that bootstrap explicitly when importing actual React components into
a temporary component preview.

**Why:** Without it, a development component preview can appear blank even
though its modules load and the application itself builds successfully.

**How to apply:** Use isolated previews only with synthetic props, retain the
application's authentication, and distinguish component/layout checks from a
verified signed-in workflow. Keep temporary preview files out of source history
and remove them when the check is finished.
