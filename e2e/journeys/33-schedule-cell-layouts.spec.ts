/**
 * Journey 33 — the schedule draws its cells in Cards, and the viewer may switch layout
 *
 * courthive-public draws every schedule in Cards, whatever its court count (CA, 2026-12-26). A switch above
 * the grid offers Cards and Tiles, and the choice is kept on the device. Neither the classic ruled table
 * nor Draw is offered.
 *
 * Verifies:
 *   - few courts and many courts: Cards, one column per court and none left empty to pad the grid,
 *   - the switch offers exactly Cards and Tiles, Cards pressed; each is a 44 x 44 px target,
 *   - switching redraws the grid in that layout, and the choice survives a reload,
 *   - the Now strip is in the same layout, compact, and each of its cells sits over its court's column,
 *   - the sticky court headers stick directly under the strip, whatever height the strip came to,
 *   - a search hit is filled by the card itself, and dark mode repaints the card.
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
const SWITCH = '.chp-layout-switch';
const LAYOUT_ATTR = 'data-cell-layout';
const PRESSED = 'aria-pressed';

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
  for (const courtsCount of [FEW_COURTS, MANY_COURTS]) {
    test(`a grid of ${courtsCount} courts is drawn in Cards, one column per court`, async ({ page }) => {
      const fixture = buildPublishedTournament({ completeAllMatchUps: false, courtsCount, drawSize: 32 });
      await installApiMocks(page, fixture);
      await gotoTournament(page, fixture, SCHEDULE_ROUTE);

      const grid = page.locator(sel.scheduleGrid);
      await expect(grid.locator(WRAPPER)).toHaveAttribute(LAYOUT_ATTR, 'cards');
      await expect.poll(() => grid.locator(POPULATED).count()).toBeGreaterThan(1);
      await expect(grid.locator(`${POPULATED} > .spl-grid-cell--cards`)).toHaveCount(
        await grid.locator(POPULATED).count(),
      );
      await expect(grid.locator('.chp-schedule-court-header')).toHaveCount(courtsCount);
      await expect(grid.locator(`${POPULATED} > .spl-grid-cell:not(${LAYOUT_CELL})`)).toHaveCount(0);
    });
  }

  test('the switch offers Cards and Tiles, and the choice is kept', async ({ page }) => {
    const fixture = buildPublishedTournament({ completeAllMatchUps: false, courtsCount: FEW_COURTS });
    await installApiMocks(page, fixture);
    await gotoTournament(page, fixture, SCHEDULE_ROUTE);

    const options = page.locator(SWITCH).getByRole('button');
    await expect(options).toHaveText(['Cards', 'Tiles']);
    await expect(page.locator(SWITCH)).toHaveAttribute('aria-label', 'Layout');
    await expect(options.filter({ hasText: 'Cards' })).toHaveAttribute(PRESSED, 'true');
    for (const option of await options.all()) {
      const bounds = await box(option);
      expect(bounds.width, 'switch target width').toBeGreaterThanOrEqual(44);
      expect(bounds.height, 'switch target height').toBeGreaterThanOrEqual(44);
    }

    const grid = page.locator(sel.scheduleGrid);
    for (const [label, layout] of [
      ['Tiles', 'tiles'],
      ['Cards', 'cards'],
      ['Tiles', 'tiles'],
    ]) {
      await options.filter({ hasText: label }).click();
      await expect(grid.locator(WRAPPER)).toHaveAttribute(LAYOUT_ATTR, layout);
      await expect(options.filter({ hasText: label })).toHaveAttribute(PRESSED, 'true');
      await expect(grid.locator(`${POPULATED} > .spl-grid-cell--${layout}`)).toHaveCount(
        await grid.locator(POPULATED).count(),
      );
    }

    await page.reload();
    await expect(page.locator(sel.scheduleGrid).locator(WRAPPER)).toHaveAttribute(LAYOUT_ATTR, 'tiles');
    await expect(options.filter({ hasText: 'Tiles' })).toHaveAttribute(PRESSED, 'true');
  });

  for (const stored of ['classic', 'draw']) {
    test(`a stored ${stored} layout, no longer offered, opens in Cards`, async ({ page }) => {
      await page.addInitScript((value) => localStorage.setItem('chp_schedule_cell_layout', value), stored);
      const fixture = buildPublishedTournament({ completeAllMatchUps: false, courtsCount: FEW_COURTS });
      await installApiMocks(page, fixture);
      await gotoTournament(page, fixture, SCHEDULE_ROUTE);
      await expect(page.locator(sel.scheduleGrid).locator(WRAPPER)).toHaveAttribute(LAYOUT_ATTR, 'cards');
    });
  }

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
    const stripCards = strip.locator('.spl-grid-cell--cards');
    await expect.poll(() => stripCards.count()).toBeGreaterThan(0);
    await expect(strip.locator('.spl-grid-cell--cards.spl-grid-cell--compact')).toHaveCount(await stripCards.count());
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

  test('a search hit is filled by the card, and the rest are dimmed', async ({ page }) => {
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
    // The fill is the highlight; no outline is drawn around it as well.
    await expect(grid.locator('.chp-schedule-cell--match')).toHaveCSS('outline-style', 'none');
    await expect.poll(() => grid.locator('.chp-schedule-cell--dimmed').count()).toBeGreaterThan(0);
  });

  test('dark mode repaints the cards and keeps their text legible', async ({ page }) => {
    const fixture = buildPublishedTournament({ completeAllMatchUps: false, courtsCount: FEW_COURTS });
    await installApiMocks(page, fixture);
    await gotoTournament(page, fixture, SCHEDULE_ROUTE);

    const card = page.locator(`${sel.scheduleGrid} ${LAYOUT_CELL}`).first();
    await expect(card).toBeVisible();
    const paint = () =>
      card.evaluate((el) => {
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
