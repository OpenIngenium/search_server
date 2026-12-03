# Architecture

[← Back to DeepWiki index](README.md)

## Project Overview

**Purpose.** `search_server` is the search backend for the Ingenium platform. It exposes a small, JWT-protected REST API that queries an Elasticsearch cluster on behalf of a UI/API gateway, and it owns the lifecycle of the indices it depends on (creating them and applying mappings/settings on startup).

**Major capabilities** (all traceable to `src/`):

- Rule-tree → Elasticsearch Query DSL translation (`buildElasticsearchQuery` in [`src/controllers/searchController.js`](../src/controllers/searchController.js)).
- Per-user CRUD for saved searches ("query builders") backed by a dedicated `querybuilder` index ([`src/controllers/queryBuilderController.js`](../src/controllers/queryBuilderController.js)).
- Elasticsearch bootstrap: connection retry, index creation, mapping application, index settings (`initElasticsearch` in [`src/config/elasticsearch-config.js`](../src/config/elasticsearch-config.js)).
- JWT bearer authentication (RS256) with a public-key-only trust model (`src/middlewares/jwtAuth.js`).
- Runtime OpenAPI 3.0 request/response validation and interactive docs (`express-openapi-validator` + `swagger-ui-express`, wired in `src/app.js`).

**Important technologies:** Node.js `>=24.0.0`, Express 4, `@elastic/elasticsearch` 8.x client, `express-jwt` / `jsonwebtoken` (RS256), `express-openapi-validator` 5.x, `winston` for logging, `Jest` for testing. See [Configuration](Configuration.md) and [Development & Testing](Development-And-Testing.md) for details.

## Repository Structure

```text
.
├── src/
│   ├── api/openapi.yaml       # OpenAPI 3.0 contract; source of truth for the REST API
│   ├── config/
│   │   ├── app-config.js          # Reads env vars into a single `config` object
│   │   ├── elasticsearch-config.js# Elasticsearch client + startup bootstrap (initElasticsearch)
│   │   └── mapping-config.js      # Shared field mapping applied to every managed index
│   ├── controllers/
│   │   ├── healthController.js    # GET /health handler
│   │   ├── searchController.js    # POST /search handler + rule-tree → DSL translation
│   │   └── queryBuilderController.js # CRUD handlers for /querybuilders
│   ├── middlewares/
│   │   ├── jwtAuth.js              # express-jwt RS256 verification
│   │   ├── addUsernameToResponse.js# Copies req.auth.username to res.locals.username
│   │   └── requireScope.js         # requireScope('basic') per route (403 if missing)
│   ├── routes/
│   │   ├── healthRoutes.js
│   │   ├── searchRoutes.js
│   │   └── queryBuilderRoutes.js   # Auto-loaded by app.js; see loadRoutes()
│   ├── utils/logger.js             # winston logger instance
│   └── app.js                      # Express wiring, middleware order, entry point
├── tests/unit/                 # Jest suite, mirrors the src/ layout 1:1
├── .github/workflows/ci.yml    # GitHub Actions: test job + docker build job
├── Dockerfile                  # node:24.18.1 based container image
├── jest.config.js              # 100% coverage threshold across src/**/*.js
└── package.json
```

**How the pieces relate:** `routes/` is a thin mapping from HTTP verb+path to a controller function; it contains no business logic. `controllers/` contains all business logic and is the only layer that talks to the Elasticsearch `client` exported by `config/elasticsearch-config.js`. `config/` holds everything environment-driven (`app-config.js`) plus the Elasticsearch client and bootstrap routine (`elasticsearch-config.js`) plus the static field mapping (`mapping-config.js`). `middlewares/` implements cross-cutting concerns (auth, username propagation) applied to every request in `app.js`. `api/openapi.yaml` is consumed twice by `app.js`: once to drive `express-openapi-validator` and once to render Swagger UI at `/api-docs`.

## Components and Dependencies

```mermaid
flowchart TD
    subgraph Entry
        A[app.js]
    end
    subgraph Middleware
        M1[bodyParser.json]
        M2[cors]
        M3[jwtAuth]
        M4[addUsernameToResponse]
        M5[OpenApiValidator.middleware]
        M6[error handler]
    end
    subgraph Routes
        R1[healthRoutes]
        R2[searchRoutes]
        R3[queryBuilderRoutes]
    end
    subgraph Controllers
        C1[healthController]
        C2[searchController]
        C3[queryBuilderController]
    end
    subgraph Config
        CFG1[app-config.js]
        CFG2[elasticsearch-config.js]
        CFG3[mapping-config.js]
    end

    A --> M1 --> M2 --> M3 --> M4 --> M5 --> M6
    A -- mounts via loadRoutes() --> R1 & R2 & R3
    R1 --> C1
    R2 --> C2
    R3 --> C3
    C2 --> CFG2
    C3 --> CFG2
    M3 --> CFG1
    R2 & R3 --> RS[requireScope basic]
    CFG2 --> CFG3
    CFG2 -->|client| ES[(Elasticsearch)]
```

