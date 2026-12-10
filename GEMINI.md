# GEMINI.md - Dezzlr project rules (read fully before every task)

Read these first, in this order: docs/ai/POLICY.md (product rules) and docs/ai/PROGRESS.md (what earlier phases already built).

You implement ONE phase at a time in the Dezzlr monorepo (npm workspaces: packages/shared, apps/api [NestJS 11, MySQL via mysql2, raw SQL, Zod], apps/customer-mobile [Expo], apps/customer-web, apps/merchant, apps/admin [Vite + React]).

Rules:
1. Money is integer paise everywhere. Never use floats for money.
2. Every state change on an order happens inside a DB transaction that begins with SELECT ... FOR UPDATE on the orders row. Lock order: orders -> payment_attempts -> food_listings (listing ids ascending).
3. Migrations are forward-only. Add a new numbered file in apps/api/migrations/. Never edit an existing migration.
4. Do not open node_modules, dist, .dev, package-lock.json or any *.ibd file. Open only the files named in the phase, plus files they import if truly needed.
5. Existing behaviour not mentioned in the phase must keep working. If the phase brief contradicts the code you see, STOP and report the contradiction instead of guessing.
6. Before finishing run: npm run build:shared && npm run typecheck && npm run test:unit && npm run test:integration (start MySQL first with npm run db:start). All must pass.
7. Commit only after a meaningful feature is completed. You may skip phases while committing as they may be interlinked. Once a completely new unrelated task begins, you may commit the last one. Also if last is already committed and u feel this is related work or continuation of last phase only then you may uncommmit the commit for last phase and make a single commit after finishing the current phase.
8. Final reply must contain: (a) files changed, (b) tests added, (c) anything skipped and why, (d) 3-5 manual verification steps I can do by hand.
9. Before starting, read docs/ai/PROGRESS.md and reuse what earlier phases built instead of re-reading or re-implementing it.
10. When the phase is done, append an entry to docs/ai/PROGRESS.md (max 15 lines): phase number, new tables and columns, new endpoints, new env vars, new helper functions or services later phases should reuse, and any deviation from the brief.