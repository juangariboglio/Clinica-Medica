// FLAT CONFIG (ESLint 10). Sustituye a .eslintrc.cjs, que ESLint 10 ya no lee.
// Equivale a env browser + es2021 + eslint:recommended sobre los ficheros JS/JSX.
import js from '@eslint/js';
import globals from 'globals';

export default [
  {
    ignores: ['dist/**', 'node_modules/**'],
  },
  {
    ...js.configs.recommended,
    files: ['**/*.{js,jsx,mjs,cjs}'],
    languageOptions: {
      ecmaVersion: 2021,
      sourceType: 'module',
      globals: {
        ...globals.browser,
      },
    },
  },
];
