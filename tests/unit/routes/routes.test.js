jest.mock('../../../src/config/elasticsearch-config', () => ({
  client: {},
  initElasticsearch: jest.fn(),
}));

jest.mock('../../../src/utils/logger', () => ({
  info: jest.fn(),
  error: jest.fn(),
}));

function routePaths(router) {
  return router.stack
    .filter((layer) => layer.route)
    .map((layer) => ({
      path: layer.route.path,
      methods: Object.keys(layer.route.methods),
    }));
}

describe('route modules', () => {
  test('healthRoutes registers GET /health', () => {
    const router = require('../../../src/routes/healthRoutes');
    expect(routePaths(router)).toEqual([
      { path: '/health', methods: ['get'] },
    ]);
  });

  test('searchRoutes registers POST /search', () => {
    const router = require('../../../src/routes/searchRoutes');
    expect(routePaths(router)).toEqual([
      { path: '/search', methods: ['post'] },
    ]);
  });

  test('queryBuilderRoutes registers the CRUD endpoints', () => {
    const router = require('../../../src/routes/queryBuilderRoutes');
    expect(routePaths(router)).toEqual([
      { path: '/querybuilders', methods: ['get'] },
      { path: '/querybuilders/:id', methods: ['get'] },
      { path: '/querybuilders', methods: ['post'] },
      { path: '/querybuilders/:id', methods: ['delete'] },
    ]);
  });
});
