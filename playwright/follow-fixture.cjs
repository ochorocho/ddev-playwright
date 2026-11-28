// #ddev-generated
// Follow-along fixture for `ddev playwright follow`.
//
// Usage in your tests (or a shared fixtures file):
//   import { test as base, expect } from '@playwright/test';
//   import { withFollowAlong } from '<path-to>/.ddev/playwright/follow-fixture.cjs';
//   export const test = withFollowAlong(base);
//
// The project's own `test` is passed in, so this file never imports
// @playwright/test itself. Without PLAYWRIGHT_FOLLOW=1 it does nothing.
'use strict';

const VIEWER = `http://localhost:${process.env.PLAYWRIGHT_FOLLOW_PORT || 9325}`;

const enabled = () => process.env.PLAYWRIGHT_FOLLOW === '1';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const warned = new Set();
function warnOnce(message) {
  if (warned.has(message)) return;
  warned.add(message);
  console.warn(`[follow-along] ${message}`);
}

// A missing viewer must not fail the test run, but it must not be silent either.
async function post(path, body, contentType) {
  try {
    await fetch(VIEWER + path, { method: 'POST', headers: { 'Content-Type': contentType }, body });
  } catch (e) {
    warnOnce(`Viewer not reachable at ${VIEWER} (${e.message}); live view disabled.`);
  }
}

// `key` matches the viewer's test list: project + absolute file + titles below the file.
function postStatus(testInfo, state) {
  return post('/event', JSON.stringify({
    title: testInfo.title,
    detail: `${testInfo.project.name} · ${state}`,
    key: `${testInfo.project.name}|${testInfo.file}|${testInfo.titlePath.slice(1).join(' › ')}`,
    state,
  }), 'application/json');
}

function withFollowAlong(baseTest) {
  return baseTest.extend({
    // Stream the page to the viewer, with action highlights.
    page: async ({ page }, use) => {
      if (!enabled()) {
        await use(page);
        return;
      }
      if (!page.screencast) {
        warnOnce('page.screencast needs Playwright >= 1.59; live view disabled.');
        await use(page);
        return;
      }

      // Drop frames while one is still being sent, so the stream never lags behind.
      let sending = false;
      await page.screencast.start({
        quality: 70,
        onFrame: ({ data }) => {
          if (sending) return;
          sending = true;
          post('/frame', data, 'image/jpeg').finally(() => { sending = false; });
        },
      });
      await page.screencast.showActions({ position: 'top-right' });

      await use(page);

      if (!page.isClosed()) await page.screencast.stop();
    },

    // Runs for every test (also without a page): status updates and the delay between tests.
    followAlong: [async ({}, use, testInfo) => {
      if (!enabled()) {
        await use();
        return;
      }
      await postStatus(testInfo, 'running');
      await use();
      await postStatus(testInfo, testInfo.status);

      const delay = Number(process.env.PLAYWRIGHT_TEST_DELAY || 0);
      if (delay > 0) await sleep(delay);
    }, { auto: true }],
  });
}

module.exports = { withFollowAlong };
