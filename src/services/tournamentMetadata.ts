/**
 * What the page says about itself in `<head>`: for search engines, link previews and AI agents.
 *
 * The site is one HTML document with hash routes, so `index.html` carries what is true of every page: what the
 * site is, and where an agent finds the competition-factory skills (`llms.txt` beside the page). This module adds
 * what is true of one tournament while it is open: the title, a description, Open Graph tags for a link preview,
 * and schema.org JSON-LD naming the tournament as a `SportsEvent`. The JSON-LD's `significantLink` points to the
 * factory's agent skills, so every published tournament page leads an agent to what the platform can do.
 *
 * Everything here comes from the published tournament info the page already shows. Nothing unpublished is read.
 *
 * A crawler that does not run scripts sees only `index.html`. A crawler that does (search engines render pages)
 * sees this too, but treats every hash route as the same URL; per-tournament metadata that is indexed separately
 * needs a page served per tournament, which is a server change, not this module's.
 */

const DEFAULT_SITE_NAME = 'CourtHive';
const DESCRIPTION_SELECTOR = 'meta[name="description"]';
const MANAGED_ATTR = 'data-chp-tournament-meta';
const JSON_LD_ID = 'chp-tournament-jsonld';

export const FACTORY_SKILLS_INDEX = 'https://courthive.github.io/competition-factory/llms.txt';
export const FACTORY_SKILLS = 'https://github.com/CourtHive/competition-factory/tree/master/skills';

let siteName = DEFAULT_SITE_NAME;
let tournamentName: string | undefined;
let defaultTitle: string | undefined;
let defaultDescription: string | undefined;

export interface TournamentMetadata {
  title: string;
  description: string;
  url: string;
  image?: string;
  jsonLd: Record<string, unknown>;
}

const isHttpUrl = (value: unknown): value is string =>
  typeof value === 'string' && (value.startsWith('https://') || value.startsWith('http://'));

/** The dates as published (ISO days): one day alone, or "start to end". */
function dateRange(startDate?: string, endDate?: string): string | undefined {
  if (!startDate) return undefined;
  if (!endDate || endDate === startDate) return startDate;
  return `${startDate} to ${endDate}`;
}

/**
 * The tournament's metadata, from its published info alone. Pure: no DOM, so it is unit-tested directly.
 * `pageUrl` is the address of the tournament's page, hash route included.
 */
export function buildTournamentMetadata(
  tournamentInfo: any,
  pageUrl: string,
  site: string = siteName,
): TournamentMetadata | undefined {
  const name = typeof tournamentInfo?.tournamentName === 'string' ? tournamentInfo.tournamentName.trim() : '';
  if (!tournamentInfo?.tournamentId || !name) return undefined;

  const venues: string[] = (tournamentInfo.venues ?? [])
    .map((venue: any) => (typeof venue?.venueName === 'string' ? venue.venueName.trim() : ''))
    .filter(Boolean);
  const events: string[] = (tournamentInfo.eventInfo ?? [])
    .map((event: any) => (typeof event?.eventName === 'string' ? event.eventName.trim() : ''))
    .filter(Boolean);
  const organisationName: string | undefined = tournamentInfo.parentOrganisation?.organisationName || undefined;
  const dates = dateRange(tournamentInfo.startDate, tournamentInfo.endDate);

  const description = [
    name,
    dates,
    venues.length ? `at ${venues.join(', ')}` : undefined,
    events.length ? `${events.length} ${events.length === 1 ? 'event' : 'events'}` : undefined,
  ]
    .filter(Boolean)
    .join(', ')
    .concat('. Draws, order of play and results.');

  const image = (tournamentInfo.onlineResources ?? []).find(
    (resource: any) => resource?.name === 'tournamentImage' && isHttpUrl(resource?.identifier),
  )?.identifier;

  const sportsEvent: Record<string, unknown> = {
    '@type': 'SportsEvent',
    '@id': `${pageUrl}#event`,
    name,
    url: pageUrl,
    description,
    ...(tournamentInfo.startDate ? { startDate: tournamentInfo.startDate } : {}),
    ...(tournamentInfo.endDate ? { endDate: tournamentInfo.endDate } : {}),
    ...(venues.length ? { location: venues.map((venueName) => ({ '@type': 'Place', name: venueName })) } : {}),
    ...(organisationName ? { organizer: { '@type': 'Organization', name: organisationName } } : {}),
    ...(image ? { image } : {}),
    ...(events.length ? { subEvent: events.map((eventName) => ({ '@type': 'SportsEvent', name: eventName })) } : {}),
  };

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      sportsEvent,
      {
        '@type': 'WebPage',
        url: pageUrl,
        name: `${name} · ${site}`,
        about: { '@id': `${pageUrl}#event` },
        // The platform's capabilities, for an agent reading this page: the competition-factory agent skills.
        significantLink: [FACTORY_SKILLS_INDEX, FACTORY_SKILLS],
      },
    ],
  };

  return { title: `${name} · ${site}`, description, url: pageUrl, image, jsonLd };
}

