// express-jwt requires a non-empty secret at construction time.
process.env.PUBLIC_PEM = 'test-public-key';

const jwtAuth = require('../../../src/middlewares/jwtAuth');

describe('jwtAuth middleware', () => {
  test('exports a configured express-jwt middleware function', () => {
    expect(typeof jwtAuth).toBe('function');
    // express-jwt middleware has the (req, res, next) signature.
    expect(jwtAuth.length).toBe(3);
  });
});
