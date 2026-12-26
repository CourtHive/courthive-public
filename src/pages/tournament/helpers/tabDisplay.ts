import { createScheduleTable } from 'src/components/tables/scheduleTable/createScheduleTable';
import { createPlayersTable } from 'src/components/tables/playersTable/createPlayersTable';
import { getScheduledMatchUps, getParticipants } from 'src/services/api/tournamentsApi';
import { createTeamsGrid } from 'src/components/teamsGrid/createTeamsGrid';
import { markFresh, markStale, setRetry } from 'src/services/freshness';
import { updateRouteUrl } from 'src/router/router';
import { getTabContent, getTab } from './tabIds';
import { context } from 'src/common/context';

// constants
import { NONE } from 'src/common/constants/baseConstants';

export const tabNames = ['Info', 'Events', 'Schedule', 'Matches', 'Players', 'Stats'];

// Guard against phantom clicks caused by layout shift when sections show/hide
let _tabSwitching = false;

// A failed request resolves to undefined (baseApi's response interceptor swallows errors), so a refresh with no
// `data` failed: keep what is on screen and say it may be out of date, rather than rendering an empty tab.
function refreshSchedule() {
  const hydrateParticipants = false;
  getScheduledMatchUps({ tournamentId: context.tournamentId, hydrateParticipants })
    .then((result) => {
      if (!result?.data) return markStale();
      createScheduleTable({ data: result.data });
      markFresh();
    })
    .catch(markStale);
}

function refreshPlayers() {
  getParticipants({ tournamentId: context.tournamentId })
    .then((result) => {
      if (!result?.data) return markStale();
      const participants = result.data.participants || [];
      createTeamsGrid({ participants });
      createPlayersTable({
        participants,
        columnConfig: context.participantsPublishConfig?.columns,
      });
      markFresh();
    })
    .catch(markStale);
}

/** Re-fetch data for the currently active tab. Called by liveUpdates on publishChange. */
export function refreshActiveTab() {
  const tabName = context.tab;
  console.log('[liveUpdates] refreshActiveTab — tab:', tabName);
  if (tabName === 'Schedule') {
    refreshSchedule();
  } else if (tabName === 'Players') {
    refreshPlayers();
  } else if (tabName === 'Events' && context.refreshEventView) {
    context.refreshEventView();
  } else {
    console.log('[liveUpdates] no refresh handler for tab:', tabName);
    // Nothing on this tab is kept live, so there is nothing newer to fetch: what it shows is as current as it gets.
    markFresh();
  }
}

setRetry(refreshActiveTab);

/**
 * Re-render the visible tab from data already in memory, so live relay scores (overlaid at render time) show.
 * No fetch: a live score changes nothing the server holds. Called, batched, by liveUpdates.
 */
export function rerenderActiveTabForLiveScores() {
  if (context.tab === 'Events') context.rerenderEventStructure?.();
  else if (context.tab === 'Schedule') context.rerenderSchedule?.();
}

/** Patch matchUp data in-memory and re-render. Called by liveUpdates on matchUpUpdate. */
export function patchMatchUps(matchUps: any[], positionAssignments?: any[]) {
  const tabName = context.tab;
  console.log(
    '[liveUpdates] patchMatchUps — tab:',
    tabName,
    'matchUps:',
    matchUps.length,
    'positionAssignments:',
    positionAssignments?.length ?? 0,
  );
  if (tabName === 'Events' && context.patchEventMatchUps) {
    context.patchEventMatchUps(matchUps, positionAssignments);
  } else if (tabName === 'Schedule') {
    // Schedule tab doesn't have in-memory patching yet — fall back to re-fetch
    refreshSchedule();
  } else {
    console.log('[liveUpdates] no patch handler for tab:', tabName);
  }
}

export function displayTabContent(tabName, options?: { updateUrl?: boolean }) {
  if (options?.updateUrl) {
    if (_tabSwitching) return;
    _tabSwitching = true;
    requestAnimationFrame(() => {
      _tabSwitching = false;
    });
  }

  if (tabName === 'Schedule') {
    refreshSchedule();
  } else if (tabName === 'Players') {
    refreshPlayers();
  }
  context.tab = tabName;
  tabNames.forEach((name) => {
    const section = getTabContent(name);
    section.style.display = name === tabName ? 'block' : 'none';
    // The current tab is marked for assistive technology and, through the same attribute, on screen.
    const tabButton = getTab(name)?.querySelector('button');
    if (name === tabName) tabButton?.setAttribute('aria-current', 'page');
    else tabButton?.removeAttribute('aria-current');
  });

  if (options?.updateUrl) {
    const tournamentId = context.tournamentId;
    if (tabName === 'Schedule') {
      updateRouteUrl({ tournamentId, tab: 'Schedule' });
    } else if (tabName === 'Events') {
      updateRouteUrl({ tournamentId, tab: 'Events' });
    } else if (tabName === 'Players') {
      updateRouteUrl({ tournamentId, tab: 'Players' });
    } else {
      updateRouteUrl({ tournamentId });
    }
  }
}

export function displayTab(tabName) {
  const tab = getTab(tabName);
  tab.style.display = 'block';
}

export function hideTab(tabName) {
  const tab = getTab(tabName);
  tab.style.display = NONE;
}
