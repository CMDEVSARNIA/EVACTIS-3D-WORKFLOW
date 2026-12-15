import type { Page } from '@playwright/test';
import { contrastProblems } from './contrast';
import { test, expect } from './offline';

/**
 * Splitting the work between two people (ADR 0027): Studio copies the project for a
 * colleague, both work on their own copy, and the colleague's copy is merged back.
 * Their changes merge on their own; an item both changed is the author's choice; the
 * merge is one undo step after a "before merging" version. The colleague is played by
 * editing the copy kept by the in-memory backend.
 */
const DEMO = 'http://127.0.0.1:4179/index.html';
const COPY = '/e2e/Copy/Copy.evxproj';
test.use({ viewport: { width: 1440, height: 900 } });

interface Doc {
  scenes: { id: string; name: { en: string } }[];
  equipment: { id: string; lastInspection?: string; confirmed?: unknown }[];
}
const doc = async (page: Page): Promise<Doc> =>
  JSON.parse(await page.evaluate(() => window.__evxMemory!.manifest));
const saves = (page: Page) => page.evaluate(() => window.__evxMemory!.saves);

async function openAndCopy(page: Page) {
  await page.goto(DEMO);
  await page.getByRole('button', { name: 'Open project…' }).click();
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');
  await page.getByRole('tab', { name: 'Versions' }).click();
  await page.getByRole('button', { name: 'Copy for a colleague…' }).click();
  await expect(page.getByText(`Copied to ${COPY}.`)).toBeVisible();
  // The copy and this project share this permanent version: the base of the merge.
  await expect(page.getByTestId('versions').getByText('Copy for a colleague')).toBeVisible();
}

test('copies the project for a colleague and merges their copy back', async ({ page }) => {
  await openAndCopy(page);

  // The colleague renames two scenes, updates an inspection and adds an extinguisher.
  await page.evaluate((path) => {
    const m = window.__evxMemory!;
    const copy = m.copies.get(path)!;
    const env = JSON.parse(copy.manifest);
    env.scenes.find((s: { id: string }) => s.id === 'corridor').name.en = 'East hallway';
    env.scenes.find((s: { id: string }) => s.id === 'lobby').name.en = 'Reception';
    const fe = env.equipment.find((e: { id: string }) => e.id === 'fe-101');
    fe.lastInspection = '2026-12-01';
    env.equipment.push({
      ...fe,
      id: 'fe-900',
      tag: 'FE-900',
      placements: [],
      confirmed: undefined,
    });
    copy.manifest = JSON.stringify(env);
  }, COPY);
  // And imports a photo this project does not have.
  await page.evaluate(async (path) => {
    const m = window.__evxMemory!;
    const [photo] = await (await fetch('./project/fixtures.json')).json();
    m.copies.get(path)!.library.push({ ...photo.asset, id: 'ab'.repeat(32), bytes: 2048 });
  }, COPY);

  // Meanwhile, here: the lobby is renamed too.
  await page.getByRole('tab', { name: 'Tour' }).click();
  await page.locator('.evx-scene[data-scene-id="lobby"]').click();
  await page.getByTestId('scene-inspector').getByLabel('Name (English)').fill('Front lobby');
  await page.getByRole('tab', { name: 'Versions' }).click();
  await expect(page.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');

  await page.evaluate((path) => window.__evxMemory!.pickQueue.push(path), COPY);
  await page.getByRole('button', { name: 'Merge a colleague’s copy…' }).click();
  const review = page.getByTestId('merge-review');
  await expect(review.getByRole('heading', { name: 'Merge “Copy”' })).toBeVisible();

  const changes = review.getByTestId('merge-changes');
  await expect(changes.locator('li')).toHaveCount(3);
  await expect(
    changes.locator('li[data-change="changed"]', { hasText: 'East hallway' }),
  ).toBeVisible();
  await expect(changes.locator('li[data-change="changed"]', { hasText: 'FE-101' })).toBeVisible();
  await expect(changes.locator('li[data-change="added"]', { hasText: 'FE-900' })).toBeVisible();
  const conflicts = review.getByTestId('merge-conflicts');
  await expect(conflicts.locator('li')).toHaveCount(1);
  await expect(conflicts).toContainText('You both changed it.');
  await expect(review.getByTestId('merge-media')).toHaveText(
    'Brings 1 media file (2 KB) into this project’s library.',
  );
  await expect(conflicts.getByLabel('Keep mine')).toHaveAccessibleName('Keep mine (Front lobby)');
  await expect(conflicts.getByLabel('Take theirs')).toHaveAccessibleName('Take theirs (Reception)');
  expect(await contrastProblems(page, '[role="tabpanel"]')).toEqual([]);

  // Their name for the lobby is taken; the rest merges as it is.
  await conflicts.getByLabel('Take theirs').check();
  const n = await saves(page);
  await review.getByRole('button', { name: 'Merge', exact: true }).click();
  await expect(page.getByText('Merged “Copy”.', { exact: false })).toBeVisible();
  await expect(review).toHaveCount(0);
  await expect.poll(() => saves(page)).toBeGreaterThan(n);

  const merged = await doc(page);
  const scene = (id: string) => merged.scenes.find((s) => s.id === id)!.name.en;
  expect(scene('lobby')).toBe('Reception');
  expect(scene('corridor')).toBe('East hallway');
  const fe = merged.equipment.find((e) => e.id === 'fe-101')!;
  // An inspection date is a text edit: the item keeps its confirmation (ADR 0012).
  expect(fe.lastInspection).toBe('2026-12-01');
  expect(fe.confirmed).toBeTruthy();
  // Their new item stays unconfirmed until someone here confirms it.
  expect(merged.equipment.find((e) => e.id === 'fe-900')?.confirmed).toBeUndefined();
  expect(
    await page.evaluate(() => window.__evxMemory!.library.some((a) => a.id === 'ab'.repeat(32))),
  ).toBe(true);
  await expect(page.getByTestId('versions').getByText('Before merging “Copy”')).toBeVisible();

  // One undo takes the whole merge back.
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect
    .poll(async () => (await doc(page)).scenes.find((s) => s.id === 'corridor')!.name.en)
    .toBe('East corridor');
  const undone = await doc(page);
  expect(undone.scenes.find((s) => s.id === 'lobby')!.name.en).toBe('Front lobby');
  expect(undone.equipment.some((e) => e.id === 'fe-900')).toBe(false);
});

test('refuses a project that shares no saved version with this one', async ({ page }) => {
  await openAndCopy(page);
  await page.evaluate((path) => {
    const m = window.__evxMemory!;
    m.copies.get(path)!.snapshots = [];
    m.pickQueue.push(path);
  }, COPY);
  await page.getByRole('button', { name: 'Merge a colleague’s copy…' }).click();
  await expect(page.getByRole('alert')).toContainText('share no saved version');
  await expect(page.getByTestId('merge-review')).toHaveCount(0);
});
