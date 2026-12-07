import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { mockApi } from './mock-api'
import { ACTIVE_TURN_INDEX, TRANSCRIPTION_ID, UTTERANCES } from './fixtures'

const here = path.dirname(fileURLToPath(import.meta.url))
const assets = path.resolve(here, '../../src/assets/guide')
const QUALITY = 85
const PAD = 16

function assetPath(name: string): string { return path.join(assets, `${name}.jpg`) }

async function pinAppearance(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.localStorage.setItem('voxis-theme', JSON.stringify({ state: { theme: 'light' }, version: 0 }))
    window.localStorage.setItem('voxis-lang-v2', 'en')
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: async () => ({ getTracks: () => [{ stop: () => undefined }] }),
        enumerateDevices: async () => [{ kind: 'audioinput', deviceId: 'synthetic-microphone', label: 'Synthetic microphone' }],
      },
    })
  })
}

async function capture(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: assetPath(name), type: 'jpeg', quality: QUALITY, fullPage: false })
}

/** The top of the reader's docked player, or the bottom of the viewport when there is none. */
async function ceilingAbove(page: Page): Promise<number> {
  const floor = page.viewportSize()?.height ?? 800
  const dock = page.getByTestId('reader-player')
  if ((await dock.count()) === 0) return floor
  const box = await dock.boundingBox()
  return box ? Math.min(floor, box.y - 8) : floor
}

/** Crops to one element plus a little whitespace, kept on screen and above the docked player. */
async function captureElement(page: Page, selector: string, name: string): Promise<void> {
  await page.locator(selector).evaluate((element) => element.scrollIntoView({ block: 'start' }))
  await page.waitForTimeout(300)
  const box = await page.locator(selector).boundingBox()
  const viewport = page.viewportSize()
  if (!box || !viewport) throw new Error(`no bounding box for ${selector}`)
  const x = Math.max(0, box.x - PAD)
  const y = Math.max(0, box.y - PAD)
  const height = Math.min(box.height + PAD * 2, (await ceilingAbove(page)) - y)
  if (height < 80) throw new Error(`${selector} does not fit on screen (${height}px)`)
  await page.screenshot({
    path: assetPath(name),
    type: 'jpeg',
    quality: QUALITY,
    clip: { x, y, width: Math.min(box.width + PAD * 2, viewport.width - x), height },
  })
}

test.describe('Voxis guide screenshots', () => {
  test('captures Home, the recorder, library search, the reader, summaries and a failure card', async ({ page }) => {
    const unmocked = await mockApi(page)
    await pinAppearance(page)

    // Home offers exactly two ways in: Record and Upload. There is no link import.
    await page.goto('/dashboard')
    await expect(page.getByRole('heading', { name: 'Recent' })).toBeVisible()
    await expect(page.getByText('Record', { exact: true }).first()).toBeVisible()
    await expect(page.getByText('Upload a file', { exact: true }).first()).toBeVisible()
    await expect(page.getByText(/from a link/i)).toHaveCount(0)
    await page.mouse.move(0, 0)
    await capture(page, 'dashboard-capture')

    await page.goto('/record')
    await expect(page.getByText(/ready to record|microphone access denied/i)).toBeVisible()
    await capture(page, 'record')

    await page.goto('/library')
    await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible()
    await page.getByRole('textbox', { name: 'Search audio and transcripts' }).fill('library')
    await expect(page.getByRole('button', { name: 'Load more transcript matches' })).toBeVisible()
    await capture(page, 'library-search')

    // The reader with a highlighted turn, the page at the top and no hover tint.
    await page.goto(`/transcriptions/${TRANSCRIPTION_ID}`)
    await expect(page.getByRole('listitem').first()).toBeVisible()
    await page.getByText(UTTERANCES[ACTIVE_TURN_INDEX].text, { exact: false }).first().click()
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.mouse.move(0, 0)
    await page.waitForTimeout(400)
    await capture(page, 'reader')

    // The summaries column, cropped to the column itself.
    await expect(page.locator('[data-testid="briefing-band"]')).toBeVisible()
    await captureElement(page, '[data-testid="briefing-band"]', 'briefings')

    // The activity tray rests folded as a pill; open it to show the failure card.
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.getByTestId('activity-pill-label').click()
    await expect(page.getByTestId('activity-card').first()).toBeVisible()
    await capture(page, 'activity-failure')

    expect(unmocked, `unmocked API calls: ${unmocked.join(', ')}`).toEqual([])
  })

  test('keeps ordinary recording and transcript continuation usable on a narrow screen', async ({ page }) => {
    const unmocked = await mockApi(page)
    await pinAppearance(page)
    await page.setViewportSize({ width: 390, height: 844 })

    await page.goto('/record')
    await expect(page.getByText(/ready to record|microphone access denied/i)).toBeVisible()

    await page.goto('/library')
    await page.getByRole('textbox', { name: 'Search audio and transcripts' }).fill('library')
    await expect(page.getByRole('button', { name: 'Load more transcript matches' })).toBeVisible()

    expect(unmocked).toEqual([])
  })
})
