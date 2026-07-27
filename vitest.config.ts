import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    testTimeout: 10000,
    coverage: {
      provider: 'v8',
      include: ['src/**'],
      reporter: ['text', 'lcov'],
      // 初始阈值基于当前覆盖率设定（lines 现状约 33%，branches 约 78%），
      // 略低于现状以避免阻断 CI；branches 已达 70% 目标，lines 逐步提升至 70%。
      thresholds: {
        lines: 30,
        branches: 70
      }
    }
  }
});
