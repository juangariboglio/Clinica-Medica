const { describe, it } = require('node:test');
const { existsSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const { execSync } = require('node:child_process');
const assert = require('node:assert');

describe('ESLint and Prettier configuration', () => {
  it('should have eslint.config.js and .prettierrc files', () => {
    const frontendDir = join(process.cwd(), 'frontend');
    const eslintPath = join(frontendDir, 'eslint.config.js');
    const prettierPath = join(frontendDir, '.prettierrc');
    assert.strictEqual(existsSync(eslintPath), true, 'eslint.config.js should exist');
    assert.strictEqual(existsSync(prettierPath), true, '.prettierrc should exist');
  });

  it('should lint a sample JavaScript file without errors', () => {
    const frontendDir = join(process.cwd(), 'frontend');
    // Create a temporary test file with correct syntax. It must live inside the
    // frontend folder so ESLint picks up its .eslintrc.cjs; running from the api
    // directory would fail at config resolution.
    const testFile = join(frontendDir, 'test.lint.js');
    const testContent = `
      // Simple valid JS
      const message = 'Hello, world!';
      console.log(message);
    `;
    // Write the test file
    require('node:fs').writeFileSync(testFile, testContent, 'utf8');
    try {
      // Run eslint on the test file, from the frontend directory (source of the config)
      execSync('npx eslint test.lint.js', { encoding: 'utf8', cwd: frontendDir, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (error) {
      // If eslint exits with code 1 (linting errors), error.stdout may contain the output.
      // We'll fail the test and show the output.
      assert.fail(`ESLint found errors:\n${error.stdout}`);
    } finally {
      // Clean up the test file
      if (existsSync(testFile)) {
        require('node:fs').unlinkSync(testFile);
      }
    }
  });
});