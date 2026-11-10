const { checkHealth } = require('../../../src/controllers/healthController');
const { mockRequest, mockResponse } = require('../mocks/testHelpers');

describe('healthController.checkHealth', () => {
  test('responds with 200 and an OK status payload', async () => {
    const req = mockRequest();
    const res = mockResponse();

    await checkHealth(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      status: 'OK',
      message: 'Service is running',
    });
  });
});
