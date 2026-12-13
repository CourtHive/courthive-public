/**
 * Journey 34 — on a phone the schedule shows one court at a time
 *
 * A court grid is a wide thing. On a phone it used to be a sideways scroll through columns too
 * narrow to read. Now each court fills the screen, the scroller snaps from one court to the next,
 * and a picker above the grid (previous, the list of courts, next) says which court is showing.
 *
 * Verifies:
 *   - exactly one court is on screen, and it is the first,
 *   - the cells are Tiles even above the court count that puts a desktop in the classic cell,
 *   - next, previous and the list each move to a court, and the picker says which,
 *   - the Now strip moves with the grid, its cell over the court showing,
 *   - the court showing survives the re-render a live score causes,
 *   - a search goes to the court its hit is on,
 *   - a desktop viewport has no picker and shows the courts side by side.
 */
import { buildPublishedTournament, todayIsoDate } from '../helpers/fixtures';
import { installApiMocks, gotoTournament } from '../helpers/routes';
import { installFakeScoreRelay } from '../helpers/fakeScoreRelay';
import { test, expect } from '@playwright/test';
import { sel } from '../helpers/selectors';

// constants and types
import type { PublicTournamentFixture } from '../helpers/fixtures';
import type { Page } from '@playwright/test';

const PHONE = { width: 390, height: 800 };
const SCHEDULE_ROUTE = '/schedule';
const HEADER = '.chp-schedule-court-header';
const PICKER = '.chp-court-picker';
const SELECT = `${PICKER} select`;
const NEXT = `${PICKER} button[aria-label="Next court"]`;
const PREVIOUS = `${PICKER} button[aria-label="Previous court"]`;
const MANY_COURTS = 12;

/** The names of the court headers that are wholly inside the viewport. */
async function courtsOnScreen(page: Page): Promise<string[]> {
  return page.locator(`${sel.scheduleGrid} ${HEADER}`).evaluateAll((headers) =>
    headers
      .filter((header) => {
        const { left, right } = header.getBoundingClientRect();
        return left >= 0 && right <= window.innerWidth + 1;
      })
      .map((header) => header.textContent ?? ''),
  );
}

/** A participant scheduled on the court at `courtIndex`, to search for. */
function participantOnCourt(fixture: PublicTournamentFixture, courtIndex: number): string {
  const court = fixture.scheduleData.courtsData[courtIndex];
  const matchUp = (court.matchUps ?? []).find((m: any) => m.sides?.some((s: any) => s.participantId));
  const side = matchUp.sides.find((s: any) => s.participantId);
  const name = fixture.scheduleData.mappedParticipants?.[side.participantId]?.participantName;
  if (!name) throw new Error(`no named participant on court ${courtIndex}`);
  return name;
}

