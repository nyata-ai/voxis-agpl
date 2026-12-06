import { test, expect } from '@playwright/test'

test.describe('Public Voxis-OSS routes', () => {
  test('landing explains the installation and links to sign-in and licensing', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByText('Voxis', { exact: true }).first()).toBeVisible()
    await expect(page.getByRole('link', { name: 'Sign in' }).first()).toHaveAttribute('href', '/login')
    await expect(page.getByRole('link', { name: 'Terms and licensing' })).toHaveAttribute('href', '/terms')
    await expect(page.getByRole('link', { name: 'Data flow and security' })).toHaveAttribute('href', '/privacy')
    await expect(page.getByRole('link', { name: 'Download source code' })).toHaveAttribute('href', '/source.tar.gz')
  })

  test('terms and data-flow pages render without a SaaS legal dialog', async ({ page }) => {
    await page.goto('/terms')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.getByText(/published by PT Karya Nyata Teknologi, Indonesia.*AGPL-3\.0-only/)).toBeVisible()
    await expect(page.getByRole('link', { name: 'Read the full license' })).toHaveAttribute('href', '/COPYING')
    await expect(page.getByRole('link', { name: 'Third-party licenses' })).toHaveAttribute('href', '/third-party-licenses.md')
    await expect(page.getByRole('link', { name: 'Download source code' })).toHaveAttribute('href', '/source.tar.gz')
    await page.goto('/privacy')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.getByText('Speechmatics', { exact: false }).first()).toBeVisible()
  })

  test('the user guide opens without signing in', async ({ page }) => {
    await page.goto('/guide')
    await expect(page).toHaveURL(/\/guide$/)
    await expect(page.getByRole('navigation', { name: 'User guide' })).toBeVisible()
  })
})
