const logger = require('../../../src/utils/logger');

describe('logger', () => {
  test('is configured at info level with logging helpers', () => {
    expect(logger.level).toBe('info');
    expect(typeof logger.info).toBe('function');
    expect(typeof logger.error).toBe('function');
  });

  test('formats and emits messages without throwing', () => {
    // Silence the console transport so the test output stays clean while
    // still exercising the custom printf format function.
    logger.transports.forEach((t) => {
      t.silent = true;
    });

    expect(() => {
      logger.info('hello world');
      logger.error('something failed');
    }).not.toThrow();

    logger.transports.forEach((t) => {
      t.silent = false;
    });
  });
});
