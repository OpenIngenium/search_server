// Factory for a fully mocked Elasticsearch client.
// Every method is a jest.fn so tests can configure resolved/rejected values.

function createMockSearchClient() {
  return {
    info: jest.fn(),
    search: jest.fn(),
    index: jest.fn(),
    delete: jest.fn(),
    indices: {
      get: jest.fn(),
      create: jest.fn(),
      putMapping: jest.fn(),
      putSettings: jest.fn(),
    },
  };
}

module.exports = {
  createMockSearchClient,
};
