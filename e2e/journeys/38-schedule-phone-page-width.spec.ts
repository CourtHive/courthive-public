/**
 * Journey 38 — on a phone the schedule never widens the page
 *
 * A phone browser fits its layout viewport to the widest thing on the page. On a phone the schedule
 * is a scroller holding every court side by side, one per screen; anything inside it that escapes
 * its clip widens the whole page, and the browser then draws the page zoomed out. A winner's tick
 * did exactly that in production (2026-12-26): a visually-hidden, absolutely positioned mark whose
 * containing block was outside the scroller, so the ticks on courts 2 to 12 sat thousands of pixels
 * to the right of the screen and the page loaded at a quarter of its size.
 *
 * `isMobile` is what makes this visible: a desktop browser at 390px clips the overflow and keeps
 * `innerWidth` at 390, which is why the phone journeys (34) never saw it.
 */
import { buildPublishedTournament } from '../helpers/fixtures';
import { installApiMocks, gotoTournament } from '../helpers/routes';
import { test, expect } from '@playwright/test';
import { sel } from '../helpers/selectors';

const PHONE_WIDTH = 390;

test.use({ viewport: { width: PHONE_WIDTH, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });

test('a schedule of finished matches on many courts keeps the page one screen wide', async ({ page }) => {
  const fixture = buildPublishedTournament({ completeAllMatchUps: true, courtsCount: 12, drawSize: 32 });
  await installApiMocks(page, fixture);
  await gotoTournament(page, fixture, '/schedule');

  const grid = page.locator(sel.scheduleGrid);
  await expect(grid.locator('.chp-schedule-court-header')).toHaveCount(12);
  // The premise: winners are marked, on courts that are off screen.
  expect(await grid.locator('.spl-gc-win').count()).toBeGreaterThan(12);

  const width = await page.evaluate(() => ({ inner: innerWidth, scroll: document.documentElement.scrollWidth }));
  expect(width).toEqual({ inner: PHONE_WIDTH, scroll: PHONE_WIDTH });
});
