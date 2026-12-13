import { createTournamentsTable } from 'src/pages/tournaments/createTournamentsTable';
import { resetTournamentMetadata } from 'src/services/tournamentMetadata';
import { renderTournament } from 'src/pages/tournament/renderTournament';
import { destroyCurrentShell, renderTrackPage } from 'src/pages/track/renderTrackPage';
import { connectAndJoinRoom, leaveRoom } from 'src/services/liveUpdates';
import { renderMagicLinkConsume } from 'src/pages/me/renderMagicLinkConsume';
import { renderVerifyEmail } from 'src/pages/me/renderVerifyEmail';
import { getTournamentInfo } from 'src/services/api/tournamentsApi';
import { renderMyCourtHive } from 'src/pages/me/renderMyCourtHive';
import { renderAvailability } from 'src/pages/me/renderAvailability';
import { renderRankingsLanding } from 'src/pages/rankings/renderRankingsLanding';
import { renderRankingListPage } from 'src/pages/rankings/renderRankingListPage';
import { renderRankingsPage } from 'src/pages/rankings/renderRankingsPage';
import { renderProgramsPage } from 'src/pages/programs/renderProgramsPage';
import { renderProgramPage } from 'src/pages/program/renderProgramPage';
import { renderConferencesPage } from 'src/pages/conferences/renderConferencesPage';
import { renderConferencePage } from 'src/pages/conference/renderConferencePage';
import { renderProposalRegistration } from 'src/pages/register/renderProposalRegistration';
import { buildTournamentPath, type TournamentPathParams } from 'src/router/tournamentPath';
import { renderPartnerConfirm } from 'src/pages/register/renderPartnerConfirm';
import { renderDefaultPage } from 'src/pages/courthive/default';
import { setDisplay } from 'src/services/transistions';
import Navigo from 'navigo';

// constants
import {
  CONFERENCE,
  CONFERENCES,
  HIVEID_MAGIC,
  HIVEID_ME,
  PROGRAM,
  PROGRAMS,
  RANKINGS,
  REGISTER,
  SPLASH,
  TOURNAMENT,
  TOURNAMENTS,
  TRACK,
} from 'src/common/constants/routerConstants';
import { context } from 'src/common/context';

function navigateToTournament({
  tournamentId,
  eventId,
  drawId,
  structureId,
  tab,
}: {
  tournamentId?: string;
  eventId?: string;
  drawId?: string;
  structureId?: string;
  tab?: string;
}) {
  // every caller is a route with a :tournamentId segment, so Navigo always supplies it
  if (!tournamentId) return;
  // Clean up any active track page shell before switching views
  destroyCurrentShell();

  showBack(context.providerAbbr);

  context.tournamentId = tournamentId;
  delete context.tab;

  setDisplay(TOURNAMENT);
  connectAndJoinRoom(tournamentId);
  getTournamentInfo({ tournamentId }).then((result) => renderTournament(result, { eventId, drawId, structureId, tab }));
}

/** The header's back link (from rootBlock): shown with a label, or hidden when there is none. */
function showBack(label?: string) {
  const back = document.getElementById('back');
  if (!back) return;
  if (label) back.textContent = label;
  back.style.display = label ? 'block' : 'none';
}

export function updateRouteUrl(params: TournamentPathParams) {
  // Use pushState directly to update URL without triggering any router handlers.
  history.pushState(null, '', `#${buildTournamentPath(params)}`);
}

/**
 * Resolve a tournament route through the router (a real navigation, unlike
 * `updateRouteUrl`'s silent URL sync). Used by the schedule's "view in draw"
 * action, which has to leave the Schedule tab and land on a specific structure.
 */
export function navigateToTournamentPath(params: TournamentPathParams): void {
  const path = buildTournamentPath(params);
  context.router?.navigate(path);
  context.router?.resolve();
}

// Re-run the handler for the URL the user is currently on. Navigo's resolve()
// no-ops when the location is unchanged (its internal "already" short-circuit
// compares the last-resolved match), so we clear that match first to force a
// re-run. Used after a HiveID sign-in so login-gated content (e.g. the
// tournament registration CTA, which reads isAuthenticated() at render time)
// re-renders in place instead of yanking the user away to their profile page.
export function refreshCurrentRoute(): void {
  const currentRouter = context.router;
  if (!currentRouter) return;
  currentRouter._setCurrent?.(null);
  currentRouter.resolve();
}

