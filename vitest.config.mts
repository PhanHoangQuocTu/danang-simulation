import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const domOnlyTsTests = [
  'src/hooks/**/*.{test,spec}.ts',
  'src/modules/WorldExplorer/**/*.{test,spec}.ts',
  'src/engine/controls/**/*.{test,spec}.ts',
  'src/engine/renderer/**/*.{test,spec}.ts',
  'src/worlds/danang/__tests__/bach-dang.test.ts',
  'src/worlds/danang/__tests__/east-bank.test.ts',
  'src/worlds/danang/__tests__/gis-layer.test.ts',
  'src/worlds/danang/__tests__/nga6.test.ts',
  'src/api/__tests__/refresh-token.test.ts',
];

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    globals: true,
    css: false,
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          environment: 'node',
          include: ['src/**/*.{test,spec}.ts'],
          exclude: domOnlyTsTests,
        },
      },
      {
        extends: true,
        test: {
          name: 'dom',
          environment: 'jsdom',
          setupFiles: ['./tests/setup.ts'],
          include: ['src/**/*.{test,spec}.tsx', ...domOnlyTsTests],
        },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/components/ui/**', 'src/**/*.stories.tsx', 'src/**/*.d.ts', 'src/app/**', 'src/messages/**'],
    },
  },
});
