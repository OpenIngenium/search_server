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
  getAllQueryBuilder,
  getQueryBuilder,
  postQueryBuilder,
  deleteQueryBuilder,
} = require('../../../src/controllers/queryBuilderController');
const logger = require('../../../src/utils/logger');
const { mockRequest, mockResponse } = require('../mocks/testHelpers');

describe('queryBuilderController', () => {
  describe('getAllQueryBuilder', () => {
    test('returns mapped results for the current user', async () => {
      const req = mockRequest();
      const res = mockResponse();
      res.locals.username = 'alice';
      mockClient.search.mockResolvedValue({
        hits: {
          hits: [
            { _id: '1', _source: { name: 'q1' } },
            { _id: '2', _source: { name: 'q2' } },
          ],
        },
      });

      await getAllQueryBuilder(req, res);

      expect(mockClient.search).toHaveBeenCalledWith({
        index: 'querybuilder',
        body: { query: { term: { username: 'alice' } } },
      });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith([
        { id: '1', name: 'q1' },
        { id: '2', name: 'q2' },
      ]);
    });

    test('returns 500 on search error', async () => {
      const req = mockRequest();
      const res = mockResponse();
      res.locals.username = 'alice';
      mockClient.search.mockRejectedValue(new Error('boom'));

      await getAllQueryBuilder(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: expect.stringContaining('Error retrieving data from getAllQueryBuilder'),
      });
      expect(logger.error).toHaveBeenCalled();
    });
  });

  describe('getQueryBuilder', () => {
    test('returns mapped results for a given id', async () => {
      const req = mockRequest({ params: { id: 'abc' } });
      const res = mockResponse();
      mockClient.search.mockResolvedValue({
        hits: { hits: [{ _id: 'abc', _source: { name: 'q' } }] },
      });

      await getQueryBuilder(req, res);

      expect(mockClient.search).toHaveBeenCalledWith({
        index: 'querybuilder',
        body: { query: { match: { _id: 'abc' } } },
      });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith([{ id: 'abc', name: 'q' }]);
    });

    test('returns 500 on search error', async () => {
      const req = mockRequest({ params: { id: 'abc' } });
      const res = mockResponse();
      mockClient.search.mockRejectedValue(new Error('boom'));

      await getQueryBuilder(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: expect.stringContaining('Error retrieving data from getQueryBuilder'),
      });
      expect(logger.error).toHaveBeenCalled();
    });
  });

  describe('postQueryBuilder', () => {
    test('indexes a new query builder and returns 201', async () => {
      const req = mockRequest({
        body: {
          name: 'my-query',
          description: 'desc',
          queryBuilderParams: { condition: 'AND', rules: [] },
        },
      });
      const res = mockResponse();
      res.locals.username = 'bob';
      mockClient.index.mockResolvedValue({ _id: 'new-id' });

      await postQueryBuilder(req, res);

      expect(mockClient.index).toHaveBeenCalledWith({
        index: 'querybuilder',
        body: {
          username: 'bob',
          name: 'my-query',
          description: 'desc',
          queryBuilderParams: { condition: 'AND', rules: [] },
        },
      });
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith({
        id: 'new-id',
        name: 'my-query',
        description: 'desc',
        queryBuilderParams: { condition: 'AND', rules: [] },
      });
    });

    test('returns 500 on index error', async () => {
      const req = mockRequest({ body: { name: 'x' } });
      const res = mockResponse();
      res.locals.username = 'bob';
      mockClient.index.mockRejectedValue(new Error('boom'));

      await postQueryBuilder(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: expect.stringContaining('Error adding data to querybuilder'),
      });
      expect(logger.error).toHaveBeenCalled();
    });
  });

  describe('deleteQueryBuilder', () => {
    test('deletes the document and returns 200', async () => {
      const req = mockRequest({ params: { id: 'del-id' } });
      const res = mockResponse();
      mockClient.delete.mockResolvedValue({});

      await deleteQueryBuilder(req, res);

      expect(mockClient.delete).toHaveBeenCalledWith({
        index: 'querybuilder',
        id: 'del-id',
      });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: 'Deleted successfully',
        id: 'del-id',
      });
    });

    test('returns 500 on delete error', async () => {
      const req = mockRequest({ params: { id: 'del-id' } });
      const res = mockResponse();
      mockClient.delete.mockRejectedValue(new Error('boom'));

      await deleteQueryBuilder(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: expect.stringContaining('Error deleting data from querybuilder'),
      });
      expect(logger.error).toHaveBeenCalled();
    });
  });
});
