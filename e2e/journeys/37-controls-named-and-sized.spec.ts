/**
 * Journey 37 — every control is named and is a 44 x 44 px touch target on a phone
 *
 * courthive-public is phone-first, so its controls are at least 44 x 44 px (Mentat design standards,
 * section 8, CA 2026-12-19), and every control has an accessible name: an icon-only button gets an
 * `aria-label` and a `title`.
 *
 * Verifies, at 390 px wide, on the tournament tabs, the splash, rankings, conferences and My CourtHive:
 *   - no visible control without an accessible name,
 *   - no visible control under 44 x 44 px (a link inside running text is exempt, as in WCAG 2.5.8),
 *   - the navbar's icon buttons carry both an aria-label and a title,
 *   - the tournament tabs take keyboard focus, and the current one is marked `aria-current="page"`.
 */
import { buildPublishedTournament } from '../helpers/fixtures';
import { installApiMocks, gotoTournament } from '../helpers/routes';
import { test, expect } from '@playwright/test';

// constants and types
import type { Page } from '@playwright/test';

const PHONE = { width: 390, height: 800 };
const TARGET_PX = 44;
const CONTROLS = 'button, [role="button"], a[href], select, input:not([type="hidden"]), [role="tab"], summary';
const TOURNAMENT_TABS = ['', '/events', '/schedule', '/participants'];
const OTHER_PAGES = ['/#/', '/#/rankings', '/#/conferences', '/#/me'];

/** Each visible control that has no accessible name, or is smaller than the touch target. */
async function controlFindings(page: Page): Promise<string[]> {
  return page.locator(CONTROLS).evaluateAll((elements, target) => {
    const findings: string[] = [];
    for (const element of elements as HTMLElement[]) {
      const box = element.getBoundingClientRect();
      if (box.width === 0 || box.height === 0 || getComputedStyle(element).visibility === 'hidden') continue;
      const text = (element.textContent ?? '').trim();
      const named =
        !!element.getAttribute('aria-label') ||
        !!element.getAttribute('aria-labelledby') ||
        !!(element as HTMLInputElement).labels?.length ||
        !!element.getAttribute('placeholder') ||
        /[\p{L}\p{N}]/u.test(text);
      const inText =
        element.tagName === 'A' && getComputedStyle(element).display === 'inline' && !!element.closest('p, li, td');
      const small = !inText && (box.width < target - 0.5 || box.height < target - 0.5);
      if (named && !small) continue;
      const id = element.id ? '#' + element.id : '';
      const name = `${element.tagName.toLowerCase()}${id}.${element.className}`;
      const size = `${Math.round(box.width)}x${Math.round(box.height)}`;
      const flags = (named ? '' : 'unnamed ') + (small ? size + ' ' : '');
      findings.push(`${flags}${name} "${text.slice(0, 24)}"`);
    }
    return findings;
  }, TARGET_PX);
}

test.describe('controls are named and sized for touch', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize(PHONE);
  });

  test('on every tournament tab', async ({ page }) => {
    const fixture = buildPublishedTournament({ completeAllMatchUps: false });
    await installApiMocks(page, fixture);
    for (const tab of TOURNAMENT_TABS) {
      await gotoTournament(page, fixture, tab);
      await expect(page.locator('.tabs button[aria-current="page"]')).toHaveCount(1);
      // A control that renders late would escape a scan taken too early.
      await page.waitForLoadState('networkidle');
      expect(await controlFindings(page), `tournament${tab || ' info'}`).toEqual([]);
    }
  });

  for (const path of OTHER_PAGES) {
    test(`on ${path}`, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator('.navbar-end button').first()).toBeVisible();
      await page.waitForLoadState('networkidle');
      expect(await controlFindings(page), path).toEqual([]);
    });
  }

  test('the navbar icon buttons have an aria-label and a title', async ({ page }) => {
    await page.goto('/#/');
    const icons = page.locator(
      '.navbar-end button.theme-toggle, .navbar-end button.language-toggle, .navbar-end button.user-login',
    );
    await expect(icons).toHaveCount(3);
    for (const icon of await icons.all()) {
      await expect(icon).toHaveAttribute('aria-label', /\S/);
      await expect(icon).toHaveAttribute('title', /\S/);
    }
  });

  test('the tabs take keyboard focus, and the current one is marked', async ({ page }) => {
    const fixture = buildPublishedTournament({ completeAllMatchUps: false });
    await installApiMocks(page, fixture);
    await gotoTournament(page, fixture);

    const tabs = page.locator('.tabs button');
    const current = page.locator('.tabs button[aria-current="page"]');
    await expect(current).toHaveText('Info');

    const schedule = tabs.filter({ hasText: 'Schedule' });
    await schedule.focus();
    await expect(schedule).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(current).toHaveText('Schedule');
    await expect(current).toHaveCount(1);
    await expect(page).toHaveURL(/\/schedule$/);
  });
});
