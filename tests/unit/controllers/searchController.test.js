const { createMockSearchClient } = require('../mocks/mockSearchClient');

const mockClient = createMockSearchClient();

jest.mock('../../../src/config/elasticsearch-config', () => ({
  client: mockClient,
}));

jest.mock('../../../src/utils/logger', () => ({
  info: jest.fn(),
  error: jest.fn(),
}));

const {
  searchQuery,
  buildElasticsearchQuery,
  getOperator,
  getComparisonOperator,
} = require('../../../src/controllers/searchController');
const logger = require('../../../src/utils/logger');
const { mockRequest, mockResponse } = require('../mocks/testHelpers');

function rule(field, operator, value) {
  return { field, operator, value };
}

describe('getOperator', () => {
  test.each([
    ['=', 'match_wildcard'],
    ['==', 'match'],
    ['>', 'range'],
    ['>=', 'range'],
    ['<', 'range'],
    ['<=', 'range'],
    ['!=', 'not_match_wildcard'],
    ['!==', 'not_match'],
    ['unknown', 'match'],
  ])('maps %s to %s', (input, expected) => {
    expect(getOperator(input)).toBe(expected);
  });
});

describe('getComparisonOperator', () => {
  test.each([
    ['>', 'gt'],
    ['>=', 'gte'],
    ['<', 'lt'],
    ['<=', 'lte'],
    ['==', ''],
  ])('maps %s to %s', (input, expected) => {
    expect(getComparisonOperator(input)).toBe(expected);
  });
});

describe('buildElasticsearchQuery', () => {
  test('returns null when pattern is falsy', () => {
    expect(buildElasticsearchQuery(null)).toBeNull();
    expect(buildElasticsearchQuery(undefined)).toBeNull();
  });

  test('uses "must" for AND and "should" for other conditions', () => {
    const andQuery = buildElasticsearchQuery({
      condition: 'AND',
      rules: [rule('name', '==', 'x')],
    });
    expect(andQuery.bool).toHaveProperty('must');

    const orQuery = buildElasticsearchQuery({
      condition: 'OR',
      rules: [rule('name', '==', 'x')],
    });
    expect(orQuery.bool).toHaveProperty('should');
  });

  test('builds a match query for ==', () => {
    const query = buildElasticsearchQuery({
      condition: 'AND',
      rules: [rule('name', '==', 'hello')],
    });
    expect(query.bool.must[0]).toEqual({
      bool: {
        should: [{ match: { name: { query: 'hello' } } }],
        minimum_should_match: 1,
      },
    });
  });

  test('builds a wildcard query for = (default operator branch)', () => {
    const query = buildElasticsearchQuery({
      condition: 'AND',
      rules: [rule('name', '=', 'hello')],
    });
    expect(query.bool.must[0]).toEqual({
      bool: {
        should: [
          {
            wildcard: {
              name: {
                value: '*hello*',
                boost: 1.0,
                rewrite: 'constant_score',
                case_insensitive: true,
              },
            },
          },
        ],
        minimum_should_match: 1,
      },
    });
  });

  test('builds a range query for comparison operators', () => {
    const query = buildElasticsearchQuery({
      condition: 'AND',
      rules: [rule('age', '>=', 18)],
    });
    expect(query.bool.must[0]).toEqual({
      range: { age: { gte: 18 } },
    });
  });

  test('builds a must_not wildcard query for !=', () => {
    const query = buildElasticsearchQuery({
      condition: 'AND',
      rules: [rule('name', '!=', 'bad')],
    });
    expect(query.bool.must[0]).toEqual({
      bool: {
        must_not: [
          {
            wildcard: {
              name: {
                value: '*bad*',
                boost: 1.0,
                rewrite: 'constant_score',
                case_insensitive: true,
              },
            },
          },
        ],
      },
    });
  });

  test('builds a must_not match query for !==', () => {
    const query = buildElasticsearchQuery({
      condition: 'AND',
      rules: [rule('name', '!==', 'bad')],
    });
    expect(query.bool.must[0]).toEqual({
      bool: {
        must_not: [{ match: { name: { query: 'bad' } } }],
      },
    });
  });

  test('splits comma-separated fields into multiple conditions', () => {
    const query = buildElasticsearchQuery({
      condition: 'OR',
      rules: [rule('title, body', '==', 'x')],
    });
    expect(query.bool.should[0].bool.should).toHaveLength(2);
    expect(query.bool.should[0].bool.should[0].match).toHaveProperty('title');
    expect(query.bool.should[0].bool.should[1].match).toHaveProperty('body');
  });

  test('recurses into nested rule groups', () => {
    const query = buildElasticsearchQuery({
      condition: 'AND',
      rules: [
        {
          condition: 'OR',
          rules: [rule('name', '==', 'a')],
        },
      ],
    });
    expect(query.bool.must[0].bool).toHaveProperty('should');
  });
});

describe('searchQuery', () => {
  const searchHits = {
    hits: {
      total: { value: 2 },
      hits: [
        { _id: '1', _source: { name: 'a' } },
        { _id: '2', _source: { name: 'b' } },
      ],
    },
  };

  test('expands "all" index into the configured index list', async () => {
    const req = mockRequest({
      body: {
        queryBuilderParams: { condition: 'AND', rules: [rule('name', '==', 'a')] },
        limit: 10,
        offset: 0,
        index: 'all',
      },
    });
    const res = mockResponse();
    mockClient.search.mockResolvedValue(searchHits);

    await searchQuery(req, res);

    expect(mockClient.search).toHaveBeenCalledWith(
      expect.objectContaining({
        index: ['procedure_element', 'element'],
        from: 0,
        size: 10,
      })
    );
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      results: [
        { id: '1', name: 'a' },
        { id: '2', name: 'b' },
      ],
      total: 2,
    });
  });

  test('uses the provided index when not "all"', async () => {
    const req = mockRequest({
      body: {
        queryBuilderParams: null,
        limit: 5,
        offset: 10,
        index: 'element',
      },
    });
    const res = mockResponse();
    mockClient.search.mockResolvedValue(searchHits);

    await searchQuery(req, res);

    expect(mockClient.search).toHaveBeenCalledWith(
      expect.objectContaining({
        index: 'element',
        body: { query: null },
        from: 10,
        size: 5,
      })
    );
  });

  test('returns 500 when the search fails', async () => {
    const req = mockRequest({
      body: {
        queryBuilderParams: { condition: 'AND', rules: [] },
        limit: 10,
        offset: 0,
        index: 'element',
      },
    });
    const res = mockResponse();
    mockClient.search.mockRejectedValue(new Error('boom'));

    await searchQuery(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({
      message: expect.stringContaining('Error searching data in search'),
    });
    expect(logger.error).toHaveBeenCalled();
  });
});
