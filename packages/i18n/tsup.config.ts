import { defineConfig } from 'tsup';
export default defineConfig({
  // Đợt 5: entry `locales` riêng (không JSON) cho code client
  entry: ['src/index.ts', 'src/locales.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  sourcemap: true,
  clean: true,
  target: 'es2022',
  treeshake: true,
});
