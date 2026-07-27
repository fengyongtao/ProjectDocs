import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

export default tseslint.config(
  {
    ignores: [
      'out/**',
      'dist/**',
      'build/**',
      'node_modules/**',
      'coverage/**',
      '.vitest/**',
      '.worktrees/**',
      '.superpowers/**',
      '.superdesign/**',
      '.qoder/**',
      'marketing/**',
      'docs/**'
    ]
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.node,
        ...globals.browser
      }
    },
    rules: {
      // 未使用变量降级为警告，允许 _ 前缀显式忽略
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      // 该项目在 IPC/工具结果等处存在受控的动态类型，暂不强制
      '@typescript-eslint/no-explicit-any': 'off',
      // 文件名/路径清洗需要匹配控制字符（\x00-\x1f），属有意为之
      'no-control-regex': 'off',
      // 测试用例按字面量断言 CSS 多空格输出，多空格属有意为之
      'no-regex-spaces': 'off'
    }
  },
  {
    // React Hooks 规则仅作用于渲染层（React UI 所在目录）
    files: ['src/renderer/**/*.{ts,tsx}'],
    plugins: {
      'react-hooks': reactHooks
    },
    rules: {
      // Hooks 调用顺序错误属真实缺陷，按错误拦截
      'react-hooks/rules-of-hooks': 'error',
      // 依赖数组遗漏降级为警告，允许在个别场景以行内注释显式豁免
      'react-hooks/exhaustive-deps': 'warn'
    }
  }
);
