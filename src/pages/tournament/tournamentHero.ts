import { TOURNAMENT_LOGO, TOURNAMENT_TITLE_BLOCK } from 'src/common/constants/elementConstants';
import { todayIso } from 'src/components/tables/scheduleTable/scheduleGridState';
import { heroPlayingDayItems } from './helpers/playingDays';
import { dateString } from './helpers/dateString';
import type { Translate } from 'src/i18n/i18n';
import './tournament-hero.css';

export type HeroVariant = 'banner' | 'mark';
export type HeroStatus = 'upcoming' | 'live' | 'finished';

/**
 * Aspect ratio alone does not separate a poster from a logo: the live Battle
 * of Boca artwork is 1659x906, a ratio of 1.83, while a wide wordmark logo can
 * sit at 3:1 or beyond. Absolute width is what actually distinguishes them —
 * poster art is authored large, wordmarks are not. Artwork must clear BOTH
 * thresholds to be laid out as a banner.
 */
export const BANNER_MIN_ASPECT = 1.6;
export const BANNER_MIN_WIDTH = 640;

/** Reveal the artwork even if neither `load` nor `error` ever fires. */
const ART_REVEAL_FALLBACK_MS = 2000;

export function heroVariantForArtwork(naturalWidth?: number, naturalHeight?: number): HeroVariant {
  const width = Number(naturalWidth);
  const height = Number(naturalHeight);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return 'mark';
  return width / height >= BANNER_MIN_ASPECT && width >= BANNER_MIN_WIDTH ? 'banner' : 'mark';
}

const normalize = (value?: string): string =>
  String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/**
 * The owning organisation is shown as an eyebrow above the title — but only
 * when it adds information. "Battle of Boca" over "Battle of Boca - August 15"
 * is noise, so either name containing the other suppresses it.
 */
export function shouldShowEyebrow(organisationName?: string, tournamentName?: string): boolean {
  const organisation = normalize(organisationName);
  if (!organisation) return false;
  const tournament = normalize(tournamentName);
  if (!tournament) return true;
  return !tournament.includes(organisation) && !organisation.includes(tournament);
}

/**
 * The facts worth carrying in the hero, in priority order. Deliberately counts
 * ENTRIES rather than players: `entriesCount` is per-event, so a competitor in
 * both singles and doubles is two entries and calling the sum "players" would
 * overstate the field.
 */
export function heroMetaItems(tournamentInfo: any, t: Translate): string[] {
  const items: string[] = [];

  const dates = dateString(tournamentInfo ?? {});
  if (dates) items.push(dates);

  const venueNames: string[] = (tournamentInfo?.venues ?? []).map((venue: any) => venue?.venueName).filter(Boolean);
  if (venueNames.length && venueNames.length <= 2) items.push(venueNames.join(' & '));
  else if (venueNames.length) items.push(t('hero.venues', { count: venueNames.length }));

  const eventInfo: any[] = tournamentInfo?.eventInfo ?? [];
  if (eventInfo.length) items.push(t('hero.events', { count: eventInfo.length }));

  const entries = eventInfo.reduce((total, event) => total + (Number(event?.entriesCount) || 0), 0);
  if (entries) items.push(t('hero.entries', { count: entries }));

  return items;
}

/**
 * Where the tournament stands against today's date, read from its calendar days: before the first day it is
 * upcoming, on any of its days it is in progress, after the last it is finished. Compared as "YYYY-MM-DD"
 * strings, never through `Date`, so a viewer west of UTC does not see the day before (see `dateString`).
 * `today` is the viewer's own calendar day, as the schedule's Now strip uses.
 */
export function heroStatus(tournamentInfo: any, today: string = todayIso()): HeroStatus | undefined {
  const day = (value?: string) => (/^\d{4}-\d{2}-\d{2}/.exec(String(value ?? '')) ?? [])[0];
  const start = day(tournamentInfo?.startDate);
  const end = day(tournamentInfo?.endDate) ?? start;
  if (!start || !end) return undefined;
  if (today < start) return 'upcoming';
  if (today > end) return 'finished';
  return 'live';
}

/**
 * The line above the title: where the tournament stands, and the organisation that runs it when that adds
 * something. The status is a word, with a dot that is decoration only (design standards, section 4).
 */
function buildKicker(tournamentInfo: any, t: Translate): HTMLElement | undefined {
  const status = heroStatus(tournamentInfo);
  const organisationName = tournamentInfo?.parentOrganisation?.organisationName;
  const showOrganisation = shouldShowEyebrow(organisationName, tournamentInfo?.tournamentName);
  if (!status && !showOrganisation) return undefined;

  const kicker = document.createElement('div');
  kicker.className = 'chp-hero__kicker';
  if (status) {
    const pill = document.createElement('span');
    pill.className = 'chp-hero__status';
    pill.dataset.status = status;
    const dot = document.createElement('span');
    dot.className = 'chp-hero__status-dot';
    dot.setAttribute('aria-hidden', 'true');
    pill.append(dot, t(`hero.status.${status}`));
    kicker.appendChild(pill);
  }
  if (showOrganisation) {
    const eyebrow = document.createElement('p');
    eyebrow.className = 'chp-hero__eyebrow';
    eyebrow.textContent = organisationName;
    kicker.appendChild(eyebrow);
  }
  return kicker;
}

