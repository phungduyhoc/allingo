/** Jest (jest-expo) – unit/component test cho app mobile; gói @allingo/* lấy từ dist (ESM) → transform qua babel-preset-expo */
module.exports = {
  preset: 'jest-expo',
  // Runner CI chậm: test render đầu tiên phải transform cả react-native, vượt mức mặc định 5 giây
  testTimeout: 30_000,
  testMatch: ['<rootDir>/test/**/*.test.ts?(x)'],
  setupFiles: ['<rootDir>/jest.setup.ts'],
  moduleNameMapper: { '^@/(.*)$': '<rootDir>/src/$1' },
  transformIgnorePatterns: ['node_modules/(?!(?:.pnpm/[^/]+/node_modules/)?((jest-)?react-native|@react-native(-community)?|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|@allingo/.*|openapi-fetch|use-intl|intl-messageformat|@formatjs/.*|zod))'],
};