export function router() {
  const useHash = true;
  const router = new Navigo('/', { hash: useHash });

  // make accessible
  context.router = router;

  // A tournament's own title and metadata belong to its pages only (tournamentMetadata.ts): any other route puts
  // back what is true of every page. A tournament route writes its own once its info has loaded.
  router.hooks({
    before(done, match) {
      if (!match?.url?.startsWith('tournament/')) resetTournamentMetadata();
      done();
    },
  });

  router.on('/', () => {
    console.log('[router] matched: / (splash)');
    showBack();
    delete context.providerAbbr;
    destroyCurrentShell();
    leaveRoom();
    setDisplay(SPLASH);
    renderDefaultPage();
  });
  router.on('/tournaments/:providerAbbr', (match) => {
    console.log('[router] matched: /tournaments/:providerAbbr', match?.data);
    showBack();
    leaveRoom();
    const providerAbbr = match?.data?.providerAbbr?.toUpperCase();
    context.providerAbbr = providerAbbr;
    setDisplay(TOURNAMENTS);
    createTournamentsTable({ providerAbbr });
  });

  // Provider-agnostic landing — lists what's available so /services and
  // other surfaces don't have to deep-link a specific provider abbreviation.
  router.on('/rankings', () => {
    console.log('[router] matched: /rankings (landing)');
    showBack();
    destroyCurrentShell();
    leaveRoom();
    setDisplay(RANKINGS);
    const container = document.getElementById(RANKINGS);
    if (container) renderRankingsLanding(container);
  });

  // REGISTERED BEFORE '/rankings/:providerAbbr' ON PURPOSE. Navigo matches in
  // registration order, and a single-segment parameter route sitting above a
  // literal one is the classic silent capture — '/rankings/list/<id>' would be
  // read as provider 'list'. Specific first.
  router.on('/rankings/list/:snapshotId', (match) => {
    console.log('[router] matched: /rankings/list/:snapshotId', match?.data);
    showBack();
    destroyCurrentShell();
    leaveRoom();
    setDisplay(RANKINGS);
    const container = document.getElementById(RANKINGS);
    const snapshotId = match?.data?.snapshotId ?? '';
    if (container) renderRankingListPage(container, snapshotId);
  });

  router.on('/rankings/:providerAbbr', (match) => {
    console.log('[router] matched: /rankings/:providerAbbr', match?.data);
    showBack();
    destroyCurrentShell();
    leaveRoom();
    const providerAbbr = match?.data?.providerAbbr?.toUpperCase() ?? '';
    context.providerAbbr = providerAbbr;
    setDisplay(RANKINGS);
    const container = document.getElementById(RANKINGS);
    if (container) renderRankingsPage(container, providerAbbr);
  });

  router.on('/programs', () => {
    console.log('[router] matched: /programs (directory)');
    showBack();
    destroyCurrentShell();
    leaveRoom();
    setDisplay(PROGRAMS);
    const container = document.getElementById(PROGRAMS);
    if (container) renderProgramsPage(container);
  });

  router.on('/program/:teamId', (match) => {
    console.log('[router] matched: /program/:teamId', match?.data);
    showBack();
    destroyCurrentShell();
    leaveRoom();
    setDisplay(PROGRAM);
    const container = document.getElementById(PROGRAM);
    if (container) renderProgramPage(container, match?.data?.teamId ?? '');
  });

  router.on('/conferences', () => {
    console.log('[router] matched: /conferences (directory)');
    showBack();
    destroyCurrentShell();
    leaveRoom();
    setDisplay(CONFERENCES);
    const container = document.getElementById(CONFERENCES);
    if (container) renderConferencesPage(container);
  });

  router.on('/conference/:slug', (match) => {
    console.log('[router] matched: /conference/:slug', match?.data);
    showBack();
    destroyCurrentShell();
    leaveRoom();
    setDisplay(CONFERENCE);
    const container = document.getElementById(CONFERENCE);
    if (container) renderConferencePage(container, match?.data?.slug ?? '');
  });

  router.on('/register/partner/:token', (match) => {
    console.log('[router] matched: /register/partner/:token', match?.data);
    showBack();
    destroyCurrentShell();
    leaveRoom();
    setDisplay(REGISTER);
    const container = document.getElementById(REGISTER);
    if (container) void renderPartnerConfirm(container, match?.data?.token ?? '');
  });

  router.on('/register/:tournamentId', (match) => {
    console.log('[router] matched: /register/:tournamentId', match?.data);
    showBack();
    destroyCurrentShell();
    leaveRoom();
    setDisplay(REGISTER);
    const container = document.getElementById(REGISTER);
    if (container) renderProposalRegistration(container, match?.data?.tournamentId ?? '');
  });

  router.on('/tournament/:tournamentId/event/:eventId/draw/:drawId/structure/:structureId', (match) => {
    console.log('[router] matched: /tournament/.../structure/:structureId', match?.data);
    navigateToTournament({
      tournamentId: match?.data?.tournamentId,
      eventId: match?.data?.eventId,
      drawId: match?.data?.drawId,
      structureId: match?.data?.structureId,
    });
  });
  router.on('/tournament/:tournamentId/event/:eventId/draw/:drawId', (match) => {
    console.log('[router] matched: /tournament/.../draw/:drawId', match?.data);
    navigateToTournament({
      tournamentId: match?.data?.tournamentId,
      eventId: match?.data?.eventId,
      drawId: match?.data?.drawId,
    });
  });
  router.on('/tournament/:tournamentId/event/:eventId', (match) => {
    console.log('[router] matched: /tournament/.../event/:eventId', match?.data);
    navigateToTournament({
      tournamentId: match?.data?.tournamentId,
      eventId: match?.data?.eventId,
    });
  });

  router.on('/tournament/:tournamentId/events', (match) => {
    navigateToTournament({
      tournamentId: match?.data?.tournamentId,
      tab: 'Events',
    });
  });

  router.on('/tournament/:tournamentId/schedule', (match) => {
    navigateToTournament({
      tournamentId: match?.data?.tournamentId,
      tab: 'Schedule',
    });
  });

  router.on('/tournament/:tournamentId/participants', (match) => {
    navigateToTournament({
      tournamentId: match?.data?.tournamentId,
      tab: 'Players',
    });
  });

  router.on('/tournament/:tournamentId', (match) => {
    navigateToTournament({
      tournamentId: match?.data?.tournamentId,
    });
  });

  // Register the more specific availability route before /me so the exact-match
  // /me handler never shadows it.
  router.on('/me/availability/:providerAbbr', (match) => {
    console.log('[router] matched: /me/availability/:providerAbbr', match?.data);
    showBack();
    destroyCurrentShell();
    leaveRoom();
    setDisplay(HIVEID_ME);
    const container = document.getElementById(HIVEID_ME);
    if (container) renderAvailability(container, match?.data?.providerAbbr ?? '');
  });

  router.on('/me', () => {
    console.log('[router] matched: /me (HiveID profile)');
    showBack();
    destroyCurrentShell();
    leaveRoom();
    setDisplay(HIVEID_ME);
    const container = document.getElementById(HIVEID_ME);
    if (container) renderMyCourtHive(container);
  });

  router.on('/hiveid/magic/:code', (match) => {
    const code = match?.data?.code;
    console.log('[router] matched: /hiveid/magic/:code');
    showBack();
    destroyCurrentShell();
    leaveRoom();
    setDisplay(HIVEID_MAGIC);
    const container = document.getElementById(HIVEID_MAGIC);
    if (container) renderMagicLinkConsume(container, code ?? '');
  });

  // Email-verification landing — reuses the transient HIVEID_MAGIC container
  // (both are short-lived landing pages, never shown simultaneously).
  router.on('/verify-email/:token', (match) => {
    const token = match?.data?.token;
    console.log('[router] matched: /verify-email/:token');
    showBack();
    destroyCurrentShell();
    leaveRoom();
    setDisplay(HIVEID_MAGIC);
    const container = document.getElementById(HIVEID_MAGIC);
    if (container) renderVerifyEmail(container, token ?? '');
  });

  // Phase 2 — interactive tracking sandbox. Local-only, no server writes.
  router.on('/track/:tournamentId/:matchUpId', (match) => {
    const tournamentId = match?.data?.tournamentId;
    const matchUpId = match?.data?.matchUpId;
    if (!tournamentId || !matchUpId) {
      router.navigate('/');
      return;
    }
    console.log('[router] matched: /track/:tournamentId/:matchUpId', match?.data);
    showBack('Back');
    leaveRoom();
    setDisplay(TRACK);
    const container = document.getElementById(TRACK);
    if (container) {
      void renderTrackPage({ container, tournamentId, matchUpId });
    }
  });

  router.notFound((match) => {
    console.log('[router] notFound — url:', match?.url, 'hashString:', match?.hashString, 'data:', match?.data);
    router.navigate('/');
  });
  router.resolve();

  // Navigo listens for popstate (back/forward) but not hashchange;
  // re-resolve when the user edits the URL hash directly in the address bar
  globalThis.addEventListener('hashchange', () => router.resolve());

  return router;
}
