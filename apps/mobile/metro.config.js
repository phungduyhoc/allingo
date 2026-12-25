// Metro cho monorepo pnpm (ADR-0018): Expo SDK 58 tự cấu hình watchFolders/nodeModulesPaths theo workspace; gói dùng chung
// (@allingo/schemas, api-client, i18n, fsrs) đọc từ dist (đã build) qua trường "exports".
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.resolver.unstable_enablePackageExports = true;

module.exports = config;
