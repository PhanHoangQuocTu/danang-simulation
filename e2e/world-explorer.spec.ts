import { expect, test } from '@playwright/test';

test.describe('Da Nang 3D WorldExplorer WebGL QA', () => {
  test('renders the default Bach Dang corridor with zero console/page errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    page.on('pageerror', (error) => {
      errors.push(error.message);
    });

    await page.goto('/vi', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('canvas').first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('minimap-container')).toBeVisible({ timeout: 20_000 });

    // Wait briefly for initial runtime frames and asset mount lifecycle.
    await page.waitForTimeout(1500);
    expect(errors).toEqual([]);
  });

  test('loads night Dragon Bridge QA viewpoint cleanly without errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));

    await page.goto('/vi?view=dragon-profile&time=21:00', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('canvas').first()).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(1200);
    expect(errors).toEqual([]);
  });
});
