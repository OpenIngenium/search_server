# Configuration

[← Back to DeepWiki index](README.md) · See also: [Core Components → `app-config.js`](Core-Components.md) · [Development & Testing](Development-And-Testing.md)

The service is configured **entirely through environment variables**, read once in [`src/config/app-config.js`](../src/config/app-config.js) at module-load time. There is no `.env` file loader (no `dotenv` dependency in `package.json`) — variables must already be exported in the process environment (or passed via `docker run -e`) before the process starts.

## Environment Variables

| Variable | Default (if unset/invalid) | Consumed by | Notes |
| --- | --- | --- | --- |
| `PORT` | `3025` | `app.js` (`app.listen`) | `parseInt`'d; falls back to default if `NaN`. |
| `PUBLIC_PEM` | `''` (empty string) | `jwtAuth.js`, `addUsernameToResponse.js` | RSA public key, PEM format, used to verify RS256 JWTs. With the default empty string, `express-jwt` construction still succeeds but no valid token can ever verify — every protected route effectively becomes unusable until this is set. |
| `ELASTIC_SEARCH_HOST` | `http://127.0.0.1:19200` | `elasticsearch-config.js` (`Client` constructor) | Elasticsearch endpoint. |
| `INDEX_MAPPING_TOTAL_FIELDS_LIMIT` | `20000` | `elasticsearch-config.js` (`putSettings`) | Applied as `index.mapping.total_fields.limit` on **all** indices (`_all`), not only the four managed ones. `parseInt`'d; falls back if `NaN`. |
| `INDEX_MAX_RESULT_WINDOW` | `20000000` | `elasticsearch-config.js` (`putSettings`) | Applied as `index.max_result_window`, also on `_all`. `parseInt`'d; falls back if `NaN`. |

**Precedence:** environment variable → parsed/validated value → hard-coded default if the variable is absent or fails `parseInt` (produces `NaN`). There are no other configuration sources (no config files, no CLI flags, no `.env`).

**Loading model:** `app-config.js` builds and exports a single `config` object the first time it is `require()`'d; because Node caches modules, subsequent `require('./config/app-config')` calls anywhere in the process return the same object without re-reading `process.env`. Changing environment variables after the process has started has no effect.

## Non-Environment-Driven ("Hard-Coded") Configuration

These are fixed in source and not currently exposed as environment variables:

- **API base path/version:** `/api/${config.API_VERSION}` where `config.API_VERSION = 'v1'` — see `app.js` `loadRoutes()`.
- **Managed Elasticsearch indices:** `config.elastic_search_indices = ['syncdata', 'querybuilder', 'element', 'procedure_element']` in `app-config.js`.
- **Shared field mapping:** [`src/config/mapping-config.js`](../src/config/mapping-config.js) — applied identically to every managed index (see [Core Components → `mapping-config.js`](Core-Components.md) for the field list and the wildcard dynamic template).
- **JWT algorithm:** hard-coded to `RS256` in `jwtAuth.js` (`algorithms: ['RS256']`).
- **Unauthenticated paths:** hard-coded regex/path list in `jwtAuth.js` (`/^\/api-docs\/?.*/` and `/api/v1/health`).
- **Elasticsearch retry policy:** `maxTrials = 20`, `5000`ms delay between attempts — hard-coded constants inside `initElasticsearch()`.
- **CORS policy:** `cors()` is called with no options, which enables the permissive default (reflects the request's `Origin`, allows credentials to be negotiated per the `cors` package defaults). Not currently configurable via environment variables.
- **Logging:** `winston` logger level (`info`) and format are hard-coded in `src/utils/logger.js`; not environment-configurable.

## Docker

[`Dockerfile`](../Dockerfile) builds from `node:24.18.1`, runs `npm install`, copies the repository, exposes port `3025`, and runs `npm start`. Environment variables are passed at `docker run` time:

```bash
docker build -t search_server .
docker run -p 3025:3025 \
  -e PUBLIC_PEM="$(cat /path/to/public_key.pem)" \
  -e ELASTIC_SEARCH_HOST="http://host.docker.internal:19200" \
  search_server
```

The exposed port (`3025`) matches the `PORT` default but is not automatically kept in sync — if `PORT` is overridden via `-e PORT=...`, the `EXPOSE`/`-p` mapping in the Dockerfile/run command must be updated to match, since `EXPOSE 3025` is a static Dockerfile instruction.

## Minimal Required Configuration to Start Successfully

Based strictly on what the code checks at startup:

1. `ELASTIC_SEARCH_HOST` reachable (or the default `http://127.0.0.1:19200` is reachable) — otherwise `initElasticsearch()` exhausts its retries and the process exits.
2. `PUBLIC_PEM` set to a real RSA public key if any protected endpoint needs to be usable — the server will still start and serve `/health` and `/api-docs` with `PUBLIC_PEM` unset, but every other route will reject all bearer tokens.

`PORT`, `INDEX_MAPPING_TOTAL_FIELDS_LIMIT`, and `INDEX_MAX_RESULT_WINDOW` are optional; their defaults are usable out of the box.
