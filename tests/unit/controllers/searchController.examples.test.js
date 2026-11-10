// Migrated coverage from the legacy `search_examples/` Python integration
// scripts.
//
// Those scripts talked to a live Elasticsearch instance (localhost:19200) and
// asserted Elasticsearch *server* behavior. Per UNIT_TEST_PLAN.md (Phase 2 &
// "Testing Strategy Shift"), legacy integration-only scripts are retired, and
// the meaningful first-party behavior they demonstrate is covered directly in
// the module that owns it.
//
// The only first-party business logic exercised by those examples is the
// translation of query-builder rules into Elasticsearch Query DSL, owned by
// `buildElasticsearchQuery` / `searchQuery` in searchController.js. Each test
// below documents which example it migrates and asserts that the search server
// produces the same DSL those scripts sent to Elasticsearch by hand.
//
// All Elasticsearch I/O is mocked; no real network calls occur.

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
} = require('../../../src/controllers/searchController');
const { mockRequest, mockResponse } = require('../mocks/testHelpers');

function rule(field, operator, value) {
  return { field, operator, value };
}

function firstClause(pattern) {
  const query = buildElasticsearchQuery(pattern);
  const clause = query.bool.must || query.bool.should;
  return clause[0];
}

describe('search_examples migration', () => {
  // Migrated from: date_example.py, dynamic_mapping_example.py,
  // timezone_example.py — range queries on date fields.
  describe('date range queries (date_example.py / timezone_example.py)', () => {
    test('">=" builds a gte range clause like {range:{start_time:{gte}}}', () => {
      const clause = firstClause({
        condition: 'AND',
        rules: [rule('start_time', '>=', '2023-06-27T19:39:35.947')],
      });
      expect(clause).toEqual({
        range: { start_time: { gte: '2023-06-27T19:39:35.947' } },
      });
    });

    test('"<" builds a lt range clause like {range:{start_time:{lt}}}', () => {
      const clause = firstClause({
        condition: 'AND',
        rules: [rule('start_time', '<', '2023-06-01T19:39:35.947')],
      });
      expect(clause).toEqual({
        range: { start_time: { lt: '2023-06-01T19:39:35.947' } },
      });
    });

    test('"<=" builds an lte range clause (timezone_example gte/lte bound)', () => {
      const clause = firstClause({
        condition: 'AND',
        rules: [rule('start_time', '<=', '2023-07-01T10:00:00.000Z')],
      });
      expect(clause).toEqual({
        range: { start_time: { lte: '2023-07-01T10:00:00.000Z' } },
      });
    });
  });

  // Migrated from: number_example.py, number_example2.py — numeric range/term.
  describe('numeric range queries (number_example.py)', () => {
    test('">" builds a gt range clause on a numeric field', () => {
      const clause = firstClause({
        condition: 'AND',
        rules: [rule('timeout', '>', 3)],
      });
      expect(clause).toEqual({ range: { timeout: { gt: 3 } } });
    });

    test('">=" builds a gte range clause on a numeric field', () => {
      const clause = firstClause({
        condition: 'AND',
        rules: [rule('timeout', '>=', 3)],
      });
      expect(clause).toEqual({ range: { timeout: { gte: 3 } } });
    });

    // number_example.py queries nested dotted paths such as
    // `execution_user_input.timeout` and
    // `execution_user_input.entries.timeout`.
    test('range works on nested dotted field paths', () => {
      const clause = firstClause({
        condition: 'AND',
        rules: [rule('execution_user_input.entries.timeout', '>=', 3)],
      });
      expect(clause).toEqual({
        range: { 'execution_user_input.entries.timeout': { gte: 3 } },
      });
    });
  });

  // Migrated from: index_example.py, step_example.py, query.py — text search.
  describe('text and keyword queries (index_example.py / step_example.py)', () => {
    // step_example.py: term match on nested keyword `...entries.data_path`.
    test('"==" builds a match clause on a nested dotted keyword path', () => {
      const clause = firstClause({
        condition: 'AND',
        rules: [rule('execution_user_input.entries.data_path', '==', 'TZ-A')],
      });
      expect(clause).toEqual({
        bool: {
          should: [
            { match: { 'execution_user_input.entries.data_path': { query: 'TZ-A' } } },
          ],
          minimum_should_match: 1,
        },
      });
    });

    // index_example.py / step_example.py: wildcard partial match, case-insensitive.
    test('"=" builds a case-insensitive wildcard clause (partial match)', () => {
      const clause = firstClause({
        condition: 'AND',
        rules: [rule('state_name', '=', 'orth')],
      });
      expect(clause).toEqual({
        bool: {
          should: [
            {
              wildcard: {
                state_name: {
                  value: '*orth*',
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

    // query.py searches a single value across a field; comma-separated fields
    // fan out into a should/minimum_should_match group.
    test('comma-separated fields fan out into multiple match clauses', () => {
      const clause = firstClause({
        condition: 'OR',
        rules: [rule('title, status', '==', 'PASS')],
      });
      expect(clause.bool.should).toEqual([
        { match: { title: { query: 'PASS' } } },
        { match: { status: { query: 'PASS' } } },
      ]);
      expect(clause.bool.minimum_should_match).toBe(1);
    });
  });

  // Migrated from: number_example.py "bool/filter/range" combining several
  // conditions — an AND group with multiple rules produces a must array.
  describe('compound AND queries (number_example.py bool filter)', () => {
    test('AND group combines multiple rules under "must"', () => {
      const query = buildElasticsearchQuery({
        condition: 'AND',
        rules: [
          rule('timeout', '>=', 0),
          rule('step_type', '==', 'COMMAND'),
        ],
      });
      expect(query.bool.must).toHaveLength(2);
      expect(query.bool.must[0]).toEqual({ range: { timeout: { gte: 0 } } });
      expect(query.bool.must[1].bool.should[0]).toEqual({
        match: { step_type: { query: 'COMMAND' } },
      });
    });
  });

  // End-to-end: the same range payload the Python scripts POSTed to
  // Elasticsearch is what `searchQuery` forwards to the (mocked) ES client.
  describe('searchQuery forwards example-equivalent DSL to Elasticsearch', () => {
    test('date range search sends {query:{bool:{must:[{range}]}}} to ES', async () => {
      const req = mockRequest({
        body: {
          queryBuilderParams: {
            condition: 'AND',
            rules: [rule('start_time', '>=', '2023-06-27T19:39:35.947')],
          },
          limit: 10,
          offset: 0,
          index: 'element',
        },
      });
      const res = mockResponse();
      mockClient.search.mockResolvedValue({
        hits: {
          total: { value: 1 },
          hits: [{ _id: 'guid-102', _source: { start_time: '2023-06-27T19:39:35.947Z' } }],
        },
      });

      await searchQuery(req, res);

      expect(mockClient.search).toHaveBeenCalledWith({
        index: 'element',
        body: {
          query: {
            bool: {
              must: [{ range: { start_time: { gte: '2023-06-27T19:39:35.947' } } }],
            },
          },
        },
        from: 0,
        size: 10,
      });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        results: [{ id: 'guid-102', start_time: '2023-06-27T19:39:35.947Z' }],
        total: 1,
      });
    });
  });
});
