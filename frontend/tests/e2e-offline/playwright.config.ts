/**
 * Offline browser tests: the real app in real Chromium, with no backend and no
 * identity provider. It reuses the guide harness's dev server
 * (`scripts/guide/vite.capture.config.ts`: fake Keycloak, same-origin API) and
 * each spec answers the API itself with `page.route`.
 *
 * Unlike `playwright.config.ts`, nothing here needs a running Voxis stack, so
 * it can run in CI or on any machine with Chromium: `npm run test:e2e:offline`.
 */
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, devices } from '@playwright/test'

/**
 * The port `scripts/guide/vite.capture.config.ts` serves on (its
 * `CAPTURE_PORT`). Repeated rather than imported: that file imports the app's
 * `vite.config.ts`, which belongs to the node TypeScript project, and pulling
 * it into the app project breaks `tsc -b` (TS6305). `strictPort` there turns a
 * mismatch into a startup failure, not a silent wrong server.
 */
const CAPTURE_PORT = 5199

const baseURL = `http://127.0.0.1:${CAPTURE_PORT}`
const frontendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

export default defineConfig({
  testDir: '.',
  testMatch: '**/*.spec.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  // A meeting test records past one 30-second chunk boundary on purpose.
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  use: {
    ...devices['Desktop Chrome'],
    // Full Chromium in new headless mode: MediaRecorder, Web Audio and
    // getDisplayMedia behave as in the browser users run.
    channel: 'chromium',
    baseURL,
    viewport: { width: 1280, height: 800 },
    locale: 'en-US',
    timezoneId: 'UTC',
    permissions: ['microphone'],
    launchOptions: {
      args: [
        // Fake capture devices and auto-accepted permission prompts. The
        // meeting spec still replaces the shared-audio stream with a known
        // tone, because a headless runner has no tab or system audio to share.
        '--use-fake-device-for-media-stream',
        '--use-fake-ui-for-media-stream',
        '--autoplay-policy=no-user-gesture-required',
      ],
    },
    actionTimeout: 15_000,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npx vite --config scripts/guide/vite.capture.config.ts',
    cwd: frontendRoot,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
    stdout: 'pipe',
    stderr: 'pipe',
  },
})
