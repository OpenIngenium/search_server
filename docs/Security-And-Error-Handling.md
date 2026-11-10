# Security & Error Handling

[← Back to DeepWiki index](README.md) · See also: [Architecture](Architecture.md#request-lifecycle-control-flow) · [Data Flow](Data-Flow.md#5-authentication-flow) · [API Reference](Api-Reference.md#openapi-spec-gaps-observed)

This page documents security-relevant mechanisms **as implemented**. It does not claim the service is secure overall — only what mechanisms exist and how they behave.

## Authentication

The service verifies bearer JWTs; it does **not** issue them. `config.public_pem` ([`src/config/app-config.js`](../src/config/app-config.js)) holds only a public key, sourced from the `PUBLIC_PEM` environment variable. Whatever system signs tokens with the matching private key is outside this repository and not documented here (**unknown / not documented**).

### Two Independent JWT Checks

Every protected request passes through **two separate** JWT verification steps, in this order:

1. **`src/middlewares/jwtAuth.js`** — an `express-jwt` instance: `expressjwt({ secret: config.public_pem, algorithms: ['RS256'], requestProperty: 'auth' }).unless({ path: [/^\/api-docs\/?.*/, '/api/v1/health'] })`. This is the middleware that actually **rejects** a request: on missing/invalid tokens it calls `next(err)` with an error carrying a `status` (per `express-jwt` convention), which is caught by the `app.js` error-handling middleware described below. On success, the decoded payload is attached to `req.auth` — which is **not read anywhere else in `src/`** (confirmed by repository-wide search).
2. **`src/middlewares/addUsernameToResponse.js`** — manually re-extracts the token from the `Authorization` header and calls `jsonwebtoken.verify(token, config.public_pem)` a second time, independently of step 1. If the header is absent, it silently skips (`next()`). If verification throws, it logs the error via `logger.error` and **still calls `next()`** — this middleware never blocks a request on its own. On success, it sets `res.locals.username = decoded.username`, which is what the controllers actually use for user identity.

**Consequence:** since step 1 already rejects invalid/missing tokens on protected paths, by the time step 2 runs on those paths the token has already been validated once. Step 2's own failure handling (log-and-continue) is therefore only reachable in practice for paths in `jwtAuth`'s `unless()` list (`/health`, `/api-docs/*`) where a caller happens to send a malformed `Authorization` header anyway, or in any inconsistency between the two verification configurations. The repository does not document why username extraction was implemented as a second independent verification step rather than reading the payload `jwtAuth` already attached to `req.auth`.

### Unauthenticated Paths

Hard-coded in `jwtAuth.js`: `/^\/api-docs\/?.*/` (Swagger UI and its assets) and the literal string `/api/v1/health`. Every other route requires a valid bearer token.

## Authorization

- **`GET /api/v1/querybuilders`** and **`POST /api/v1/querybuilders`** are scoped to the caller's `res.locals.username` (see `queryBuilderController.getAllQueryBuilder`/`postQueryBuilder`).
- **`GET /api/v1/querybuilders/:id`** and **`DELETE /api/v1/querybuilders/:id`** are **not** scoped by username — any authenticated caller who supplies a valid id can read or delete any saved query builder, regardless of who created it. This is an implementation fact observed directly in `queryBuilderController.js`, not a documented design decision.
- **`POST /api/v1/search`** has no per-user scoping or field-level access control at all — any authenticated caller can query the full contents of `element` and `procedure_element` (or any index named explicitly).

## Input Validation

`express-openapi-validator` is configured in `app.js` with both `validateRequests: true` and `validateResponses: true` against [`src/api/openapi.yaml`](../src/api/openapi.yaml). This is the only structural input validation layer — there is no additional hand-written validation in the controllers themselves (e.g., `searchController.searchQuery` does not check that `queryBuilderParams.rules` is an array before iterating it).

Two gaps in the OpenAPI spec limit how much this validation actually enforces — see [API Reference → OpenAPI Spec Gaps](Api-Reference.md#openapi-spec-gaps-observed):

1. `components.securitySchemes` never defines the `bearerAuth` scheme referenced by every protected path's `security:` block, so OpenAPI-level security enforcement is effectively inert; all real enforcement is the separate `jwtAuth` Express middleware.
2. `SearchInput`/`SearchResults` schemas are looser than the actual request/response shapes (`index`, `limit`, `offset` are undeclared; `SearchResults` has no properties at all).

## Secrets

The only secret-like configuration value is `PUBLIC_PEM` (a **public** key, not a private key). It is read from the environment and never logged directly, though `elasticsearch-config.js` does log raw `client.info()` responses via `console.log(JSON.stringify(res, 0, 2))`, and `searchController.js` logs the full `queryBuilderParams` and constructed Elasticsearch query via `logger.info` — worth being aware of if search payloads could contain sensitive values, since these are written to the console/log transport at `info` level in normal operation.

## CORS

`app.js` calls `cors()` with no configuration options, which enables the `cors` package's permissive defaults (reflects the request's `Origin` header, effectively allowing any origin). There is no environment variable or allow-list to restrict this.

## Error Handler Placement

`app.js` registers middleware in this order: `bodyParser.json()` → `cors()` → `jwtAuth` → `addUsernameToResponse` → `OpenApiValidator.middleware` → **the custom error handler** → `swagger-ui-express` (`/api-docs`) → the routers mounted by `loadRoutes()`.

```js
app.use((err, req, res, next) => {
  res.status(err.status || 500).json({
    message: err.message,
    errors: err.errors,
  });
});
```

In Express, when middleware calls `next(err)`, the framework skips ahead through the **remaining** stack looking for the next 4-argument (error-handling) middleware — it cannot dispatch to an error handler registered *earlier* in the stack than the layer that failed. Because this handler is registered before `swagger-ui-express` and before the dynamically loaded routers:

- It **can** catch errors from `jwtAuth` (invalid/missing token → typically a `401`-style `err.status`) and from `OpenApiValidator.middleware` (request/response schema violations → typically `400`/`500`-style `err.status`), since both are registered before it.
- It **cannot** catch errors thrown inside route handlers mounted by `loadRoutes()`, or inside `swagger-ui-express`, since both are registered after it.

In practice this gap has no observed effect on the controllers in this repository: every function in `searchController.js` and `queryBuilderController.js` wraps its Elasticsearch calls in `try/catch` and responds directly with `res.status(500).json({ message })` — none of them ever call `next(err)`. `tests/unit/app.test.js` confirms the error handler exists and behaves correctly **in isolation** (it locates the handler in `app._router.stack` and invokes it directly with a synthetic error), rather than by driving a real failing request through a full route.

## Logging & Error Propagation Pattern

Consistent pattern across `searchController.js` and `queryBuilderController.js`:

```js
try {
  // ... client.search / client.index / client.delete ...
  logger.info('<success message>');
  res.status(<2xx>).json(<payload>);
} catch (error) {
  logger.error(`<context>: ${error}`);
  res.status(500).json({ message: `<context>: ${error}` });
}
```

- Errors are always caught at the controller boundary and turned into a `500` JSON response with a `message` string interpolating the raw error — there is no distinction between client-caused errors (e.g., a malformed rule tree) and server/infrastructure errors (e.g., Elasticsearch unavailable); both produce `500`.
- There is no retry logic in the request-handling path (retries only exist in the startup bootstrap in `elasticsearch-config.js`, described in [Data Flow](Data-Flow.md#1-startup--bootstrap-flow)).
- No structured error codes/types are defined; consumers must parse the `message` string.

## Fail-Fast Startup Behavior

`initElasticsearch()` calls `process.exit(1)` on: exhausting connection retries, a failed `indices.create`, a failed `indices.putMapping`, or a failed `indices.putSettings`. The service will not start serving HTTP traffic in any of these cases — see [Architecture → Startup / Bootstrap Sequence](Architecture.md#startup--bootstrap-sequence) and [Contributing & Troubleshooting](Contributing-And-Troubleshooting.md#troubleshooting) for the exact console output to look for.
