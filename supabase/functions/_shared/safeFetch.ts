// Outbound requests to addresses that a person supplied must never reach
// private or internal networks, on the first request or on any redirect.

export class BlockedUrlError extends Error {
  constructor(message = 'Invalid or blocked URL') {
    super(message);
    this.name = 'BlockedUrlError';
  }
}

const BLOCKED_HOSTS = new Set([
  'localhost',
  'metadata',
  'metadata.google',
  'metadata.google.internal',
  'instance-data',
  'kubernetes.default',
]);
const BLOCKED_SUFFIXES = ['.localhost', '.local', '.internal', '.lan', '.home.arpa', '.svc', '.cluster.local'];
const MAX_REDIRECTS = 5;

function parseIPv4(host: string): number[] | null {
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  return parts.every((n) => n >= 0 && n <= 255) ? parts : null;
}

function isPrivateIPv4(p: number[]): boolean {
  const [a, b, c] = p;
  return (
    a === 0 || a === 10 || a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

function isPrivateIPv6(raw: string): boolean {
  const ip = raw.toLowerCase().split('%')[0];
  if (ip === '::' || ip === '::1') return true;
  // IPv4 carried inside IPv6 (mapped, compatible or NAT64).
  const dotted = ip.match(/(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
  if (dotted) {
    const v4 = parseIPv4(dotted[1]);
    return !v4 || isPrivateIPv4(v4);
  }
  const mapped = ip.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (mapped) {
    const hi = parseInt(mapped[1], 16);
    const lo = parseInt(mapped[2], 16);
    return isPrivateIPv4([hi >> 8, hi & 255, lo >> 8, lo & 255]);
  }
  if (ip.startsWith('64:ff9b:')) return true;
  const first = parseInt(ip.split(':')[0] || '0', 16);
  return (
    (first & 0xfe00) === 0xfc00 || // unique local
    (first & 0xffc0) === 0xfe80 || // link-local
    (first & 0xffc0) === 0xfec0 || // site-local
    (first & 0xff00) === 0xff00    // multicast
  );
}

/** True when the address is an IP literal inside a private or reserved range. */
export function isPrivateAddress(address: string): boolean {
  const host = address.replace(/^\[|\]$/g, '');
  const v4 = parseIPv4(host);
  if (v4) return isPrivateIPv4(v4);
  if (host.includes(':')) return isPrivateIPv6(host);
  return false;
}

/** Checks everything that can be decided without a network lookup. */
export function isPublicHttpUrl(raw: string | URL): boolean {
  let parsed: URL;
  try {
    parsed = raw instanceof URL ? raw : new URL(raw);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;
  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (!host) return false;
  if (BLOCKED_HOSTS.has(host) || BLOCKED_SUFFIXES.some((s) => host.endsWith(s))) return false;
  if (isPrivateAddress(host)) return false;
  // A bare name with no dot only resolves inside a private network.
  if (!host.includes('.') && !host.includes(':')) return false;
  return true;
}

/** True when the host is one of the domains or a subdomain of one. */
export function hostMatches(rawUrlOrHost: string, domains: string[]): boolean {
  let host = rawUrlOrHost;
  try {
    if (/^https?:\/\//i.test(rawUrlOrHost)) host = new URL(rawUrlOrHost).hostname;
  } catch {
    return false;
  }
  host = host.toLowerCase().replace(/\.$/, '');
  return domains.some((d) => host === d || host.endsWith(`.${d}`));
}

async function resolvedAddresses(host: string): Promise<string[]> {
  // deno-lint-ignore no-explicit-any
  const deno = (globalThis as any).Deno;
  if (!deno?.resolveDns) return [];
  const lookups = await Promise.allSettled([deno.resolveDns(host, 'A'), deno.resolveDns(host, 'AAAA')]);
  return lookups.flatMap((r) => (r.status === 'fulfilled' ? (r.value as string[]) : []));
}

/** Throws unless the address is a public http(s) destination. */
export async function assertPublicUrl(raw: string | URL): Promise<URL> {
  if (!isPublicHttpUrl(raw)) throw new BlockedUrlError();
  const parsed = raw instanceof URL ? raw : new URL(raw);
  const host = parsed.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  const isLiteral = !!parseIPv4(host) || host.includes(':');
  if (!isLiteral) {
    const addresses = await resolvedAddresses(host);
    if (addresses.some(isPrivateAddress)) throw new BlockedUrlError();
  }
  return parsed;
}

/**
 * fetch() that validates the destination and every redirect hop. Drop-in for
 * the global fetch; `redirect: 'manual'` returns the first response unchanged.
 */
export async function safeFetch(input: string | URL | Request, init: RequestInit = {}): Promise<Response> {
  const start = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  let current = await assertPublicUrl(start);
  const headers = new Headers(init.headers ?? {});
  let method = (init.method ?? 'GET').toUpperCase();
  let body = init.body;
  const follow = (init.redirect ?? 'follow') === 'follow';

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const response = await fetch(current.href, { ...init, method, body, headers, redirect: 'manual' });
    const location = response.headers.get('location');
    if (!follow || !location || ![301, 302, 303, 307, 308].includes(response.status)) return response;

    await response.body?.cancel().catch(() => {});
    let next: URL;
    try {
      next = new URL(location, current);
    } catch {
      throw new BlockedUrlError('Invalid redirect');
    }
    await assertPublicUrl(next);
    if (next.origin !== current.origin) {
      headers.delete('authorization');
      headers.delete('cookie');
    }
    if (response.status === 303 || ((response.status === 301 || response.status === 302) && method === 'POST')) {
      method = 'GET';
      body = undefined;
      headers.delete('content-type');
    }
    current = next;
  }
  throw new BlockedUrlError('Too many redirects');
}