function buildIdentity(tournamentInfo: any, t: Translate, locale?: string): HTMLElement {
  const identity = document.createElement('div');
  identity.className = 'chp-hero__identity';

  const tournamentName = tournamentInfo?.tournamentName;
  const kicker = buildKicker(tournamentInfo, t);
  if (kicker) identity.appendChild(kicker);

  const title = document.createElement('h1');
  title.className = 'chp-hero__title';
  title.textContent = tournamentName ?? '';
  identity.appendChild(title);

  // Each fact is its own chip, so a wrapped line never starts with a separator.
  const metaItems = heroMetaItems(tournamentInfo, t);
  if (metaItems.length) {
    const meta = document.createElement('ul');
    meta.className = 'chp-hero__meta';
    for (const item of metaItems) {
      const entry = document.createElement('li');
      entry.textContent = item;
      meta.appendChild(entry);
    }
    identity.appendChild(meta);
  }

  // Events whose own dates narrow the tournament's: one entry per event, with its playing days.
  const playingDayItems = heroPlayingDayItems(tournamentInfo, t, locale);
  if (playingDayItems.length) {
    const playingDays = document.createElement('ul');
    playingDays.className = 'chp-hero__playing-days';
    for (const item of playingDayItems) {
      const entry = document.createElement('li');
      entry.textContent = item;
      playingDays.appendChild(entry);
    }
    identity.appendChild(playingDays);
  }

  return identity;
}

/**
 * Builds the tournament identity band.
 *
 * The artwork's natural aspect ratio decides the layout, so it can only be
 * settled once the image has decoded. Until then the art is held at zero
 * opacity over a reserved box — measuring first and revealing once avoids the
 * mark→banner size pop that resizing after paint would produce.
 *
 * `fallbackArt` is injected rather than imported so this module stays free of
 * `courthive-components`, which touches `document` at import time.
 */
export function buildTournamentHero({
  tournamentInfo,
  fallbackArt,
  locale,
  t,
}: {
  fallbackArt: () => SVGElement | HTMLElement;
  tournamentInfo: any;
  /** The display language, for the playing days' weekday names. */
  locale?: string;
  t: Translate;
}): HTMLElement {
  const hero = document.createElement('header');
  hero.className = 'chp-hero chp-hero--mark';

  const art = document.createElement('div');
  art.className = 'chp-hero__art';
  art.id = TOURNAMENT_LOGO;

  const identity = buildIdentity(tournamentInfo, t, locale);
  identity.id = TOURNAMENT_TITLE_BLOCK;

  const reveal = () => hero.classList.remove('chp-hero--measuring');
  const applyVariant = (variant: HeroVariant) => {
    hero.classList.toggle('chp-hero--banner', variant === 'banner');
    hero.classList.toggle('chp-hero--mark', variant === 'mark');
  };

  const showFallback = () => {
    art.replaceChildren(fallbackArt());
    applyVariant('mark');
    reveal();
  };

  const image = tournamentInfo?.onlineResources?.find((resource: any) => resource?.name === 'tournamentImage');
  const imageUrl: string | undefined = image?.identifier;
  const isValidUrl =
    !!imageUrl && (imageUrl.startsWith('https://') || imageUrl.startsWith('http://') || imageUrl.startsWith('data:'));

  if (isValidUrl) {
    const img = document.createElement('img');
    img.className = 'chp-hero__image';
    img.alt = tournamentInfo?.tournamentName ?? '';
    img.decoding = 'async';

    const measure = () => {
      const { naturalWidth, naturalHeight } = img;
      if (naturalWidth && naturalHeight) {
        // Cap the banner at its intrinsic width so a narrow poster is never
        // upscaled to fill a wide page.
        art.style.setProperty('--chp-hero-art-width', `${naturalWidth}px`);
        applyVariant(heroVariantForArtwork(naturalWidth, naturalHeight));
      }
      reveal();
    };

    hero.classList.add('chp-hero--measuring');
    img.addEventListener('load', measure);
    img.addEventListener('error', showFallback);
    setTimeout(reveal, ART_REVEAL_FALLBACK_MS);

    art.appendChild(img);
    img.src = imageUrl;
    if (img.complete) measure();
  } else {
    art.appendChild(fallbackArt());
  }

  hero.appendChild(art);
  hero.appendChild(identity);
  return hero;
}
