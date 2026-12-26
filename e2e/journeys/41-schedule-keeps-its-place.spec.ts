/**
 * Journey 41 — a live score does not move the reader
 *
 * Reading court 19 of 19, scrolled to the far right, each live score put the schedule back at court 1 (CA,
 * 2026-12-26). A live relay score redraws the grid from memory, and a schedule change refetches and rebuilds the
 * tab; both replaced the scrolling frame, which started again at the top left.
 *
 * Verifies, with 16 courts at 1280px, the frame scrolled to the far right and part-way down:
 *   - a live relay score redraws the grid (the cell turns live) and the frame keeps both scroll positions,
 *   - a schedule change refetches and rebuilds, and the frame keeps both scroll positions.
 */
import { buildPublishedTournament, todayIsoDate } from '../helpers/fixtures';
import { installFakePublicSocket } from '../helpers/fakePublicSocket';
import { installApiMocks, gotoTournament } from '../helpers/routes';
import { installFakeScoreRelay } from '../helpers/fakeScoreRelay';
import { test, expect } from '@playwright/test';

const FRAME = '.chp-schedule';

const scrollOf = (page) =>
  page.evaluate((frame) => {
    const element = document.querySelector(frame)!;
    return {
      left: Math.round(element.scrollLeft),
      top: Math.round(element.scrollTop),
      maxLeft: element.scrollWidth - element.clientWidth,
    };
  }, FRAME);

test.describe('the schedule keeps its place', () => {
  test('through a live score and a rebuild', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const relay = await installFakeScoreRelay(page); // before goto — see the helper
    const fixture = buildPublishedTournament({
      startDate: todayIsoDate(),
      courtsCount: 16,
      drawSize: 32,
      completeAllMatchUps: false,
    });
    await installApiMocks(page, fixture);
    const socket = await installFakePublicSocket(page); // after installApiMocks — see the helper
    await gotoTournament(page, fixture, '/schedule');
    await expect.poll(() => relay.subscribedTo(), { timeout: 10_000 }).toBe(fixture.tournamentId);
    await expect.poll(() => socket.joinedTournament(), { timeout: 10_000 }).toBe(fixture.tournamentId);

    // Scroll the frame to the far right, and down as far as it goes.
    await page.evaluate((frame) => {
      const element = document.querySelector(frame)!;
      element.scrollTo({ left: element.scrollWidth, top: element.scrollHeight, behavior: 'instant' });
    }, FRAME);
    const before = await scrollOf(page);
    // Control: there was somewhere to scroll to, so "kept" is not a frame that never moved.
    expect(before.left).toBeGreaterThan(500);
    expect(before.left).toBe(before.maxLeft);

    const matchUpId: string = fixture.scheduleData.dateMatchUps[0].matchUpId;
    relay.sendScore({
      matchUpId,
      tournamentId: fixture.tournamentId,
      matchUpStatus: 'IN_PROGRESS',
      source: 'tracker',
      score: { sets: [{ setNumber: 1, side1Score: 2, side2Score: 1 }] },
    });
    // The grid was redrawn: the cell is live.
    await expect(page.locator(`.chp-schedule-grid .spl-grid-cell[data-matchup-id="${matchUpId}"]`)).toHaveAttribute(
      'data-state',
      'live',
    );
    expect(await scrollOf(page)).toEqual(before);

    // A schedule change refetches the schedule and rebuilds the tab.
    const refetched = page.waitForResponse((response) => response.url().includes('/factory/scheduledmatchUps'));
    socket.publicUpdate({ type: 'scheduleChange' });
    await refetched;
    await expect(page.locator(FRAME)).toBeVisible();
    await expect.poll(() => scrollOf(page)).toEqual(before);
  });
});
