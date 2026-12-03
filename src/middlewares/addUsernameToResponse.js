// Expose the caller's username to the controllers. The token was already
// verified (RS256) by jwtAuth, which stores its claims in req.auth.
function addUsernameToResponse(req, res, next) {
  if (req.auth) {
    res.locals.username = req.auth.username;
  }
  next();
}

module.exports = addUsernameToResponse;
