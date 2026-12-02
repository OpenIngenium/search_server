# Ingenium Search Server — DeepWiki

This is the **technical knowledge base** for the `search_server` repository. It exists alongside the project [`README.md`](../README.md), but serves a different purpose:

| Document | Answers |
| --- | --- |
| [`README.md`](../README.md) | "Should I use this project, and how do I get started?" |
| **DeepWiki (this directory)** | "How does this project actually work, and how do I develop or modify it?" |

DeepWiki is derived entirely from the repository's source code, configuration, tests, and CI definitions as of the current `devel` branch. Where the repository does not document *why* something was built a certain way, that is stated explicitly rather than guessed.

## Contents

1. [Architecture](Architecture.md) — project overview, repository structure, components, and control flow.
2. [Core Components](Core-Components.md) — a module-by-module tour of `src/`.
3. [API Reference](Api-Reference.md) — every HTTP endpoint, request/response shape, and the query-builder rule grammar.
4. [Data Flow](Data-Flow.md) — startup bootstrap, request lifecycle, authentication flow, and the search pipeline end-to-end.
5. [Configuration](Configuration.md) — every environment variable, its default, and where it is consumed.
6. [Development & Testing](Development-And-Testing.md) — local setup, npm scripts, test layout, Jest configuration, and CI/CD (`ci.yml`).
7. [Security & Error Handling](Security-And-Error-Handling.md) — authentication/authorization mechanics, input validation, and how failures propagate.
8. [Contributing & Troubleshooting](Contributing-And-Troubleshooting.md) — how to safely extend the service and diagnose startup/auth failures.

## System at a Glance

```mermaid
flowchart LR
    Client["UI / API Gateway"] -->|"HTTP request + bearer token"| App["Express App (src/app.js)"]
    App --> MW["Middleware Chain"]
    MW --> Routes["Routes (src/routes/*)"]
    Routes --> Controllers["Controllers (src/controllers/*)"]
    Controllers --> ES[(Elasticsearch Cluster)]
    App -.serves.-> Docs["/api-docs (Swagger UI)"]
```

`search_server` is a Node.js/Express microservice that:

- Bootstraps and manages four Elasticsearch indices (`syncdata`, `querybuilder`, `element`, `procedure_element`) on startup — see `initElasticsearch` in [`src/config/elasticsearch-config.js`](../src/config/elasticsearch-config.js).
- Translates a JSON "query builder" rule tree into an Elasticsearch Query DSL and executes it — see `buildElasticsearchQuery` in [`src/controllers/searchController.js`](../src/controllers/searchController.js).
- Lets an authenticated user persist, list, and delete their own saved rule trees in the `querybuilder` index, and open any saved rule tree by id (shared links) — see [`src/controllers/queryBuilderController.js`](../src/controllers/queryBuilderController.js).
- Enforces RS256 JWT bearer authentication and the `basic` scope on every route except `/health` and `/api-docs` — see [`src/middlewares/jwtAuth.js`](../src/middlewares/jwtAuth.js) and [`src/middlewares/requireScope.js`](../src/middlewares/requireScope.js).
- Validates every request/response against an OpenAPI 3.0 contract at runtime — see [`src/api/openapi.yaml`](../src/api/openapi.yaml).

## Terminology

To stay consistent across these pages, the same names used in the codebase are used throughout DeepWiki:

- **Entry point** — [`src/app.js`](../src/app.js), which builds the Express `app`, wires middleware, mounts routes, and exposes `startService()`.
- **`jwtAuth`** — the `express-jwt` middleware in [`src/middlewares/jwtAuth.js`](../src/middlewares/jwtAuth.js) that verifies bearer tokens.
- **`addUsernameToResponse`** — the middleware in [`src/middlewares/addUsernameToResponse.js`](../src/middlewares/addUsernameToResponse.js) that copies the verified `req.auth.username` to `res.locals.username`.
- **`requireScope`** — the middleware in [`src/middlewares/requireScope.js`](../src/middlewares/requireScope.js) that requires a scope (`basic`) on each route.
- **Controllers** — `healthController`, `searchController`, `queryBuilderController` in [`src/controllers/`](../src/controllers/).
- **Managed indices** — the four Elasticsearch indices listed in `config.elastic_search_indices` ([`src/config/app-config.js`](../src/config/app-config.js)): `syncdata`, `querybuilder`, `element`, `procedure_element`.
- **Query builder rule tree** — the nested `{ condition, rules }` object described in [API Reference](Api-Reference.md#query-builder-rule-tree).

## Scope and Limitations

This documentation covers the `search_server` repository only. It does not describe:

- The Ingenium UI/API gateway that is expected to call this service (not part of this repository).
- Whatever issues the JWTs this service verifies (the repository only holds a public key for verification; token issuance is out of scope/unknown — see [Security & Error Handling](Security-And-Error-Handling.md#authentication)).
- Any Elasticsearch cluster operational concerns beyond what `src/config/elasticsearch-config.js` performs at startup.
