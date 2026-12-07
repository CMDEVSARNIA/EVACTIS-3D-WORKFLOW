import type { Page } from '@playwright/test';
import { test, expect } from './offline';
import { idle } from './viewer-helpers';

/**
 * The showcase facility (a fictional building for sales and the website), packaged as an
 * intranet bundle, the folder that goes on a website, opened with the network blocked:
 * the welcome, the fire safety plan, each part of the building sent to its nearest exit,
 * the emergency-services layer and room names on the floor plan.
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
    // A trail drawn for this scene, from the reader's feet (at least three chevrons).
    expect(await page.locator('.evx-viewer__chevron').count(), scene).toBeGreaterThanOrEqual(3);
    await page.evaluate(() => window.viewer!.hideRoute());
  }
});

test('the route trail lies on the floor from the reader, over the link it follows, which still works', async ({
  page,
}) => {
  await open(page);
  await go(page, 'corridor-west');
  const heading = await page.evaluate(
    () =>
      window.viewer!.showRoute()?.starts.find((s) => s.sceneId === 'corridor-west')?.heading ??
      null,
  );
  // showRoute turns the view to face the way out; let that turn finish first.
  await expect
    .poll(() =>
      page.evaluate((h) => {
        const v = window.viewer!.getView();
        return Math.abs(v.yaw - h!.yaw) + Math.abs(v.pitch - h!.pitch);
      }, heading),
    )
    .toBeLessThan(0.5);
  // Looking down the corridor towards reception, slightly down.
  await page.evaluate(() => window.viewer!.setView({ yaw: -95, pitch: -30, fov: 95 }));
  await idle(page);
  const onScreen = await page.locator('.evx-viewer__chevron').evaluateAll(
    (els) =>
      els.filter((e) => {
        const r = e.getBoundingClientRect();
        return (e as SVGElement).style.visibility !== 'hidden' && r.width > 0 && r.top < 800;
      }).length,
  );
  expect(onScreen).toBeGreaterThanOrEqual(5);
  await page.screenshot({ path: test.info().outputPath('corridor-west-trail.png') });

  // The link to reception lies on the trail: not drawn over it, but it still works.
  const under = page.locator('.evx-viewer__floor-arrow--under-route');
  await expect(under).toHaveCount(1);
  await expect(under.locator('.evx-viewer__floor-chevron').first()).toHaveCSS(
    'visibility',
    'hidden',
  );
  await under.focus();
  await expect(under.locator('.evx-viewer__floor-chevron').first()).toHaveCSS(
    'visibility',
    'visible',
  );
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => window.viewer!.sceneId)).toBe('reception');
  // Without a route, links are drawn as usual.
  await page.evaluate(() => window.viewer!.hideRoute());
  await expect(page.locator('.evx-viewer__floor-arrow--under-route')).toHaveCount(0);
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

test('floor plan room names fit their rooms and never overlap', async ({ page }) => {
  for (const size of [
    { width: 1600, height: 900 },
    { width: 1280, height: 800 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(size);
    await open(page);
    // Resolves when the dialog closes, so it is not awaited.
    await page.evaluate(() => {
      void window.viewer!.showFloorPlan();
    });
    const names = page.locator('dialog[open] .evx-viewer__plan-zone');
    await expect(names).toHaveCount(7);
    const boxes = await names.evaluateAll((els) =>
      els.map((e) => {
        const r = e.getBoundingClientRect();
        return { name: e.textContent, l: r.left, t: r.top, r: r.right, b: r.bottom };
      }),
    );
    for (const [i, a] of boxes.entries())
      for (const c of boxes.slice(i + 1))
        expect(
          a.l < c.r && c.l < a.r && a.t < c.b && c.t < a.b,
          `${size.width}×${size.height}: ${a.name} overlaps ${c.name}`,
        ).toBe(false);
    await page.screenshot({ path: test.info().outputPath(`plan-${size.width}.png`) });
    await page.keyboard.press('Escape');
  }
});
