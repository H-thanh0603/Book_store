# External tools research for Melio Bookstore

**Date:** 2026-11-30
**Status:** research note; no production dependency or application code has been adopted by this document
**Requested by:** product owner

## 1. Scope and method

This document evaluates mature open-source or free-tier tools for:

1. semantic search and product recommendations;
2. ecommerce analytics;
3. accessibility auditing;
4. performance monitoring;
5. API documentation and OpenAPI;
6. security scanning;
7. product analytics and feature flags;
8. email templating/testing;
9. admin dashboards and business intelligence; and
10. AI-agent tooling surfaced by the product owner's requested repository review.

It is written for **this repository**, not as a generic awesome-list. The evaluation criteria are:

- **maturity:** age, active maintenance, release model, ecosystem adoption;
- **license:** exact license and whether commercial/open-core boundaries matter;
- **integration cost:** infrastructure, data pipelines, migration/rework, CI cost, and ongoing operations;
- **security/privacy risk:** what customer, payment, prompt, or business data leaves the machine;
- **actual fit:** whether the tool solves a gap the bookstore actually has.

Primary sources are official repositories and official documentation. Stars are used only as weak corroborating evidence; they are not treated as proof of correctness or security. Where a cloud quota or license can change, the decision should be rechecked before implementation. Local paths below are relative to `bookstore/` except `.github/...`, which is at the repository root.

## 2. Current-state constraints that drive every recommendation

The repository is unusually mature already. Recommendations below therefore emphasize **fills and guardrails**, not rewrites.

| Area | Existing implementation | Consequence |
|---|---|---|
| Search | PostgreSQL + pgvector, pg_trgm, unaccent, exact → fuzzy → semantic fallback, an HNSW index, and Gemini `gemini-embedding-001` are already implemented (`src/lib/storefront.ts:271-305`, `src/lib/embeddings.ts:1-4`, migration `20260825100000_vector_embedding`, CI uses `pgvector/pgvector:pg16` in `.github/workflows/ci.yml:64-71`). | A separate search server is a scaling/operations decision, not a missing-capability decision. |
| Recommendations | Content-similar, same-category fallback, and co-purchase recommendations exist (`src/lib/recommendations.ts:13-57`). | A recommendation engine needs a measured failure before it is justified. |
| Feature flags | Per-organization `OrgFeatureFlag` rows already merge explicit org overrides over plan defaults (`src/lib/feature-flags.ts:1-6`, `src/lib/plan-limits.ts:107-122`). | Do not migrate entitlement/kill-switch flags to a vendor system. External experimentation flags are a separate, narrower use case. |
| Email | React Email components/render are already dependencies; `src/lib/email-templates.tsx:1-8` renders JSX templates through `@react-email/render`, while `package.json:36,43-44` contains the preview script and direct dependencies. | MJML or another template engine would be a redundant rewrite. The missing piece is local/test SMTP verification. |
| Admin/operations | A bespoke admin, POS, inventory, purchasing, transfer, reporting, and CSV-export surface is central to the product. | Generic admin builders duplicate the core product rather than fill a gap. Read-only BI may be useful for ad hoc analysis only. |
| Metrics/load testing | A secure admin-gated JSON `/api/metrics` endpoint reports route latency, 429s, DB-pool waiting, and failed jobs (`src/app/api/metrics/route.ts:7-15`). One catalog/checkout k6 scenario and a detailed baseline exist under `loadtests/`; there is not yet a broader suite of smoke/spike/inventory-lock/webhook-race scripts. | The next performance gaps are browser lab/RUM coverage and broader server-side scenarios, not a first load-test framework. |
| Error tracking | Sentry-compatible envelope forwarding and a webhook fallback exist (`src/lib/error-tracking.ts:1-18`). | Do not add a second error tracker without a concrete deficiency. |
| Dependency security | Dependabot runs weekly (`.github/dependabot.yml:1-8`). CI is *intended* to gate high/critical audit findings, but the exact shell chain at `.github/workflows/ci.yml:38-43` uses a production high-severity `npm audit` followed by shell-OR fallback to a critical-only `npm audit`; because the fallback can succeed when only high (not critical) findings exist, high-only production findings may be masked. Treat this as a pre-existing control gap to correct separately. | The incremental need is secret scanning, container/IaC scanning, SBOM visibility, safe DAST, and a corrected dependency-audit gate—not another dependency notifier. |
| Public agent API | Public catalog/cart/checkout/quote tracking endpoints, `/api/concierge`, agent discovery, and a Streamable-HTTP-style MCP JSON-RPC endpoint already exist. The MCP endpoint declares tools at `src/app/api/mcp/route.ts:22-73`. | OpenAPI documentation/contract tests and MCP smoke tests have unusually high leverage. |
| API volume | There are 113 `src/app/api/**/route.ts` files at the research date. | Generating or hand-writing one complete schema immediately is expensive; scope the first contract to external/agent/webhook surfaces. |
| Data sensitivity | The system touches customer identity, phone numbers, order/revenue, inventory, POS activity, payment callbacks, AI prompts, and business operations. | Analytics, LLM observability, cloud scanning, and session replay need explicit data-minimization decisions. |

The product requirements explicitly commit to WCAG AA contrast and full keyboard navigation across search, filters, and POS (`PRODUCT.md:58-61`). They also state a broad POS goal of under three seconds per transaction (`PRODUCT.md:25-27`). They do **not** currently define stricter browser first-load or 100 ms interaction budgets, so those should not be invented as acceptance criteria; Lighthouse/RUM budgets need a separate measurement-based decision. These commitments still make accessibility and browser-performance automation direct requirements support, not optional polish.

## 3. Executive decision summary

### 3.1 Adopt or pilot first

