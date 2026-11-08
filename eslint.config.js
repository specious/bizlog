import js from '@eslint/js'
import solid from 'eslint-plugin-solid'
import globals from 'globals'

export default [
  { ignores: ['dist/**', 'node_modules/**', '.github/**'] },
  js.configs.recommended,
  {
    ...solid.configs['flat/recommended'],
    languageOptions: {
      ...solid.configs['flat/recommended'].languageOptions,
      ecmaVersion: 2023,
      globals: { ...globals.browser, ...globals.es2021 },
    },
    rules: {
      ...solid.configs['flat/recommended'].rules,
      'no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
    },
  },
]
