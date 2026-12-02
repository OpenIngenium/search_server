const requireScope = require('../../../src/middlewares/requireScope');
const { mockResponse } = require('../mocks/testHelpers');

function run(auth) {
  const res = mockResponse();
  const next = jest.fn();
  requireScope('basic')({ auth }, res, next);
  return { res, next };
}

describe('requireScope middleware', () => {
  test('allows a token holding the scope as an object', () => {
    const { res, next } = run({ scopes: [{ scope: 'basic', venue_group_id: '' }] });
    expect(next).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
  });

  test('allows a token holding the scope as a string', () => {
    expect(run({ scopes: ['admin', 'basic'] }).next).toHaveBeenCalled();
  });

  test('returns 403 when the scope is missing', () => {
    const { res, next } = run({ scopes: [{ scope: 'author' }] });
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({ code: 403, message: 'user does not have the permission' });
  });

  test('returns 403 when the token has no scopes claim', () => {
    expect(run({ username: 'eve' }).res.status).toHaveBeenCalledWith(403);
  });

  test('returns 403 when there is no verified token', () => {
    expect(run(undefined).res.status).toHaveBeenCalledWith(403);
  });

  test('hasScope reports whether the token holds a scope', () => {
    const auth = { scopes: [{ scope: 'admin' }, 'basic'] };
    expect([requireScope.hasScope(auth, 'admin'), requireScope.hasScope(auth, 'basic'), requireScope.hasScope(auth, 'author'), requireScope.hasScope(undefined, 'admin')])
      .toEqual([true, true, false, false]);
  });
});
