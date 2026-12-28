import { workspaceRoot } from '@nx/devkit';
import { nxE2EPreset } from '@nx/playwright/preset';
import { defineConfig, devices } from '@playwright/test';
import { join } from 'node:path';

/**
 * The tests run against the demo's production build, served by `vp preview`:
 * what a deployment serves. `nx e2e` builds it first (`^build` in nx.json).
 *
 * `BASE_URL` points them at a server that is already running instead: the dev
 * server, where Angular also reports hydration mismatches, or a deployment.
 */
const PORT = 4352;
const external = process.env['BASE_URL'];
const preset = nxE2EPreset(import.meta.dirname, { testDir: './src', openHtmlReport: 'never' });

export default defineConfig({
  ...preset,
  // The preset's report is a page to open; a terminal and a CI log need lines.
  reporter: [['list'], ...preset.reporter],
  use: {
    baseURL: external ?? `http://localhost:${PORT}`,
    trace: 'on-first-retry',
  },
  webServer:
    external === undefined
      ? {
          // Playwright starts the server, not an Nx task the e2e target depends
          // on: two previews at once fight over workerd's inspector port, and
          // this way each e2e task stops its own before the next one starts.
          command: `pnpm exec vp preview --port ${PORT} --strictPort`,
          cwd: join(workspaceRoot, 'apps/demos/platform-router-full'),
          url: `http://localhost:${PORT}`,
          reuseExistingServer: !process.env['CI'],
        }
      : undefined,
  // Chromium only: what the tests read (how a request ended, whether its body
  // can be read back) is what Chrome's developer tools show.
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
