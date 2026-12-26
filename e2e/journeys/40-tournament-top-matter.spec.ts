/**
 * Journey 40 — the tournament page's top matter runs the window's width, on one left edge
 *
 * The navbar, the hero and the tabs were held to a centred column about 1344px wide, while the schedule
 * below grew past it, so the page had two widths (CA, 2026-12-26). The page now has no column: one fluid
 * gutter (`--chp-gutter`) insets the navbar's items, the hero, the tabs and every tab's content.
 *
 * Verifies:
 *   - at 1920px and on a 390px phone, the navbar's items, the hero's logo tile, the first tab's word and the
 *     tab content all start on the gutter, and the page never scrolls sideways,
 *   - the tab strip runs the full width and stays at the top of the window as the page scrolls,
 *   - the hero states where the tournament stands (In progress, Finished) in words,
 *   - each fact is its own chip, with no separator to begin a wrapped line,
 *   - the Live strip sits on the page colour with no tinted ground and no rule beneath, in light and dark.
 */
import { buildPublishedTournament, todayIsoDate } from '../helpers/fixtures';
import { installApiMocks, gotoTournament } from '../helpers/routes';
import { sel, tabContentId } from '../helpers/selectors';
import { test, expect } from '@playwright/test';

const STATUS = '.chp-hero__status';
const STRIP = '.chp-schedule > .spl-active-strip';

/** `--chp-gutter` is clamp(1rem, 3vw, 2.5rem). */
const SCREENS = [
  { width: 1920, height: 1080, gutter: 40 },
  { width: 390, height: 844, gutter: 16 },
];

async function edges(page) {
  return page.evaluate((sectionSelector) => {
    const left = (query: string) => Math.round(document.querySelector(query)!.getBoundingClientRect().left);
    const inner = document.querySelector('.navbar-inner')!;
    const tabs = document.querySelector('.tabs')!.getBoundingClientRect();
    return {
      navbar: Math.round(inner.getBoundingClientRect().left + parseFloat(getComputedStyle(inner).paddingLeft)),
      logo: left('.chp-hero__art'),
      // Where the first tab's word starts: its button keeps its padding, for a 44px target.
      firstTab: Math.round(
        left('.tabs li:first-child button') +
          parseFloat(getComputedStyle(document.querySelector('.tabs li:first-child button')!).paddingLeft),
      ),
      // Where the tab's content starts: the section's left edge plus its padding.
      content: Math.round(
        left(sectionSelector) + parseFloat(getComputedStyle(document.querySelector(sectionSelector)!).paddingLeft),
      ),
      tabs: { left: Math.round(tabs.left), right: Math.round(tabs.right) },
      viewport: document.documentElement.clientWidth,
      pageWidth: document.documentElement.scrollWidth,
    };
  }, tabContentId('Events'));
}

test.describe('tournament top matter', () => {
  for (const screen of SCREENS) {
    test(`shares one left edge at ${screen.width}px`, async ({ page }) => {
      await page.setViewportSize({ width: screen.width, height: screen.height });
      const fixture = buildPublishedTournament({ completeAllMatchUps: false });
      await installApiMocks(page, fixture);
      await gotoTournament(page, fixture, '/events');
      await page.locator(`${sel.flightDisplay} .chc-round-container`).first().waitFor();

      const m = await edges(page);
      expect(m.navbar).toBe(screen.gutter);
      expect(m.logo).toBe(screen.gutter);
      expect(m.firstTab).toBe(screen.gutter);
      expect(m.content).toBe(screen.gutter);
      expect(m.tabs).toEqual({ left: 0, right: m.viewport });
      expect(m.pageWidth).toBe(m.viewport);
    });
  }

  test('the tabs stay at the top of the window as the page scrolls', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const fixture = buildPublishedTournament({ drawSize: 64, completeAllMatchUps: false });
    await installApiMocks(page, fixture);
    await gotoTournament(page, fixture, '/events');
    await page.locator(`${sel.flightDisplay} .chc-round-container`).first().waitFor();

    // Control: the page is long enough to scroll, and the tabs start below the hero.
    const before = await page.evaluate(() => document.querySelector('.tabs')!.getBoundingClientRect().top);
    expect(before).toBeGreaterThan(100);
    await page.evaluate(() => window.scrollTo(0, 1500));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before);
    const after = await page.evaluate(() => document.querySelector('.tabs')!.getBoundingClientRect().top);
    expect(after).toBe(0);
  });

  test('the hero says a tournament on today is in progress', async ({ page }) => {
    const fixture = buildPublishedTournament({ startDate: todayIsoDate(), completeAllMatchUps: false });
    await installApiMocks(page, fixture);
    await gotoTournament(page, fixture);
    await expect(page.locator(STATUS)).toHaveText('In progress');
    await expect(page.locator(STATUS)).toHaveAttribute('data-status', 'live');
  });

  test('the hero says a past tournament is finished, and lists each fact as a chip', async ({ page }) => {
    // The default fixture date is fixed in the past.
    const fixture = buildPublishedTournament();
    await installApiMocks(page, fixture);
    await gotoTournament(page, fixture);
    await expect(page.locator(STATUS)).toHaveText('Finished');

    const facts = page.locator('.chp-hero__meta li');
    await expect(facts).toHaveCount(4);
    const separators = await facts.evaluateAll((items) =>
      items.map((item) => getComputedStyle(item, '::before').content).filter((content) => content !== 'none'),
    );
    expect(separators).toEqual([]);
    const borders = await facts.evaluateAll((items) => items.map((item) => getComputedStyle(item).borderTopWidth));
    expect(new Set(borders)).toEqual(new Set(['1px']));
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`the Live strip sits on the page colour with no rule beneath (${theme})`, async ({ page }) => {
      await page.addInitScript((value) => localStorage.setItem('chp_theme', value), theme);
      await page.setViewportSize({ width: 1920, height: 1080 });
      const fixture = buildPublishedTournament({
        startDate: todayIsoDate(),
        courtsCount: 8,
        completeAllMatchUps: false,
      });
      await installApiMocks(page, fixture);
      await gotoTournament(page, fixture, '/schedule');
      await expect(page.locator(STRIP)).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

      const strip = await page.evaluate((query) => {
        const element = document.querySelector(query)!;
        const ground = element.querySelector('.spl-active-strip-ground');
        const style = getComputedStyle(element);
        return {
          background: style.backgroundColor,
          body: getComputedStyle(document.body).backgroundColor,
          rule: style.borderBottomWidth,
          ground: ground ? getComputedStyle(ground).display : 'none',
        };
      }, STRIP);
      expect(strip.background).toBe(strip.body);
      expect(strip.rule).toBe('0px');
      expect(strip.ground).toBe('none');
    });
  }
});
