import { tennisCourt, createCourtSvg, COURT_SVG_RESOURCE_SUB_TYPE } from 'courthive-components';
import { TOURNAMENT_EVENTS, TOURNAMENT_HERO } from 'src/common/constants/elementConstants';
import { getProviderBrandingByTournament } from 'src/services/api/tournamentsApi';
import { renderRegistrationProfile } from './tabs/infoTab/renderRegistrationProfile';
import { displayTab, displayTabContent, hideTab } from './helpers/tabDisplay';
import { applyTournamentMetadata } from 'src/services/tournamentMetadata';
import { renderRegisterButton } from './tabs/infoTab/registrationButton';
import { removeAllChildNodes, renderEvent } from './tabs/eventTab/renderEvent';
import i18next, { hasStoredLanguage, t, translate } from 'src/i18n/i18n';
import { applyProviderBranding } from 'src/services/providerBranding';
import { dropDownButton } from 'src/components/buttons/dropDownButton';
import { renderNotes } from './tabs/infoTab/renderNotes';
import { renderVenues } from './tabs/infoTab/renderVenues';
import { ensureLocaleCurrent } from 'src/i18n/runtime-loader';
import { playingDaysText } from './helpers/playingDays';
import { buildTournamentHero } from './tournamentHero';
import { LEFT } from 'src/common/constants/baseConstants';
import { escapeHtml } from 'src/functions/escapeHtml';
import { updateRouteUrl } from 'src/router/router';
import { markFresh } from 'src/services/freshness';
import { getTabContent } from './helpers/tabIds';
import { context } from 'src/common/context';

// Re-exported so existing importers (services/liveUpdates) keep their path; the rule itself lives in
// publishVisibility.ts, where it can be read and tested without this module's DOM dependencies.
import { isFullyUnpublished } from './publishVisibility';
export { isFullyUnpublished };

