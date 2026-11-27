import { defineConfig } from 'vitest/config';
import { requireCertRuntime } from './test/helpers/cert-target.js';

const physical = process.env.RUN_REAL_POSTGRES_CERT === 'true';
if (physical) requireCertRuntime();

export default defineConfig({
  test: {
    include: ['test/**/*.{spec,e2e-spec,test}.ts'],
    exclude: [
      '**/node_modules/**', '**/dist/**',
      'test/real-postgres-integration.spec.ts', 'test/real-postgres-vertical-flow.spec.ts',
      ...(!physical ? ['test/real-postgres-*'] : []),
    ],
    globals: true,
    fileParallelism: false,
  },
});
