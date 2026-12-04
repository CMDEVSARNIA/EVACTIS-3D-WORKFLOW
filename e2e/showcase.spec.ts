import type { Page } from '@playwright/test';
import { test, expect } from './offline';
import { idle } from './viewer-helpers';

/**
 * The showcase facility (a fictional building for sales and the website), packaged as an
 * intranet bundle, the folder that goes on a website, opened with the network blocked:
 * the welcome, the fire safety plan, each part of the building sent to its nearest exit,
 * and the first-responder layer.
 */
const SHOWCASE = 'http://127.0.0.1:4182/index.html';
test.use({ viewport: { width: 1280, height: 800 } });
test.setTimeout(120_000);

/** The bundle keeps its own policy, without the test server's stricter header. */
async function open(page: Page) {
  await page.route('**/index.html', async (route) => {
    const res = await route.fetch();
    const headers = { ...res.headers() };
    delete headers['content-security-policy'];
    await route.fulfill({ response: res, headers });
  });
  await page.goto(SHOWCASE);
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true', { timeout: 60_000 });
  await idle(page);
}

const go = async (page: Page, id: string) => {
  await page.evaluate((s) => window.viewer!.goToScene(s, { transition: { kind: 'cut' } }), id);
  await idle(page);
};

const equipmentIds = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-hotspot-id^="equipment:"]')].map(
      (e) => e.dataset.hotspotId!,
    ),
  );

test('opens offline in reception, says it is fictional and opens the fire safety plan', async ({
  page,
}) => {
  await open(page);
  expect(await page.evaluate(() => window.viewer!.sceneId)).toBe('reception');
  await page.screenshot({ path: test.info().outputPath('reception.png') });

  await page.getByRole('button', { name: 'Welcome to the showcase' }).dispatchEvent('click');
  await expect(page.locator('dialog[open]')).toContainText(/fictional/i);
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Fire safety plan (PDF)' }).dispatchEvent('click');
  const doc = page.getByRole('region', { name: 'Fire safety plan' });
  await expect(doc).not.toHaveAttribute('data-state', 'loading', { timeout: 30_000 });
  await expect(doc).toHaveAttribute('data-state', 'ready');
  await expect(doc.locator('.evx-viewer__pdf-text')).toContainText('FIRE SAFETY PLAN');
  await expect(doc.locator('.evx-viewer__pdf-text')).toContainText('fictional building');
});

test('the evacuation route goes to the nearest exit from each part of the building', async ({
  page,
}) => {
  await open(page);
  for (const [scene, route] of [
    ['boardroom', 'route-main'],
    ['office', 'route-main'],
    ['corridor-east', 'route-east'],
    ['breakroom', 'route-east'],
    ['shelter', 'route-east'],
  ] as const) {
    await go(page, scene);
    const shown = await page.evaluate(() => window.viewer!.showRoute()?.id ?? null);
    expect(shown, scene).toBe(route);
    await expect(page.locator('.evx-viewer__chevron').first()).toBeVisible();
    await page.evaluate(() => window.viewer!.hideRoute());
  }
});

test('emergency services see the utilities and panels that staff do not', async ({ page }) => {
  await open(page);
  await go(page, 'mechanical');
  const staff = await equipmentIds(page);
  expect(staff).toEqual(expect.arrayContaining(['equipment:water-main', 'equipment:gas-main']));
  expect(staff).not.toContain('equipment:elec-main');
  await page.evaluate(() => window.viewer!.setAudience('emergency-services'));
  await idle(page);
  const responders = await equipmentIds(page);
  expect(responders).toEqual(expect.arrayContaining(['equipment:elec-main', 'equipment:riser']));
  await page.screenshot({ path: test.info().outputPath('mechanical-responders.png') });
});
