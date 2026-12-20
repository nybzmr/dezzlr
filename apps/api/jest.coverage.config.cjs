module.exports = {
  ...require('./jest.integration.config.cjs'),
  testMatch: ['<rootDir>/test/{unit,integration}/**/*.spec.ts'],
  collectCoverage: true,
  collectCoverageFrom: ['src/modules/{auth,payments,payouts,reservations}/**/*.ts'],
  coverageReporters: ['text', 'html', 'json-summary'],
};
