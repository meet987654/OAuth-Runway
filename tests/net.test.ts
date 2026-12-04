import { describe, expect, it } from "vitest";
import { assertPublicUrl, blockedReason, BlockedUrlError, guardedLookup, safeFetch, type Resolver, type Transport, type TransportRequest } from "@/lib/agent/net";

const PUBLIC = "93.184.215.14";
const resolver = (map: Record<string, string[]>): Resolver => async (h) => {
  if (!map[h]) throw new Error("ENOTFOUND");
  return map[h]!;
};

type Route = { status: number; headers?: Record<string, string>; body?: string | Uint8Array; hang?: boolean };
function fakeTransport(routes: Record<string, Route>) {
  const calls: { url: string; init: TransportRequest }[] = [];
  const t: Transport = async (url, init) => {
    calls.push({ url, init });
    const r = routes[url];
    if (!r) return { status: 404, headers: new Headers(), body: null };
    if (r.hang) {
      return new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(new Error("aborted"))));
    }
    const bytes = typeof r.body === "string" ? new TextEncoder().encode(r.body) : r.body;
    const body = bytes
      ? new ReadableStream<Uint8Array>({
          start(c) {
            for (let i = 0; i < bytes.length; i += 64 * 1024) c.enqueue(bytes.subarray(i, i + 64 * 1024));
            c.close();
          },
        })
      : null;
    return { status: r.status, headers: new Headers(r.headers), body };
  };
  return { t, calls };
}

describe("blockedReason: refused address ranges", () => {
  it.each([
    ["10.0.0.1", "10/8"],
    ["10.255.255.255", "10/8"],
    ["172.16.0.1", "172.16/12"],
    ["172.31.255.254", "172.16/12"],
    ["192.168.1.1", "192.168/16"],
    ["127.0.0.1", "loopback"],
    ["127.255.0.9", "loopback"],
    ["169.254.169.254", "metadata"],
    ["169.254.1.1", "link-local"],
    ["0.0.0.0", "this-network"],
    ["::1", "loopback"],
    ["::", "unspecified"],
    ["fc00::1", "fc00::/7"],
    ["fd12:3456:789a::1", "fc00::/7"],
    ["fe80::1", "fe80::/10"],
    ["::ffff:127.0.0.1", "IPv4-mapped loopback"],
    ["::ffff:169.254.169.254", "IPv4-mapped link-local"],
    ["::ffff:a9fe:a9fe", "IPv4-mapped link-local"],
    ["::ffff:10.0.0.1", "IPv4-mapped private"],
  ])("%s is refused (%s)", (ip, why) => {
    expect(blockedReason(ip)).toBeTruthy();
    expect(blockedReason(ip)!.toLowerCase()).toContain(why.toLowerCase().split(" ")[0]);
  });

  it.each(["8.8.8.8", "1.1.1.1", "172.32.0.1", "172.15.255.255", "192.169.0.1", "169.255.0.1", "2606:4700:4700::1111", "2a00:1450:4001::200e"])("%s is allowed", (ip) => {
    expect(blockedReason(ip)).toBeNull();
  });
});

describe("assertPublicUrl", () => {
  const ok = resolver({ "docs.example.org": [PUBLIC] });

  it.each(["ftp://docs.example.org/x", "file:///etc/passwd", "javascript:alert(1)", "gopher://docs.example.org/", "data:text/html,hi"])("refuses scheme %s", async (u) => {
    await expect(assertPublicUrl(u, ok)).rejects.toThrow(BlockedUrlError);
  });

  it("refuses URLs carrying credentials", async () => {
    await expect(assertPublicUrl("https://user:pass@docs.example.org/", ok)).rejects.toThrow(/credentials/);
  });

  it.each(["http://127.0.0.1/", "http://10.1.2.3:8080/", "http://172.20.0.5/", "http://192.168.0.1/admin", "http://169.254.169.254/latest/meta-data/", "http://[::1]/", "http://[fd00::1]/", "http://[::ffff:127.0.0.1]/", "http://0.0.0.0/"])(
    "refuses literal internal address %s",
    async (u) => {
      await expect(assertPublicUrl(u, ok)).rejects.toThrow(/refused/);
    },
  );

  it("refuses a hostname that resolves to a private address", async () => {
    await expect(assertPublicUrl("https://internal.example.org/", resolver({ "internal.example.org": ["10.0.0.7"] }))).rejects.toThrow(/10\.0\.0\.7/);
  });

  it("refuses a hostname when ANY of its addresses is internal", async () => {
    await expect(assertPublicUrl("https://mixed.example.org/", resolver({ "mixed.example.org": [PUBLIC, "127.0.0.1"] }))).rejects.toThrow(/127\.0\.0\.1/);
  });

  it("refuses a hostname that resolves to the metadata IP", async () => {
    await expect(assertPublicUrl("http://metadata.example.org/", resolver({ "metadata.example.org": ["169.254.169.254"] }))).rejects.toThrow(/metadata/);
  });

  it("refuses when DNS fails", async () => {
    await expect(assertPublicUrl("https://nx.example.org/", ok)).rejects.toThrow(/DNS lookup failed/);
  });

  it("allows a public https URL", async () => {
    await expect(assertPublicUrl("https://docs.example.org/a?b=c", ok)).resolves.toBeInstanceOf(URL);
  });
});

