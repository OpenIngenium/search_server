# Data Flow

[← Back to DeepWiki index](README.md) · See also: [Architecture](Architecture.md) · [Core Components](Core-Components.md) · [API Reference](Api-Reference.md)

This page traces the major workflows from input to output, using the implementation's own terminology.

## 1. Startup / Bootstrap Flow

```text
node src/app.js
→ require('./app') builds `app`, wires middleware, calls loadRoutes(app)
→ startService()
  → initElasticsearch()
      → retry client.info() up to 20x / 5s apart (process.exit(1) if exhausted)
      → for each of [syncdata, querybuilder, element, procedure_element]:
          indices.get(index) → if missing: indices.create(index) → indices.putMapping(index, mappingConfig.mappings)
          (process.exit(1) on any failure)
      → indices.putSettings('_all', { mapping.total_fields.limit, max_result_window })
        (process.exit(1) on failure)
  → app.listen(config.PORT) → logger.info('Server running on port <PORT>')
```

See [Architecture → Startup / Bootstrap Sequence](Architecture.md#startup--bootstrap-sequence) for the sequence diagram and [Core Components → `elasticsearch-config.js`](Core-Components.md) for per-step detail.

## 2. Request Lifecycle (Every HTTP Request)

```text
Client request
→ bodyParser.json()            (parses JSON body onto req.body)
→ cors()                       (adds permissive CORS headers; no options configured)
→ jwtAuth                      (express-jwt; verifies RS256 signature against PUBLIC_PEM;
                                 skipped for /api-docs/* and /api/v1/health;
                                 sets req.auth on success, calls next(err) on failure)
→ addUsernameToResponse        (copies req.auth.username to res.locals.username; no second verify)
→ OpenApiValidator.middleware  (validates request against openapi.yaml; calls next(err) on failure)
→ [error handler is registered here but only reachable by next(err) from the four steps above]
→ /api-docs  → swagger-ui-express
→ /api/v1/*  → router (loadRoutes) → requireScope('basic') (403 if missing; not on /health)
               → controller → Elasticsearch client → JSON response
```

See [Security & Error Handling](Security-And-Error-Handling.md) for exactly which failures the error handler can and cannot catch, and why.

## 3. Search Request Flow

End-to-end path for `POST /api/v1/search`, in the implementation's own terms:

```text
Input:  { queryBuilderParams, index, limit, offset }  (req.body)
→ Validation:      OpenApiValidator: queryBuilderParams and index required;
                     index ∈ {all, procedure_element, element}; limit 1–100; offset ≥ 0 (else 400)
→ Scope:           requireScope('basic') (else 403)
→ Index resolution: index === 'all' ? ['procedure_element', 'element'] : index
→ Translation:      buildElasticsearchQuery(queryBuilderParams)
                       - condition AND → bool.must / OR → bool.should
                       - leaf rule → getOperator(operator) selects wildcard / match / range / must_not clause
                       - comma-separated `field` fans out into multiple should-clauses
                       - nested {condition, rules} groups recurse
→ Execution:        client.search({ index, body: { query }, from: offset, size: limit })
→ Transformation:   body.hits.hits.map(hit => ({ id: hit._id, ...hit._source }))
→ Output:           res.status(200).json({ results, total: body.hits.total.value })
                     (or 500 { message } on any thrown error, logged via logger.error)
```

```mermaid
flowchart TD
    A["POST /api/v1/search<br/>{queryBuilderParams, index, limit, offset}"] --> B[searchController.searchQuery]
    B --> C["buildElasticsearchQuery(queryBuilderParams)"]
    C -->|condition = AND| D[bool.must]
    C -->|condition = OR / other| E[bool.should]
    C -->|nested group| C
    D --> F["client.search({index, body:{query}, from, size})"]
    E --> F
    F --> G[(Elasticsearch)]
    G --> H["hits.hits.map(hit => {id, ...hit._source})"]
    H --> I["200 {results, total: hits.total.value}"]
    F -.throws.-> J["500 {message} + logger.error"]
```

## 4. Query Builder CRUD Flow

```text
Save:    POST /api/v1/querybuilders {name, description, queryBuilderParams}
         → username = res.locals.username
         → client.index({index:'querybuilder', body:{username, name, description, queryBuilderParams}})
         → 201 {id, name, description, queryBuilderParams}

List:    GET /api/v1/querybuilders
         → client.search({index:'querybuilder', body:{query:{term:{username}}}})
         → 200 [{id, ...source}, ...]   (scoped to the caller's username)

Get:     GET /api/v1/querybuilders/:id
         → client.search({index:'querybuilder', body:{query:{match:{_id:id}}}})
         → 200 [{id, ...source}, ...]   (not scoped by username: shared links)

Delete:  DELETE /api/v1/querybuilders/:id
         → client.search({index:'querybuilder', body:{query:{match:{_id:id}}}})
         → 404 {code:404, message:'Query builder not found'}   (missing, or not the caller's)
         → else client.delete({index:'querybuilder', id})
         → 200 {message:'Deleted successfully', id}
```

All four require the `basic` scope. See [API Reference](Api-Reference.md#get-apiv1querybuildersid) for why get-by-id is open to other users.

## 5. Authentication Flow

The token is verified once by `jwtAuth`; later steps reuse `req.auth`:

```mermaid
sequenceDiagram
    participant C as Client
    participant J as jwtAuth (express-jwt)
    participant U as addUsernameToResponse
    participant O as OpenApiValidator
    participant S as requireScope
    participant Ctl as Controller

    C->>J: Request with Authorization header (bearer token)
    alt path matches /api-docs/* or is /api/v1/health
        J->>U: skipped (unless-list match), next()
    else protected path
        J->>J: expressjwt verify RS256 against config.public_pem
        alt token missing/invalid
            J-->>C: next(err) → caught by app.js error handler → 401-ish status from err.status
        else token valid
            J->>J: sets req.auth = decoded payload
            J->>U: next()
        end
    end
    U->>U: res.locals.username = req.auth.username (if req.auth is set)
    U->>O: next()
    O->>O: validate request body/params against openapi.yaml
    O->>S: next()
    S->>S: requireScope('basic'): 403 unless req.auth.scopes has basic (not on /health)
    S->>Ctl: next()
    Ctl->>Ctl: reads res.locals.username where applicable (queryBuilder list/save/delete)
```

Details: [Security & Error Handling → JWT Verification](Security-And-Error-Handling.md#jwt-verification).
