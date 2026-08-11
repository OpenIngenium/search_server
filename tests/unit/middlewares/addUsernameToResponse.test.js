jest.mock('jsonwebtoken', () => ({
  verify: jest.fn(),
}));

jest.mock('../../../src/utils/logger', () => ({
  info: jest.fn(),
  error: jest.fn(),
}));

const jwt = require('jsonwebtoken');
const logger = require('../../../src/utils/logger');
const addUsernameToResponse = require('../../../src/middlewares/addUsernameToResponse');
const { mockRequest, mockResponse } = require('../mocks/testHelpers');

describe('addUsernameToResponse middleware', () => {
  test('sets username on res.locals when the token is valid', () => {
    const req = mockRequest({ headers: { Authorization: 'Bearer good-token' } });
    const res = mockResponse();
    const next = jest.fn();
    jwt.verify.mockReturnValue({ username: 'carol' });

    addUsernameToResponse(req, res, next);

    expect(jwt.verify).toHaveBeenCalledWith('good-token', expect.any(String));
    expect(res.locals.username).toBe('carol');
    expect(next).toHaveBeenCalled();
  });

  test('logs an error and continues when the token is invalid', () => {
    const req = mockRequest({ headers: { Authorization: 'Bearer bad-token' } });
    const res = mockResponse();
    const next = jest.fn();
    jwt.verify.mockImplementation(() => {
      throw new Error('invalid token');
    });

    addUsernameToResponse(req, res, next);

    expect(logger.error).toHaveBeenCalled();
    expect(res.locals.username).toBeUndefined();
    expect(next).toHaveBeenCalled();
  });

  test('skips decoding when there is no Authorization header', () => {
    const req = mockRequest();
    const res = mockResponse();
    const next = jest.fn();

    addUsernameToResponse(req, res, next);

    expect(jwt.verify).not.toHaveBeenCalled();
    expect(res.locals.username).toBeUndefined();
    expect(next).toHaveBeenCalled();
  });
});