Dependency notes (all observed in code, not inferred):

- `searchController.js` and `queryBuilderController.js` both import `{ client }` from `config/elasticsearch-config.js` — they never construct their own Elasticsearch client.
- `elasticsearch-config.js` imports `mapping-config.js` and applies its `mappings` object identically to **all four** managed indices, including `syncdata` and `querybuilder`. The code comments this directly: *"The same mapping is used for all indices including 'syncdata', 'querybuilder'. Probably it does not hurt."* (line-level comment in [`src/config/elasticsearch-config.js`](../src/config/elasticsearch-config.js)).
- Only `jwtAuth.js` reads `config.public_pem` and verifies the token. `addUsernameToResponse.js` and `requireScope.js` (used by the route files) read the verified claims from `req.auth` — see [Security & Error Handling](Security-And-Error-Handling.md#jwt-verification).
- `app.js` never imports the individual route modules directly. Instead, `loadRoutes()` reads every `.js` file under `src/routes/` at startup and mounts it under `/api/${config.API_VERSION}`. Adding a new router file is sufficient to expose it — see [Contributing & Troubleshooting](Contributing-And-Troubleshooting.md#adding-a-new-route).

## Request Lifecycle (Control Flow)

Middleware in [`src/app.js`](../src/app.js) is registered in this exact order:

```mermaid
flowchart TD
    A[Incoming HTTP request] --> B["bodyParser.json()"]
    B --> C["cors() — no options, all origins reflected"]
    C --> D["jwtAuth — express-jwt RS256<br/>(skipped for /api-docs/* and /api/v1/health)"]
    D --> E[addUsernameToResponse]
    E --> F["OpenApiValidator.middleware<br/>(validateRequests + validateResponses)"]
    F --> G["error handler (status, message, errors)"]
    G --> H["/api-docs → swagger-ui-express"]
    G --> I["/api/v1/* → routers mounted by loadRoutes()"]
    I --> J[Controller function]
    J --> K[Elasticsearch client]
```

This ordering has a direct consequence for error handling: the custom error-handling middleware (`app.use((err, req, res, next) => {...})`) is registered **before** the Swagger UI route and the dynamically loaded routers. In Express, `next(err)` only forwards to error-handling middleware that appears *later* in the same middleware stack — it cannot reach backward. This means the handler can only catch errors surfaced by `jwtAuth`, `addUsernameToResponse`, or `OpenApiValidator.middleware` (all registered before it), not errors from the routers or Swagger UI (registered after it). See [Security & Error Handling](Security-And-Error-Handling.md#error-handler-placement) for the full analysis and how the controllers work around this.

## Startup / Bootstrap Sequence

`startService()` in `app.js` calls `initElasticsearch()` **before** `app.listen(...)`, so the HTTP server does not begin accepting requests until Elasticsearch bootstrap either succeeds or the process exits.

```mermaid
sequenceDiagram
    participant P as process (node src/app.js)
    participant ES as Elasticsearch client
    P->>ES: client.info() (attempt 1)
    alt success
        ES-->>P: cluster info
    else failure
        loop up to 20 attempts total, 5s apart
            P->>ES: client.info() (retry)
        end
        Note over P: On the 20th failed attempt,<br/>process.exit(1)
    end
    loop for each of syncdata, querybuilder, element, procedure_element
        P->>ES: indices.get(index)
        alt index missing
            P->>ES: indices.create(index)
            P->>ES: indices.putMapping(index, mappingConfig.mappings)
        end
    end
    P->>ES: indices.putSettings(_all, {mapping.total_fields.limit, max_result_window})
    P->>P: app.listen(config.PORT)
```

Any failure in index creation, mapping application, or settings update also calls `process.exit(1)` — Elasticsearch bootstrap is fail-fast by design (observed implementation; no repository documentation explains why exit rather than continued retry was chosen for these steps).

## Cross-References

- Module-level detail for every file above: [Core Components](Core-Components.md).
- Exact request/response payloads for each endpoint: [API Reference](Api-Reference.md).
- Full data flow for the search pipeline and query-builder CRUD: [Data Flow](Data-Flow.md).
- Environment variables referenced by `app-config.js`: [Configuration](Configuration.md).
