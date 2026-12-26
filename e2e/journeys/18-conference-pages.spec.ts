// NOTE: the e2e dev server runs at base '/', so these DO NOT exercise the deployed '/pub/' prefix —
// the path bug fixed on 2026-08-13 (root-absolute data URL 404ing under /pub/) would pass here.
// Conference data URLs are resolved against document.baseURI precisely so the prefix case works;
// verify that against a prefixed server or the deployed URL, not this spec.
import { expect, test } from '@playwright/test';

test('conference page loads its document and renders the fingerprint', async ({ page }) => {
  const failed: string[] = [];
  page.on('response', (r) => { if (r.url().includes('/data/conferences/') && !r.ok()) failed.push(`${r.status()} ${r.url()}`); });
  await page.goto('/#/conference/big-12-conference');
  await expect(page.locator('.chp-conf-root h1')).toHaveText('Big 12 Conference', { timeout: 15000 });
  await expect(page.locator('.chp-conf-message')).toHaveCount(0);
  await expect(page.locator('.chp-band-bar').first()).toBeVisible();
  await expect(page.locator('.chp-member-row').first()).toBeVisible();
  expect(failed, `failed data requests: ${failed.join(', ')}`).toEqual([]);
});

test('conference directory lists conferences', async ({ page }) => {
  await page.goto('/#/conferences');
  await expect(page.locator('.chp-conf-card').first()).toBeVisible({ timeout: 15000 });
});

// The fingerprint's numerals sit on a fixed diverging scale, so each band carries its own ink (default.css).
// White on every band read 2.43:1 on the light orange and 3.38:1 on the light blue (2026-12-26).
test('every fingerprint band keeps its numerals legible, light and dark', async ({ page }) => {
  await page.goto('/#/conference/big-12-conference');
  const bands = page.locator('.chp-band-bar .chp-band');
  await expect(bands.first()).toBeVisible({ timeout: 15000 });

  for (const theme of ['light', 'dark']) {
    await page.evaluate((mode) => {
      document.documentElement.dataset.theme = mode;
    }, theme);
    const pairs = await bands.evaluateAll((elements) =>
      elements
        .filter((element) => (element.textContent ?? '').trim())
        .map((element) => ({
          band: element.className,
          ink: getComputedStyle(element).color,
          fill: getComputedStyle(element).backgroundColor,
        })),
    );
    expect(pairs.length, `numbered bands in ${theme}`).toBeGreaterThan(0);
    for (const { band, ink, fill } of pairs) {
      expect(contrast(ink, fill), `${band} in ${theme}`).toBeGreaterThanOrEqual(4.5);
    }
  }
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
