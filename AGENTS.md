# Repository orientation for coding agents

The application does **not** live at the repository root. It lives in `bookstore/`.
Run npm, Prisma, Next.js, and test commands from `bookstore/` unless a workflow or
runbook explicitly says otherwise.

## Read before editing

1. `bookstore/AGENTS.md` — framework-specific warning and entry point.
2. `bookstore/docs/CONVENTIONS.md` — layering, style, testing, migration, job, and git rules.
3. `bookstore/docs/agents/skills/` — follow the matching task recipe when one exists.
4. Use CodeGraph first when locating code in this indexed repository.

## Canonical checks

From `bookstore/`:

```sh
npm ci
npx next typegen   # required before tsc: generated route types live in .next/types
npm run lint
npm run knip
npx tsc --noEmit
npm run test:unit
```

DB-backed integration scripts require PostgreSQL and, for HTTP-driving suites, a running app.
Do not read or commit `.env`; use `.env.example` and deployment documentation for variable names.


## Agent tooling

`.mcp.json` and `.codex/config.toml` intentionally point to the same read-only
Postgres MCP launcher because different agent hosts discover different config files.
They contain no credentials; the launcher reads local environment configuration at runtime.

Do not commit user-specific hook paths. A committed hook must use a script that is also
committed in this repository and fail visibly when its requirements are missing; otherwise
leave the hook uncommitted.

## Document status

Current operational guidance is under `bookstore/docs/`, plus `CONTEXT.md` for domain terms.

These root files are historical snapshots preserved for context, not a current work queue:
`AGENT_TASKS.md`, `AGENT4_HANDOFF.md`, `BACKEND_REVIEW_FINDINGS.md`, `AUDIT_REPORT.md`, and
`AUDIT_REPORT_2026-*.md`. Do not treat tasks or findings in them as open without verifying
against the current code and current docs.

`bookstore_lifestyle_retail_master_spec.md` is product/domain background. When it conflicts
with the current schema, API behavior, or operations docs, the code and current docs win.