export async function renderTournament(
  result,
  deepLink?: { eventId?: string; drawId?: string; structureId?: string; tab?: string },
) {
  const tournamentInfo = result?.data?.tournamentInfo ?? {};

  // Fire-and-forget: fetch the owning provider's branding and apply it
  // as soon as it lands. Defaults stay in place if the lookup fails or
  // the tournament has no provider mapping.
  if (tournamentInfo.tournamentId) {
    getProviderBrandingByTournament({ tournamentId: tournamentInfo.tournamentId })
      .then((response) => applyProviderBranding(response?.data?.branding))
      .catch(() => applyProviderBranding(undefined));
  }

  if (isFullyUnpublished(tournamentInfo)) {
    const providerAbbr = context.providerAbbr;
    context.router?.navigate(providerAbbr ? `/tournaments/${providerAbbr}` : '/');
    return;
  }

  // What the page says about itself, for search engines, link previews and agents (tournamentMetadata.ts).
  applyTournamentMetadata(tournamentInfo);

  const te = document.getElementById(TOURNAMENT_EVENTS);
  removeAllChildNodes(te);
  // The tournament was just loaded: this is the time a later out-of-date notice reports.
  markFresh();

  // Apply tournament default language if user hasn't explicitly chosen one.
  // Locale resources may not be loaded yet (only `en` is bundled), so make
  // sure the bundle is in i18next before swapping the active language — the
  // background ensureLocaleCurrent call here populates from cache or
  // fetches from CFS as needed.
  const publishLanguage = tournamentInfo.publishState?.language;
  if (publishLanguage && !hasStoredLanguage() && publishLanguage !== i18next.language) {
    try {
      await ensureLocaleCurrent(publishLanguage);
    } catch {
      // Fetch failed — changeLanguage will fall back to English keys,
      // which is the same behaviour as before this change.
    }
    i18next.changeLanguage(publishLanguage);
  }

  // Store participants publish config on context for use in createPlayersTable
  context.participantsPublishConfig = tournamentInfo.publishState?.participants;

  // The tournament's own zone, for the schedule's "All times ..." label. Carried
  // by `getTournamentInfo` whenever the TD has set one, and simply absent
  // otherwise — the schedule then says nothing rather than guessing.
  context.localTimeZone = tournamentInfo.localTimeZone;

  const tournamentImage = tournamentInfo.onlineResources?.find((resource) => resource.name === 'tournamentImage');
  const isCourtSvgResource = tournamentImage?.resourceSubType === COURT_SVG_RESOURCE_SUB_TYPE;
  const fallbackArt = () =>
    (isCourtSvgResource ? createCourtSvg(tournamentImage?.identifier, 'court-fallback') : undefined) ??
    tennisCourt('court-fallback');

  const heroMount = document.getElementById(TOURNAMENT_HERO);
  heroMount?.replaceChildren(
    buildTournamentHero({ tournamentInfo, fallbackArt, locale: i18next.language, t: translate }),
  );

  const info = getTabContent('Info');
  removeAllChildNodes(info);
  const profileBlock = renderRegistrationProfile(tournamentInfo.registrationProfile, t);
  if (profileBlock) info.appendChild(profileBlock);

  // HiveID submit form (Phase 2-A.1). Async — appends when eligibility
  // resolves. Returns null + no-op for tournaments without a published
  // registrationProfile, or when the caller already has a registration.
  void renderRegisterButton({
    tournamentId: tournamentInfo.tournamentId,
    provider: tournamentInfo.parentOrganisation?.organisationId,
    registrationProfile: tournamentInfo.registrationProfile,
    eventInfo: tournamentInfo.eventInfo,
  }).then((btn) => {
    if (btn && profileBlock) profileBlock.appendChild(btn);
  });
  const notesBlock = renderNotes(tournamentInfo.notes);
  if (notesBlock) info.appendChild(notesBlock);
  const venuesBlock = renderVenues(tournamentInfo.venues, tournamentInfo.eventInfo);
  if (venuesBlock) info.appendChild(venuesBlock);
  const hasInfo = !!(profileBlock || notesBlock || venuesBlock);
  if (hasInfo) displayTab('Info');
  else hideTab('Info');

  const hasEvents = !!tournamentInfo.eventInfo?.length;
  if (hasEvents) {
    const tournamentId: string = tournamentInfo.tournamentId;

    const et = getTabContent('Events');
    removeAllChildNodes(et);

    const header = document.createElement('div');
    const flightDisplay = document.createElement('div');
    flightDisplay.id = 'flightDisplay';

    // "Plays: Fri 13 · Sun 15" for an event whose own dates narrow the tournament's; empty otherwise.
    const playingDaysLine = document.createElement('p');
    playingDaysLine.id = 'eventPlayingDays';
    playingDaysLine.className = 'event-playing-days';
    const showPlayingDays = (eventInfo: any) => {
      const text = playingDaysText(eventInfo, translate, i18next.language);
      playingDaysLine.textContent = text ?? '';
      playingDaysLine.hidden = !text;
    };

    const targetEventId = deepLink?.eventId;

    const initialIndex = targetEventId
      ? Math.max(
          tournamentInfo.eventInfo.findIndex((e) => e.eventId === targetEventId),
          0,
        )
      : 0;

    const eventOptions = tournamentInfo.eventInfo.map(({ eventId, eventName }, i) => ({
      onClick: () => {
        updateRouteUrl({ tournamentId, eventId });
        showPlayingDays(tournamentInfo.eventInfo[i]);
        renderEvent({ tournamentId, eventId, header, flightDisplay, displayFormat: 'roundsColumns' });
      },
      isActive: i === initialIndex,
      label: escapeHtml(eventName),
      close: true,
    }));
    const eventButton = {
      label: escapeHtml(tournamentInfo.eventInfo[initialIndex].eventName),
      options: eventOptions,
      id: 'eventButton',
      modifyLabel: true,
      selection: true,
      location: LEFT,
    };
    const removeFlightButtons = () => {
      document.getElementById('structureButton')?.remove();
      document.getElementById('flightButton')?.remove();
    };
    const elem = dropDownButton({ button: eventButton, stateChange: removeFlightButtons });
    const eventId: string = tournamentInfo.eventInfo[initialIndex].eventId;
    header.className = 'block';
    header.appendChild(elem);
    showPlayingDays(tournamentInfo.eventInfo[initialIndex]);
    et.appendChild(header);
    et.appendChild(playingDaysLine);
    et.appendChild(flightDisplay);
    renderEvent({
      tournamentId,
      eventId,
      header,
      flightDisplay,
      displayFormat: 'roundsColumns',
      drawId: deepLink?.drawId,
      structureId: deepLink?.structureId,
    });

    displayTab('Events');
  } else {
    hideTab('Events');
  }

  const hasSchedule = !!tournamentInfo.publishState?.orderOfPlay?.published;
  if (hasSchedule) {
    const schedule = getTabContent('Schedule');

    const scheduleHeader = document.createElement('div');
    scheduleHeader.style.width = '100%';
    scheduleHeader.className = 'block';
    scheduleHeader.id = 'scheduleHeader';
    schedule.appendChild(scheduleHeader);

    const scheduleDisplay = document.createElement('div');
    scheduleDisplay.id = 'tournamentSchedule';
    schedule.appendChild(scheduleDisplay);
    displayTab('Schedule');
  } else {
    hideTab('Schedule');
  }

  const hasParticipants = !!tournamentInfo.publishState?.participants?.published;
  if (hasParticipants) {
    const players = getTabContent('Players');
    removeAllChildNodes(players);

    const playersHeader = document.createElement('div');
    playersHeader.style.width = '100%';
    playersHeader.className = 'block';
    players.appendChild(playersHeader);

    const teamsGrid = document.createElement('div');
    teamsGrid.id = 'teamsGrid';
    // Hidden by default until `createTeamsGrid` confirms the tournament has
    // any TEAM participants. Avoids a flash of empty whitespace on the
    // INDIVIDUAL-only path that all current public tournaments are on.
    teamsGrid.style.display = 'none';
    players.appendChild(teamsGrid);

    const playersDisplay = document.createElement('div');
    playersDisplay.id = 'playersTable';
    players.appendChild(playersDisplay);

    displayTab('Players');
  } else {
    hideTab('Players');
  }

  // Determine target tab — priority: deep-link tab > deep-link event > info default > events fallback
  let targetTab: string | undefined;
  if (deepLink?.tab === 'Players' && hasParticipants) {
    targetTab = 'Players';
  } else if (deepLink?.tab === 'Schedule' && hasSchedule) {
    targetTab = 'Schedule';
  } else if (deepLink?.tab === 'Events' && hasEvents) {
    targetTab = 'Events';
  } else if (deepLink?.eventId && hasEvents) {
    targetTab = 'Events';
  } else if (hasInfo) {
    targetTab = 'Info';
  } else if (hasEvents) {
    targetTab = 'Events';
  }

  if (targetTab) {
    displayTabContent(targetTab);
  }
}
