---
"@trelon/cli": patch
"@trelon/plugin": patch
---

Auto-fix mismatched route/layout paths, HTTP verbs, and `t.any` methods arguments in watch/dev mode and via `trelon generate --fix`. Replaces dynamic path expressions with a warning in fix mode, and leaves non-route builders (such as `t.middleware` and `t.hono`) unchanged with a diagnostic.
