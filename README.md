# Ingenium Search Server

**A JWT-secured Node.js/Express microservice that indexes and searches Ingenium platform data in Elasticsearch.**

[![CI](https://github.com/OpenIngenium/search_server/actions/workflows/ci.yml/badge.svg)](https://github.com/OpenIngenium/search_server/actions/workflows/ci.yml)
[![Node.js](https://img.shields.io/badge/node-%3E%3D24.0.0-brightgreen)](https://nodejs.org)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache%202.0-blue.svg)](https://www.apache.org/licenses/LICENSE-2.0)

> Looking for implementation-level detail (architecture, data flow, internals, extension points)? See the **[DeepWiki](docs/README.md)**.

## Overview

Ingenium Search Server is the search backend for the Ingenium platform. It exposes a small REST API that:

- Translates a JSON "query builder" rule tree (AND/OR groups, wildcard/exact match, negation, and range comparisons) into an Elasticsearch query and executes it against the platform's `element` and `procedure_element` indices.
- Lets authenticated users save, list, and delete their own reusable search definitions ("query builders").
- Bootstraps the required Elasticsearch indices and mappings on startup.

It is intended to be used as a service within the Ingenium platform, sitting between a UI/API gateway and an Elasticsearch cluster. Every endpoint except `/health` and `/api-docs` requires a JWT bearer token with the `basic` scope.

## Features

- **Rule-based search API** — `POST /api/v1/search` builds an Elasticsearch query from a nested `queryBuilderParams` rule tree (see [`src/controllers/searchController.js`](src/controllers/searchController.js)) supporting `=` (wildcard match), `==` (exact match), `!=`/`!==` (negated variants), and `>`, `>=`, `<`, `<=` (range).
- **Saved searches** — CRUD endpoints (`/api/v1/querybuilders`) to persist per-user query definitions in a dedicated `querybuilder` index.
- **JWT authentication** — RS256-verified bearer tokens (via `express-jwt`) carrying the `basic` scope; the verified `username` is attached to `res.locals` and used to scope saved searches per user (only the owner can delete one; anyone can open one by id, for shared links).
- **Automatic Elasticsearch bootstrap** — on startup the service waits for the cluster to become available, creates any missing indices (`syncdata`, `querybuilder`, `element`, `procedure_element`), applies a shared field mapping, and configures index-level settings.
- **Runtime-validated OpenAPI contract** — requests and responses are validated against [`src/api/openapi.yaml`](src/api/openapi.yaml) via `express-openapi-validator`, and the same spec powers an interactive Swagger UI at `/api-docs`.
- **Structured logging** — via `winston`.

## Prerequisites

- **Node.js** `>= 24.0.0` (see [`.nvmrc`](.nvmrc) / `engines` in [`package.json`](package.json); the [`Dockerfile`](Dockerfile) uses `node:24.18.1`).
- A reachable **Elasticsearch 8.x** cluster (the service depends on `@elastic/elasticsearch@^8.6.0`).
- **Docker** (optional, only if you want to build/run the container image).

## Installation

Clone the repository and install dependencies:

```bash
git clone https://github.com/OpenIngenium/search_server.git
cd search_server
npm install
```

### Docker

A [`Dockerfile`](Dockerfile) is provided to build and run the service in a container:

```bash
docker build -t search_server .
docker run -p 3025:3025 \
  -e PUBLIC_PEM="$(cat /path/to/public_key.pem)" \
  -e ELASTIC_SEARCH_HOST="http://host.docker.internal:19200" \
  search_server
```

## Quick Start

1. Set the environment variables the service needs (at minimum, a JWT public key and your Elasticsearch host — see [Configuration](#configuration)):

   ```bash
   export PUBLIC_PEM="$(cat /path/to/public_key.pem)"
   export ELASTIC_SEARCH_HOST="http://127.0.0.1:19200"
   ```

2. Start the service:

   ```bash
   npm start
   ```

   On startup the service connects to Elasticsearch (retrying for up to ~100 seconds), ensures its indices exist, and then logs:

   ```text
   Server running on port 3025
   ```

3. Verify it is up (this endpoint requires no authentication):

   ```bash
   curl http://localhost:3025/api/v1/health
   ```

   ```json
   { "status": "OK", "message": "Service is running" }
   ```

## Usage

All routes are mounted under `/api/v1`. Except for `/health` and `/api-docs`, every request must include `Authorization: Bearer <jwt>`, where the JWT is signed with the private key matching the `PUBLIC_PEM` configured on the server.

### Search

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

`index` is required and must be `"all"` (searches `procedure_element` and `element`), `"procedure_element"` or `"element"`. `limit` is at most 100. Anything else gets `400`. The response is `{ "results": [...], "total": <number> }`.

### Saved query builders

```bash
# Save a reusable query for the current user
curl -X POST http://localhost:3025/api/v1/querybuilders \
  -H "Authorization: Bearer <jwt>" \
  -H "Content-Type: application/json" \
  -d '{"name":"My Search","description":"...","queryBuilderParams":{"condition":"AND","rules":[]}}'

# List saved queries for the current user
curl http://localhost:3025/api/v1/querybuilders -H "Authorization: Bearer <jwt>"

# Fetch a saved query by id (any user, for shared links), or delete it (owner or an `admin`; others get 404)
curl http://localhost:3025/api/v1/querybuilders/<id> -H "Authorization: Bearer <jwt>"
curl -X DELETE http://localhost:3025/api/v1/querybuilders/<id> -H "Authorization: Bearer <jwt>"
```

### API reference

The full request/response contract is defined in [`src/api/openapi.yaml`](src/api/openapi.yaml) and served as interactive documentation at `http://localhost:<PORT>/api-docs` while the service is running.

## Configuration

The service is configured entirely through environment variables, read in [`src/config/app-config.js`](src/config/app-config.js). There is no `.env` loader, so variables must be exported in the environment (or passed via `docker run -e`) before starting the process.

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3025` | Port the HTTP server listens on. |
| `PUBLIC_PEM` | `''` | RSA public key (PEM format) used to verify RS256-signed JWTs. Required for any authenticated route to work. |
| `ELASTIC_SEARCH_HOST` | `http://127.0.0.1:19200` | Elasticsearch endpoint the service connects to on startup. |
| `INDEX_MAPPING_TOTAL_FIELDS_LIMIT` | `20000` | Applied as `index.mapping.total_fields.limit` on all managed indices. |
| `INDEX_MAX_RESULT_WINDOW` | `20000000` | Applied as `index.max_result_window` on all managed indices. |

Other behavior is currently hard-coded rather than environment-driven:

- API base path/version: `/api/v1` (`config.API_VERSION` in `app-config.js`).
- Managed Elasticsearch indices: `syncdata`, `querybuilder`, `element`, `procedure_element`.
- Shared field mapping applied to every index: [`src/config/mapping-config.js`](src/config/mapping-config.js).

## Project Structure

```text
.
├── src/
│   ├── api/openapi.yaml     # OpenAPI 3.0 spec (source of truth for the REST API)
│   ├── config/              # App, Elasticsearch, and index-mapping configuration
│   ├── controllers/         # Request handlers (health, search, query builder)
│   ├── middlewares/         # JWT auth and username propagation
│   ├── routes/              # Express route definitions, auto-loaded by app.js
│   ├── utils/logger.js      # Winston logger
│   └── app.js               # Express app wiring and service entry point
├── tests/unit/              # Jest unit tests (mirrors the src/ layout)
├── .github/workflows/ci.yml # GitHub Actions CI pipeline
├── Dockerfile
└── package.json
```

## Development

```bash
npm install           # install dependencies
npm run dev           # run with nodemon (auto-restart on file changes)
npm start             # run the service (node src/app.js)
npm test              # run the Jest unit test suite
npm run test:watch    # run tests in watch mode
npm run test:coverage # run tests and generate a coverage report
```

This repository does not currently define lint, format, or type-check scripts.

## Testing & CI

- Tests live under [`tests/unit`](tests/unit) and mirror the `src/` layout; run them with `npm test` or `npm run test:coverage`.
- [`jest.config.js`](jest.config.js) enforces a **100% coverage threshold** (branches, functions, lines, statements) across `src/**/*.js`.
- [`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs on every push/PR to `devel` and `main`:
  - **`test`** — installs dependencies with `npm ci` (Node version pinned via `.nvmrc`) and runs `npm run test:coverage`.
  - **`docker`** — (after `test` passes) builds the Docker image to confirm it builds successfully.

## Documentation

The OpenAPI specification at [`src/api/openapi.yaml`](src/api/openapi.yaml) is the authoritative reference for every endpoint, request body, and response shape. When the service is running, the same spec is rendered as interactive documentation at `/api-docs` (Swagger UI).

For a deeper technical walkthrough of the codebase — architecture, request/data flow, module-by-module internals, configuration precedence, security/error-handling behavior, and how to safely extend the service — see the **[DeepWiki](docs/README.md)**.

## Contributing

There is no `CONTRIBUTING.md` in this repository yet. In the meantime:

1. Clone the repository and create a branch for your change.
2. Install dependencies with `npm install`.
3. Make your changes, adding or updating tests under `tests/unit`.
4. Run `npm run test:coverage` and ensure it passes — coverage must remain at 100%.
5. Open a pull request against `devel` or `main`; both branches trigger the CI workflow in `.github/workflows/ci.yml`.

## License

This project is licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0). See the [`LICENSE`](LICENSE) file for the full text.
