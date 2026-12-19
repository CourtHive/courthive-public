/**
 * A stand-in for competition-factory-server's `/public` Socket.IO namespace, so a journey can push `publicUpdate`
 * frames into the app's real socket.io client, and drop and restore the connection, without a server.
 *
 * The app connects with socket.io's default transports, so it opens with engine.io v4 HTTP long-polling on
 * `${API}/socket.io/`. This answers that: the handshake (`0{…}`, no upgrades, so it stays on polling), the namespace
 * connect (`40/public,…`), the client's `joinTournament` emit, and held long-polls that carry pushed events.
 * Packets in one polling payload are separated by the record separator `\x1e`.
 *
 * ORDER MATTERS: install AFTER `installApiMocks`, which aborts `/socket.io/`. Playwright runs the most recently
 * registered matching route first, so this one answers.
 */
import type { Page, Route } from '@playwright/test';

const API = 'http://localhost:8383';
const SEPARATOR = '\x1e';
const DROP = Symbol('drop');

const CORS_HEADERS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET,POST,OPTIONS',
  'access-control-allow-headers': 'content-type',
};

export interface FakePublicSocket {
  /** The tournamentId the app last joined. Poll it: `expect.poll(() => socket.joinedTournament())`. */
  joinedTournament: () => string | undefined;
  /** Push a `publicUpdate` frame to the app, as the server broadcasts one to the tournament room. */
  publicUpdate: (data: Record<string, unknown>) => void;
  /** Break the connection: the held poll fails and every request until `restore` is refused. */
  drop: () => void;
  /** Accept connections again; the app's next reconnect attempt gets a fresh session. */
  restore: () => void;
  /** How many sessions the app has opened (the first connect is 1; each reconnect adds one). */
  sessions: () => number;
}

export async function installFakePublicSocket(page: Page): Promise<FakePublicSocket> {
  const queue: string[] = [];
  let waiter: ((body: string | typeof DROP) => void) | undefined;
  let up = true;
  let sessions = 0;
  let joined: string | undefined;

  const flush = () => {
    if (!waiter || !queue.length) return;
    const answer = waiter;
    waiter = undefined;
    answer(queue.splice(0).join(SEPARATOR));
  };

  const text = (route: Route, body: string, status = 200) =>
    route.fulfill({ status, headers: { ...CORS_HEADERS, 'content-type': 'text/plain; charset=UTF-8' }, body });

  await page.route(`${API}/socket.io/**`, async (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS_HEADERS });
    if (!up) return route.abort();

    if (request.method() === 'POST') {
      for (const packet of (request.postData() ?? '').split(SEPARATOR)) {
        if (packet.startsWith('40/public')) {
          const nsp = { sid: `e2e-nsp-${sessions}` };
          queue.push(`40/public,${JSON.stringify(nsp)}`);
        }
        const event = /^42\/public,(.*)$/.exec(packet);
        if (event) {
          const [name, data] = JSON.parse(event[1]);
          if (name === 'joinTournament') joined = data?.tournamentId;
        }
      }
      flush();
      return text(route, 'ok');
    }

    // A GET without a sid opens a session; with one, it is the long-poll that carries the server's packets.
    if (!new URL(request.url()).searchParams.get('sid')) {
      sessions += 1;
      queue.length = 0;
      waiter = undefined;
      const open = {
        sid: `e2e-public-${sessions}`,
        upgrades: [],
        pingInterval: 25000,
        pingTimeout: 60000,
        maxPayload: 1e6,
      };
      return text(route, `0${JSON.stringify(open)}`);
    }
    const body = await new Promise<string | typeof DROP>((resolve) => {
      waiter = resolve;
      flush();
    });
    if (body === DROP) return text(route, 'dropped', 400);
    return text(route, body);
  });

  return {
    joinedTournament: () => joined,
    publicUpdate: (data) => {
      queue.push(`42/public,${JSON.stringify(['publicUpdate', data])}`);
      flush();
    },
    drop: () => {
      up = false;
      const answer = waiter;
      waiter = undefined;
      answer?.(DROP);
    },
    restore: () => {
      up = true;
    },
    sessions: () => sessions,
  };
}
