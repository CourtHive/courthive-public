import { installApiMocks, gotoTournament } from '../helpers/routes';
import { buildPublishedTournament } from '../helpers/fixtures';
import { test, expect, type Page } from '@playwright/test';
import { sel, tabContentId } from '../helpers/selectors';

/**
 * A bracket has the window's width.
 *
 * The tournament page used to be held to a centred column, so on a wide screen a 128-draw was squeezed while the
 * sides of the screen sat empty, and a measuring step widened the section past the column. The page now has no
 * column (CA, 2026-12-26): every tab's section runs the width of the tab strip, which is the window's, whatever the
 * draw size, and nothing scrolls the page sideways.
 */
const SELECTOR_CHIP = '.chp-round-nav__chip--selector';

async function openDraw(page: Page, drawSize: number, width: number) {
  await page.setViewportSize({ width, height: 1000 });
  const fixture = buildPublishedTournament({ drawSize, completeAllMatchUps: false });
  await installApiMocks(page, fixture);
  await gotoTournament(page, fixture, '/events');
  await page.locator(`${sel.flightDisplay} .chc-round-container`).first().waitFor();
}

const measure = (page: Page) =>
  page.evaluate((sectionSelector) => {
    const box = (el: Element | null) => el!.getBoundingClientRect();
    const section = box(document.querySelector(sectionSelector));
    const tabs = box(document.querySelector('.tabs'));
    const doc = document.documentElement;
    return {
      section: { left: Math.round(section.left), right: Math.round(section.right) },
      tabs: { left: Math.round(tabs.left), right: Math.round(tabs.right) },
      pageOverflow: doc.scrollWidth - doc.clientWidth,
      viewport: doc.clientWidth,
    };
  }, tabContentId('Events'));

test.describe('bracket section width', () => {
  for (const [drawSize, width] of [
    [8, 1920],
    [128, 1920],
    [128, 1280],
    [128, 390],
  ] as const) {
    test(`a ${drawSize}-draw at ${width}px spans the tab strip without scrolling the page`, async ({ page }) => {
      await openDraw(page, drawSize, width);
      const m = await measure(page);
      expect(m.section).toEqual(m.tabs);
      expect(m.tabs).toEqual({ left: 0, right: m.viewport });
      expect(m.pageOverflow).toBe(0);
    });
  }

  test('choosing a later starting round leaves the section where it is', async ({ page }) => {
    await openDraw(page, 128, 1920);
    await page.locator(SELECTOR_CHIP).filter({ hasText: 'QF' }).click();
    await expect(page.locator(`${sel.flightDisplay} .chc-round-container`)).toHaveCount(3);
    const m = await measure(page);
    expect(m.section).toEqual(m.tabs);
  });
});
