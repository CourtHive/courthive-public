/**
 * Live tournament updates via Socket.IO.
 *
 * Connects to the server's /public namespace, joins the active tournament room,
 * and re-fetches the current tab's data when a publicUpdate is broadcast.
 * Also handles `liveScore` events (compact PublicLivePayload broadcasts
 * derived from the bolt-history pipeline) by routing them into the
 * in-memory live bolt scores store.
 *
 * This is a read-only listener — the public viewer never sends mutations.
 */
import {
  refreshActiveTab,
  patchMatchUps,
  rerenderActiveTabForLiveScores,
} from 'src/pages/tournament/helpers/tabDisplay';
import { connectLiveRelay, disconnectLiveRelay, LIVE_RELAY_SCORE_EVENT } from 'src/services/liveRelayScores';
import { isFullyUnpublished } from 'src/pages/tournament/renderTournament';
import type { PublicLivePayload } from 'src/services/publicLiveTypes';
import { applyLiveScorePayload } from 'src/services/liveBoltScores';
import { getTournamentInfo } from 'src/services/api/tournamentsApi';
import { markStale, resetFreshness } from 'src/services/freshness';
import { context } from 'src/common/context';
import { io, Socket } from 'socket.io-client';

let socket: Socket | undefined;
let currentRoom: string | undefined;

// The `/public` pushes are what keep the page current. A drop longer than this marks the data out of date; a shorter
// one (a network blip, a server restart, a deploy) passes unannounced, and the reconnect re-fetch catches up either way.
const DROP_GRACE_MS = 30_000;
let dropTimer: ReturnType<typeof setTimeout> | undefined;
let everConnected = false;

function clearDropTimer(): void {
  if (dropTimer) clearTimeout(dropTimer);
  dropTimer = undefined;
}

// Relay live scores arrive per point, across every match on the page: re-render the visible tab at most once per
// LIVE_RERENDER_MS so a busy tournament does not rebuild the bracket for every point of every match.
const LIVE_RERENDER_MS = 250;
let liveRerenderTimer: ReturnType<typeof setTimeout> | undefined;
let liveRelayListening = false;

function scheduleLiveRerender(): void {
  if (liveRerenderTimer) return;
  liveRerenderTimer = setTimeout(() => {
    liveRerenderTimer = undefined;
    rerenderActiveTabForLiveScores();
  }, LIVE_RERENDER_MS);
}

/** The score-relay's `/live` feed rides the same tournament lifecycle as `/public`. */
function joinLiveRelay(tournamentId: string): void {
  if (!liveRelayListening && typeof globalThis.window !== 'undefined') {
    globalThis.window.addEventListener(LIVE_RELAY_SCORE_EVENT, scheduleLiveRerender);
    liveRelayListening = true;
  }
  connectLiveRelay(tournamentId);
}

function getServerUrl(): string {
  const local = globalThis.location.host.includes('localhost') || globalThis.location.hostname === '127.0.0.1';
  return window['dev']?.baseURL || (local ? 'http://localhost:8383' : 'https://courthive.net');
}

export function connectAndJoinRoom(tournamentId: string): void {
  if (!tournamentId) return;
  joinLiveRelay(tournamentId);

  // Already in this room
  if (currentRoom === tournamentId && socket?.connected) return;

  // Leave previous room if any
  if (currentRoom && socket?.connected) {
    socket.emit('leaveTournament', { tournamentId: currentRoom });
  }

  if (!socket) {
    const serverUrl = getServerUrl();
    console.log('[liveUpdates] connecting to', `${serverUrl}/public`);
    socket = io(`${serverUrl}/public`, {
      reconnectionDelay: 1000,
      reconnectionAttempts: Infinity,
      timeout: 20000,
    });

    socket.on('connect', () => {
      console.log('[liveUpdates] connected — id:', socket?.id);
      clearDropTimer();
      // Updates broadcast while the socket was down were missed: re-fetch what is on screen.
      if (everConnected && currentRoom) refreshActiveTab();
      everConnected = true;
      // Re-join room after reconnect
      if (currentRoom) {
        console.log('[liveUpdates] joining room:', currentRoom);
        socket?.emit('joinTournament', { tournamentId: currentRoom });
      }
    });

    socket.on('disconnect', (reason) => {
      console.log('[liveUpdates] disconnected — reason:', reason);
      if (reason === 'io client disconnect' || !currentRoom) return;
      clearDropTimer();
      dropTimer = setTimeout(markStale, DROP_GRACE_MS);
    });

    socket.on('connect_error', (err) => {
      console.warn('[liveUpdates] connect_error:', err.message);
    });

    socket.on('exception', (data) => {
      console.warn('[liveUpdates] server exception:', data);
    });

    socket.on('publicUpdate', (data) => {
      console.log('[liveUpdates] received publicUpdate:', JSON.stringify(data, null, 2));
      if (data?.type === 'matchUpUpdate' && data.matchUps?.length) {
        patchMatchUps(data.matchUps, data.positionAssignments);
      } else if (data?.type === 'publishChange') {
        // Re-check tournament-level publish state so that a full unpublish
        // navigates the visitor away. If still published, fall through to
        // the active-tab refresh so locally-cached views update.
        const tournamentId = currentRoom;
        if (!tournamentId) return;
        getTournamentInfo({ tournamentId }).then((result) => {
          const tournamentInfo = result?.data?.tournamentInfo;
          // A failed request resolves to undefined: that says nothing about publish state, so stay and say the page
          // may be out of date instead of treating it as an unpublish.
          if (!tournamentInfo) return markStale();
          if (isFullyUnpublished(tournamentInfo)) {
            const providerAbbr = context.providerAbbr;
            context.router?.navigate(providerAbbr ? `/tournaments/${providerAbbr}` : '/');
            return;
          }
          refreshActiveTab();
        });
      } else {
        // unknown — full re-fetch
        refreshActiveTab();
      }
    });

    // liveScore: compact PublicLivePayload from competition-factory-server's
    // public-live projector, dispatched on every bolt-history upsert. Phase 1
    // routes the payload into the in-memory store; future visualizations
    // subscribe via the `liveBoltScoreUpdated` window event.
    socket.on('liveScore', (data: PublicLivePayload) => {
      if (!data?.matchUpId) {
        console.warn('[liveUpdates] liveScore missing matchUpId — skipping');
        return;
      }
      applyLiveScorePayload(data);
    });
  }

  currentRoom = tournamentId;
  if (socket.connected) {
    console.log('[liveUpdates] already connected, joining room:', tournamentId);
    socket.emit('joinTournament', { tournamentId });
  } else {
    console.log('[liveUpdates] not yet connected, will join room on connect');
  }
}

export function leaveRoom(): void {
  if (currentRoom && socket?.connected) {
    socket.emit('leaveTournament', { tournamentId: currentRoom });
  }
  currentRoom = undefined;
  clearDropTimer();
  resetFreshness();
  disconnectLiveRelay();
}

export function disconnectSocket(): void {
  leaveRoom();
  socket?.disconnect();
  socket = undefined;
}
