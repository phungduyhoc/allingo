// ESLint cho apps/mobile: cấu hình dùng chung + react-hooks (plugin lấy từ apps/web qua workspace không được – khai báo tối thiểu)
import { baseConfig } from '@allingo/config/eslint/base';

export default [
  ...baseConfig,
  { ignores: ['.expo/**', '.expo-export/**', 'babel.config.js', 'metro.config.js', 'jest.config.js', 'eslint.config.mjs'] },
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      // RN: require() ảnh/tài nguyên tĩnh hợp lệ
      '@typescript-eslint/no-require-imports': 'off',
    },
  },
];
