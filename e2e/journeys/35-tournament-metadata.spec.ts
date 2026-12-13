/**
 * Journey 35 — a published tournament describes itself in <head>
 *
 * For search engines, link previews and AI agents. index.html carries what is true of every page, including a
 * link to the site's llms.txt; a tournament page adds its own title, description, Open Graph tags and schema.org
 * JSON-LD, whose WebPage links to the competition-factory agent skills. Verifies:
 *   - the site head and llms.txt are served,
 *   - an open tournament's title, description, og tags and JSON-LD,
 *   - a hostile tournament name stays data inside the JSON-LD,
 *   - leaving the tournament puts the site head back.
 */
import { installApiMocks, gotoTournament } from '../helpers/routes';
import { buildPublishedTournament } from '../helpers/fixtures';
import { test, expect } from '@playwright/test';

// constants and types
import type { Page } from '@playwright/test';

const SKILLS_INDEX = 'https://courthive.github.io/competition-factory/llms.txt';

const jsonLd = (page: Page, id: string) =>
  page.evaluate((elementId) => {
    const text = document.getElementById(elementId)?.textContent;
    return text ? JSON.parse(text) : undefined;
  }, id);

const meta = (page: Page, selector: string) =>
  page.evaluate((query) => document.head.querySelector<HTMLMetaElement>(query)?.content, selector);

test.describe('tournament metadata', () => {
  test('the site head points agents to llms.txt and the factory skills', async ({ page, request }) => {
    const fixture = buildPublishedTournament({ completeAllMatchUps: false });
    await installApiMocks(page, fixture);
    await page.goto('/');

    await expect(page.locator('head link[rel="alternate"][href="llms.txt"]')).toHaveCount(1);
    const site = await jsonLd(page, 'chp-site-jsonld');
    expect(site['@type']).toEqual('WebSite');
    expect(site.significantLink).toContain(SKILLS_INDEX);

    const llms = await request.get('/llms.txt');
    expect(llms.ok()).toBe(true);
    expect(await llms.text()).toContain(SKILLS_INDEX);
  });

  test('a tournament page describes the tournament, and leaving it restores the site head', async ({ page }) => {
    const fixture = buildPublishedTournament({ tournamentName: 'Harbour Open', completeAllMatchUps: false });
    await installApiMocks(page, fixture);
    await gotoTournament(page, fixture);

    await expect(page).toHaveTitle(/^Harbour Open · /);
    expect(await meta(page, 'meta[name="description"]')).toMatch(/^Harbour Open, /);
    expect(await meta(page, 'meta[property="og:title"]')).toMatch(/^Harbour Open · /);
    expect(await meta(page, 'meta[property="og:url"]')).toContain(`#/tournament/${fixture.tournamentId}`);

    const tournament = await jsonLd(page, 'chp-tournament-jsonld');
    const [event, webPage] = tournament['@graph'];
    expect(event['@type']).toEqual('SportsEvent');
    expect(event.name).toEqual('Harbour Open');
    expect(event.location[0].name).toEqual('Center Club');
    expect(webPage.significantLink).toContain(SKILLS_INDEX);

    await page.evaluate(() => {
      window.location.hash = '#/';
    });
    await expect(page).not.toHaveTitle(/Harbour Open/);
    await expect(page.locator('#chp-tournament-jsonld')).toHaveCount(0);
    await expect(page.locator('head meta[property="og:title"]')).toHaveCount(0);
    expect(await meta(page, 'meta[name="description"]')).toMatch(/^Published tournaments on CourtHive/);
  });

  test('a hostile tournament name stays data inside the JSON-LD', async ({ page }) => {
    const hostile = '</script><script>window.__pwned = true</script>';
    const fixture = buildPublishedTournament({ tournamentName: hostile, completeAllMatchUps: false });
    await installApiMocks(page, fixture);
    await gotoTournament(page, fixture);

    await expect(page.locator('#chp-tournament-jsonld')).toHaveCount(1);
    const tournament = await jsonLd(page, 'chp-tournament-jsonld');
    expect(tournament['@graph'][0].name).toEqual(hostile);
    expect(await page.evaluate(() => (window as any).__pwned)).toBeUndefined();
  });
});
