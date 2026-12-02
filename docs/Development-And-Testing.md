# Development & Testing

[← Back to DeepWiki index](README.md) · See also: [Configuration](Configuration.md) · [Contributing & Troubleshooting](Contributing-And-Troubleshooting.md)

## Setup

- **Node.js** `>= 24.0.0` — enforced by `engines.node` in [`package.json`](../package.json); pinned exactly to `24.18.1` in [`.nvmrc`](../.nvmrc) and the [`Dockerfile`](../Dockerfile) base image.
- **Elasticsearch 8.x** reachable at `ELASTIC_SEARCH_HOST` (see [Configuration](Configuration.md)) — required only to actually run the service; the Jest unit suite mocks the Elasticsearch client entirely (see [Test Structure](#test-structure) below) and does not need a live cluster.

```bash
git clone https://github.com/OpenIngenium/search_server.git
cd search_server
npm install
```

## npm Scripts (from `package.json`)

| Script | Command | Purpose |
| --- | --- | --- |
| `npm start` | `node src/app.js` | Runs the service; triggers `startService()` via the `require.main === module` guard in `app.js`. |
| `npm run dev` | `nodemon src/app.js` | Auto-restarts on file changes during local development. |
| `npm test` | `jest` | Runs the full unit suite once. |
| `npm run test:watch` | `jest --watch` | Watch mode. |
| `npm run test:coverage` | `jest --coverage` | Runs tests and enforces the coverage thresholds in `jest.config.js`. |

**No lint, format, or type-check scripts are defined** in `package.json` — this is stated directly rather than assumed to be an oversight, since the repository provides no ESLint/Prettier/TypeScript configuration to infer otherwise.

## Local Development

```bash
export PUBLIC_PEM="$(cat /path/to/public_key.pem)"
export ELASTIC_SEARCH_HOST="http://127.0.0.1:19200"
npm run dev
```

`nodemon` restarts the process on file changes; each restart re-runs the full startup sequence in [Data Flow → Startup / Bootstrap Flow](Data-Flow.md#1-startup--bootstrap-flow), including the Elasticsearch connectivity retry loop.

## Test Structure

Tests live under [`tests/unit/`](../tests/unit) and **mirror the `src/` layout file-for-file**:

```text
tests/unit/
├── app.test.js                       # src/app.js
├── app.security.test.js              # real app on a local port: tokens, scope, index/limit validation, saved-query ownership
├── config/
│   ├── app-config.test.js            # src/config/app-config.js
│   ├── elasticsearch-config.test.js  # src/config/elasticsearch-config.js
│   └── mapping-config.test.js        # src/config/mapping-config.js
├── controllers/
│   ├── healthController.test.js
│   ├── queryBuilderController.test.js
│   ├── searchController.test.js
│   └── searchController.examples.test.js   # migrated from a legacy Python integration suite (see below)
├── middlewares/
│   ├── jwtAuth.test.js
│   ├── addUsernameToResponse.test.js
│   └── requireScope.test.js
├── routes/
│   └── routes.test.js                # asserts each router's registered path/verb table
├── utils/
│   └── logger.test.js
└── mocks/
    ├── mockSearchClient.js           # createMockSearchClient() — jest.fn() stubs for every Client method used
    └── testHelpers.js                # mockRequest()/mockResponse() Express test doubles
```

**Framework:** Jest `^30.0.0`. **Test environment:** `node` (`jest.config.js`). **Test discovery:** `testMatch: ['**/tests/unit/**/*.test.js']`.

**Mocking strategy:** every test that would otherwise hit Elasticsearch mocks `../config/elasticsearch-config` with `jest.mock(...)`, substituting a `createMockSearchClient()` instance (all methods are `jest.fn()`) for the real `@elastic/elasticsearch` client. `src/utils/logger` is likewise mocked in most suites to keep test output quiet and to allow asserting `logger.error`/`logger.info` calls. `tests/unit/mocks/testHelpers.js` provides `mockRequest({body, params, headers, locals})` and `mockResponse()` Express-compatible doubles used across every controller/middleware test.

**`searchController.examples.test.js`** is explicitly documented in its own header comment as a migration of a retired `search_examples/` Python integration-test suite that previously talked to a live Elasticsearch instance on `localhost:19200`. The first-party logic those scripts exercised — rule-tree → Query DSL translation — is now covered directly against `buildElasticsearchQuery`/`searchQuery`, with all Elasticsearch I/O mocked.

## Jest Configuration (`jest.config.js`)

- `collectCoverageFrom: ['src/**/*.js']`.
- `coverageThreshold.global`: **100%** for `branches`, `functions`, `statements`, and `lines`. `npm run test:coverage` (and CI) fails if any of these drop below 100%.
- `coverageReporters: ['text', 'text-summary', 'lcov', 'html']` — an HTML report is written to `coverage/` (git-ignored).
- `clearMocks: true` and `restoreMocks: true` — mock state and implementations are reset between every test automatically.

## Running Tests

```bash
npm test              # single run
npm run test:coverage # single run + coverage enforcement (what CI runs)
npm run test:watch    # watch mode for local iteration
```

## CI/CD

### GitHub Actions — [`.github/workflows/ci.yml`](../.github/workflows/ci.yml)

- **Triggers:** `push` and `pull_request` targeting `devel` or `main`.
- **Concurrency:** one run per `${{ github.workflow }}-${{ github.ref }}` group, with `cancel-in-progress: true` — superseded runs on the same ref are cancelled.
- **Permissions:** `contents: read` only.

| Job | Runs on | Steps |
| --- | --- | --- |
| `test` | `ubuntu-latest` | Checkout (`actions/checkout@v5`) → Setup Node via `actions/setup-node@v5` with `node-version-file: '.nvmrc'` and `cache: 'npm'` → `npm ci` → `npm run test:coverage` |
| `docker` (`needs: test`) | `ubuntu-latest` | Checkout → `docker build -t search_server:${{ github.sha }} .` |

The `docker` job only confirms the image **builds successfully**; it does not push, run, or scan the image, and does not run tests inside the container.

## Debugging

No repository-specific debugging tooling (e.g., a `.vscode/launch.json` or documented `--inspect` script) is present. Standard Node.js debugging applies: `node --inspect src/app.js` or attaching a debugger to the `npm start`/`npm run dev` process. Structured runtime logs are emitted via the `winston` logger (`src/utils/logger.js`) at `info` level to the console; `elasticsearch-config.js` additionally uses raw `console.log` for verbose startup/connection tracing.
