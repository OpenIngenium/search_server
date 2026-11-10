// express-jwt (loaded transitively via app.js) requires a non-empty secret.
process.env.PUBLIC_PEM = 'test-public-key';

jest.mock('../../src/config/elasticsearch-config', () => ({
  client: {},
  initElasticsearch: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../../src/utils/logger', () => ({
  info: jest.fn(),
  error: jest.fn(),
}));

const fs = require('fs');
const { initElasticsearch } = require('../../src/config/elasticsearch-config');
const logger = require('../../src/utils/logger');
const config = require('../../src/config/app-config');
const { app, loadRoutes, startService } = require('../../src/app');
const { mockResponse } = require('./mocks/testHelpers');

function findErrorHandler() {
  return app._router.stack.find(
    (layer) =>
      layer.handle &&
      layer.handle.length === 4 &&
      /err\.status/.test(layer.handle.toString())
  ).handle;
}

describe('app entry point', () => {
  test('builds an Express app and loads routes on import', () => {
    expect(typeof app).toBe('function');
    expect(typeof loadRoutes).toBe('function');
    // Routes were mounted during import under the API version prefix.
    const mounted = app._router.stack.some(
      (layer) => layer.name === 'router'
    );
    expect(mounted).toBe(true);
  });

  test('startService initializes Elasticsearch then listens', async () => {
    const listenSpy = jest
      .spyOn(app, 'listen')
      .mockImplementation((port, cb) => {
        cb();
        return { close: jest.fn() };
      });

    await startService();

    expect(initElasticsearch).toHaveBeenCalledTimes(1);
    expect(listenSpy).toHaveBeenCalledWith(config.PORT, expect.any(Function));
    expect(logger.info).toHaveBeenCalledWith(
      `Server running on port ${config.PORT}`
    );

    listenSpy.mockRestore();
  });

  test('loadRoutes ignores non-JavaScript files', () => {
    const readdirSpy = jest
      .spyOn(fs, 'readdirSync')
      .mockReturnValue(['README.md', 'notes.txt']);
    const fakeApp = { use: jest.fn() };

    loadRoutes(fakeApp);

    expect(fakeApp.use).not.toHaveBeenCalled();
    readdirSpy.mockRestore();
  });

  describe('error-handling middleware', () => {
    test('responds with the error status and payload', () => {
      const handler = findErrorHandler();
      const res = mockResponse();
      const err = { status: 418, message: 'teapot', errors: ['e1'] };

      handler(err, {}, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(418);
      expect(res.json).toHaveBeenCalledWith({
        message: 'teapot',
        errors: ['e1'],
      });
    });

    test('defaults to 500 when the error has no status', () => {
      const handler = findErrorHandler();
      const res = mockResponse();
      const err = { message: 'oops' };

      handler(err, {}, res, jest.fn());

      expect(res.status).toHaveBeenCalledWith(500);
    });
  });
});
