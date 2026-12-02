import type { Page } from '@playwright/test';
import { test, expect } from './offline';

/**
 * "Also seen from": an item placed on the plan and in one scene is suggested in the
 * other scenes near it, where it would appear; the author shows each one and adds it.
 * Nothing is added unasked, and adding asks for confirmation again (CLAUDE.md).
 */
const DEMO = 'http://127.0.0.1:4179/index.html';
test.use({ viewport: { width: 1440, height: 900 } });

interface Doc {
  equipment: {
    id: string;
    confirmed?: unknown;
    placements: { sceneId: string; position: { yaw: number; pitch: number } }[];
  }[];
}
const doc = async (page: Page): Promise<Doc> =>
  JSON.parse(await page.evaluate(() => window.__evxMemory!.manifest));
const saves = (page: Page) => page.evaluate(() => window.__evxMemory!.saves);

test('suggests the other scenes an item is seen from; the author shows and adds them', async ({
  page,
}) => {
  await page.goto(DEMO);
  await page.getByRole('button', { name: 'Open project…' }).click();
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');
  await page.getByRole('tab', { name: 'Safety' }).click();
  await page.locator('.evx-row[data-equipment-id="aed-1"]').click();

  const seen = page.getByTestId('seen-from');
  await expect(seen.getByRole('heading', { name: 'Also seen from' })).toBeVisible();
  // Placed in the lobby only; the corridor and the stairwell are near it on the plan.
  await expect(seen.locator('li[data-scene-id="corridor"]')).toBeVisible();
  await expect(seen.locator('li[data-scene-id="stairwell"]')).toBeVisible();
  await expect(seen.locator('li[data-scene-id="lobby"]')).toHaveCount(0);
  const before = (await doc(page)).equipment.find((e) => e.id === 'aed-1')!;
  expect(before.placements.map((p) => p.sceneId)).toEqual(['lobby']);
  expect(before.confirmed).toBeTruthy();

  // Show: the preview goes to the corridor, facing where it would appear.
  await seen.getByRole('button', { name: 'Show where it would appear in East corridor' }).click();
  await expect(page.getByRole('combobox', { name: 'Scene' }).first()).toHaveValue('corridor');
  // Drawn there in the preview to judge the line of sight, but not added by showing.
  await expect(page.getByTestId('trial-note')).toBeVisible();
  await expect(
    page.getByTestId('preview').locator('[data-hotspot-id="equipment:aed-1"]'),
  ).toBeVisible();
  expect((await doc(page)).equipment.find((e) => e.id === 'aed-1')!.placements).toHaveLength(1);

  // Add: placed in the corridor where suggested, and its sign is there in the preview.
  const n = await saves(page);
  await seen.getByRole('button', { name: 'Add to East corridor' }).click();
  await expect.poll(() => saves(page)).toBeGreaterThan(n);
  const after = (await doc(page)).equipment.find((e) => e.id === 'aed-1')!;
  expect(after.placements.map((p) => p.sceneId)).toEqual(['lobby', 'corridor']);
  // Added by a person, so it asks for confirmation again, as placing by hand does.
  expect(after.confirmed).toBeUndefined();
  const sign = page.getByTestId('preview').locator('[data-hotspot-id="equipment:aed-1"]');
  await expect(sign).toBeVisible();
  await expect(sign).not.toHaveClass(/evx-viewer__hotspot--offscreen/);
  await expect(page.getByTestId('trial-note')).toHaveCount(0);
  // No longer suggested there; one undo takes it back out.
  await expect(seen.locator('li[data-scene-id="corridor"]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(seen.locator('li[data-scene-id="corridor"]')).toBeVisible();
});
