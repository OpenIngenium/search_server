// Require a scope in the token verified by jwtAuth (req.auth). Scopes may be
// `{ scope, venue_group_id }` objects or plain strings.
function hasScope(auth, scope) {
  const scopes = auth && Array.isArray(auth.scopes) ? auth.scopes : [];
  return scopes.map((s) => (s && s.scope) || s).includes(scope);
}

function requireScope(scope) {
  return function checkScope(req, res, next) {
    if (hasScope(req.auth, scope)) {
      return next();
    }
    return res.status(403).json({ code: 403, message: 'user does not have the permission' });
  };
}

module.exports = requireScope;
module.exports.hasScope = hasScope;