| Priority | Recommendation | Why it fits now | Initial cost | Main risk/control |
|---|---|---|---|---|
| P0 | **axe-core + `@axe-core/playwright`, plus `eslint-plugin-jsx-a11y`** | Existing Playwright suite; direct support for the WCAG AA commitment; no customer data leaves CI. | 1–3 days to baseline and tune | Automated rules do not prove WCAG conformance; keep manual keyboard/screen-reader checks. |
| P0 | **Gitleaks + Trivy filesystem/config scan in CI** | Complements Dependabot and the intended npm-audit gate by covering committed secrets, misconfigurations, licenses, and optionally SBOM generation; implementation should also correct the high-only audit masking noted above. | 0.5–2 days plus tuning | False positives; pin versions, cache vulnerability DBs, document suppressions. |
| P0 | **Scoped OpenAPI contract for public agent/storefront/webhook endpoints, linted with Redocly** | Agent discovery and MCP are already public; a contract reduces drift and enables documentation, client generation, and fuzz tests. | 3–7 days for first scoped surface | Do not expose internal admin schemas or secrets; no live write fuzzing against production. |
| P0 | **MCP Inspector smoke checks** | Official interactive/CLI client for the MCP protocol; the repo already exposes `/api/mcp`. | 0.5–1 day | Use a local/dev server and a token-protected Inspector session; do not point it at production write tools. |
| P0 | **Mailpit for local SMTP and E2E email assertions** | React Email is already chosen; Mailpit fills only the missing mail-capture/testing layer. | <0.5 day | Must remain local/private because a catch-all SMTP inbox can expose reset links. |
| P0/P1 | **Lighthouse CI on critical public flows** | CI already builds the app; k6 measures server behavior but not lab browser rendering quality. | 1–2 days | Lab variance; use repeatable budgets and investigate trends rather than chasing a perfect score. |
| P1 | **Choose one analytics platform—default pilot Umami; choose PostHog only if experimentation/replay/error analytics are immediate requirements** | Neither web/product analytics nor an ecommerce event taxonomy currently exists. Umami v3 covers events, funnels, revenue, attribution, retention, and Web Vitals; PostHog is broader but heavier in privacy and operations. | 2–5 days plus a service/privacy review | Decide before instrumenting so events are not implemented twice. Never trust client-supplied revenue for accounting; confirm purchases server-side. |
| P1 | **promptfoo regression evals for concierge/merchant-agent behavior** | The product has real LLM surfaces and no visible evaluation harness; promptfoo is local-first/CI-oriented. | 2–5 days for a first golden dataset | Test prompts may still go to the LLM provider; use scrubbed fixtures and understand red-team proxy behavior. |
| P1 | **Metabase, only if ad hoc reporting consumes meaningful staff time** | Read-only SQL BI can complement fixed internal reports without rewriting admin. | 1–3 days infrastructure, longer for governance | High data exposure if connected broadly; use least-privilege read-only credentials and curated schemas/views. |

### 3.2 Do not adopt now

| Tool/category | Decision | Reason |
|---|---|---|
| Meilisearch / Typesense | **Defer; trigger-based** | They duplicate existing PostgreSQL semantic/fuzzy search and add a second source-of-truth synchronization path. Reassess only with measured recall, latency, merchandising, or scale problems. |
| Gorse | **Defer** | Personalized collaborative filtering needs a feedback pipeline that does not exist yet. Co-purchase/content recommendations already cover the current baseline. |
| Unleash / Flagsmith / GrowthBook as replacements | **Do not replace existing flags** | Existing org entitlement/kill-switch flags are core domain logic. Consider an external system only for experiment assignment/rollout if experimentation becomes real. |
| MJML | **Reject for this app** | Mature, but redundant with the existing React Email implementation. |
| Refine / react-admin / Appsmith | **Reject for the core admin** | The admin is bespoke and domain-heavy. A generic CRUD/low-code rewrite would increase authorization and workflow risk. |
| Langfuse | **Defer unless LLM traffic/debugging grows** | Strong product, but tracing prompts/order context is sensitive and self-hosting is real infrastructure. Start with promptfoo evals and existing logs/metrics. |
| PostgreSQL/Prisma MCP servers | **Do not expose production** | Useful for controlled local inspection, but direct database MCP access is not appropriate as a production agent capability. |

## 4. Assessment of `fluyeporlaweb/ai-agent-tools`

Repository inspected: <https://github.com/fluyeporlaweb/ai-agent-tools>, commit `281693f` (2026-11-28), cloned read-only during research.

### 4.1 What it actually is

