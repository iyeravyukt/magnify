const html = require('eslint-plugin-html');
const globals = require('globals');
const js = require('@eslint/js');

module.exports = [
  { ignores: ['node_modules/**', 'test-results/**'] },
  {
    // Inline <script> blocks in the site pages.
    files: ['**/*.html'],
    plugins: { html },
    languageOptions: { ecmaVersion: 2022, sourceType: 'script', globals: { ...globals.browser } },
    rules: {
      ...js.configs.recommended.rules,
      // The game is hand-minified; these catch real bugs without fighting the style.
      'no-unused-vars': 'off',
      'no-empty': 'off',
      'no-cond-assign': 'off',
      'no-sequences': 'off',
    },
  },
  {
    files: ['**/*.js'],
    // Node scripts; tests also pass functions into the browser via page.evaluate().
    languageOptions: { ecmaVersion: 2022, sourceType: 'commonjs', globals: { ...globals.node, ...globals.browser } },
    rules: { ...js.configs.recommended.rules, 'no-unused-vars': ['error', { caughtErrors: 'none' }] },
  },
];
