/**
 * Journey 33 — the schedule draws its cells in the layout its court count calls for
 *
 * courthive-components has fixed cell layouts with larger type for a grid of few courts, and the
 * classic ruled cell for a grid of many. The public schedule takes the component's own default
 * (`defaultScheduleCellLayout`): Tiles up to ten courts, classic above.
 *
 * Both sides of that rule are asserted, with one difference between the fixtures: the court count.
 * Verifies:
 *   - few courts: Tiles, one column per court and none left empty to pad the grid,
 *   - the Now strip is in the same layout, compact, and each of its cells sits over its court's column,
 *   - the sticky court headers stick directly under the strip, whatever height the strip came to,
 *   - many courts: the classic cell and its padded table, untouched,
 *   - a search hit is filled by the tile itself, and dark mode repaints the tile.
 */
import { buildPublishedTournament, todayIsoDate } from '../helpers/fixtures';
import { installApiMocks, gotoTournament } from '../helpers/routes';
import { installFakeScoreRelay } from '../helpers/fakeScoreRelay';
import { test, expect } from '@playwright/test';
import { sel } from '../helpers/selectors';

// constants and types
import type { PublicTournamentFixture } from '../helpers/fixtures';
import type { Locator } from '@playwright/test';

const SCHEDULE_ROUTE = '/schedule';
const WRAPPER = '.chp-schedule';
const FEW_COURTS = 4;
const MANY_COURTS = 12;
const LAYOUT_CELL = '.spl-grid-cell--layout';
const POPULATED = '.chp-schedule-cell[data-matchup-id]';

const box = async (locator: Locator) => {
  const bounds = await locator.boundingBox();
  if (!bounds) throw new Error('element has no box');
  return bounds;
};

function scheduledParticipantName(fixture: PublicTournamentFixture): string {
  const participants = fixture.scheduleData.mappedParticipants ?? {};
  const side = fixture.scheduleData.dateMatchUps[0].sides.find((s: any) => s.participantId);
  const name = participants[side.participantId]?.participantName;
  if (!name) throw new Error('fixture has no named participant on its first scheduled matchUp');
  return name;
}

