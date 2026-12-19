import { installFakePublicSocket, type FakePublicSocket } from '../helpers/fakePublicSocket';
import { installApiMocks, gotoTournament } from '../helpers/routes';
import { buildPublishedTournament } from '../helpers/fixtures';
import { test, expect, type Page, type Route } from '@playwright/test';
import { sel } from '../helpers/selectors';

/**
 * A failed refresh keeps the last data on screen, with a notice that it may be out of date, when it was last
 * updated, and a Retry (services/freshness.ts).
 *
 * Each refresh is triggered the way production triggers it: a `publicUpdate` pushed on the `/public` socket (a fake
 * one, helpers/fakePublicSocket.ts). A failure is a 500 from the endpoint the refresh calls; the app's API client
 * turns that into an undefined result, which used to be rendered as an empty tab.
 */

const API = 'http://localhost:8383';
const NOTICE = '#chp-freshness-notice';
const SCHEDULE_RESPONSE = '**/factory/scheduledmatchUps';
const LIVE_CELL = '.chp-schedule-cell:not(.chp-schedule-cell--empty)';

/** Make `path` answer 500 until the returned function is called, which removes only this handler. */
async function failing(page: Page, path: string): Promise<() => Promise<void>> {
  const url = `${API}${path}`;
  const handler = (route: Route) =>
    route.request().method() === 'OPTIONS'
      ? route.fulfill({
          status: 204,
          headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
        })
      : route.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, body: '{"error":"down"}' });
  await page.route(url, handler);
  return () => page.unroute(url, handler);
}

async function openOn(page: Page, subPath: string): Promise<FakePublicSocket> {
  const fixture = buildPublishedTournament({ completeAllMatchUps: false, scheduleFirstRound: true });
  await installApiMocks(page, fixture);
  const socket = await installFakePublicSocket(page);
  await gotoTournament(page, fixture, subPath);
  await expect.poll(() => socket.joinedTournament()).toBe(fixture.tournamentId);
  return socket;
}

test.describe('Journey 36 — a failed refresh keeps the data on screen', () => {
  test('schedule: the grid stays, the notice says when it was last updated, and Retry recovers', async ({ page }) => {
    const socket = await openOn(page, '/schedule');
    const cells = page.locator(sel.scheduleGrid).locator(LIVE_CELL);
    await expect(cells.first()).toBeVisible();
    const before = await cells.count();
    await expect(page.locator(NOTICE)).toHaveCount(0);

    const recover = await failing(page, '/factory/scheduledmatchUps');
    const failed = page.waitForResponse(SCHEDULE_RESPONSE);
    socket.publicUpdate({ type: 'scheduleChange' });
    await failed;

    const notice = page.locator(NOTICE);
    await expect(notice).toBeVisible();
    await expect(notice).toHaveAttribute('role', 'status');
    await expect(notice).toContainText('This page may be out of date.');
    await expect(notice).toContainText(/Last updated \d{1,2}:\d{2}/);
    await expect(cells).toHaveCount(before);

    // The endpoint is back: Retry refetches and the notice goes.
    await recover();
    const retried = page.waitForResponse(SCHEDULE_RESPONSE);
    await notice.getByRole('button', { name: 'Retry' }).click();
    await retried;
    await expect(notice).toHaveCount(0);
    await expect(cells).toHaveCount(before);
  });

  test('events: the bracket stays when its refresh fails', async ({ page }) => {
    const socket = await openOn(page, '/events');
    const flight = page.locator(sel.flightDisplay);
    await expect(flight.locator('*').first()).toBeVisible();
    const before = await flight.innerHTML();

    await failing(page, '/factory/eventdata');
    const failed = page.waitForResponse('**/factory/eventdata');
    socket.publicUpdate({ type: 'scheduleChange' });
    await failed;

    await expect(page.locator(NOTICE)).toBeVisible();
    expect(await flight.innerHTML()).toBe(before);
  });

  test('a publish check that fails keeps the visitor on the tournament', async ({ page }) => {
    const socket = await openOn(page, '/schedule');
    const url = page.url();
    await expect(page.locator(sel.scheduleGrid).locator(LIVE_CELL).first()).toBeVisible();

    await failing(page, '/factory/tournamentinfo');
    const failed = page.waitForResponse('**/factory/tournamentinfo');
    socket.publicUpdate({ type: 'publishChange' });
    await failed;

    await expect(page.locator(NOTICE)).toBeVisible();
    expect(page.url()).toBe(url);
    await expect(page.locator(sel.scheduleGrid).locator(LIVE_CELL).first()).toBeVisible();
  });

  test('a dropped live connection marks the page out of date; the reconnect refetches and clears it', async ({
    page,
  }) => {
    // The page's clock is driven by the test, so the 30-second grace period is checked at its edge, not waited out.
    await page.clock.install();
    const socket = await openOn(page, '/schedule');
    await expect(page.locator(sel.scheduleGrid).locator(LIVE_CELL).first()).toBeVisible();
    expect(socket.sessions()).toBe(1);

    socket.drop();
    // A drop shorter than the grace period passes unannounced; past it, the notice shows.
    await page.clock.runFor(29_000);
    await expect(page.locator(NOTICE)).toHaveCount(0);
    await page.clock.runFor(2_000);
    await expect(page.locator(NOTICE)).toBeVisible();

    socket.restore();
    const refetched = page.waitForResponse(SCHEDULE_RESPONSE, { timeout: 20_000 });
    await refetched;
    expect(socket.sessions()).toBeGreaterThan(1);
    await expect(page.locator(NOTICE)).toHaveCount(0);
  });
});
