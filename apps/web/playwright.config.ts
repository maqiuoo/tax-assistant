import { defineConfig, devices } from '@playwright/test'
export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  use: {
    ...devices['iPhone 13'],
    browserName: 'webkit',
    locale: 'zh-CN',
    baseURL: 'http://127.0.0.1:8877',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'python -m uvicorn services.api.app.main:app --port 8877 --no-access-log',
    cwd: '../..',
    url: 'http://127.0.0.1:8877',
    reuseExistingServer: false,
  },
})
