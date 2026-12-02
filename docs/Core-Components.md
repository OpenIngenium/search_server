# Core Components

[← Back to DeepWiki index](README.md) · See also: [Architecture](Architecture.md) · [API Reference](Api-Reference.md)

A module-by-module tour of `src/`. Each section lists purpose, public interface, inputs/outputs, dependencies, and implementation details worth knowing before modifying the file.

## `src/app.js` — Entry Point

**Purpose.** Builds the Express `app`, wires the middleware chain, mounts routers, and starts the HTTP server.

**Exports:** `{ app, loadRoutes, startService }` — all three are exported specifically so `tests/unit/app.test.js` can exercise them without spinning up a real server.

**`loadRoutes(app)`** — reads `fs.readdirSync(path.join(__dirname, 'routes'))`, and for every filename ending in `.js`, `require()`s it and mounts the result with `app.use('/api/${config.API_VERSION}', route)`. Non-`.js` files are skipped. This is a **convention-based auto-loader**: any router file dropped into `src/routes/` is picked up automatically, with no edits to `app.js` needed.

**`startService()`** — `await initElasticsearch()` then `app.listen(config.PORT, ...)`, logging `Server running on port ${config.PORT}` via the `winston` logger on success.

**Entry guard.** `if (require.main === module) { startService(); }` — so `require('./app')` (as tests do) never triggers a real bootstrap/listen; only running `node src/app.js` does.

**Swagger UI.** `YAML.load(...)` parses `src/api/openapi.yaml` once at module load time; the same parsed document is passed to `express-openapi-validator` (as a file path, re-parsed internally) and to `swagger-ui-express` (as the pre-parsed object) so the interactive docs at `/api-docs` stay in sync with the validated contract.

## `src/config/app-config.js` — Environment Configuration

**Purpose.** The single place environment variables are read and normalized into a plain `config` object, exported once and imported by every other module that needs configuration.

**Fields:**

| Field | Source | Parsing |
| --- | --- | --- |
| `config.PORT` | `process.env.PORT` | `parseInt`; falls back to `3025` if `NaN` |
| `config.API_VERSION` | hard-coded | always `'v1'` |
| `config.public_pem` | `process.env.PUBLIC_PEM` | falls back to `''` (empty string) |
| `config.ELASTIC_SEARCH_HOST` | `process.env.ELASTIC_SEARCH_HOST` | falls back to `'http://127.0.0.1:19200'` |
| `config.index_mapping_total_fields_limit` | `process.env.INDEX_MAPPING_TOTAL_FIELDS_LIMIT` | `parseInt`; falls back to `20000` |
| `config.index_max_result_window` | `process.env.INDEX_MAX_RESULT_WINDOW` | `parseInt`; falls back to `20000000` |
| `config.elastic_search_indices` | hard-coded | `['syncdata', 'querybuilder', 'element', 'procedure_element']` |

There is no `.env` loader (no `dotenv` dependency) — variables must already be present in the process environment when `require('./config/app-config')` first runs. Because Node caches `require()` results, this config object is computed **once** per process; it will not react to environment changes after the module is first loaded (confirmed by `tests/unit/config/app-config.test.js`, which calls `jest.resetModules()` before each test specifically to force re-evaluation).

## `src/config/elasticsearch-config.js` — Elasticsearch Client & Bootstrap

