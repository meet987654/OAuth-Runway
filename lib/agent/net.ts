/**
 * Safe outbound HTTP for the agent: fetch_page, probe_oauth, check_console and the verifier all go through here.
 * - http/https only
 * - every hostname is resolved and refused if ANY address is private, loopback, link-local or metadata
 * - redirects are followed manually (max 5) and every hop is re-checked
 * - the connection itself re-checks the resolved IP (undici connect-time lookup) so DNS rebinding can't slip through
 * - 2 MB body cap (truncates) and a 10 s total time limit
 * - never sends cookies or credentials
 */
import dns from "node:dns";
import net from "node:net";
import { Agent, fetch as undiciFetch } from "undici";
import { USER_AGENT } from "../text";

export const LIMITS = { maxBytes: 2 * 1024 * 1024, timeoutMs: 10_000, maxRedirects: 5 } as const;

export class BlockedUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BlockedUrlError";
  }
}

// ---------------------------------------------------------------- IP checks

const V4_BLOCKS: [string, number, string][] = [
  ["0.0.0.0", 8, "this-network"],
  ["10.0.0.0", 8, "private (10/8)"],
  ["100.64.0.0", 10, "carrier-grade NAT"],
  ["127.0.0.0", 8, "loopback"],
  ["169.254.0.0", 16, "link-local / cloud metadata"],
  ["172.16.0.0", 12, "private (172.16/12)"],
  ["192.0.0.0", 24, "IETF protocol assignments"],
  ["192.168.0.0", 16, "private (192.168/16)"],
  ["198.18.0.0", 15, "benchmarking"],
  ["224.0.0.0", 4, "multicast"],
  ["240.0.0.0", 4, "reserved"],
];

const v4ToInt = (ip: string) => ip.split(".").reduce((a, o) => (a << 8) + Number(o), 0) >>> 0;

function v4Blocked(ip: string): string | null {
  const n = v4ToInt(ip);
  for (const [base, bits, why] of V4_BLOCKS) {
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    if ((n & mask) === (v4ToInt(base) & mask)) return why;
  }
  return null;
}

/** Expand an IPv6 address to 8 hextets. */
function v6Hextets(ip: string): number[] {
  let s = ip.toLowerCase().split("%")[0]!;
  // Embedded IPv4 tail (e.g. ::ffff:127.0.0.1)
  const v4 = s.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) {
    const n = v4ToInt(v4[1]!);
    s = s.slice(0, -v4[1]!.length) + `${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}`;
  }
  const [head, tail] = s.includes("::") ? s.split("::") : [s, undefined];
  const h = head ? head.split(":").filter(Boolean) : [];
  const t = tail !== undefined && tail ? tail.split(":").filter(Boolean) : [];
  const fill = tail !== undefined ? 8 - h.length - t.length : 0;
  return [...h, ...Array(fill).fill("0"), ...t].map((x) => parseInt(x, 16));
}

function v6Blocked(ip: string): string | null {
  const x = v6Hextets(ip);
  if (x.length !== 8 || x.some((n) => Number.isNaN(n))) return "unparseable IPv6";
  if (x.every((n) => n === 0)) return "unspecified (::)";
  if (x.slice(0, 7).every((n) => n === 0) && x[7] === 1) return "loopback (::1)";
  // IPv4-mapped ::ffff:a.b.c.d and IPv4-compatible -> check the IPv4 address
  if (x.slice(0, 5).every((n) => n === 0) && (x[5] === 0xffff || x[5] === 0)) {
    const v4 = `${x[6]! >> 8}.${x[6]! & 255}.${x[7]! >> 8}.${x[7]! & 255}`;
    const why = v4Blocked(v4);
    return why ? `IPv4-mapped ${why}` : null;
  }
  if ((x[0]! & 0xfe00) === 0xfc00) return "unique local (fc00::/7)";
  if ((x[0]! & 0xffc0) === 0xfe80) return "link-local (fe80::/10)";
  if ((x[0]! & 0xff00) === 0xff00) return "multicast (ff00::/8)";
  return null;
}

/** Returns why an IP is refused, or null if it is a public address. */
export function blockedReason(ip: string): string | null {
  const v = net.isIP(ip);
  if (v === 4) return v4Blocked(ip);
  if (v === 6) return v6Blocked(ip);
  return "not an IP address";
}

// ---------------------------------------------------------------- DNS

export type Resolver = (host: string) => Promise<string[]>;

export const systemResolver: Resolver = async (host) => {
  const addrs = await dns.promises.lookup(host, { all: true, verbatim: true });
  return addrs.map((a) => a.address);
};

/** Throws unless the URL is http(s) and every address its host resolves to is public. */
export async function assertPublicUrl(raw: string, resolve: Resolver = systemResolver): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new BlockedUrlError(`invalid URL: ${raw}`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new BlockedUrlError(`scheme not allowed: ${url.protocol}`);
  if (url.username || url.password) throw new BlockedUrlError("URLs with credentials are not allowed");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addrs = net.isIP(host) ? [host] : await resolve(host).catch((e: Error) => {
    throw new BlockedUrlError(`DNS lookup failed for ${host}: ${e.message}`);
  });
  if (addrs.length === 0) throw new BlockedUrlError(`no addresses for ${host}`);
  for (const a of addrs) {
    const why = blockedReason(a);
    if (why) throw new BlockedUrlError(`refused ${host} -> ${a}: ${why}`);
  }
  return url;
}

