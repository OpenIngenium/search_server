const CONFIG_PATH = '../../../src/config/app-config';

describe('app-config', () => {
  const ORIGINAL_ENV = process.env;

  beforeEach(() => {
    jest.resetModules();
    process.env = { ...ORIGINAL_ENV };
    delete process.env.PORT;
    delete process.env.PUBLIC_PEM;
    delete process.env.ELASTIC_SEARCH_HOST;
    delete process.env.INDEX_MAPPING_TOTAL_FIELDS_LIMIT;
    delete process.env.INDEX_MAX_RESULT_WINDOW;
  });

  afterEach(() => {
    process.env = ORIGINAL_ENV;
  });

  test('uses defaults when no environment variables are set', () => {
    const config = require(CONFIG_PATH);

    expect(config.PORT).toBe(3025);
    expect(config.API_VERSION).toBe('v1');
    expect(config.public_pem).toBe('');
    expect(config.ELASTIC_SEARCH_HOST).toBe('http://127.0.0.1:19200');
    expect(config.index_mapping_total_fields_limit).toBe(20000);
    expect(config.index_max_result_window).toBe(20000000);
    expect(config.elastic_search_indices).toEqual([
      'syncdata',
      'querybuilder',
      'element',
      'procedure_element',
    ]);
  });

  test('reads valid values from environment variables', () => {
    process.env.PORT = '8080';
    process.env.PUBLIC_PEM = 'my-public-key';
    process.env.ELASTIC_SEARCH_HOST = 'http://elastic:9200';
    process.env.INDEX_MAPPING_TOTAL_FIELDS_LIMIT = '500';
    process.env.INDEX_MAX_RESULT_WINDOW = '1000';

    const config = require(CONFIG_PATH);

    expect(config.PORT).toBe(8080);
    expect(config.public_pem).toBe('my-public-key');
    expect(config.ELASTIC_SEARCH_HOST).toBe('http://elastic:9200');
    expect(config.index_mapping_total_fields_limit).toBe(500);
    expect(config.index_max_result_window).toBe(1000);
  });

  test('falls back to defaults when numeric environment variables are invalid', () => {
    process.env.PORT = 'not-a-number';
    process.env.INDEX_MAPPING_TOTAL_FIELDS_LIMIT = 'abc';
    process.env.INDEX_MAX_RESULT_WINDOW = 'xyz';

    const config = require(CONFIG_PATH);

    expect(config.PORT).toBe(3025);
    expect(config.index_mapping_total_fields_limit).toBe(20000);
    expect(config.index_max_result_window).toBe(20000000);
  });
});
