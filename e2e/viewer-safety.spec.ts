import type { Page } from '@playwright/test';
import { test, expect } from './offline';
import { chooseInMenu, idle, openDemo, sceneId } from './viewer-helpers';

/**
 * Phase 5 safety layer in the Viewer, on the demo facility: equipment per audience,
 * evacuation routes (nearest primary, alternative one tap away, animated chevrons that
 * point the right way), and the floor plan with "You are here".
 */
test.use({ viewport: { width: 1280, height: 800 } });

const equipmentIds = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-hotspot-id^="equipment:"]')].map(
      (e) => e.dataset.hotspotId!,
    ),
  );

const chevrons = (page: Page) => page.locator('.evx-viewer__chevron');
/** How many chevrons the route trail has in this scene. */
const trailLength = (page: Page) => chevrons(page).count();

/**
 * Shows the route and waits until the view has turned to face it (showRoute turns the
 * view; `whenIdle` does not wait for that turn).
 */
async function showRouteFacing(page: Page) {
  const heading = await page.evaluate(() => {
    const r = window.viewer.showRoute();
    return r?.starts.find((s) => s.sceneId === window.viewer.sceneId)?.heading ?? null;
  });
  if (heading)
    await expect
      .poll(() =>
        page.evaluate((h) => {
          const v = window.viewer.getView();
          const dy = Math.abs(((((v.yaw - h.yaw) % 360) + 540) % 360) - 180);
          return dy + Math.abs(v.pitch - h.pitch);
        }, heading),
      )
      .toBeLessThan(0.5);
  await idle(page);
}

/**
 * Screen centre of the chevron trail on screen relative to the viewer's centre (px):
 * chevrons behind the reader or outside the frame do not count.
 */
const trailOffset = (page: Page) =>
  page.evaluate(() => {
    const host = document.querySelector('.evx-viewer')!.getBoundingClientRect();
    const xs = [...document.querySelectorAll<SVGElement>('.evx-viewer__chevron')]
      .filter((c) => c.style.visibility !== 'hidden')
      .map((c) => c.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.bottom > host.top && r.top < host.bottom)
      .map((r) => r.left + r.width / 2);
    return xs.reduce((a, b) => a + b, 0) / xs.length - (host.left + host.width / 2);
  });

