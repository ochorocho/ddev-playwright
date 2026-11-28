import { test, expect } from '@playwright/test';

// Titles for checking that -g arguments reach Playwright unchanged
for (const title of ['A2 alpha', 'B6 beta', 'C10 gamma', 'C100 delta', "it's x epsilon"]) {
  test(title, async () => {});
}

test('always fails', async () => {
  expect(1).toBe(2);
});
