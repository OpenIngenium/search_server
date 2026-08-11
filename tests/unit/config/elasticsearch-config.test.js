const { createMockSearchClient } = require('../mocks/mockSearchClient');

// Shared mock client instance returned by the mocked Client constructor.
const mockClient = createMockSearchClient();

jest.mock('@elastic/elasticsearch', () => ({
  Client: jest.fn(() => mockClient),
}));

jest.mock('../../../src/utils/logger', () => ({
  info: jest.fn(),
  error: jest.fn(),
}));

const config = require('../../../src/config/app-config');
const mappingConfig = require('../../../src/config/mapping-config');
const { client, initElasticsearch } = require('../../../src/config/elasticsearch-config');

class ProcessExitError extends Error {}

describe('elasticsearch-config', () => {
  let exitSpy;
  let logSpy;
  let setTimeoutSpy;

  beforeEach(() => {
    // Reset all client method mocks.
    mockClient.info.mockReset();
    mockClient.indices.get.mockReset();
    mockClient.indices.create.mockReset();
    mockClient.indices.putMapping.mockReset();
    mockClient.indices.putSettings.mockReset();

    // process.exit throws so control flow stops like the real thing.
    exitSpy = jest.spyOn(process, 'exit').mockImplementation((code) => {
      throw new ProcessExitError(`exit:${code}`);
    });
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    // Run scheduled retries immediately instead of waiting.
    setTimeoutSpy = jest
      .spyOn(global, 'setTimeout')
      .mockImplementation((cb) => {
        cb();
        return 0;
      });
  });

  afterEach(() => {
    exitSpy.mockRestore();
    logSpy.mockRestore();
    setTimeoutSpy.mockRestore();
  });

  test('exports the constructed Elasticsearch client', () => {
    expect(client).toBe(mockClient);
  });

  test('connects and skips creation when all indices already exist', async () => {
    mockClient.info.mockResolvedValue({ version: {} });
    mockClient.indices.get.mockResolvedValue({});
    mockClient.indices.putSettings.mockResolvedValue({});

    await initElasticsearch();

    expect(mockClient.info).toHaveBeenCalledTimes(1);
    expect(mockClient.indices.get).toHaveBeenCalledTimes(
      config.elastic_search_indices.length
    );
    expect(mockClient.indices.create).not.toHaveBeenCalled();
    expect(mockClient.indices.putMapping).not.toHaveBeenCalled();
    expect(mockClient.indices.putSettings).toHaveBeenCalledWith({
      index: '_all',
      body: {
        'index.mapping.total_fields.limit': config.index_mapping_total_fields_limit,
        'index.max_result_window': config.index_max_result_window,
      },
    });
  });

  test('creates missing indices and applies the mapping', async () => {
    mockClient.info.mockResolvedValue({});
    mockClient.indices.get.mockRejectedValue(new Error('missing'));
    mockClient.indices.create.mockResolvedValue({});
    mockClient.indices.putMapping.mockResolvedValue({});
    mockClient.indices.putSettings.mockResolvedValue({});

    await initElasticsearch();

    expect(mockClient.indices.create).toHaveBeenCalledTimes(
      config.elastic_search_indices.length
    );
    expect(mockClient.indices.create).toHaveBeenCalledWith({
      index: config.elastic_search_indices[0],
    });
    expect(mockClient.indices.putMapping).toHaveBeenCalledWith({
      index: config.elastic_search_indices[0],
      body: mappingConfig.mappings,
    });
  });

  test('retries connection until info succeeds', async () => {
    mockClient.info
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValue({});
    mockClient.indices.get.mockResolvedValue({});
    mockClient.indices.putSettings.mockResolvedValue({});

    await initElasticsearch();

    expect(mockClient.info).toHaveBeenCalledTimes(2);
    expect(setTimeoutSpy).toHaveBeenCalledTimes(1);
  });

  test('exits when connection never succeeds after max trials', async () => {
    mockClient.info.mockRejectedValue(new Error('down'));

    await expect(initElasticsearch()).rejects.toThrow('exit:1');
    expect(mockClient.info).toHaveBeenCalledTimes(20);
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  test('exits when index creation fails', async () => {
    mockClient.info.mockResolvedValue({});
    mockClient.indices.get.mockRejectedValue(new Error('missing'));
    mockClient.indices.create.mockRejectedValue(new Error('create failed'));

    await expect(initElasticsearch()).rejects.toThrow('exit:1');
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  test('exits when setting the mapping fails', async () => {
    mockClient.info.mockResolvedValue({});
    mockClient.indices.get.mockRejectedValue(new Error('missing'));
    mockClient.indices.create.mockResolvedValue({});
    mockClient.indices.putMapping.mockRejectedValue(new Error('mapping failed'));

    await expect(initElasticsearch()).rejects.toThrow('exit:1');
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  test('exits when updating index settings fails', async () => {
    mockClient.info.mockResolvedValue({});
    mockClient.indices.get.mockResolvedValue({});
    mockClient.indices.putSettings.mockRejectedValue(new Error('settings failed'));

    await expect(initElasticsearch()).rejects.toThrow('exit:1');
    expect(exitSpy).toHaveBeenCalledWith(1);
  });
});
