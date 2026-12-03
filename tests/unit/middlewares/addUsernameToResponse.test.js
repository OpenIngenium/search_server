const addUsernameToResponse = require('../../../src/middlewares/addUsernameToResponse');
const { mockResponse } = require('../mocks/testHelpers');

describe('addUsernameToResponse middleware', () => {
  test('sets username on res.locals from the verified token claims', () => {
    const res = mockResponse();
    const next = jest.fn();

    addUsernameToResponse({ auth: { username: 'carol' } }, res, next);

    expect(res.locals.username).toBe('carol');
    expect(next).toHaveBeenCalled();
  });

  test('leaves username unset when the request was not authenticated', () => {
    const res = mockResponse();
    const next = jest.fn();

    addUsernameToResponse({}, res, next);

    expect(res.locals.username).toBeUndefined();
    expect(next).toHaveBeenCalled();
  });
});
