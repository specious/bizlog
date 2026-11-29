import js from '@eslint/js'
import solid from 'eslint-plugin-solid'
import globals from 'globals'

// Spelled out, because ESLint only looks at the file types a config names and
// leaves the rest unchecked without a word: a config with no `files` here once
// let every .jsx component through unlinted, syntax errors included.
const files = ['**/*.{js,mjs,jsx}']

export default [
  { ignores: ['dist/**', 'node_modules/**', '.github/**'] },
  { ...js.configs.recommended, files },
  {
    ...solid.configs['flat/recommended'],
    files,
    languageOptions: {
      ...solid.configs['flat/recommended'].languageOptions,
      ecmaVersion: 2023,
      // __APP_BUILD__ is filled in by the build (vite.config.js `define`).
      globals: { ...globals.browser, ...globals.es2021, __APP_BUILD__: 'readonly' },
    },
    rules: {
      ...solid.configs['flat/recommended'].rules,
      // Dead code is worth failing on.
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      // Off for now: it flags the forms reading their props once when they open
      // (an entry to edit, a draft to resume), which is deliberate, and dozens
      // of standing warnings would only hide a new one. Worth an audit one day.
      'solid/reactivity': 'off',
    },
  },
]