test.describe('safety layer', () => {
  test('first responders see layers that staff do not, in the scene and on the plan', async ({
    page,
  }) => {
    await openDemo(page);
    const staff = await equipmentIds(page);
    expect(staff).toEqual(
      expect.arrayContaining(['equipment:fe-101', 'equipment:aed-1', 'equipment:exit-main']),
    );
    expect(staff).not.toContain('equipment:facp');

    await chooseInMenu(page, 'Audience', 'first-responders');
    const responders = await equipmentIds(page);
    expect(responders.filter((id) => !staff.includes(id))).toEqual(['equipment:facp']);
    // The annunciator has no sign: a symbol marker, labelled for screen readers.
    const facp = page.getByRole('button', { name: 'Fire alarm annunciator panel' });
    await expect(facp).toHaveText('FACP');
    await facp.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toContainText('Annunciator: zone 1');
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();

    // On the plan: the fire department connection and key box outside the entrance.
    const planItems = async () => {
      // Resolves when the dialog closes, so it is not awaited here.
      const shown = page.evaluate(() => window.viewer.showFloorPlan('f1'));
      await expect(page.locator('.evx-viewer__plan-item').first()).toBeVisible();
      const ids = await page
        .locator('.evx-viewer__plan-item')
        .evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.equipmentId!));
      await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
      await shown;
      return ids;
    };
    const frPlan = await planItems();
    await chooseInMenu(page, 'Audience', 'staff');
    const staffPlan = await planItems();
    expect(frPlan.filter((id) => !staffPlan.includes(id)).sort()).toEqual(
      ['facp', 'fdc', 'key-box', 'riser-a'].sort(),
    );
    expect(staffPlan.every((id) => frPlan.includes(id))).toBe(true);
  });

  test('the evac-route button shows the nearest primary route; the alternative is one tap away', async ({
    page,
  }) => {
    await openDemo(page);
    await page.getByRole('button', { name: 'Evacuation route' }).click();
    const banner = page.getByRole('region', { name: 'Evacuation route' });
    await expect(banner).toContainText('Main exit (south)');
    await expect(banner).toContainText('Follow the green arrows to Assembly point A');
    // A trail on the floor from the reader's feet, one chevron every 0.75 m.
    expect(await trailLength(page)).toBeGreaterThan(4);
    await expect(page.locator('.evx-viewer__route-arrows')).toHaveAttribute(
      'data-priority',
      'primary',
    );

    await banner.getByRole('button', { name: 'Alternative route' }).click();
    await expect(banner).toContainText('North exit by the east corridor');
    await expect(page.locator('.evx-viewer__route-arrows')).toHaveAttribute(
      'data-priority',
      'secondary',
    );
    await banner.getByRole('button', { name: 'Main route' }).click();
    await expect(banner).toContainText('Main exit (south)');
    await banner.getByRole('button', { name: 'Close route' }).click();
    await expect(banner).toBeHidden();
    await expect(chevrons(page)).toHaveCount(0);
  });

  test('chevrons animate along the floor towards the exit, scene after scene', async ({ page }) => {
    await openDemo(page, '?scene=office');
    await page.evaluate(() => window.viewer.showRoute());
    // Office: the route leaves by the south door (yaw 180); the view turns to face it.
    await expect
      .poll(() => page.evaluate(() => Math.abs(Math.abs(window.viewer.getView().yaw) - 180)))
      .toBeLessThan(2);
    await page.evaluate(() => window.viewer.setView({ yaw: 180, pitch: -20, fov: 90 }));
    await idle(page);
    expect(Math.abs(await trailOffset(page))).toBeLessThan(8);
    // Looking elsewhere, the trail is off to the side or off screen.
    await page.evaluate(() => window.viewer.setView({ yaw: 120, pitch: -20, fov: 90 }));
    await idle(page);
    expect(await trailOffset(page)).toBeGreaterThan(200);

    // The trail lies on the floor from the reader's feet towards the horizon: looking
    // down, it starts at the bottom of the view; each chevron is farther, so higher up
    // and smaller (perspective); they pulse in turn.
    await page.evaluate(() => window.viewer.setView({ yaw: 180, pitch: -60, fov: 90 }));
    await idle(page);
    const boxes = await chevrons(page).evaluateAll((els) =>
      els
        .filter((e) => (e as SVGElement).style.visibility !== 'hidden')
        .map((e) => e.getBoundingClientRect().toJSON() as DOMRect),
    );
    const view = page.viewportSize()!;
    expect(boxes.length).toBeGreaterThan(3);
    // The first one is under the reader: at the bottom edge of a view looking down.
    expect(boxes[0]!.bottom).toBeGreaterThan(view.height * 0.6);
    for (let i = 1; i < boxes.length; i++) {
      expect(boxes[i]!.top).toBeLessThan(boxes[i - 1]!.top);
      expect(boxes[i]!.width).toBeLessThan(boxes[i - 1]!.width);
    }
    const anim = await chevrons(page).evaluateAll((els) =>
      els.map((e) => [getComputedStyle(e).animationName, getComputedStyle(e).animationDelay]),
    );
    expect(anim[0]).toEqual(['evx-chevron', '0s']);
    expect(anim[3]).toEqual(['evx-chevron', '0.36s']);

    // Down the stairs: the route stays on, now heading west to the lobby door (yaw -90).
    await page.evaluate(() =>
      window.viewer.goToScene('stairwell', { transition: { kind: 'cut' } }),
    );
    await expect.poll(() => sceneId(page)).toBe('stairwell');
    await page.evaluate(() => window.viewer.setView({ yaw: -90, pitch: -20, fov: 90 }));
    await idle(page);
    expect(await trailLength(page)).toBeGreaterThan(4);
    expect(Math.abs(await trailOffset(page))).toBeLessThan(8);

    // At the assembly point, the banner says so.
    await page.evaluate(() => window.viewer.goToScene('assembly', { transition: { kind: 'cut' } }));
    await expect(page.getByRole('region', { name: 'Evacuation route' })).toContainText(
      'You have reached Assembly point A',
    );
  });

  test('with reduced motion the chevrons hold still', async ({ page }) => {
    await openDemo(page, '?reduced-motion');
    await page.evaluate(() => window.viewer.showRoute());
    const names = await chevrons(page).evaluateAll((els) =>
      els.map((e) => getComputedStyle(e).animationName),
    );
    expect(new Set(names)).toEqual(new Set(['none']));
  });

  test('the floor plan shows the route, the equipment legend and "You are here"', async ({
    page,
  }) => {
    await openDemo(page);
    await page.evaluate(() => window.viewer.setView({ yaw: 180 }));
    await page.getByRole('button', { name: 'Floor plan' }).click();
    const dialog = page.getByRole('dialog', { name: 'Floor plan' });
    await expect(dialog.getByRole('button', { name: 'Ground floor' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(dialog.locator('.evx-viewer__you-are-here')).toContainText('You are here');
    // Facing south (yaw 180, north offset 0, plan north up).
    await expect(dialog.locator('.evx-viewer__you-are-here')).toHaveAttribute(
      'style',
      /--facing: 180\.0deg/,
    );
    await expect(dialog.locator('polyline[data-route-id="route-south"]')).toHaveCount(2);
    await expect(dialog.getByRole('list', { name: 'Legend' })).toContainText('Fire extinguisher');
    await expect(dialog.locator('.evx-viewer__plan > img')).toHaveJSProperty('complete', true);

    await dialog.getByRole('button', { name: 'Second floor' }).click();
    await expect(dialog.locator('.evx-viewer__plan')).toHaveAttribute('data-floor-id', 'f2');
    await expect(dialog.locator('.evx-viewer__you-are-here')).toHaveCount(0);
    await expect(dialog.locator('polyline[data-route-id="route-south"]')).toHaveCount(2);
  });

  test('French: route banner and plan in the reader’s language', async ({ page }) => {
    await openDemo(page, '?lang=fr');
    await page.evaluate(() => window.viewer.showRoute());
    const banner = page.getByRole('region', { name: 'Itinéraire d’évacuation' });
    await expect(banner).toContainText('Sortie principale (sud)');
    await expect(banner.getByRole('button', { name: 'Itinéraire de rechange' })).toBeVisible();
  });
});

/** Route banner placement: never over the chrome, never over the arrows it describes. */
const placements = [
  { name: 'desktop', width: 1280, height: 800, at: 'top' },
  { name: 'demo frame', width: 1200, height: 675, at: 'top' },
  { name: 'phone', width: 390, height: 844, at: 'bottom' },
  // The website's phone embed (a 390 px phone less the page margins).
  { name: 'phone embed', width: 342, height: 600, at: 'bottom' },
  { name: 'phone on its side', width: 844, height: 390, at: 'bottom' },
] as const;

for (const s of placements) {
  test.describe(`route banner at ${s.width}×${s.height}`, () => {
    test.use({ viewport: { width: s.width, height: s.height } });

    test(`${s.name}: sits ${s.at === 'top' ? 'in the top row' : 'above the toolbar'}, clear of the chrome`, async ({
      page,
    }) => {
      await openDemo(page);
      await showRouteFacing(page);
      const banner = page.getByRole('region', { name: 'Evacuation route' });
      await expect(banner).toBeVisible();
      await expect(page.locator('.evx-viewer')).toHaveAttribute('data-route-at', s.at);
      const layout = await page.evaluate(() => {
        const r = (e: Element) => e.getBoundingClientRect();
        const b = r(document.querySelector('.evx-viewer__route')!);
        const hit = (o: DOMRect) =>
          o.left < b.right - 0.5 &&
          b.left < o.right - 0.5 &&
          o.top < b.bottom - 0.5 &&
          b.top < o.bottom - 0.5;
        const chrome = [...document.querySelectorAll('.evx-skin [class*="__slot"] > *')]
          .filter((e) => !(e as HTMLElement).hidden && r(e).width > 0)
          .filter((e) => hit(r(e)))
          .map((e) => e.className);
        const toolbar = r(document.querySelector('.evx-skin__toolbar')!);
        const shapes = [
          ...document.querySelectorAll<SVGPolygonElement>('.evx-viewer__chevron'),
        ].filter((c) => c.style.visibility !== 'hidden' && r(c).width > 0);
        const arrows = shapes.map((c) => r(c));
        // Any part of an arrow under the banner counts, not only its centre: the banner is
        // probed every 3 px against each chevron's own shape (not its bounding box).
        const svg = document.querySelector('.evx-viewer__route-trail')!.getBoundingClientRect();
        const covered = shapes.filter((c) => {
          if (!hit(r(c))) return false;
          for (let x = b.left; x <= b.right; x += 3)
            for (let y = b.top; y <= b.bottom; y += 3)
              if (c.isPointInFill(new DOMPoint(x - svg.left, y - svg.top))) return true;
          return false;
        }).length;
        return {
          banner: b.toJSON() as DOMRect,
          chrome,
          toolbarTop: toolbar.top,
          arrows: arrows.length,
          covered,
        };
      });
      expect(layout.chrome, 'banner overlaps the chrome').toEqual([]);
      expect(layout.banner.left).toBeGreaterThanOrEqual(11.5);
      expect(layout.banner.right, 'banner inside the frame').toBeLessThanOrEqual(s.width - 11.5);
      expect(layout.arrows).toBeGreaterThan(0);
      if (s.at === 'top') {
        expect(layout.banner.top).toBeLessThanOrEqual(12.5);
        expect(layout.covered, 'arrows under the banner').toBe(0);
      } else {
        expect(layout.banner.bottom).toBeLessThanOrEqual(layout.toolbarTop);
        // Closed, it is one row clear of every arrow; the hint is still read out.
        expect(layout.covered, 'arrows under the banner').toBe(0);
        expect(layout.banner.height).toBeLessThan(64);
        await expect(banner.locator('.evx-viewer__route-hint')).toHaveText(/./);
        await expect(banner.getByRole('button', { name: 'Floor plan' })).toBeHidden();
        // Narrow frames: closed it is only the icon and the toggle (the name is read out).
        const narrow = s.width < 420;
        await expect(banner.locator('.evx-viewer__route-x')).toBeVisible({ visible: !narrow });
        await expect(banner.locator('.evx-viewer__route-label')).toHaveText(/\w/);
        // Opened on demand: the hint and the full buttons, 44 px targets.
        const more = banner.getByRole('button', { name: 'Route options' });
        await expect(more).toHaveAttribute('aria-expanded', 'false');
        await more.click();
        await expect(more).toHaveAttribute('aria-expanded', 'true');
        const plan = banner.getByRole('button', { name: 'Floor plan' });
        await expect(plan).toBeVisible();
        expect((await plan.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        expect((await more.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        expect(
          (await banner.boundingBox())!.y + (await banner.boundingBox())!.height,
        ).toBeLessThanOrEqual(layout.toolbarTop);
        // A choice closes it again.
        await plan.click();
        await expect(page.getByRole('dialog')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(more).toHaveAttribute('aria-expanded', 'false');
      }
      // Its close button can be pressed (nothing on top of it); on a narrow frame the
      // closed row has none, and the toolbar's route button closes the route.
      const close =
        s.width < 420
          ? page.locator('.evx-skin button[data-command="evac-route"]:visible').first()
          : banner.getByRole('button', { name: 'Close route' });
      await close.click({ trial: true });
      await close.click();
      await expect(banner).toBeHidden();
    });
  });
}
