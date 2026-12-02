// Require a scope in the token verified by jwtAuth (req.auth). Scopes may be
// `{ scope, venue_group_id }` objects or plain strings.
function requireScope(scope) {
  return function checkScope(req, res, next) {
    const scopes = req.auth && Array.isArray(req.auth.scopes) ? req.auth.scopes : [];
    const names = scopes.map((s) => (s && s.scope) || s);
    if (names.includes(scope)) {
      return next();
    }
    return res.status(403).json({ code: 403, message: 'user does not have the permission' });
  };
}

module.exports = requireScope;
