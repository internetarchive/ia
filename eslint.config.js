// used for lint-checking JS
// (modeled after https://github.com/internetarchive/dyno/blob/main/eslint.config.js)

import js from '@eslint/js'
import stylistic from '@stylistic/eslint-plugin'
import compat from 'eslint-plugin-compat'
import noFloatingPromise from 'eslint-plugin-no-floating-promise'
import importPlugin from 'eslint-plugin-import-x'
import globals from 'globals'

export default [
  { // global ignores MUST be their own object, first, with nothing else
    ignores: [
      '**/*.min.js',
      '**/node_modules/**',
      '**/coverage/**',
    ],
  },

  js.configs.recommended,

  stylistic.configs.customize({
    indent: 2,
    quotes: 'single',
    semi: false,
    arrowParens: true,
    braceStyle: '1tbs',
    commaDangle: 'always-multiline',
  }),

  {
    plugins: {
      compat,
      'no-floating-promise': noFloatingPromise,
      import: importPlugin,
    },

    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.browser,
        Deno: false,
      },
    },

    rules: {
      // we use deno, and `import from 'https://..'` is fine
      'import/no-unresolved': 'off',
      'import/extensions': 'off', // allow `import .. from '.js'` (.js suffix) in JS files
      'import/no-cycle': 'off', // it's ok to have cycles with ES Modules and import
      'import/no-duplicates': 'error',
      'import/first': 'error',

      // make sure all used JS compatible with 90%+ of currently used browsers a la caniuse.com
      // (uses `browserslist` from package.json)
      'compat/compat': 'error',

      'no-floating-promise/no-floating-promise': 2, // suuuuuuper useful

      // =========================================================
      // STYLE OVERRIDES (on top of stylistic.configs.customize)
      // =========================================================
      '@stylistic/max-len': ['error', 100, 2, {
        ignoreUrls: true,
        ignoreComments: false,
        ignoreRegExpLiterals: true,
        ignoreStrings: true,
        ignoreTemplateLiterals: true,
      }],
      '@stylistic/max-statements-per-line': ['error', { max: 2 }],
      '@stylistic/no-multi-spaces': 'off', // allow: x  = 3 (lining up multiple lines by column)
      '@stylistic/key-spacing': ['error', { mode: 'minimum' }], // allow column-aligning values
      '@stylistic/operator-linebreak': 'off',
      '@stylistic/no-multiple-empty-lines': [2, { max: 2 }],
      '@stylistic/nonblock-statement-body-position': 'off',
      '@stylistic/quote-props': ['error', 'as-needed'],
      '@stylistic/quotes': ['error', 'single', { avoidEscape: true }],
      '@stylistic/indent': ['error', 2, {
        CallExpression: { arguments: 'first' },
        ArrayExpression: 'first',
        FunctionDeclaration: { parameters: 'first' },
        FunctionExpression: { body: 1, parameters: 2 },
      }],

      // =========================================================
      // LOGIC / QUALITY
      // =========================================================
      camelcase: 'off', // allow snake_case var names if dev desires
      curly: 'off', // author discretion on braces around one-liners or same-liners
      // allow ++ or -- at the end of a for() loop
      'no-plusplus': ['error', { allowForLoopAfterthoughts: true }],
      // allow for (x of array)  and  for (key in obj)  and  for (val in array)
      'no-restricted-syntax': ['error', 'LabeledStatement', 'WithStatement'],
      'no-restricted-globals': ['off', 'location'],
      'no-use-before-define': ['error', { functions: false, classes: true, variables: true }],
      'no-unused-vars': ['error', {
        vars: 'all',
        args: 'after-used',
        ignoreRestSiblings: true,
        varsIgnorePattern: '^_',
        argsIgnorePattern: '^_',
        caughtErrorsIgnorePattern: '^_',
      }],
      'no-shadow': ['error', { hoist: 'functions' }],
      'no-var': 'error',
      'prefer-const': ['error', { destructuring: 'any', ignoreReadBeforeAssign: true }],
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'prefer-template': 'error',
      'no-promise-executor-return': 'error',
    },
  },
]
