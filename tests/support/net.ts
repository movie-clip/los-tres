import { createServer } from 'node:net';

import { isPortIsReserved } from 'next/dist/lib/helpers/get-reserved-port';

/**
 * Ports Node's fetch (undici) refuses that Next's own list (the WHATWG port-blocking
 * list, as of Next 16.4.6) does not hold yet. Checked against Node 22.20 by sweeping
 * fetch over every port: 4190 (sieve) and 6679 (osaut) are refused as "bad port".
 * tests/unit/net.test.ts fails if either stops being refused or if Next's list gains a
 * port this module no longer covers.
 */
export const FETCH_REFUSED_EXTRA_PORTS: readonly number[] = [4190, 6679];

/** A port `next dev` or `next start` refuses to start on, or Node's fetch refuses to connect to. */
export function isRefusedPort(port: number): boolean {
  return isPortIsReserved(port) || FETCH_REFUSED_EXTRA_PORTS.includes(port);
}

/** Asks the OS for a free loopback port once. It may be one a client refuses. */
function osFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

/** Takes ports from `next` until one is not refused; gives up after `attempts` refused ports. */
export async function pickAllowedPort(next: () => Promise<number>, attempts = 50): Promise<number> {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const port = await next();
    if (!isRefusedPort(port)) {
      return port;
    }
  }
  throw new Error(`no allowed loopback port after ${attempts} tries`);
}

/**
 * A loopback port nothing listens on, for "database unreachable" cases and for a
 * server the test starts. Never a port Next refuses to start on or Node's fetch
 * refuses to connect to.
 */
export async function unusedPort(): Promise<number> {
  return pickAllowedPort(osFreePort);
}
