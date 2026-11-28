import { test as base, expect } from '@playwright/test';
import { withFollowAlong } from '../.ddev/playwright/follow-fixture.cjs';

const test = withFollowAlong(base);

let firstEndedAt = 0;

test('follow first', async ({ page }) => {
  await page.goto('/');
  await page.locator('body').click();
  firstEndedAt = Date.now();
});

test('follow second waits for the test delay', async () => {
  const delay = Number(process.env.PLAYWRIGHT_TEST_DELAY || 0);
  expect(Date.now() - firstEndedAt).toBeGreaterThanOrEqual(delay);
});
