import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  use: { baseURL: 'http://127.0.0.1:3000' },
  webServer: { command: 'npm start', url: 'http://127.0.0.1:3000/api/v1/health', reuseExistingServer: false, timeout: 30000 },
});