test.describe('schedule cell layouts', () => {
  test('a grid of few courts is drawn in Tiles, one column per court', async ({ page }) => {
    const fixture = buildPublishedTournament({ completeAllMatchUps: false, courtsCount: FEW_COURTS });
    await installApiMocks(page, fixture);
    await gotoTournament(page, fixture, SCHEDULE_ROUTE);

    const grid = page.locator(sel.scheduleGrid);
    await expect(grid.locator(WRAPPER)).toHaveAttribute('data-cell-layout', 'tiles');
    await expect.poll(() => grid.locator(POPULATED).count()).toBeGreaterThan(1);
    await expect(grid.locator(`${POPULATED} > .spl-grid-cell--tiles`)).toHaveCount(
      await grid.locator(POPULATED).count(),
    );
    await expect(grid.locator('.chp-schedule-court-header')).toHaveCount(FEW_COURTS);
    await expect(grid.locator('.chp-schedule-court-header--empty')).toHaveCount(0);
  });

  test('a grid of many courts keeps the classic cell and its padded table', async ({ page }) => {
    const fixture = buildPublishedTournament({ completeAllMatchUps: false, courtsCount: MANY_COURTS, drawSize: 32 });
    await installApiMocks(page, fixture);
    await gotoTournament(page, fixture, SCHEDULE_ROUTE);

    const grid = page.locator(sel.scheduleGrid);
    await expect(grid.locator(WRAPPER)).toHaveAttribute('data-cell-layout', 'classic');
    await expect(grid.locator(WRAPPER)).not.toHaveClass(/chp-schedule--fixed/);
    // Control: the classic grid rendered real cells, so "no layout cells" is not an empty schedule.
    await expect.poll(() => grid.locator(`${POPULATED} > .spl-grid-cell`).count()).toBeGreaterThan(1);
    await expect(grid.locator(LAYOUT_CELL)).toHaveCount(0);
    await expect(grid.locator('.chp-schedule-court-header--empty')).toHaveCount(1);
  });

  test('the Now strip uses the same layout, compact, with each cell over its court', async ({ page }) => {
    const relay = await installFakeScoreRelay(page); // before goto — see the helper
    const fixture = buildPublishedTournament({
      startDate: todayIsoDate(),
      completeAllMatchUps: false,
      courtsCount: FEW_COURTS,
    });
    await installApiMocks(page, fixture);
    await gotoTournament(page, fixture, SCHEDULE_ROUTE);
    await expect.poll(() => relay.subscribedTo(), { timeout: 10_000 }).toBe(fixture.tournamentId);

    const grid = page.locator(sel.scheduleGrid);
    const strip = grid.locator('.spl-active-strip');
    await expect(strip).toBeVisible();
    // A court is in the strip only while a matchUp is in play on it, so put one in play.
    relay.sendScore({
      matchUpId: fixture.scheduleData.dateMatchUps[0].matchUpId,
      tournamentId: fixture.tournamentId,
      matchUpStatus: 'IN_PROGRESS',
      source: 'tracker',
      score: { sets: [{ setNumber: 1, side1Score: 4, side2Score: 3 }] },
    });

    const stripCells = strip.locator('.spl-active-strip-cell');
    await expect(stripCells).toHaveCount(FEW_COURTS);
    const stripTiles = strip.locator('.spl-grid-cell--tiles');
    await expect.poll(() => stripTiles.count()).toBeGreaterThan(0);
    await expect(strip.locator('.spl-grid-cell--tiles.spl-grid-cell--compact')).toHaveCount(await stripTiles.count());
    // Compact drops the status line: the strip's own pill says it.
    await expect(strip.locator('.spl-gc-foot')).toHaveCount(0);

    // The strip and the grid are two separate grids; they line up only if their tracks and gaps agree.
    const headers = grid.locator('.chp-schedule-court-header');
    for (let i = 0; i < FEW_COURTS; i++) {
      const header = await box(headers.nth(i));
      const cell = await box(stripCells.nth(i));
      expect(Math.abs(cell.x - header.x), `court ${i + 1} left edge`).toBeLessThanOrEqual(1);
      expect(Math.abs(cell.width - header.width), `court ${i + 1} width`).toBeLessThanOrEqual(1);
    }

    // The headers stick directly under the strip: the offset is the strip's measured height.
    const stripHeight = Math.round((await box(strip)).height);
    await expect
      .poll(() => grid.locator(WRAPPER).evaluate((el) => el.style.getPropertyValue('--chp-strip-offset')))
      .toBe(`${stripHeight}px`);
  });

  test('a search hit is filled by the tile, and the rest are dimmed', async ({ page }) => {
    const fixture = buildPublishedTournament({ completeAllMatchUps: false, courtsCount: FEW_COURTS });
    await installApiMocks(page, fixture);
    await gotoTournament(page, fixture, SCHEDULE_ROUTE);

    const grid = page.locator(sel.scheduleGrid);
    await expect.poll(() => grid.locator(POPULATED).count()).toBeGreaterThan(1);
    await expect(grid.locator('.spl-cell--search-match')).toHaveCount(0);
    const plain = await grid
      .locator(LAYOUT_CELL)
      .first()
      .evaluate((el) => getComputedStyle(el).backgroundColor);

    await page.locator('#scheduleSearch input').fill(scheduledParticipantName(fixture));

    const hit = grid.locator('.chp-schedule-cell--match > .spl-cell--search-match');
    await expect(hit).toHaveCount(1);
    await expect.poll(() => hit.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe(plain);
    // The fill is the highlight; the wrapper's classic outline is not drawn around it as well.
    await expect(grid.locator('.chp-schedule-cell--match')).toHaveCSS('outline-style', 'none');
    await expect.poll(() => grid.locator('.chp-schedule-cell--dimmed').count()).toBeGreaterThan(0);
  });

  test('dark mode repaints the tiles and keeps their text legible', async ({ page }) => {
    const fixture = buildPublishedTournament({ completeAllMatchUps: false, courtsCount: FEW_COURTS });
    await installApiMocks(page, fixture);
    await gotoTournament(page, fixture, SCHEDULE_ROUTE);

    const tile = page.locator(`${sel.scheduleGrid} ${LAYOUT_CELL}`).first();
    await expect(tile).toBeVisible();
    const paint = () =>
      tile.evaluate((el) => {
        const name = el.querySelector('.spl-gc-name') ?? el;
        return { surface: getComputedStyle(el).backgroundColor, text: getComputedStyle(name).color };
      });
    const light = await paint();

    await page.evaluate(() => {
      document.documentElement.dataset.theme = 'dark';
    });
    await expect.poll(async () => (await paint()).surface).not.toBe(light.surface);
    const dark = await paint();
    expect(dark.text).not.toBe(light.text);
    expect(contrast(dark.text, dark.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(light.text, light.surface)).toBeGreaterThanOrEqual(4.5);
  });
});

/** WCAG contrast ratio of two opaque `rgb()` colours. */
function contrast(a: string, b: string): number {
  const luminance = (colour: string) => {
    const channels = (colour.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    if (channels.length < 3) throw new Error(`not an rgb colour: ${colour}`);
    const [r, g, bl] = channels.map((value) => {
      const c = value / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
