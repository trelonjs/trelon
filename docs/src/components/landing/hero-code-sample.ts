export type HeroCodeTab = {
  id: string;
  label: string;
  filename: string;
  typeHintLabel: string;
  typeHint: string;
  badge: string;
};

export const heroCodeTabs: HeroCodeTab[] = [
  {
    id: "layout",
    label: "Layout",
    filename: "src/routes/admin.ts",
    badge: "Cascades",
    typeHintLabel: "yields",
    typeHint: "state: { user: User } · audit: AuditLog",
  },
  {
    id: "guard",
    label: "Guard",
    filename: "src/middleware/plan.ts",
    badge: "Branch-bound",
    typeHintLabel: "scope",
    typeHint: 'RouterRegister["LayoutTree"]["/admin/*"] · tsc rejects /public/*',
  },
  {
    id: "route",
    label: "Route",
    filename: "src/routes/admin/reports.post.ts",
    badge: "Zero casts",
    typeHintLabel: "inferred",
    typeHint: "({ state: { user, plan }, audit, req: { body: { title } } })",
  },
  {
    id: "client",
    label: "Client",
    filename: "src/client.ts",
    badge: "No codegen",
    typeHintLabel: "res.json()",
    typeHint: "Promise<{ id: string; by: string; title: string }>",
  },
];

/** Human-readable per-tab sources for Shiki. */
export const heroTabSources: Record<string, string> = {
  layout: `import { t } from '@trelon/router'
import { unauthorized } from '@trelon/router/reply'

export default t
  .layout('/admin/*')
  .use(async ({ ctx, req }, next) => {
    const user = await ctx.db.verifyUser(req.headers.get('authorization'))
    if (!user) return unauthorized({ message: 'Sign in required' })
    return next({ user })
  })
  .use(({ ctx, state }, next) => {
    return next.provide({ audit: ctx.audit.for(state.user.id) })
  })`,
  guard: `import { middleware } from '@trelon/router'
import { forbidden } from '@trelon/router/reply'

// Bound to the generated "/admin/*" LayoutTree key.
// Mounting this on /public/* is a tsc compile error.
export const requirePaidPlan = middleware('/admin/*', async ({ state }, next) => {
  if (state.user.tier === 'free') {
    return forbidden({ message: 'Paid plan required' })
  }
  return next({ plan: state.user.tier })
})`,
  route: `import { t } from '@trelon/router'
import { created } from '@trelon/router/reply'
import { z } from 'zod'
import { requirePaidPlan } from '../../middleware/plan'

export default t
  .post('/admin/reports')
  .use(requirePaidPlan) // ✅ Allowed here · ❌ tsc error outside /admin/*
  .body(z.object({ title: z.string().min(1) }))
  .handler(async ({ req, state, audit }) => {
    // state.user, state.plan, and audit are all inferred — zero casts
    await audit.record('report.created', { title: req.body.title })
    return created({ id: crypto.randomUUID(), by: state.user.id, title: req.body.title })
  })`,
  client: `import { createClient } from '@trelon/client'
import type { AppManifest } from './.trelon/routes.gen.js'

const api = createClient<AppManifest>({ baseUrl: 'http://localhost:3000' })

// Path, body, and response are inferred straight from routes/
const res = await api.post('/admin/reports', {
  body: { title: 'Q4 Metrics' },
})
const data = await res.json()
//    ^? { id: string; by: string; title: string }`,
};
