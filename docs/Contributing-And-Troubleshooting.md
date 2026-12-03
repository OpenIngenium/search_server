# Contributing & Troubleshooting

[← Back to DeepWiki index](README.md) · See also: [Core Components](Core-Components.md) · [Development & Testing](Development-And-Testing.md)

## Extension Points

The repository exposes a small number of genuine extension points, all discoverable directly from how `app.js` and the controllers are structured.

### Adding a New Route

`loadRoutes(app)` in [`src/app.js`](../src/app.js) auto-discovers every `.js` file in `src/routes/` and mounts it under `/api/${config.API_VERSION}` (`/api/v1`). To add a new route:

1. Create a controller in `src/controllers/` exporting the handler function(s), following the existing try/catch + `logger`/`res.status().json()` pattern used in `searchController.js` and `queryBuilderController.js` (see [Security & Error Handling](Security-And-Error-Handling.md#logging--error-propagation-pattern)).
2. Create a router file in `src/routes/` (e.g. `myFeatureRoutes.js`) that builds an `express.Router()`, wires paths to the controller, and `module.exports`s the router — no edits to `app.js` are needed for it to be picked up.
3. Add the corresponding path/schema to [`src/api/openapi.yaml`](../src/api/openapi.yaml) so `express-openapi-validator` validates it and it appears in Swagger UI (`/api-docs`).
4. If the route needs to be reachable without a JWT, add its path to the `unless({ path: [...] })` list in `src/middlewares/jwtAuth.js` — otherwise it will require `Authorization: Bearer <jwt>` by default.
5. Add a mirrored test file under `tests/unit/` (matching the existing `tests/unit/` layout described in [Development & Testing](Development-And-Testing.md#test-structure)), mocking `../config/elasticsearch-config` and `../utils/logger` as the existing suites do.
6. Run `npm run test:coverage` — `jest.config.js` enforces a **100%** coverage threshold (branches/functions/lines/statements) across `src/**/*.js`, so new code must be fully covered.

### Adding a New Search Operator

`getOperator`/`getComparisonOperator`/`buildElasticsearchQuery` in `src/controllers/searchController.js` are the single place the query-builder operator grammar is defined (see [API Reference → Operator Table](Api-Reference.md#operator-table-getoperator--getcomparisonoperator)). Adding an operator means extending the `switch` in `getOperator` (and `getComparisonOperator` if it is a new comparison operator) and adding a corresponding branch in `buildElasticsearchQuery`, then adding unit tests to `tests/unit/controllers/searchController.test.js` for both the operator-mapping functions and the resulting Query DSL shape.

### Adding a New Managed Index

Add the index name to `config.elastic_search_indices` in `src/config/app-config.js`. `initElasticsearch()` in `elasticsearch-config.js` will then create it (if missing) and apply `mapping-config.js`'s shared mapping automatically on the next startup — no other code changes are required for basic bootstrap. Whether the index also needs field-specific mapping entries added to `mapping-config.js` depends on the data being indexed; see [Core Components → `mapping-config.js`](Core-Components.md).

### Extending the Field Mapping

Add new `properties` entries (or adjust the `dynamic_templates`) in [`src/config/mapping-config.js`](../src/config/mapping-config.js). Remember this mapping is applied identically to **every** managed index, not per-index.

## Contribution Workflow

There is no `CONTRIBUTING.md` in this repository. Per [`README.md`](../README.md), the workflow inferable from the repository's own CI configuration is:

1. Clone the repository and create a branch for your change.
2. `npm install`.
3. Make changes; add/update tests under `tests/unit/` (mirroring `src/`).
4. `npm run test:coverage` and ensure it passes — coverage must remain at 100% (`jest.config.js`).
5. Open a pull request against `devel` or `main` — both trigger `.github/workflows/ci.yml` (`test` then `docker` jobs; see [Development & Testing → CI/CD](Development-And-Testing.md#cicd)).

No lint or format check is run in CI or defined in `package.json`, so there is no repository-enforced style tool to run locally before opening a PR.

## Troubleshooting

The following are grounded directly in the startup/error-handling code paths documented in [Architecture](Architecture.md#startup--bootstrap-sequence) and [Security & Error Handling](Security-And-Error-Handling.md); no issue tracker or FAQ exists in the repository to draw additional scenarios from.

### Service exits immediately after "Trying to connect to Elastic Search. Trial: N"

`initElasticsearch()` retries `client.info()` up to 20 times, 5 seconds apart. If it still fails on the 20th attempt, the console logs `Elastic Search is not available. Exit Ingenium Search Service` and the process exits (`process.exit(1)`).

- **Check:** `ELASTIC_SEARCH_HOST` points to a reachable Elasticsearch 8.x endpoint (default `http://127.0.0.1:19200` if unset — see [Configuration](Configuration.md)).
- **Check:** network access from the process (or container) to that host/port. When running in Docker, `http://127.0.0.1:19200` inside the container will **not** reach a cluster running on the host — the README's own Docker example uses `http://host.docker.internal:19200` for this reason.

### Service exits with "Failed to create index in ElasticSearch" or "Failed to configure index in ElasticSearch"

These messages come from the `catch` blocks around `indices.create`, `indices.putMapping`, and `indices.putSettings` in `initElasticsearch()`. Each logs the underlying error object (via `console.log(error)`) immediately before the message and then exits.

- **Check:** the console output printed just before this message — it is the raw Elasticsearch client error and contains the actual cause (e.g., permission error, invalid mapping conflict, cluster read-only mode).
- **Check:** whether an index already exists with an incompatible mapping (the shared mapping in `mapping-config.js` is applied identically to every managed index).

### All authenticated requests return a `401`-style error

`jwtAuth` (`src/middlewares/jwtAuth.js`) rejects any request to a protected path without a valid RS256-signed bearer token verifiable against `PUBLIC_PEM`.

- **Check:** `PUBLIC_PEM` is set to the exact public key matching the private key used to sign the JWT (see [Configuration](Configuration.md#minimal-required-configuration-to-start-successfully) — if unset, it defaults to an empty string and **no** token will ever verify).
- **Check:** the token is signed with `RS256` specifically — `algorithms: ['RS256']` is hard-coded in `jwtAuth.js`; tokens signed with any other algorithm are rejected.
- **Check:** the request includes `Authorization: Bearer <jwt>` and is not one of the two unauthenticated paths (`/api/v1/health`, `/api-docs/*`) — if you are hitting one of those and still seeing an auth error, the error is coming from something other than `jwtAuth`.

### `res.locals.username` is `undefined` inside a controller (saved searches appear scoped to no one / return empty lists)

`addUsernameToResponse` copies `req.auth.username` from the token `jwtAuth` already verified (see [Security & Error Handling → JWT Verification](Security-And-Error-Handling.md#jwt-verification)).

- **Check:** the token actually carries a `username` claim.

### `403 user does not have the permission`

Every route except `/health` requires the `basic` scope (`requireScope('basic')`). **Check:** the token's `scopes` claim includes `basic` (as `{ "scope": "basic" }` or `"basic"`).

### `400` from `POST /api/v1/search`

**Check:** `index` is present and is `all`, `procedure_element` or `element`; `limit` is between 1 and 100; `offset` is 0 or more.

### Coverage check fails in CI (`npm run test:coverage`)

`jest.config.js` enforces **100%** coverage (`branches`, `functions`, `statements`, `lines`) across `src/**/*.js`. Any new or modified line/branch in `src/` without a corresponding test will fail this threshold. Add or extend tests under the mirrored path in `tests/unit/` (see [Development & Testing → Test Structure](Development-And-Testing.md#test-structure)).