test.describe('schedule on a phone', () => {
  test('shows one court, in Tiles, whatever the court count', async ({ page }) => {
    await page.setViewportSize(PHONE);
    const fixture = buildPublishedTournament({ completeAllMatchUps: false, courtsCount: MANY_COURTS, drawSize: 32 });
    await installApiMocks(page, fixture);
    await gotoTournament(page, fixture, SCHEDULE_ROUTE);

    const grid = page.locator(sel.scheduleGrid);
    await expect(grid.locator(HEADER)).toHaveCount(MANY_COURTS);
    await expect.poll(() => courtsOnScreen(page)).toEqual(['Court 1']);
    await expect(grid.locator('.chp-schedule')).toHaveAttribute('data-cell-layout', 'tiles');
    await expect(page.locator(`${SELECT} option`)).toHaveCount(MANY_COURTS);
    await expect(page.locator(SELECT)).toHaveValue('0');
    await expect(page.locator(PREVIOUS)).toBeDisabled();

    // The court fills the screen: its tile is most of the viewport's width.
    const tile = await grid.locator('.spl-grid-cell--tiles').first().boundingBox();
    expect(tile?.width ?? 0).toBeGreaterThan(PHONE.width * 0.8);
  });

  test('next, previous and the list each move to a court', async ({ page }) => {
    await page.setViewportSize(PHONE);
    const fixture = buildPublishedTournament({ completeAllMatchUps: false });
    await installApiMocks(page, fixture);
    await gotoTournament(page, fixture, SCHEDULE_ROUTE);
    await expect.poll(() => courtsOnScreen(page)).toEqual(['Court 1']);

    await page.locator(NEXT).click();
    await expect.poll(() => courtsOnScreen(page)).toEqual(['Court 2']);
    await expect(page.locator(SELECT)).toHaveValue('1');

    await page.locator(SELECT).selectOption({ label: 'Court 4' });
    await expect.poll(() => courtsOnScreen(page)).toEqual(['Court 4']);
    await expect(page.locator(NEXT)).toBeDisabled();

    await page.locator(PREVIOUS).click();
    await expect.poll(() => courtsOnScreen(page)).toEqual(['Court 3']);
    await expect(page.locator(SELECT)).toHaveValue('2');
  });

  test('the Now strip moves with the grid, and a live score does not move the court', async ({ page }) => {
    await page.setViewportSize(PHONE);
    const relay = await installFakeScoreRelay(page); // before goto — see the helper
    const fixture = buildPublishedTournament({ startDate: todayIsoDate(), completeAllMatchUps: false });
    await installApiMocks(page, fixture);
    await gotoTournament(page, fixture, SCHEDULE_ROUTE);
    await expect.poll(() => relay.subscribedTo(), { timeout: 10_000 }).toBe(fixture.tournamentId);

    await page.locator(NEXT).click();
    await expect.poll(() => courtsOnScreen(page)).toEqual(['Court 2']);

    // Court 2's matchUp goes live: the grid is rebuilt from scratch around the reader.
    const onCourtTwo = fixture.scheduleData.courtsData[1].matchUps[0].matchUpId;
    relay.sendScore({
      matchUpId: onCourtTwo,
      tournamentId: fixture.tournamentId,
      matchUpStatus: 'IN_PROGRESS',
      source: 'tracker',
      score: { sets: [{ setNumber: 1, side1Score: 4, side2Score: 3 }] },
    });
    const stripTile = page.locator(`.spl-active-strip .spl-grid-cell[data-matchup-id="${onCourtTwo}"]`);
    await expect(stripTile).toBeVisible();
    await expect.poll(() => courtsOnScreen(page)).toEqual(['Court 2']);
    await expect(page.locator(SELECT)).toHaveValue('1');

    // The strip's cell is over the court showing, not off to one side of it.
    const header = await page.locator(`${sel.scheduleGrid} ${HEADER}`).nth(1).boundingBox();
    const cell = await page.locator('.spl-active-strip-cell').nth(1).boundingBox();
    expect(Math.abs((cell?.x ?? 0) - (header?.x ?? -99))).toBeLessThanOrEqual(1);
    expect(Math.abs((cell?.width ?? 0) - (header?.width ?? -99))).toBeLessThanOrEqual(1);
  });

  test('a search goes to the court its hit is on', async ({ page }) => {
    await page.setViewportSize(PHONE);
    const fixture = buildPublishedTournament({ completeAllMatchUps: false });
    await installApiMocks(page, fixture);
    await gotoTournament(page, fixture, SCHEDULE_ROUTE);
    await expect.poll(() => courtsOnScreen(page)).toEqual(['Court 1']);

    await page.locator('#scheduleSearch input').fill(participantOnCourt(fixture, 2));

    await expect.poll(() => courtsOnScreen(page)).toEqual(['Court 3']);
    await expect(page.locator(SELECT)).toHaveValue('2');
    await expect(page.locator(`${sel.scheduleGrid} .spl-cell--search-match`)).toBeInViewport();
  });

  test('a desktop has no picker and shows the courts side by side', async ({ page }) => {
    const fixture = buildPublishedTournament({ completeAllMatchUps: false });
    await installApiMocks(page, fixture);
    await gotoTournament(page, fixture, SCHEDULE_ROUTE);

    await expect(page.locator(`${sel.scheduleGrid} ${HEADER}`)).toHaveCount(4);
    await expect.poll(async () => (await courtsOnScreen(page)).length).toBe(4);
    await expect(page.locator(PICKER)).toHaveCount(0);
    await expect(page.locator(`${sel.scheduleGrid} .chp-schedule`)).not.toHaveClass(/chp-schedule--single/);
  });
});