**Purpose.** Constructs the shared Elasticsearch `Client` and exposes `initElasticsearch()`, the startup routine described in [Architecture → Startup Sequence](Architecture.md#startup--bootstrap-sequence).

**Exports:** `{ client, initElasticsearch }`. `client` is a singleton `@elastic/elasticsearch` `Client` instance pointed at `config.ELASTIC_SEARCH_HOST`; every controller that touches Elasticsearch imports this exact object.

**`initElasticsearch()` behavior (from the implementation):**

1. Retry loop: up to 20 attempts of `client.info()`, 5 seconds apart, exiting the process (`process.exit(1)`) if the 20th attempt still fails.
2. For each index in `config.elastic_search_indices`: try `indices.get({index})`; if it throws, `indices.create({index})` then `indices.putMapping({index, body: mappingConfig.mappings})`. Any failure here also exits the process.
3. Once all indices are handled, a single `indices.putSettings({index: '_all', body: {...}})` call applies `index.mapping.total_fields.limit` and `index.max_result_window` **cluster-wide** (`_all`), not just to the four managed indices. Failure here also exits.

Uses `console.log` for verbose/debug-style tracing (connection attempts, raw responses, errors) and the `winston` `logger` for the higher-level lifecycle events (`Index exists: ...`, `Index was created: ...`, `Mapping was set for: ...`). This mixed logging strategy is an observed implementation detail; the repository does not document a rationale for using both.

## `src/config/mapping-config.js` — Shared Field Mapping

**Purpose.** A static Elasticsearch mapping object (`{ mappings: { properties, dynamic_templates } }`) applied identically to all four managed indices by `elasticsearch-config.js`.

**Explicit typed fields** cover timestamp- and numeric-like fields nested under `execution_user_input`, `authoring_user_input`, `execution.meta_data`, `procedureDetails`, `procedureVersionDetails`, `executionDetails` (including `executionDetails.transitions`), and `venueDetails.venue_status`:

- Date fields (`time_started`, `time_updated`, `time_completed`, `time_created`, `time_saved`, `time_versioned`, `started_on`) → `{ type: "date", format: "strict_date_optional_time" }`.
- Numeric fields (`reference_procedure_version`, `duration`, `timeout`, `lookback`, `version`) → `{ type: "long" }`.

**Dynamic template.** Every other string field that Elasticsearch would otherwise dynamically map is instead mapped as `type: "wildcard"` via a `string_as_wildcard` dynamic template (`match_mapping_type: "string"`). This is what makes the `=` / `!=` wildcard-search operators in `searchController.js` work against arbitrary fields without each one being explicitly declared.

## `src/middlewares/jwtAuth.js` — Bearer Token Verification

**Purpose.** An `express-jwt` middleware instance that verifies RS256-signed JWTs using `config.public_pem` as the verification key, with `requestProperty: 'auth'` (i.e., a valid token's payload is attached to `req.auth`, not `req.user`).

**Unprotected paths.** `.unless({ path: [/^\/api-docs\/?.*/, '/api/v1/health'] })` — any request whose path matches `/api-docs` (with or without a trailing sub-path) or is exactly `/api/v1/health` skips verification entirely.

**Note:** `req.auth` is read by `addUsernameToResponse` and `requireScope` below. See [Security & Error Handling](Security-And-Error-Handling.md#jwt-verification).

## `src/middlewares/addUsernameToResponse.js` — Username Propagation

**Purpose.** Copies the verified `req.auth.username` (set by `jwtAuth`) to `res.locals.username`. It does not decode or verify the token itself; when `req.auth` is unset (unauthenticated paths) it leaves `res.locals.username` undefined. It never rejects a request.

**Consumers:** `res.locals.username` is read in `queryBuilderController.js` (`getAllQueryBuilder`, `postQueryBuilder`, `deleteQueryBuilder`) to scope saved searches per user. `searchController.js` does **not** read `res.locals.username` — the `/search` endpoint is not scoped by user.

## `src/middlewares/requireScope.js` — Scope Check

**Purpose.** `requireScope(scope)` returns a middleware that passes only when `req.auth.scopes` contains `scope` (entries may be `{ scope, venue_group_id }` objects or plain strings). Otherwise it responds `403 { code: 403, message: 'user does not have the permission' }`. Every route except `/health` uses `requireScope('basic')`.

## `src/controllers/healthController.js`

**`checkHealth(req, res)`** — always responds `200 { status: 'OK', message: 'Service is running' }`. No dependencies, no failure branch. Backs the only unauthenticated, non-documentation endpoint.

## `src/controllers/searchController.js`

**Purpose.** Translates the `queryBuilderParams` rule tree into an Elasticsearch Query DSL and executes a search. See [API Reference → Query Builder Rule Tree](Api-Reference.md#query-builder-rule-tree) for the full grammar and [Data Flow](Data-Flow.md#3-search-request-flow) for the end-to-end pipeline.

**Exports:** `{ searchQuery, buildElasticsearchQuery, getOperator, getComparisonOperator }` — the translation helpers are exported specifically for direct unit testing (see `tests/unit/controllers/searchController.test.js`), independent of the HTTP layer.

**`buildElasticsearchQuery(pattern)`**
- Returns `null` if `pattern` is falsy.
- `pattern.condition === 'AND'` → wraps rules in `bool.must`; anything else (in practice `'OR'`) → `bool.should`.
- Each entry in `pattern.rules` is either a nested group (has both `condition` and `rules` — recursed into) or a leaf rule `{ field, operator, value }`.
- Leaf rules: `field` is split on `,` and trimmed, so `"title, status"` becomes independent match/wildcard clauses for `title` and `status`, combined with `bool.should` / `minimum_should_match: 1` (an implicit OR across comma-separated fields, regardless of the group's own `condition`).

**`getOperator(operator)`** maps the rule-tree operator string to an internal DSL category: `=`→`match_wildcard` (handled by the `else` branch, i.e. default wildcard), `==`→`match`, `>`/`>=`/`<`/`<=`→`range`, `!=`→`not_match_wildcard`, `!==`→`not_match`, anything else→`match` (default case).

**`getComparisonOperator(operator)`** maps a range operator to the Elasticsearch range keyword: `>`→`gt`, `>=`→`gte`, `<`→`lt`, `<=`→`lte`, anything else→`''`.

**`searchQuery(req, res)`** — reads `{ queryBuilderParams, limit, offset, index }` from `req.body`. If `index === 'all'`, expands to `['procedure_element', 'element']`; otherwise uses `index` as-is. The OpenAPI validator has already restricted `index` to `all`, `procedure_element` or `element`, and `limit` to 1–100. Calls `client.search({ index, body: { query }, from: offset, size: limit })`, then maps `body.hits.hits` to `{ id: hit._id, ...hit._source }` and responds `200 { results, total: body.hits.total.value }`. On any thrown error, logs via `logger.error` and responds `500 { message }` — **errors are always caught here and never propagated via `next(err)`.**

## `src/controllers/queryBuilderController.js`

**Purpose.** CRUD operations against the `querybuilder` index, scoped to the current user via `res.locals.username` where applicable.

- **`getAllQueryBuilder(req, res)`** — `client.search({ index: 'querybuilder', body: { query: { term: { username } } } })` using `res.locals.username`. Maps hits to `{ id, ...source }` and responds `200 [...]`.
- **`getQueryBuilder(req, res)`** — `client.search({ index: 'querybuilder', body: { query: { match: { _id: id } } } })` using `req.params.id`. **Intentionally not** scoped by username — this is how the UI's *Copy URL* link shares a saved search. Note the response is still an **array** (mirrors `GetQueryBuilderItem[]` in the OpenAPI schema for this endpoint), even though it is looked up by a single id.
- **`postQueryBuilder(req, res)`** — reads `{ name, description, queryBuilderParams }` from `req.body` and `username` from `res.locals`, then `client.index({ index: 'querybuilder', body: { username, name, description, queryBuilderParams } })`. Responds `201 { id: body._id, name, description, queryBuilderParams }`.
- **`deleteQueryBuilder(req, res)`** — first loads the saved query by `req.params.id`; if it is missing, or its `username` is not `res.locals.username`, responds `404 { code: 404, message: 'Query builder not found' }` without deleting. Otherwise `client.delete({ index: 'querybuilder', id })` and responds `200 { message: 'Deleted successfully', id }`.

All four functions follow the same try/catch pattern as `searchController.searchQuery`: log via `logger.error` and respond `500 { message }` on failure, never calling `next(err)`.

## `src/routes/*.js`

Thin `express.Router()` wrappers with no logic beyond wiring HTTP verb + path to a controller function (behind `requireScope('basic')` where noted):

| File | Routes |
| --- | --- |
| `healthRoutes.js` | `GET /health` → `healthController.checkHealth` (public) |
| `searchRoutes.js` | `POST /search` → `requireScope('basic')` → `searchController.searchQuery` |
| `queryBuilderRoutes.js` | `GET /querybuilders`, `GET /querybuilders/:id`, `POST /querybuilders`, `DELETE /querybuilders/:id` → `requireScope('basic')` → corresponding `queryBuilderController` functions |

All are mounted under `/api/v1` by `loadRoutes()` in `app.js` (see above), giving the full paths documented in [API Reference](Api-Reference.md).

## `src/utils/logger.js`

A single `winston.createLogger` instance at `level: 'info'`, with a custom `printf` format (`[timestamp] LEVEL: message`) and one `Console` transport that additionally applies `colorize()` + `simple()`. Imported by every module that logs (`elasticsearch-config.js`, `searchController.js`, `queryBuilderController.js`, `app.js`). There is no file transport, no log rotation, and no configurable log level — all hard-coded.

## `src/api/openapi.yaml`

Not application code, but the authoritative contract consumed by `app.js` for both request/response validation (`express-openapi-validator`) and interactive documentation (`swagger-ui-express` at `/api-docs`). See [API Reference](Api-Reference.md) for the full endpoint-by-endpoint breakdown, including two gaps identified by comparing the spec against the implementation.