/**
 * JSON for inside a `<script>` element. `JSON.stringify` leaves `<` as is, so a tournament named
 * `</script><script>…` would close the element; escaped, it stays data.
 */
export function scriptSafeJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}

/** The provider's name for the site, from its branding. The title of an open tournament is redrawn with it. */
export function setSiteName(name?: string): void {
  siteName = name?.trim() || DEFAULT_SITE_NAME;
  if (typeof document === 'undefined') return;
  document.title = tournamentName ? `${tournamentName} · ${siteName}` : siteName;
}

function rememberDefaults(): void {
  defaultTitle ??= document.title;
  defaultDescription ??= document.querySelector<HTMLMetaElement>(DESCRIPTION_SELECTOR)?.content ?? '';
}

function setMeta(attribute: 'name' | 'property', key: string, content: string): void {
  let element = document.head.querySelector<HTMLMetaElement>(`meta[${attribute}="${key}"][${MANAGED_ATTR}]`);
  if (!element) {
    element = document.createElement('meta');
    element.setAttribute(attribute, key);
    element.setAttribute(MANAGED_ATTR, '');
    document.head.appendChild(element);
  }
  element.content = content;
}

/** Write an open tournament's metadata into `<head>`; replaces what an earlier tournament wrote. */
export function applyTournamentMetadata(tournamentInfo: any): void {
  if (typeof document === 'undefined') return;
  rememberDefaults();
  const pageUrl = `${location.origin}${location.pathname}#/tournament/${encodeURIComponent(tournamentInfo?.tournamentId ?? '')}`;
  const metadata = buildTournamentMetadata(tournamentInfo, pageUrl);
  if (!metadata) return resetTournamentMetadata();

  tournamentName = tournamentInfo.tournamentName.trim();
  document.title = metadata.title;
  const description = document.querySelector<HTMLMetaElement>(DESCRIPTION_SELECTOR);
  if (description) description.content = metadata.description;

  setMeta('property', 'og:type', 'website');
  setMeta('property', 'og:title', metadata.title);
  setMeta('property', 'og:description', metadata.description);
  setMeta('property', 'og:url', metadata.url);
  if (metadata.image) setMeta('property', 'og:image', metadata.image);
  else document.head.querySelector(`meta[property="og:image"][${MANAGED_ATTR}]`)?.remove();

  let script = document.getElementById(JSON_LD_ID) as HTMLScriptElement | null;
  if (!script) {
    script = document.createElement('script');
    script.id = JSON_LD_ID;
    script.type = 'application/ld+json';
    document.head.appendChild(script);
  }
  script.textContent = scriptSafeJson(metadata.jsonLd);
}

/** Back to what is true of every page: on leaving a tournament. */
export function resetTournamentMetadata(): void {
  if (typeof document === 'undefined') return;
  rememberDefaults();
  tournamentName = undefined;
  document.title = siteName === DEFAULT_SITE_NAME ? (defaultTitle ?? siteName) : siteName;
  const description = document.querySelector<HTMLMetaElement>(DESCRIPTION_SELECTOR);
  if (description && defaultDescription !== undefined) description.content = defaultDescription;
  for (const element of document.head.querySelectorAll(`[${MANAGED_ATTR}]`)) element.remove();
  document.getElementById(JSON_LD_ID)?.remove();
}