It is **not an executable tool**. It is a curated bilingual English/Spanish awesome-list of agent frameworks, coding agents, MCP SDKs/servers/clients, browser automation, memory/RAG, observability/evals, routers/gateways, orchestration, guardrails, and marketing/SEO tools. Its `AGENTS.md` (<https://github.com/fluyeporlaweb/ai-agent-tools/blob/main/AGENTS.md>) describes the repository as a public bilingual list, with `tools/` reserved for tools the maintainer itself publishes; at the inspected commit the only relevant template is `tools/_template/`, not a mature bookstore-ready product.

Useful structural facts:

- MIT licensed (`LICENSE`).
- The README lists roughly 338 entries and claims links are checked weekly.
- It is actively maintained and recent.
- It mixes open-source, freemium, proprietary, beta, and affiliate-linked entries.
- Some entries are explicitly marked *affiliate* and routed through `fluyeporlaweb.com/go/<slug>/`; treat the list as a discovery directory rather than neutral validation.
- The list does not evaluate fit for ecommerce, PostgreSQL tenant isolation, PCI-adjacent payment flows, Vietnamese language behavior, or this repository's existing architecture.

### 4.2 Bookstore-relevant leads worth evaluating

| Lead from the list | Assessment for this repository |
|---|---|
| **MCP Inspector** | Directly relevant because `/api/mcp` already speaks `initialize`, `tools/list`, `tools/call`, and `ping`. The official docs describe Web, CLI, and TUI clients and remote Streamable HTTP/SSE connection support: <https://modelcontextprotocol.io/docs/2026-07-28/tools/inspector>. Strong low-cost adoption. |
| **promptfoo** | Directly relevant to concierge/merchant-agent regression testing and red teaming. Official repository: <https://github.com/promptfoo/promptfoo>. MIT, created 2023, very active. |
| **Langfuse** | Real but heavier LLM observability platform. MIT outside `ee` folders per <https://github.com/langfuse/langfuse> and the project's open-source handbook. Useful if prompt/tool traces become operationally important; defer until trace volume and privacy controls justify it. |
| **PostgreSQL/Prisma/Sentry MCP servers** | Potentially useful to a developer, but dangerous if treated as production capabilities. Use only local least-privilege/read-only database access. Sentry access would duplicate the existing error-tracking path and could expose customer error data. |
| **n8n / Trigger.dev / workflow tools** | Not a fit for core order/payment automation now. The repository deliberately uses the Postgres `JobRun` ledger as its queue (`docs/CONVENTIONS.md:70-75`); adding a second workflow engine would violate that design. |
| **Marketing/SEO agent tools** | Mostly irrelevant to the requested engineering categories and sometimes proprietary/affiliate-linked. |

**Verdict:** keep the repository as a lead-generation directory. Do not install it or copy its list wholesale. The only near-term recommendations derived from it are MCP Inspector and promptfoo; Langfuse is a conditional later decision.

## 5. Semantic search and recommendations

### 5.1 Evaluation table

| Tool | Maturity/license | Integration cost | Security/privacy risk | Fit for this bookstore |
|---|---|---|---|---|
| **pgvector** | PostgreSQL-licensed open source; active and widely adopted. Official repository: <https://github.com/pgvector/pgvector>. | Already integrated. Incremental cost is index/embedding lifecycle tuning, not a new platform. | Embedding requests currently send catalog text and possibly user search text to Gemini. Product text is low sensitivity; arbitrary query text may contain personal data. | **Continue. Preferred default.** |
| **Meilisearch** | Created 2018; active. Community Edition is MIT with an additional OpenLDAP license for the LMDB connector, while enterprise features are BUSL/commercial—official comparison: <https://www.meilisearch.com/docs/resources/self_hosting/enterprise_edition> and repository license: <https://github.com/meilisearch/meilisearch/blob/main/LICENSE>. Hybrid keyword/semantic search and auto-embedders are documented at <https://www.meilisearch.com/docs/learn/ai_powered_search/getting_started_with_ai_search>. | Medium-high: run a second stateful service, synchronize products/stock/visibility, manage API keys, backups, upgrades, tenant/store filters, and drift. | Catalog data leaves PostgreSQL; customer query text enters another system. Cloud use adds third-party processing. | **Conditional.** Attractive if measured zero-result/typo/recall problems persist or merchandising/search management becomes a business requirement. Not justified merely because it is popular. |
| **Typesense** | GPL-3.0 server; mature active search server created in 2017, with vector/semantic/hybrid search. Official repository/license discussion: <https://github.com/typesense/typesense>; product overview: <https://typesense.org/docs/overview/what-is-typesense.html>. | Same medium-high synchronization/operations class as Meilisearch. | Same data-duplication concerns. GPL is generally manageable for unmodified self-hosted use but should be reviewed before modifying or distributing the server. | **Conditional, not preferred over Meilisearch** for this app unless its operational model proves materially better. |
| **Gorse** | Apache-2.0, active since 2018. Official repository/docs: <https://github.com/gorse-io/gorse>, <https://gorse.io/docs/api/restful-api>. Uses users/items/feedback and data pipelines. | High: another Go service plus backing stores, feedback import/streaming, model training/tuning, and product ID synchronization. | Behavioral user feedback becomes another personal-data dataset. Anonymous/pseudonymous design required. | **Defer.** Current co-purchase and content-similar recommendations are simpler and already embedded in transactions. Reassess after analytics provide measurable feedback volume and conversion baselines. |

### 5.2 Recommendation

Stay on PostgreSQL/pgvector until there is evidence, not merely a desire for a “search platform.” Before adding infrastructure, measure:

- zero-result rate and abandonment after search;
- semantic fallback rate and click-through/conversion by tier;
- exact/fuzzy/semantic latency and timeout rates;
- embedding staleness after product updates;
- catalog size and index memory;
- Vietnamese diacritic/query failure examples.

If those measurements justify a dedicated engine, run a time-boxed Meilisearch or Typesense proof of concept against the same frozen query set. Do not synchronize production writes until correctness, stock filtering, org isolation, deletion behavior, backup/restore, and rollback are demonstrated.

The embedding provider decision is separate. Because search queries may contain personal or sensitive text, document whether raw queries are sent to Gemini, minimize what is sent, and consider a local/open embedding model only if quality testing shows parity. Do not assume a cloud embedding API is privacy-free.

## 6. Ecommerce analytics and product analytics

These categories overlap. The bookstore should select **one primary behavioral analytics platform** and define one event taxonomy.

### 6.1 Evaluation table

| Tool | Maturity/license/cost | Integration cost | Privacy/security risk | Fit |
|---|---|---|---|---|
| **Umami** | MIT, created 2020, active, ~40k stars. Official repository: <https://github.com/umami-software/umami>. Current self-host requirements are Node.js plus PostgreSQL (minimum v12.14): <https://umami.is/docs/install>. Cloud Hobby includes 100k events/month and six-month retention; current pricing: <https://umami.is/pricing>. | Low-medium. Client script plus custom events; server-side API available. Self-host is operationally light but still requires backup/updates. Separate database recommended. | Lower than replay-heavy tools when PII is kept out of event properties. Official metric documentation (<https://docs.umami.is/docs/metric-definitions>) says visitor IPs are processed for anonymous session hashing/geolocation but not stored as standard analytics fields; they can still appear in operational logs, and Distinct IDs deliberately link behavior. Client-submitted purchase values can be forged, so authoritative purchase events should be server-side. | **Best default fit** for privacy-conscious storefront traffic, funnel, attribution, revenue, and Web Vitals. |
| **PostHog** | MIT except enterprise directories; official license explanation: <https://github.com/PostHog/posthog/blob/master/LICENSE>. Cloud free tier currently includes 1M analytics events, 5k session replays, and 1M feature-flag requests/month: <https://posthog.com/pricing>. Self-hosting hobby is Docker-based but carries resource/support caveats: <https://posthog.com/docs/self-host>. | Low for cloud; high for self-host. Rich SDKs, event capture, feature flags, experimentation, replay, error tracking, warehouse. | Higher: autocapture/session replay can collect form content or sensitive UI state unless carefully masked. More sub-processors/data types. EU cloud helps but does not remove governance duties. | **Strong conditional fit** only if experimentation, replay, and richer product analytics are immediate requirements. Otherwise overkill. |
| **Matomo** | Very mature, GPL-3.0-or-later core, self-hostable. Official license/repo evidence: <https://github.com/matomo-org/matomo>, <https://matomo.org/licences/>. | Medium-high: PHP application, database, archiving/cron, plugin/version management. Some advanced capabilities are premium. | Strong self-host data control, but broad visitor/ecommerce data remains sensitive. | **Viable but not preferred.** Full web analytics/ecommerce breadth comes with more operational weight than Umami for this Next.js/PostgreSQL team. |

### 6.2 Umami-specific capability check

Umami v3 is not merely a pageview counter. Official documentation currently covers:

- custom events and event properties: <https://umami.is/docs/track-events>;
- revenue tracking, including `revenue` and `currency` event properties: <https://umami.is/docs/revenue>;
- funnels, retention, UTM/attribution, segments/cohorts, and journeys: <https://docs.umami.is/docs/cloud>;
- server-side events through `@umami/node` or `POST /api/send`—explicitly including payment-webhook use cases: <https://docs.umami.is/docs/guides/send-server-side-events>;
- Web Vitals performance collection through the tracker: <https://docs.umami.is/docs/performance>.

Because v3 capabilities are comparatively new, verify the exact deployed version before relying on cohorts/session/performance behavior. Self-hosting does not eliminate security duties: isolate its database, back it up, restrict admin access, and do not reuse the application's primary PostgreSQL roles.

### 6.3 Event taxonomy and measurement rules

A minimal first taxonomy should include:

- `view_item` — product/variant ID, category ID, price bucket;
- `search` — normalized query length/category/filter, result count, search tier; avoid raw query text if it may contain personal data;
- `select_item`, `add_to_cart`, `begin_checkout`;
- `quote_created` — quote total bucket/coupon presence;
- `payment_started` — method/provider, not card or account details;
- `purchase_confirmed` — **server-side only**, order ID or pseudonymous transaction ID, revenue, currency, item count, store/fulfillment type;
- `concierge_used` / `concierge_product_clicked` — aggregate LLM usefulness, never prompt text by default;
- optionally `pickup_reservation` / `delivery_selected`.

Rules:

1. Do not send names, phones, addresses, email addresses, payment details, raw AI prompts, or full cart contents by default.
2. Use product IDs rather than customer identifiers wherever possible.
3. Treat client-side `purchase` events as analytical hints only; server confirmation is authoritative.
4. Respect consent requirements for the target market and document data retention/sub-processors.
5. Decide Umami versus PostHog **before** implementation. Running both permanently duplicates page weight, privacy surface, and maintenance.
6. Keep operational reporting in the existing admin/BI path. Behavioral analytics is not the financial source of truth.

**Recommendation:** default to a small Umami pilot. Choose PostHog instead only when the team can name concrete experiments/replay questions it will answer in the next quarter. Matomo is credible but operationally less aligned.

## 7. Accessibility auditing

| Tool | Maturity/license | Integration cost | Risk/limitation | Fit |
|---|---|---|---|---|
| **axe-core** | MPL-2.0, very mature, widely used; repository created 2015 and active. Official repository/license: <https://github.com/dequelabs/axe-core>. Its license includes an “Incompatible With Secondary Licenses” notice, so license obligations should be reviewed if modified/copylefted code is distributed. As a normal dev/test dependency, risk is low. | Low. Use `@axe-core/playwright` against existing Playwright journeys. Official Playwright accessibility docs recommend exactly this pattern: <https://playwright.dev/docs/accessibility-testing>. | Automation cannot prove WCAG conformance. axe's own README notes automated rules commonly catch only about half of issues and that many issues need manual review. | **Adopt P0.** Highest-confidence, lowest-risk addition in this research. |
| **eslint-plugin-jsx-a11y** | MIT, mature static-analysis plugin. Official repository: <https://github.com/jsx-eslint/eslint-plugin-jsx-a11y>. | Low. Add selected rules, baseline existing violations, tighten as a ratchet. | Produces false positives/negatives and cannot understand runtime state. | **Adopt P0** alongside runtime axe scans. |
| **Accessibility Insights** | Free/open-source manual assessment tooling referenced by Playwright's accessibility guide. | Low-medium because manual audits take time. | Human process, not CI automation. | **Use for periodic manual audits**, especially POS keyboard operation, focus management, Vietnamese text, zoom/reflow, and screen-reader order. |

Recommended rollout:

1. Add scans for homepage/catalog, product modal/page, cart, checkout, customer auth, POS sale flow, and representative admin screens.
2. Build a baseline suppression list only after triage; do not permanently ignore broad rules.
3. Add a CI ratchet: no new critical/serious violations.
4. Keep manual checks for keyboard traps, focus order, meaningful Vietnamese labels, touch-target behavior, zoom/reflow, dynamic live regions, and screen-reader output.
5. Treat POS accessibility as operationally critical: staff may use keyboards/touchscreens all day, and automated scans miss workflow-level barriers.

## 8. Performance monitoring and testing

### 8.1 Evaluation table

| Tool | Maturity/license | Integration cost | Risk/limitation | Fit |
|---|---|---|---|---|
| **Lighthouse CI** | Apache-2.0. Lighthouse itself is mature and maintained by Google Chrome teams: <https://github.com/GoogleChrome/lighthouse>. The official CI wrapper is <https://github.com/GoogleChrome/lighthouse-ci>. | Low-medium. Existing CI already builds/starts Next; add budgets for public critical pages and repeatable user flows. | Lab measurements vary and can become score-chasing. Authenticated POS flows are harder to script. Does not replace field data. | **Adopt P0/P1.** Best low-cost regression guard for rendering performance, accessibility best practices, SEO, and bundle regressions. |
| **`web-vitals`** | Apache-2.0, official GoogleChrome library: <https://github.com/GoogleChrome/web-vitals>. | Low if a small beacon endpoint exists or if using an analytics provider; medium if building custom aggregation. | RUM data can become fingerprinting/behavioral data. Sample and aggregate; avoid URL query strings containing personal data. | **Adopt P1** if Umami performance tracking is not sufficient or if custom endpoint analytics are preferred. |
| **Umami performance tracking** | Same MIT project as above; official docs describe Core Web Vitals collection. | Very low when already using Umami tracker. | Same analytics privacy considerations; high-cardinality URLs can reduce usefulness and privacy. | **Prefer this first** if Umami is adopted, avoiding duplicate RUM beacons. |
| **k6** | AGPL-3.0-or-later, mature and already used. Official docs: <https://grafana.com/docs/k6/latest/>. | Already integrated. Incremental cost is scenario maintenance. | Load tests can create data/locks; run in staging/test environments with controlled data. Using unmodified k6 as a separate test tool ordinarily does not make the bookstore AGPL; review if embedding or modifying k6 itself. | **Continue; no replacement needed.** |
| **Next.js bundle analysis** | Built-in/official `next build --analyze`; no new platform. | Low. | Not continuous unless captured in CI artifacts. | **Use as a low-cost complement.** Official docs: <https://nextjs.org/docs/app/guides/package-bundling>. |

### 8.2 Recommendation

Implement lab CI first, then field data:

1. Lighthouse CI on `/`, category/catalog, product detail, cart/checkout entry, and agent/storefront discovery pages.
2. Budgets for performance-relevant metrics and total JavaScript/image weight; keep accessibility assertions secondary to dedicated axe scans.
3. Preserve JSON/HTML reports as CI artifacts.
4. Use existing k6 for server/API behavior; do not treat it as a browser-rendering tool.
5. If Umami is deployed, evaluate its Web Vitals data before adding a separate `web-vitals` beacon. If custom control is required, send only coarse pathname/templates and sampled metrics.

Do not equate Lighthouse scores with business-level performance. A perfect lab score does not prove the broad POS “under three seconds per transaction” goal on real hardware; conversely, a single noisy CI run should not trigger endless optimization. Define explicit metric budgets before making CI blocking strict.

## 9. API documentation, OpenAPI, and contract testing

### 9.1 Why this is high leverage here

This app has an unusually large API surface and already exposes machine-facing discovery:

- `/.well-known/agent`, `/.well-known/mcp-server`, `/.well-known/ai-catalog.json`, `llms.txt`, and the manifest's public tool endpoints (`src/lib/agent.ts:18-86`);
- public catalog/search, cart/quote/checkout/order endpoints;
- `/api/concierge` streaming LLM behavior;
- payment/webhook callbacks;
- `/api/mcp` JSON-RPC tools (`src/app/api/mcp/route.ts:7-18`).

The MCP tool schemas are machine-readable, but they are not a complete OpenAPI contract for HTTP endpoints, authentication, errors, rate limits, idempotency, callback signatures, or examples. Hand validation is common in this repository and there is no direct/app-level Zod or equivalent schema-first usage (zod appears only transitively in the lockfile), so automatic generation is not free. Honest cost: **medium for a scoped spec, high for the entire API**.

### 9.2 Evaluation table

| Tool | Maturity/license | Integration cost | Security/privacy risk | Fit |
|---|---|---|---|---|
| **Redocly CLI** | MIT; official repository <https://github.com/Redocly/redocly-cli>. Lint and docs commands are documented at <https://redocly.com/docs/cli/commands/lint> and <https://redocly.com/docs/cli/commands/build-docs>. | Low after a spec exists: lint, bundle, build HTML. | CLI has telemetry controls documented at <https://redocly.com/docs/cli/usage-data>; disable or consciously configure telemetry in CI. | **Adopt P0** as lint/render tooling. |
| **Scalar** | MIT, modern OpenAPI renderer with a Next.js integration. Official repository: <https://github.com/scalar/scalar>; docs: <https://guides.scalar.com/scalar/scalar-api-references/integrations/nextjs>. | Low after a spec exists. | A public interactive docs route can reveal endpoint details and enable probing. Expose only intended public contract; keep internal endpoints in a private build. | **Preferred renderer candidate** if public API docs become a feature. |
| **Swagger UI** | Apache-2.0, extremely mature. Repository: <https://github.com/swagger-api/swagger-ui>. | Low. | Same exposure concern; older UI/UX and dependency footprint. | Viable fallback, but Scalar is more aligned with modern docs UX. |
| **Schemathesis** | MIT; production/stable Python CLI. Official repository: <https://github.com/schemathesis/schemathesis>. Generates positive/negative and stateful API tests from OpenAPI. | Medium: needs staging data, auth fixtures, operation filtering, and careful non-production execution. | It intentionally creates/changes/deletes data and probes validation/auth. Never run write fuzzing against production. | **Adopt after the first contract stabilizes** for staging contract/fuzz testing. |
| **`@asteasolutions/zod-to-openapi`** | MIT, active since 2022; generates OpenAPI from Zod schemas: <https://github.com/asteasolutions/zod-to-openapi>. | Low only when runtime validation is already schema-first. In this repository it implies adopting/refactoring validation first, so real cost is medium-high. | Generated documentation can drift just as badly if schemas are incomplete or overly permissive. | **Do not adopt solely for docs.** Reconsider only if the team independently chooses schema-first validation. |
| **`next-swagger-doc`** | MIT, smaller but active; v0.5.x documents App Router/Next.js 16 support: <https://github.com/jellydn/next-swagger-doc>. | Medium-high across 113 routes because it depends on route annotations/JSDoc rather than existing runtime schemas. | Encourages large JSDoc blocks, conflicting with this repository's short-comment convention (`docs/CONVENTIONS.md:33-42`); annotations can become stale comments rather than executable truth. | **Not preferred** for the first contract. A small hand-maintained external spec plus contract tests is more honest. |
| **MCP Inspector** | Official MCP reference client. License is in transition MIT → Apache-2.0 in the upstream repository (<https://github.com/modelcontextprotocol/inspector/blob/main/LICENSE>); verify at adoption. Web/CLI/TUI usage documented at <https://modelcontextprotocol.io/docs/2026-07-28/tools/inspector>. | Very low against local `/api/mcp`. | The web backend can spawn processes and uses a per-launch token; do not disable auth or expose the port. Do not use production checkout tools carelessly. | **Adopt P0** for protocol debugging and CLI smoke tests. |

### 9.3 Practical rollout

Scope the first spec, rather than attempting all 100+ endpoints:

1. `/.well-known/agent`, `/.well-known/mcp-server`, `/.well-known/ai-catalog.json` where expressible, plus public storefront search/catalog/quote/checkout/order tracking;
2. `/api/concierge` request/streaming shape at a contract level;
3. payment/webhook callback contracts;
4. error envelope, authentication, rate limits, idempotency expectations, and representative examples;
5. keep internal admin/POS endpoints in a separate private spec or explicitly out of scope.

Then:

- lint with Redocly in CI;
- render a public docs artifact with Scalar or static Redocly output;
- validate examples and breaking changes in CI;
- run Schemathesis only against ephemeral/staging environments with seeded data;
- use MCP Inspector CLI as a smoke test for `initialize`, `tools/list`, and read-only `tools/call` cases.

Do not hand-write the spec once and let it rot. Either contract-test it against real responses or accept that it is documentation-only and label it accordingly.

## 10. Security scanning

Existing controls already include Dependabot and an intended npm-audit gate, but the audit shell-chain caveat above should be corrected before treating that gate as reliable. The remaining gap is broader supply-chain/secret/DAST coverage.

| Tool | Maturity/license | Integration cost | Risk/limitation | Fit |
|---|---|---|---|---|
| **Trivy** | Apache-2.0, very active, ~40k stars. Official repository: <https://github.com/aquasecurity/trivy>. Documentation: <https://trivy.dev/latest/docs/>. Covers vulnerabilities, secrets, IaC misconfiguration, licenses, and SBOM generation. | Low for `trivy fs`; medium if adding container scans/SBOM policy. | Needs vulnerability DB downloads and tuning; scan output can reveal vulnerable internals and should not be public. False positives/backport noise expected. | **Adopt P0** for filesystem/config/secrets; add image scanning when deployment images exist. |
| **Gitleaks** | MIT, active since 2018, ~31k stars. Official repository/license: <https://github.com/gitleaks/gitleaks>. README describes it as feature-complete except security patches. | Low. Scan staged diffs and full history once; maintain allowlist for false positives. | Full-history scans may find old real secrets; treat findings as incidents and rotate rather than merely suppress. GitHub Action organizational use has a license-key nuance; CLI use avoids that ambiguity. | **Adopt P0.** |
| **OWASP ZAP** | Apache-2.0, very mature. Official docs: <https://www.zaproxy.org/docs/>. Baseline/passive scan documented at <https://www.zaproxy.org/docs/docker/baseline-scan/>. | Medium: needs a running staging environment, auth exclusions, time budget, and triage. | Active scans can create/modify data or trigger payment/email side effects. Protect proxy/API ports: the Docker guide warns that packaged scans expose an unauthenticated API to the host and that the port must not be reachable by untrusted systems; API keys/address restrictions help but do not replace isolation. | **Pilot on staging** after basic CI scans. Do not active-scan production. |
| **Semgrep CE** | LGPL-2.1 for the OSS engine; official licensing docs distinguish the engine, proprietary platform, and separately licensed rules: <https://docs.semgrep.dev/licensing>. | Medium because generic rules can be noisy; custom Next.js/Prisma rules need ownership. | CLI registry interactions may send metrics/rule metadata depending on configuration; review data collection. CE lacks some cross-file/dataflow capabilities, and Semgrep-maintained registry rules are not simply LGPL—they have an internal-business-use rules license, so prefer custom or clearly open-licensed rules. | **Conditional P2.** Useful for targeted org-isolation/SSRF/secret rules, not as a first noisy gate. |

Recommended rollout:

1. Add pinned `gitleaks` and `trivy fs` jobs. Upload reports as private artifacts and fail only on agreed severities. Treat Gitleaks as the primary secret scanner and Trivy primarily as vulnerability/misconfiguration/license/SBOM coverage; if Trivy secret detection duplicates noise, disable or carefully scope that overlap rather than maintaining two diverging allowlists.
2. Run one full-history secret scan offline; rotate any exposed credential.
3. Generate an SBOM in CI and store it as a private release artifact.
4. Add ZAP baseline/passive scans against ephemeral staging. Exclude payment fulfillment, destructive admin operations, and third-party callbacks unless mocked.
5. Add Semgrep only for high-value custom rules after noise ownership is clear.

Security scanning does not replace the repository's dependency audit. Correct the existing audit shell-chain first so the intended high-severity gate actually fails reliably, then use Trivy as a complementary independent scanner rather than a blind substitute.

## 11. Email templating and testing

| Tool | Maturity/license | Integration cost | Risk/limitation | Fit |
|---|---|---|---|---|
| **React Email** | MIT, active since 2022, ~20k stars. Official repository/license: <https://github.com/resend/react-email>. | Already integrated; incremental cost zero. | Templates must still be tested in real clients; React Email does not guarantee deliverability. | **Continue. Do not migrate.** |
| **Mailpit** | MIT, active, lightweight SMTP catcher/web UI/API. Official repository: <https://github.com/axllent/mailpit>. Docs describe HTML/link/spam-style checks and API access. | Very low via Docker/dev services. | Catch-all inboxes expose password reset/order links; bind locally/private networks only. | **Adopt P0** for local development and E2E assertions. |
| **MJML** | MIT, mature since 2016, ~18k stars. Official repository/license: <https://github.com/mjmlio/mjml>. | Medium-high because it replaces template authoring/rendering conventions. | Adds a second email toolchain without solving SMTP/testing. | **Reject for this repository**—not because MJML is weak, but because React Email is already adopted. |

Recommended rollout:

- keep React Email templates;
- run Mailpit in local development and Playwright/E2E services;
- assert receipt of order confirmation, password reset, staff invitation, payment failure/success, and refund emails through Mailpit's API;
- maintain a small manual rendering checklist for Gmail/Apple Mail/Outlook/mobile because no local tool fully proves client compatibility.

## 12. Feature flags and experimentation

### 12.1 Existing boundary

The existing feature-flag module is not merely a boolean UI toggle system. It is part of plan/organization entitlements and operational safety. That domain coupling is a reason **not** to casually replace it.

### 12.2 Evaluation table

| Tool | Maturity/license | Integration cost | Privacy/security risk | Fit |
|---|---|---|---|---|
| **Unleash** | Very mature since 2014, active. Current upstream metadata shows AGPL-3.0, but the v8 release notes state Docker images are Apache-2.0 while source code moved to AGPL with v8: <https://github.com/Unleash/unleash/releases/tag/v8.0.0>. | Medium: server, database, SDK, migration/edge topology, backup/upgrade. | Flag evaluation can reveal user/org identifiers and rollout behavior. License/deployment wording should be reviewed carefully because source/Docker license differs. | **Conditional experimentation tool only; not a replacement.** |
| **Flagsmith** | BSD-3-Clause core, active since 2018. Official repository/license explanation: <https://github.com/Flagsmith/flagsmith>. Enterprise governance features are commercial. | Medium: server/database/SDK. OpenFeature partnership reduces SDK lock-in. | Identity/segment data may include org/user attributes. | **Best external candidate** if a general-purpose externally managed flag service is truly needed. |
| **GrowthBook** | MIT outside enterprise directories; open-core license file: <https://github.com/growthbook/growthbook/blob/main/LICENSE>. Local evaluation is documented as privacy-friendly because assignments happen in the SDK: <https://docs.growthbook.io/lib/js>. | Medium-high: self-host uses MongoDB plus application services; experimentation analysis wants clean metrics/warehouse data. | Cloud or self-host data model may receive user attributes; experiment analysis can touch revenue/order data. | **Conditional** if A/B experimentation becomes a real program. More analysis-oriented than a simple flag service. |
| **PostHog feature flags** | MIT outside enterprise folders; cloud free tier includes 1M flag requests/month. Node SDK supports local evaluation/personal data controls: <https://posthog.com/docs/feature-flags/local-evaluation>. | Low only if PostHog analytics is already chosen; otherwise another platform just for flags. | Same PostHog privacy surface. Bootstrapping/local evaluation decisions affect what leaves the server. | **Use only when already committed to PostHog.** |

### 12.3 Decision

Do not migrate existing org entitlement flags. If experimentation emerges, define the boundary:

- internal `OrgFeatureFlag`: billing plan, entitlement, operational kill switch, domain behavior;
- external flag platform: temporary rollout percentage, experiment assignment, UI copy/layout variant.

Before adopting any external system, require:

1. a concrete experiment backlog;
2. an analytics source capable of measuring outcomes;
3. deterministic anonymous bucketing without leaking phone/email;
4. a documented failure mode when the flag service is unavailable;
5. exit/migration cost analysis.

## 13. Admin dashboards and business intelligence

| Tool | Maturity/license | Integration cost | Privacy/security risk | Fit |
|---|---|---|---|---|
| **Metabase** | AGPL-3.0 outside enterprise directories per <https://github.com/metabase/metabase/blob/master/LICENSE.txt>; mature since 2015, ~50k stars. Officially supports PostgreSQL and recommends dedicated read-only credentials: <https://www.metabase.com/docs/latest/databases/connections/postgresql>. | Medium: service, metadata DB, upgrades, permissions, question/dashboard governance. | High if connected broadly: it can expose customer, revenue, inventory, staff, and query data. AGPL is manageable for ordinary internal use, but embedding/derivative distribution needs review. | **Conditional P1.** Useful for ad hoc BI and cross-role reporting; not a replacement for transactional admin screens. |
| **Refine** | MIT-licensed core with optional private Enterprise Edition packages; active React framework with Next.js support. Official repository: <https://github.com/refinedev/refine>. | High for core admin because auth, org scoping, POS workflow, inventory transactions, and reports already exist and would need migration/duplication. | Incorrect data-provider/auth mapping could create tenant-isolation flaws. | **Reject for existing core admin.** Consider only for a genuinely new, low-risk CRUD surface. |
| **react-admin** | MIT-licensed core with optional private enterprise modules; mature since 2016. Official repository: <https://github.com/marmelab/react-admin>. | Same high migration/duplication cost. | Same tenant-isolation risk. | **Reject for existing core admin.** |
| **Appsmith** | Apache-2.0 Community Edition with commercial enterprise features; mature low-code internal-tool builder. Docker self-host baseline is substantial—the official all-in-one Compose guide says to plan for at least 8 GB RAM: <https://docs.appsmith.com/getting-started/setup/installation-guides/docker>. | Medium-low for simple CRUD, high for governed domain workflows. | Direct database writes can bypass domain invariants/audit events; broad query permissions are dangerous. | **Reject for core.** At most, consider for noncritical internal utilities with read-only or carefully scoped service APIs. |
| **Directus** | Very mature since 2012, but no longer simply open source at current versions: Directus v12 moved to the source-available MSCL-1.0 with delayed GPLv3 conversion and revenue/user thresholds (<https://github.com/directus/directus>, <https://directus.com/docs/licensing/overview>). | High for core admin because it is a database-first backend/admin platform parallel to the application rather than a small embedded UI. | Direct database exposure and license-key/threshold review; broad business data access. | **Reject.** Even if the bookstore qualifies for a free grant today, it duplicates the bespoke domain admin and adds avoidable license complexity. |

Metabase deployment controls if adopted:

- separate container/service and metadata database;
- dedicated PostgreSQL role with `SELECT` only on curated schemas/views;
- preferably a read replica;
- no write actions, no broad `*` access, no direct POS/payment mutation;
- row-level tenant questions designed deliberately because Metabase is not automatically aware of this app's org model;
- SSO/strong passwords, backup, upgrade, audit, and retention process.

## 14. AI-agent evaluation, observability, and MCP development workflow

### 14.1 MCP Inspector

The MCP server implements protocol version `2025-06-18` and exposes four commerce tools, but it is deliberately a minimal stateless JSON-RPC implementation without the SSE handshake. The official Inspector supports remote Streamable HTTP targets and CLI usage, for example `--server-url ... --transport http --method tools/list` in the official docs. That makes Inspector a natural fit **as an interoperability test**: the first goal should be to prove which official-client operations work, not to assume full MCP transport conformance from the route comment alone.

Adopt for:

- local manual inspection of tool schemas and JSON-RPC errors;
- CLI smoke tests after auth/rate-limit or schema changes;
- debugging interoperability with external MCP clients.

Controls:

- run the Inspector locally with its default token protection;
- never set dangerous no-auth options on an exposed interface;
- use dev/staging data;
- test `search_products` and malformed calls before checkout-card flows;
- check the runtime before scripting it: the current Inspector documentation requires Node 22.23.4+, 24.22.1+, or 26.12.1+, while this repo's `.nvmrc` says `26.10.0` (the application engine range permits newer 26.x). Use a compatible newer 26.x runtime for the tool rather than downgrading the app.

### 14.2 promptfoo

promptfoo is MIT, active, and specifically designed for prompt/agent/RAG evals and red teaming (<https://github.com/promptfoo/promptfoo>). Its documentation describes local execution with direct calls to configured providers, while hosted generation/grading, sharing, cloud sync, some red-team helpers, telemetry, and account checks may send data to Promptfoo-operated services (<https://www.promptfoo.dev/docs/intro/>, <https://www.promptfoo.dev/docs/faq/>). Configure those behaviors consciously rather than assuming every red-team path is offline.

High-value first evals for this repository:

- concierge must not invent stock/price when catalog lookup fails;
- quote-before-price behavior for checkout-like questions;
- no raw customer PII echoed back unnecessarily;
- Vietnamese answer quality and tone;
- coupon/discount arithmetic consistency;
- refusal/degradation when checkout is disabled;
- merchant agent authorization boundaries;
- prompt-injection attempts embedded in product descriptions or user messages;
- tool arguments remain within schema constraints.

Cost is not the CLI—it is building a golden dataset and deciding pass/fail criteria. Start with regression cases from real incidents, then add adversarial cases. Scrub prompts and use synthetic orders/products.

### 14.3 Langfuse

Langfuse is a serious open-source AI observability/evaluation platform. The repository states MIT licensing outside `ee` folders and the project documents that OSS includes core product features without usage limits: <https://github.com/langfuse/langfuse>, <https://langfuse.com/handbook/chapters/open-source>. It uses OpenTelemetry-style tracing and supports self-hosting.

However:

- traces may include prompts, completions, product context, customer/org identifiers, tool arguments, and prices;
- self-hosting adds application/database/cache/object-storage or equivalent operational dependencies;
- cloud traces leave the infrastructure and require a processor/privacy review;
- existing `llm.ts` gateway and custom metrics already provide an integration point, so incremental instrumentation is feasible later.

**Decision:** defer until promptfoo evals and current logs/metrics fail to answer operational questions, or until concierge/merchant-agent usage makes trace-level debugging necessary. If adopted, prefer trace metadata and redacted prompt content by default; do not capture full prompts/completions indiscriminately.

## 15. Suggested adoption sequence

### First 1–2 weeks: low-risk guardrails

1. Gitleaks full-history scan + CI diff scan.
2. Trivy filesystem/config scan + private report artifacts.
3. Mailpit in local/E2E environments.
4. MCP Inspector local/CLI smoke workflow.
5. eslint-plugin-jsx-a11y baseline and initial critical fixes.

### Weeks 2–4: requirements-backed quality automation

1. axe-core Playwright scans for storefront/checkout/POS/admin critical flows.
2. Lighthouse CI budgets for public revenue flows.
3. First scoped OpenAPI document for public agent/storefront/webhook endpoints, linted in CI.
4. Analytics decision workshop: Umami versus PostHog based on concrete questions; draft event taxonomy and privacy rules before implementation.

### 30–90 days: measured pilots

1. Umami or PostHog pilot on production-like traffic with a documented retention/consent posture.
2. promptfoo golden dataset for concierge/merchant-agent regressions.
3. Schemathesis against ephemeral staging once OpenAPI examples stabilize.
4. ZAP baseline/passive scan against staging.
5. Metabase proof of concept only if reporting pain is quantified; otherwise improve existing reports.

### Trigger-based reconsideration

| Trigger | Re-evaluate |
|---|---|
| Zero-result/search abandonment remains high after PostgreSQL tuning | Meilisearch or Typesense proof of concept |
| Search p95/HNSW memory or catalog growth exceeds PostgreSQL operational envelope | Dedicated search engine |
| Recommendation click/conversion is measured and co-purchase quality plateaus despite sufficient feedback volume | Gorse |
| Real experiment backlog exists and analytics can measure outcomes | GrowthBook/Flagsmith/Unleash/PostHog flags |
| LLM incident debugging requires traces across prompt/tool/model calls | Langfuse |
| Staff regularly request ad hoc SQL/reporting beyond fixed reports | Metabase |
| Emails fail client rendering despite React Email iterations | Alternative rendering strategy; still not automatically MJML |

## 16. Privacy and security rules for any adopted external tool

1. **No payment card or bank details** ever enter analytics, LLM traces, scanners, or issue reports.
2. **No customer phone/email/address** in analytics events, prompts, MCP test fixtures, scan suppressions, or documentation examples.
3. Prefer server-side events for purchase/revenue truth. Client events are hints and can be forged.
4. Use synthetic data for evals, screenshots, API examples, and staging scans.
5. Treat self-hosted as a security responsibility, not automatic safety: backups, updates, authentication, network isolation, and retention still matter.
6. Treat open-source licenses accurately. MIT/BSD/Apache are not identical to AGPL/GPL/BUSL/open-core. Recheck license files at the exact version adopted.
7. Pin CI scanner/tool versions and cache external vulnerability databases where possible. Do not curl-and-pipe unpinned installers into CI.
8. Do not run active vulnerability scans, fuzzers, or mutation-capable agent tools against production.
9. Any database-connected tool gets least-privilege credentials; production write access requires a separate explicit design review.
10. Document data processors and retention before cloud analytics/LLM observability is enabled.

## 17. Final recommendation

The highest-return path is not a large platform migration. It is a sequence of narrowly scoped controls around what already exists:

1. **Prove accessibility regressions in CI** with axe and jsx-a11y.
2. **Close supply-chain gaps** with Gitleaks/Trivy, then carefully pilot ZAP on staging.
3. **Make the public agent API contractual** with a scoped OpenAPI spec, Redocly linting, Scalar/Redocly documentation, and MCP Inspector smoke tests.
4. **Measure user behavior deliberately** with one analytics platform—Umami by default, PostHog only when its extra capabilities are actually needed.
5. **Evaluate LLM behavior deliberately** with promptfoo before adopting heavier tracing infrastructure.
6. **Keep the existing pgvector search, React Email system, in-house entitlement flags, bespoke admin, and k6 suite** until measurements show a tool-specific deficiency.

That sequence respects the current architecture, avoids rewriting working domain systems, and targets the real gaps: browser accessibility, browser performance, API contracts, secret/DAST scanning, behavioral analytics, and AI regression evaluation.

## 18. Key primary sources

- ai-agent-tools: <https://github.com/fluyeporlaweb/ai-agent-tools>
- pgvector: <https://github.com/pgvector/pgvector>
- Meilisearch hybrid/enterprise docs: <https://www.meilisearch.com/docs/learn/ai_powered_search/getting_started_with_ai_search>, <https://www.meilisearch.com/docs/resources/self_hosting/enterprise_edition>
- Typesense: <https://github.com/typesense/typesense>, <https://typesense.org/docs/overview/what-is-typesense.html>
- Gorse: <https://github.com/gorse-io/gorse>, <https://gorse.io/docs/api/restful-api>
- Umami: <https://github.com/umami-software/umami>, <https://umami.is/docs/install>, <https://umami.is/docs/track-events>, <https://umami.is/docs/revenue>, <https://docs.umami.is/docs/guides/send-server-side-events>, <https://docs.umami.is/docs/performance>, <https://umami.is/pricing>
- PostHog: <https://github.com/PostHog/posthog/blob/master/LICENSE>, <https://posthog.com/pricing>, <https://posthog.com/docs/self-host>
- axe-core / Playwright accessibility: <https://github.com/dequelabs/axe-core>, <https://playwright.dev/docs/accessibility-testing>
- Lighthouse/Lighthouse CI/web-vitals: <https://github.com/GoogleChrome/lighthouse>, <https://github.com/GoogleChrome/lighthouse-ci>, <https://github.com/GoogleChrome/web-vitals>
- Redocly/Scalar/Schemathesis/generation alternatives/MCP Inspector: <https://github.com/Redocly/redocly-cli>, <https://github.com/scalar/scalar>, <https://github.com/schemathesis/schemathesis>, <https://github.com/asteasolutions/zod-to-openapi>, <https://github.com/jellydn/next-swagger-doc>, <https://modelcontextprotocol.io/docs/2026-07-28/tools/inspector>
- Trivy/Gitleaks/ZAP/Semgrep: <https://github.com/aquasecurity/trivy>, <https://github.com/gitleaks/gitleaks>, <https://www.zaproxy.org/docs/>, <https://semgrep.dev/docs/>
- React Email/Mailpit/MJML: <https://github.com/resend/react-email>, <https://github.com/axllent/mailpit>, <https://github.com/mjmlio/mjml>
- Unleash/Flagsmith/GrowthBook/PostHog flags: <https://github.com/Unleash/unleash/releases/tag/v8.0.0>, <https://github.com/Flagsmith/flagsmith>, <https://github.com/growthbook/growthbook/blob/main/LICENSE>, <https://posthog.com/docs/feature-flags/local-evaluation>
- Metabase/Refine/react-admin/Appsmith/Directus: <https://github.com/metabase/metabase/blob/master/LICENSE.txt>, <https://github.com/refinedev/refine>, <https://github.com/marmelab/react-admin>, <https://docs.appsmith.com/getting-started/setup/installation-guides/docker>, <https://directus.com/docs/licensing/overview>
- promptfoo/Langfuse: <https://github.com/promptfoo/promptfoo>, <https://github.com/langfuse/langfuse>, <https://langfuse.com/handbook/chapters/open-source>
