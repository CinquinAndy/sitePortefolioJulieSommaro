// Browser tests against a container started from the image of the Dockerfile.
//
//   cd .github/e2e && npm ci --ignore-scripts && npx playwright install chromium
//   BASE_URL=http://127.0.0.1:8080 npm test
const { defineConfig, devices } = require('@playwright/test');

module.exports = defineConfig({
    testDir: __dirname,
    fullyParallel: true,
    forbidOnly: !!process.env.CI,
    // A test that only passes on the second try has to be fixed, not retried
    retries: 0,
    reporter: 'list',
    timeout: 30_000,
    expect: { timeout: 15_000 },
    use: {
        baseURL: process.env.BASE_URL || 'http://127.0.0.1:8080',
    },
    projects: [
        { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 768 } } },
        { name: 'mobile', use: { ...devices['Pixel 7'] } },
    ],
});
