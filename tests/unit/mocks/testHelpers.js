// Reusable Express request/response test doubles.

function mockResponse() {
  const res = {};
  res.locals = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
}

function mockRequest({ body, params, headers, locals } = {}) {
  const headerMap = headers || {};
  const req = {
    body: body || {},
    params: params || {},
    header: jest.fn((name) => headerMap[name]),
  };
  if (locals) {
    req.res = { locals };
  }
  return req;
}

module.exports = {
  mockResponse,
  mockRequest,
};
