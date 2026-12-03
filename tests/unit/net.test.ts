import { describe, expect, it, vi } from 'vitest';

import { KNOWN_RESERVED_PORTS } from 'next/dist/lib/helpers/get-reserved-port';

import { FETCH_REFUSED_EXTRA_PORTS, isRefusedPort, pickAllowedPort, unusedPort } from '../support/net';

// The ports the stubbed OS hands out, in order. While it is empty the real node:net runs.
const os = vi.hoisted(() => ({ ports: [] as number[], listens: 0 }));

vi.mock('node:net', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:net')>();
  return {
    ...actual,
    createServer: () => {
      const port = os.ports.shift();
      if (port === undefined) {
        return actual.createServer();
      }
      return {
        once: () => undefined,
        listen: (_port: number, _host: string, done: () => void) => {
          os.listens += 1;
          done();
        },
        address: () => ({ port }),
        close: (done: () => void) => done(),
      };
    },
  };
});

const NEXT_PORTS = Object.keys(KNOWN_RESERVED_PORTS).map(Number);

describe('isRefusedPort', () => {
  it('refuses every port Next refuses to start on', () => {
    expect(NEXT_PORTS.length).toBeGreaterThan(50);
    expect(NEXT_PORTS.filter((port) => !isRefusedPort(port))).toEqual([]);
  });

  it('refuses every port Node fetch refuses that Next does not list', () => {
    for (const port of FETCH_REFUSED_EXTRA_PORTS) {
      expect(NEXT_PORTS).not.toContain(port);
      expect(isRefusedPort(port)).toBe(true);
    }
  });

  it('does not refuse ordinary ports', () => {
    for (const port of [3010, 5433, 8080, 32768, 49152, 65535]) {
      expect(isRefusedPort(port)).toBe(false);
    }
  });
});

describe('Node fetch (undici) agrees with the list', () => {
  // A refused port fails before any connection is made, so this opens no socket.
  const refusal = async (port: number) => {
    try {
      await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(2000) });
    } catch (error) {
      const cause = error instanceof Error ? error.cause : undefined;
      return `${String(error)} ${String(cause)}`;
    }
    return '';
  };

  it('refuses the extra ports as a bad port, so they are really on its list', async () => {
    for (const port of FETCH_REFUSED_EXTRA_PORTS) {
      expect(await refusal(port)).toMatch(/bad port/i);
    }
  });

  it('refuses every port Next lists, so the two lists do not diverge on those', async () => {
    const notRefused: number[] = [];
    for (const port of NEXT_PORTS) {
      if (!/bad port/i.test(await refusal(port))) {
        notRefused.push(port);
      }
    }
    expect(notRefused).toEqual([]);
  });
});

describe('pickAllowedPort', () => {
  const feed = (ports: number[]) => {
    let calls = 0;
    const next = async () => {
      calls += 1;
      return ports[calls - 1] ?? ports[ports.length - 1];
    };
    return { next, calls: () => calls };
  };

  it('returns an ordinary port at once', async () => {
    const source = feed([49321]);
    expect(await pickAllowedPort(source.next)).toBe(49321);
    expect(source.calls()).toBe(1);
  });

  it('skips a port Next refuses and a port only Node fetch refuses', async () => {
    const source = feed([6000, 10080, 4190, 6679, 49321]);
    expect(await pickAllowedPort(source.next)).toBe(49321);
    expect(source.calls()).toBe(5);
  });

  it('gives up with a named error when every port it is handed is refused', async () => {
    const source = feed([6000]);
    await expect(pickAllowedPort(source.next, 3)).rejects.toThrow('no allowed loopback port after 3 tries');
    expect(source.calls()).toBe(3);
  });
});

describe('unusedPort', () => {
  it('skips a reserved port the OS hands back and returns the next one', async () => {
    os.listens = 0;
    os.ports.push(6000, 4190, 49777);
    expect(await unusedPort()).toBe(49777);
    expect(os.listens).toBe(3);
  });

  it('returns a normal port from the OS as it is', async () => {
    os.listens = 0;
    os.ports.push(49888);
    expect(await unusedPort()).toBe(49888);
    expect(os.listens).toBe(1);
  });

  it('keeps its shape on the real node:net: a number nothing refuses', async () => {
    const port = await unusedPort();
    expect(Number.isInteger(port)).toBe(true);
    expect(port).toBeGreaterThan(0);
    expect(isRefusedPort(port)).toBe(false);
  });
});
