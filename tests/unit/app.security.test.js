// End-to-end authorization checks against the real Express app (jwtAuth,
// OpenAPI validation, scope check, controllers) with a fake Elasticsearch
// client and RS256 tokens signed by a throwaway key.
const crypto = require('crypto');
const jwt = require('jsonwebtoken');

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
// jwtAuth reads the key when it is first required.
process.env.PUBLIC_PEM = publicKey.export({ type: 'spki', format: 'pem' });

jest.mock('../../src/config/elasticsearch-config', () => ({
  client: { search: jest.fn(), delete: jest.fn() },
  initElasticsearch: jest.fn(),
}));

jest.mock('../../src/utils/logger', () => ({
  info: jest.fn(),
  error: jest.fn(),
}));

const { client } = require('../../src/config/elasticsearch-config');
const { app } = require('../../src/app');

const RULES = { condition: 'AND', rules: [{ field: 'title', operator: '=', value: 'x' }] };
const ALICE_QUERY = { username: 'alice', name: 'alice query', description: 'd', queryBuilderParams: RULES };

function bearer(claims) {
  return 'Bearer ' + jwt.sign(claims, privateKey, { algorithm: 'RS256', expiresIn: 60 });
}

const BOB = bearer({ username: 'bob', scopes: [{ scope: 'basic', venue_group_id: '' }] });
const ALICE = bearer({ username: 'alice', scopes: ['basic'] });
const EVE = bearer({ username: 'eve', scopes: [{ scope: 'author', venue_group_id: '' }] });

let server;
let base;

beforeAll(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/api/v1`;
});

afterAll(() => new Promise((resolve) => server.close(resolve)));

beforeEach(() => {
  client.search.mockImplementation(async ({ index, body }) => {
    if (index === 'querybuilder') {
      const found = body.query.match._id === 'q-alice';
      return { hits: { hits: found ? [{ _id: 'q-alice', _source: ALICE_QUERY }] : [] } };
    }
    return { hits: { total: { value: 0 }, hits: [] } };
  });
  client.delete.mockResolvedValue({});
});

async function call(method, path, auth, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (auth) headers.Authorization = auth;
  const res = await fetch(base + path, { method, headers, body: body && JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}

function search(auth, overrides = {}) {
  return call('POST', '/search', auth, { queryBuilderParams: RULES, index: 'all', limit: 10, offset: 0, ...overrides });
}

describe('POST /search', () => {
  test('rejects a request without a token', async () => {
    expect((await search(null)).status).toBe(401);
  });

  test('rejects a token without the basic scope', async () => {
    const res = await search(EVE);
    expect(res.status).toBe(403);
    expect(client.search).not.toHaveBeenCalled();
  });

  test.each([
    ['the saved-query index', { index: 'querybuilder' }],
    ['an unknown index', { index: '.security-7' }],
    ['a missing index', { index: undefined }],
    ['a page size over 100', { limit: 101 }],
    ['a negative offset', { offset: -1 }],
  ])('rejects %s with 400', async (_label, overrides) => {
    expect((await search(BOB, overrides)).status).toBe(400);
    expect(client.search).not.toHaveBeenCalled();
  });

  test('runs a normal UI search over both element indexes', async () => {
    const res = await search(BOB);
    expect(res.status).toBe(200);
    expect(client.search).toHaveBeenCalledWith(expect.objectContaining({
      index: ['procedure_element', 'element'], size: 10, from: 0,
    }));
  });

  test("accepts report_server's export request with its extra format field", async () => {
    const res = await search(BOB, { index: 'element', format: 'EXCEL', offset: 20 });
    expect(res.status).toBe(200);
    expect(client.search).toHaveBeenCalledWith(expect.objectContaining({ index: 'element', from: 20 }));
  });
});

describe('saved queries', () => {
  test('lets another user open a saved query by id (shared link)', async () => {
    const res = await call('GET', '/querybuilders/q-alice', BOB);
    expect(res.status).toBe(200);
    expect(res.body[0]).toMatchObject({ id: 'q-alice', username: 'alice' });
  });

  test("does not let another user delete someone's saved query", async () => {
    const res = await call('DELETE', '/querybuilders/q-alice', BOB);
    expect(res.status).toBe(404);
    expect(client.delete).not.toHaveBeenCalled();
  });

  test('rejects saved-query calls without the basic scope', async () => {
    expect((await call('DELETE', '/querybuilders/q-alice', EVE)).status).toBe(403);
    expect((await call('GET', '/querybuilders', EVE)).status).toBe(403);
  });

  test('lets the owner delete their own saved query', async () => {
    const res = await call('DELETE', '/querybuilders/q-alice', ALICE);
    expect(res.status).toBe(200);
    expect(client.delete).toHaveBeenCalledWith({ index: 'querybuilder', id: 'q-alice' });
  });
});

describe('GET /health', () => {
  test('stays public', async () => {
    expect((await call('GET', '/health')).status).toBe(200);
  });
});
