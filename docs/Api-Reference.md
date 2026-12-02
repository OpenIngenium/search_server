# API Reference

[← Back to DeepWiki index](README.md) · See also: [Core Components](Core-Components.md) · [Data Flow](Data-Flow.md) · [Security & Error Handling](Security-And-Error-Handling.md)

The authoritative machine-readable contract is [`src/api/openapi.yaml`](../src/api/openapi.yaml), served interactively at `/api-docs` while the service is running. This page explains each endpoint in implementation terms and calls out where the spec and the code disagree.

All routes are mounted under `/api/v1` (`config.API_VERSION` in [`src/config/app-config.js`](../src/config/app-config.js)). Every route **except** `GET /health` and `/api-docs/*` requires `Authorization: Bearer <jwt>` (RS256, verified against `PUBLIC_PEM`) **and the `basic` scope** in the token (otherwise `403`) — see `src/middlewares/jwtAuth.js`, `src/middlewares/requireScope.js` and [Security & Error Handling](Security-And-Error-Handling.md#authentication).

## Endpoints

### `GET /api/v1/health`

- **Auth:** none.
- **Controller:** `healthController.checkHealth`.
- **Response `200`:**
  ```json
  { "status": "OK", "message": "Service is running" }
  ```
- No failure branch exists in the implementation.

### `POST /api/v1/search`

- **Auth:** bearer token with the `basic` scope.
- **Controller:** `searchController.searchQuery`.
- **Request body** (OpenAPI `SearchInput`; `queryBuilderParams` and `index` are required; anything else gets `400` from the validator):

  | Field | Type | Meaning |
  | --- | --- | --- |
  | `queryBuilderParams` | object (rule tree) | See [Query Builder Rule Tree](#query-builder-rule-tree) below. |
  | `index` | `all` \| `procedure_element` \| `element` | `"all"` expands to `["procedure_element", "element"]`. No other index can be searched. |
  | `limit` | integer, 1–100 | Passed as `size` to `client.search`. |
  | `offset` | integer, ≥ 0 | Passed as `from` to `client.search`. |

  Extra fields are allowed and ignored (report_server sends `format`).

- **Response `200`:**
  ```json
  { "results": [ { "id": "<doc _id>", "...": "...fields from _source" } ], "total": 0 }
  ```
  `results` comes from mapping `body.hits.hits` to `{ id: hit._id, ...hit._source }`; `total` is `body.hits.total.value`.
- **Response `400`** for a missing or unknown `index`, `limit` outside 1–100, or a negative `offset`.
- **Response `403`** without the `basic` scope.
- **Response `500`** on any Elasticsearch/client error: `{ "message": "Error searching data in search: <error>" }`.
- **Spec gap (observed):** `SearchResults` is declared as a bare `type: object` with no properties, so the actual `{ results, total }` shape is not enforced by validation.

#### Example (from [`README.md`](../README.md) and mirrored in `tests/unit/controllers/searchController.examples.test.js`)

```bash
curl -X POST http://localhost:3025/api/v1/search \
  -H "Authorization: Bearer <jwt>" \
  -H "Content-Type: application/json" \
  -d '{
        "index": "all",
        "limit": 10,
        "offset": 0,
        "queryBuilderParams": {
          "condition": "AND",
          "rules": [
            { "field": "name", "operator": "=", "value": "example" }
          ]
        }
      }'
```

### `GET /api/v1/querybuilders`

- **Auth:** bearer token with the `basic` scope.
- **Controller:** `queryBuilderController.getAllQueryBuilder`.
- **Behavior:** `client.search({ index: 'querybuilder', body: { query: { term: { username } } } })` where `username` comes from `res.locals.username` (set by `addUsernameToResponse`). Only the current user's saved searches are returned.
- **Response `200`:** array of `{ id, username, name, description, queryBuilderParams }` (matches OpenAPI `GetQueryBuilderItem[]`).
- **Response `500`** on failure: `{ "message": "Error retrieving data from getAllQueryBuilder:' <error>" }` (the stray `'` before the error is present in the implementation's template string).

### `POST /api/v1/querybuilders`

- **Auth:** bearer token with the `basic` scope.
- **Controller:** `queryBuilderController.postQueryBuilder`.
- **Request body** (`QueryBuilderItemRequest`, all three fields required by the schema):
  ```json
  { "name": "My Search", "description": "...", "queryBuilderParams": { "condition": "AND", "rules": [] } }
  ```
- **Behavior:** `client.index({ index: 'querybuilder', body: { username, name, description, queryBuilderParams } })`, where `username` is taken from `res.locals.username`.
- **Response `201`:** `{ id: body._id, name, description, queryBuilderParams }`.
- **Response `500`** on failure.

### `GET /api/v1/querybuilders/{id}`

- **Auth:** bearer token with the `basic` scope.
- **Controller:** `queryBuilderController.getQueryBuilder`.
- **Behavior:** `client.search({ index: 'querybuilder', body: { query: { match: { _id: id } } } })`. **Intentionally not scoped by username**: this is how the UI's *Copy URL* link (`/search?id=<id>`) shares a saved search with other users.
- **Response `200`:** an **array** of matches (`GetQueryBuilderItem[]` per the OpenAPI schema), not a single object, even though lookup is by a single id.

### `DELETE /api/v1/querybuilders/{id}`

- **Auth:** bearer token with the `basic` scope; only the user who saved the query.
- **Controller:** `queryBuilderController.deleteQueryBuilder`.
- **Behavior:** loads the saved query by id (same lookup as `GET`); if it exists and its `username` is the caller's, `client.delete({ index: 'querybuilder', id })`.
- **Response `200`:** `{ message: 'Deleted successfully', id }`.
- **Response `404`:** `{ code: 404, message: 'Query builder not found' }` for a missing id or another user's saved query (nothing is deleted).

## Query Builder Rule Tree

`queryBuilderParams` is a recursive structure consumed by `buildElasticsearchQuery` in [`src/controllers/searchController.js`](../src/controllers/searchController.js):

```text
RuleGroup = { condition: "AND" | "OR", rules: Array<RuleGroup | Rule> }
Rule      = { field: string, operator: string, value: any }
```

- `field` may be a single field name or a comma-separated list (`"title, status"`); each field expands into its own clause, combined with `bool.should` / `minimum_should_match: 1`.
- `condition: "AND"` combines its `rules` under `bool.must`; any other value (in practice `"OR"`) combines them under `bool.should`.
- A `rules` entry that itself has both `condition` and `rules` is treated as a nested group and recursed into, allowing arbitrarily nested AND/OR trees.

### Operator Table (`getOperator` / `getComparisonOperator`)

| Rule operator | Internal category (`getOperator`) | Resulting Elasticsearch clause |
| --- | --- | --- |
| `=` | `match_wildcard` (default branch) | `wildcard` on each field, `value: "*<value>*"`, case-insensitive, combined with `bool.should` |
| `==` | `match` | `match` on each field, combined with `bool.should` |
| `!=` | `not_match_wildcard` | `wildcard` on each field, combined with `bool.must_not` |
| `!==` | `not_match` | `match` on each field, combined with `bool.must_not` |
| `>` | `range` (`gt`) | `range: { field: { gt: value } }` |
| `>=` | `range` (`gte`) | `range: { field: { gte: value } }` |
| `<` | `range` (`lt`) | `range: { field: { lt: value } }` |
| `<=` | `range` (`lte`) | `range: { field: { lte: value } }` |
| anything else | `match` (default case) | same as `==` |

Note: range operators only ever use `fields[0]` — a comma-separated `field` list on a range rule is not fanned out (only the first field is used); this is only exercised for single-field range rules in the test suite.

### Worked Examples (from `tests/unit/controllers/searchController.examples.test.js` and `searchController.test.js`)

```text
{ field: "start_time", operator: ">=", value: "2023-06-27T19:39:35.947" }
→ { range: { start_time: { gte: "2023-06-27T19:39:35.947" } } }

{ field: "state_name", operator: "=", value: "orth" }
→ { bool: { should: [ { wildcard: { state_name: { value: "*orth*", boost: 1.0,
       rewrite: "constant_score", case_insensitive: true } } } ], minimum_should_match: 1 } }

{ field: "title, status", operator: "==", value: "PASS" }
→ { bool: { should: [ { match: { title: { query: "PASS" } } },
                       { match: { status: { query: "PASS" } } } ],
             minimum_should_match: 1 } }
```

## OpenAPI Spec Gaps (Observed)

Comparing [`src/api/openapi.yaml`](../src/api/openapi.yaml) against the implementation surfaced two discrepancies worth knowing before relying on the spec as strictly enforced:

1. **Undefined security scheme.** Every protected path declares `security: [{ bearerAuth: [] }]`, but `components.securitySchemes` does not define a `bearerAuth` scheme anywhere in the file. `express-openapi-validator` therefore is not actually enforcing bearer-token presence/format — the real enforcement is entirely the separate `jwtAuth` Express middleware, which runs independently of OpenAPI validation. The repository does not document why the scheme was left undefined.
2. **Incomplete `SearchResults` schema**, described above under `POST /search`.

These are described here as facts about the current spec content, not as claims about intended behavior.