describe("guardedLookup (connect-time check against DNS rebinding)", () => {
  it("refuses localhost at connect time", async () => {
    const err = await new Promise<NodeJS.ErrnoException | null>((res) => guardedLookup("localhost", {}, (e) => res(e)));
    expect(err?.code).toBe("EREFUSED");
  });
});

describe("safeFetch", () => {
  const res = resolver({ "a.example.org": [PUBLIC], "b.example.org": [PUBLIC], "evil.example.org": ["192.168.1.10"] });

  it("follows up to 5 redirects, re-checking each hop", async () => {
    const routes: Record<string, Route> = {};
    for (let i = 0; i < 5; i++) routes[`https://a.example.org/${i}`] = { status: 302, headers: { location: `/${i + 1}` } };
    routes["https://a.example.org/5"] = { status: 200, headers: { "content-type": "text/html" }, body: "<p>done</p>" };
    const { t, calls } = fakeTransport(routes);
    const r = await safeFetch("https://a.example.org/0", { resolve: res, transport: t });
    expect(r.status).toBe(200);
    expect(r.finalUrl).toBe("https://a.example.org/5");
    expect(calls).toHaveLength(6);
  });

  it("refuses a 6th redirect", async () => {
    const routes: Record<string, Route> = {};
    for (let i = 0; i < 7; i++) routes[`https://a.example.org/${i}`] = { status: 301, headers: { location: `https://a.example.org/${i + 1}` } };
    const { t, calls } = fakeTransport(routes);
    await expect(safeFetch("https://a.example.org/0", { resolve: res, transport: t })).rejects.toThrow(/too many redirects/);
    expect(calls).toHaveLength(6);
  });

  it("refuses a redirect to a private host and never requests it", async () => {
    const { t, calls } = fakeTransport({ "https://a.example.org/": { status: 302, headers: { location: "http://evil.example.org/x" } } });
    await expect(safeFetch("https://a.example.org/", { resolve: res, transport: t })).rejects.toThrow(/192\.168\.1\.10/);
    expect(calls.map((c) => c.url)).toEqual(["https://a.example.org/"]);
  });

  it("refuses a redirect to the metadata IP", async () => {
    const { t, calls } = fakeTransport({ "https://a.example.org/": { status: 307, headers: { location: "http://169.254.169.254/latest/meta-data/" } } });
    await expect(safeFetch("https://a.example.org/", { resolve: res, transport: t })).rejects.toThrow(BlockedUrlError);
    expect(calls).toHaveLength(1);
  });

  it("refuses a redirect to a non-http scheme", async () => {
    const { t } = fakeTransport({ "https://a.example.org/": { status: 302, headers: { location: "file:///etc/passwd" } } });
    await expect(safeFetch("https://a.example.org/", { resolve: res, transport: t })).rejects.toThrow(/scheme/);
  });

  it("truncates bodies at 2 MB", async () => {
    const big = new Uint8Array(3 * 1024 * 1024).fill(97);
    const { t } = fakeTransport({ "https://a.example.org/big": { status: 200, headers: { "content-type": "text/plain" }, body: big } });
    const r = await safeFetch("https://a.example.org/big", { resolve: res, transport: t });
    expect(r.truncated).toBe(true);
    expect(r.body.length).toBe(2 * 1024 * 1024);
  });

  it("does not truncate a body under 2 MB", async () => {
    const { t } = fakeTransport({ "https://a.example.org/s": { status: 200, body: "x".repeat(1000) } });
    const r = await safeFetch("https://a.example.org/s", { resolve: res, transport: t });
    expect(r.truncated).toBe(false);
    expect(r.body.length).toBe(1000);
  });

  it("times out (10 s by default; 50 ms here)", async () => {
    const { t } = fakeTransport({ "https://a.example.org/slow": { status: 200, hang: true } });
    const t0 = Date.now();
    await expect(safeFetch("https://a.example.org/slow", { resolve: res, transport: t, timeoutMs: 50 })).rejects.toThrow(/timed out after 50 ms/);
    expect(Date.now() - t0).toBeLessThan(2000);
  });

  it("sends only GET with fixed headers: no cookies, no authorization", async () => {
    const { t, calls } = fakeTransport({ "https://a.example.org/": { status: 200, body: "ok" } });
    await safeFetch("https://a.example.org/", { resolve: res, transport: t });
    expect(calls[0]!.init.method).toBe("GET");
    const names = Object.keys(calls[0]!.init.headers).map((h) => h.toLowerCase());
    expect(names.sort()).toEqual(["accept", "accept-language", "user-agent"]);
  });
});
