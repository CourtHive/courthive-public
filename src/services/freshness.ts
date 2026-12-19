/**
 * Whether the tournament data on screen is current.
 *
 * The page's data arrives by fetch and is kept current by the `/public` socket's `publicUpdate` pushes. It can fall
 * behind in two ways: a re-fetch fails, or the socket drops and the pushes stop. Either way the page keeps what it
 * shows and says so: a notice that the page may be out of date, when it was last updated, and a Retry. A failed
 * refresh never replaces a page that has data with an empty or error view.
 *
 * Nothing here fetches. Retry calls the refresh registered with `setRetry`; the refresh then marks the data fresh
 * or stale again.
 */
import { TOURNAMENT_SECTIONS } from 'src/common/constants/elementConstants';
import i18next, { t } from 'src/i18n/i18n';

import './freshness.css';

export const FRESHNESS_NOTICE_ID = 'chp-freshness-notice';

let lastUpdated: Date | undefined;
let stale = false;
let retrying = false;
let retry: (() => void) | undefined;

/** The refresh Retry runs. */
export function setRetry(fn: () => void): void {
  retry = fn;
}

/** The data on screen was just loaded or refreshed. */
export function markFresh(at: Date = new Date()): void {
  lastUpdated = at;
  stale = false;
  retrying = false;
  render();
}

/** The data on screen may be behind: a refresh failed, or live updates stopped. */
export function markStale(): void {
  stale = true;
  retrying = false;
  render();
}

export function isStale(): boolean {
  return stale;
}

/** Leaving the tournament: nothing on screen to describe. */
export function resetFreshness(): void {
  lastUpdated = undefined;
  stale = false;
  retrying = false;
  render();
}

function formatTime(date: Date): string {
  return date.toLocaleTimeString(i18next.language || undefined, { hour: 'numeric', minute: '2-digit' });
}

function message(): string {
  const outOfDate = t('freshness.outOfDate');
  return lastUpdated ? `${outOfDate} ${t('freshness.lastUpdated', { time: formatTime(lastUpdated) })}` : outOfDate;
}

function build(host: HTMLElement): HTMLElement {
  const notice = document.createElement('div');
  notice.id = FRESHNESS_NOTICE_ID;
  notice.className = 'chp-freshness-notice';
  notice.setAttribute('role', 'status');

  const text = document.createElement('span');
  text.className = 'chp-freshness-notice__text';

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'chp-freshness-notice__retry';
  button.addEventListener('click', () => {
    if (retrying || !retry) return;
    retrying = true;
    render();
    retry();
  });

  notice.append(text, button);
  host.prepend(notice);
  return notice;
}

function render(): void {
  const existing = document.getElementById(FRESHNESS_NOTICE_ID);
  if (!stale) {
    existing?.remove();
    return;
  }
  const host = document.getElementById(TOURNAMENT_SECTIONS);
  if (!host) return;
  const notice = existing ?? build(host);
  const text = notice.querySelector<HTMLElement>('.chp-freshness-notice__text');
  const button = notice.querySelector<HTMLButtonElement>('.chp-freshness-notice__retry');
  if (text) text.textContent = message();
  if (button) {
    button.textContent = retrying ? t('freshness.retrying') : t('freshness.retry');
    button.disabled = retrying;
  }
}