/** undici connect-time lookup: re-checks the address actually dialled (defeats DNS rebinding between check and connect). */
export function guardedLookup(
  hostname: string,
  options: dns.LookupOptions,
  callback: (err: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family?: number) => void,
): void {
  dns.lookup(hostname, { ...options, all: true, verbatim: true }, (err, addresses) => {
    if (err) return callback(err, []);
    const list = addresses as dns.LookupAddress[];
    const bad = list.find((a) => blockedReason(a.address));
    if (bad || list.length === 0) {
      return callback(Object.assign(new Error(`refused ${hostname} -> ${bad?.address ?? "none"}`), { code: "EREFUSED" }), []);
    }
    if (options.all) callback(null, list);
    else callback(null, list[0]!.address, list[0]!.family);
  });
}

const agent = new Agent({ connect: { lookup: guardedLookup as never }, headersTimeout: LIMITS.timeoutMs, bodyTimeout: LIMITS.timeoutMs });

// ---------------------------------------------------------------- fetch

export type TransportRequest = { method: "GET"; headers: Record<string, string>; signal: AbortSignal };
/** Minimal response surface we need; real responses come from undici, tests pass fakes. */
export type TransportResponse = { status: number; headers: { get(name: string): string | null }; body: ReadableStream<Uint8Array> | null };
export type Transport = (url: string, init: TransportRequest) => Promise<TransportResponse>;

export const undiciTransport: Transport = async (url, init) => {
  const res = await undiciFetch(url, { ...init, redirect: "manual", dispatcher: agent });
  return { status: res.status, headers: res.headers, body: res.body as ReadableStream<Uint8Array> | null };
};

export type SafeFetchOptions = {
  resolve?: Resolver;
  transport?: Transport;
  maxBytes?: number;
  timeoutMs?: number;
  maxRedirects?: number;
  accept?: string;
  /** Stop (don't fetch) when a redirect points at this host; used by the authorize probe for its dummy redirect_uri. */
  stopAtHost?: string;
};

export type SafeFetchResult = {
  status: number;
  finalUrl: string;
  /** Every URL requested, in order (the first is the input). */
  hops: string[];
  contentType: string;
  body: string;
  truncated: boolean;
  /** Set when a redirect to `stopAtHost` was seen and not followed. */
  stoppedAt?: string;
};

const REDIRECTS = new Set([301, 302, 303, 307, 308]);

async function readCapped(body: ReadableStream<Uint8Array> | null, maxBytes: number): Promise<{ text: string; truncated: boolean }> {
  if (!body) return { text: "", truncated: false };
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let truncated = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (size + value.byteLength > maxBytes) {
      chunks.push(value.subarray(0, maxBytes - size));
      size = maxBytes;
      truncated = true;
      await reader.cancel().catch(() => {});
      break;
    }
    chunks.push(value);
    size += value.byteLength;
  }
  const buf = new Uint8Array(size);
  let off = 0;
  for (const c of chunks) {
    buf.set(c, off);
    off += c.byteLength;
  }
  return { text: new TextDecoder("utf-8", { fatal: false }).decode(buf), truncated };
}

export async function safeFetch(rawUrl: string, opts: SafeFetchOptions = {}): Promise<SafeFetchResult> {
  const resolve = opts.resolve ?? systemResolver;
  const transport = opts.transport ?? undiciTransport;
  const maxRedirects = opts.maxRedirects ?? LIMITS.maxRedirects;
  const signal = AbortSignal.timeout(opts.timeoutMs ?? LIMITS.timeoutMs);
  // Fixed, credential-free headers. No cookies, no Authorization, ever.
  const headers = {
    "user-agent": USER_AGENT,
    accept: opts.accept ?? "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
    "accept-language": "en-US,en;q=0.9",
  };

  const hops: string[] = [];
  let url = (await assertPublicUrl(rawUrl, resolve)).toString();
  for (let redirects = 0; ; redirects++) {
    hops.push(url);
    let res: TransportResponse;
    try {
      res = await transport(url, { method: "GET", headers, signal });
    } catch (e) {
      if (signal.aborted) throw new Error(`timed out after ${opts.timeoutMs ?? LIMITS.timeoutMs} ms: ${url}`);
      throw e;
    }
    const location = res.headers.get("location");
    if (REDIRECTS.has(res.status) && location) {
      await res.body?.cancel().catch(() => {});
      const next = new URL(location, url);
      if (opts.stopAtHost && next.hostname === opts.stopAtHost) {
        return { status: res.status, finalUrl: next.toString(), hops, contentType: "", body: "", truncated: false, stoppedAt: next.toString() };
      }
      if (redirects + 1 > maxRedirects) throw new BlockedUrlError(`too many redirects (> ${maxRedirects}) from ${rawUrl}`);
      url = (await assertPublicUrl(next.toString(), resolve)).toString();
      continue;
    }
    const { text, truncated } = await readCapped(res.body, opts.maxBytes ?? LIMITS.maxBytes).catch((e: Error) => {
      if (signal.aborted) throw new Error(`timed out after ${opts.timeoutMs ?? LIMITS.timeoutMs} ms: ${url}`);
      throw e;
    });
    return { status: res.status, finalUrl: url, hops, contentType: res.headers.get("content-type") ?? "", body: text, truncated };
  }
}
