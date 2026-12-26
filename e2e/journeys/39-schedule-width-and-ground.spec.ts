/**
 * Journey 39 — the schedule uses the screen for its courts, and sits on the page colour
 *
 * A day with many courts (the Battle of Boca runs up to 19) showed six at a time: the schedule stayed inside
 * the tournament page's centred column. It now grows past that column for as many courts as it has, up to
 * the window less a margin, and a day with few courts stays in the column (CA, 2026-12-26).
 *
 * The ground between the cells is the page colour, and the frame ends at the last row. It used to be a
 * fixed-height frame in another colour, which showed as a slab below a short day, in light and dark.
 *
 * Verifies, on a 1920px screen in both themes:
 *   - 16 courts: the schedule is the window less a 16px margin each side, more than six courts are fully
 *     in view, and the page itself never scrolls sideways,
 *   - 4 courts: the schedule keeps to the page column,
 *   - the frame's ground is the body's colour and the frame is no taller than the grid,
 *   - there is no row-number column, and no strip spacer over one.
 */
import { installApiMocks, gotoTournament } from '../helpers/routes';
import { buildPublishedTournament } from '../helpers/fixtures';
import { test, expect } from '@playwright/test';
import { sel } from '../helpers/selectors';

const SCREEN = { width: 1920, height: 1080 };
const MARGIN = 16;
const FRAME = '.chp-schedule';
const COURT_HEADER = '.chp-schedule-court-header';

async function measure(page) {
  return page.evaluate(
    ({ FRAME, COURT_HEADER }) => {
      const box = (query: string) => document.querySelector(query)!.getBoundingClientRect();
      const inView = [...document.querySelectorAll(COURT_HEADER)].filter((header) => {
        const bounds = header.getBoundingClientRect();
        return bounds.left >= 0 && bounds.right <= innerWidth;
      }).length;
      return {
        body: getComputedStyle(document.body).backgroundColor,
        ground: getComputedStyle(document.querySelector(FRAME)!).backgroundColor,
        column: Math.round(box('#tournament_schedule').width),
        schedule: { left: Math.round(box(FRAME).left), width: Math.round(box(FRAME).width) },
        frameHeight: Math.round(box(FRAME).height),
        gridHeight: Math.round(box('.chp-schedule-grid').height),
        inView,
        pageWidth: document.documentElement.scrollWidth,
        rowNumbers: document.querySelectorAll('.chp-schedule-rownum, .chp-schedule-corner').length,
      };
    },
    { FRAME, COURT_HEADER },
  );
}

for (const theme of ['light', 'dark'] as const) {
  test.describe(`${theme} theme`, () => {
    test.use({ viewport: SCREEN });

    test.beforeEach(async ({ page }) => {
      await page.addInitScript((value) => localStorage.setItem('chp_theme', value), theme);
    });

    test('16 courts fill the window, on the page colour', async ({ page }) => {
      const fixture = buildPublishedTournament({ courtsCount: 16, drawSize: 32 });
      await installApiMocks(page, fixture);
      await gotoTournament(page, fixture, '/schedule');
      await expect(page.locator(sel.scheduleGrid).locator(COURT_HEADER)).toHaveCount(16);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

      const m = await measure(page);
      expect(m.schedule).toEqual({ left: MARGIN, width: SCREEN.width - 2 * MARGIN });
      expect(m.inView).toBeGreaterThan(6);
      expect(m.pageWidth).toBe(SCREEN.width);
      expect(m.ground).toBe(m.body);
      expect(m.frameHeight).toBeLessThanOrEqual(m.gridHeight);
      expect(m.rowNumbers).toBe(0);
    });

    test('4 courts keep to the page column, and the frame ends at the last row', async ({ page }) => {
      const fixture = buildPublishedTournament({ courtsCount: 4, drawSize: 32 });
      await installApiMocks(page, fixture);
      await gotoTournament(page, fixture, '/schedule');
      await expect(page.locator(sel.scheduleGrid).locator(COURT_HEADER)).toHaveCount(4);

      const m = await measure(page);
      // The section's own padding is all that separates it from the column's edge.
      expect(m.schedule.width).toBeLessThan(m.column);
      expect(m.schedule.width).toBeGreaterThan(m.column - 100);
      expect(m.ground).toBe(m.body);
      expect(m.frameHeight).toBeLessThanOrEqual(m.gridHeight);
      expect(m.rowNumbers).toBe(0);
    });
  });
}
