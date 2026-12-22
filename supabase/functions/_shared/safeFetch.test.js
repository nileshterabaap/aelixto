import { describe, expect, it } from "bun:test";
import { hostMatches, isPrivateAddress, isPublicHttpUrl } from "./safeFetch.ts";

describe("outbound address checks", () => {
  it("allows ordinary public websites", () => {
    expect(isPublicHttpUrl("https://www.reddit.com/r/pics/comments/abc/")).toBe(true);
    expect(isPublicHttpUrl("http://example.com/a?b=1")).toBe(true);
    expect(isPublicHttpUrl("https://8.8.8.8/")).toBe(true);
  });

  it("refuses internal and private destinations", () => {
    for (const url of [
      "http://localhost/", "http://127.0.0.1/", "http://2130706433/", "http://0x7f.1/",
      "http://10.1.2.3/", "http://172.20.0.1/", "http://192.168.1.1/", "http://169.254.169.254/latest/meta-data/",
      "http://100.64.0.1/", "http://[::1]/", "http://[::ffff:127.0.0.1]/", "http://[fd00::1]/", "http://[fe80::1]/",
      "http://metadata.google.internal/", "http://service.internal/", "http://intranet/", "http://printer.local/",
    ]) {
      expect(isPublicHttpUrl(url)).toBe(false);
    }
  });

  it("refuses non-web addresses and embedded credentials", () => {
    expect(isPublicHttpUrl("file:///etc/passwd")).toBe(false);
    expect(isPublicHttpUrl("ftp://example.com/")).toBe(false);
    expect(isPublicHttpUrl("https://user:pass@example.com/")).toBe(false);
    expect(isPublicHttpUrl("not a url")).toBe(false);
  });

  it("recognises private addresses returned by a name lookup", () => {
    expect(isPrivateAddress("10.0.0.5")).toBe(true);
    expect(isPrivateAddress("::ffff:a00:5")).toBe(true);
    expect(isPrivateAddress("93.184.216.34")).toBe(false);
    expect(isPrivateAddress("2606:4700:4700::1111")).toBe(false);
  });

  it("matches a domain by its real host, not by text inside the address", () => {
    expect(hostMatches("https://fb.watch/abc", ["fb.watch"])).toBe(true);
    expect(hostMatches("https://m.facebook.com/share/x", ["facebook.com"])).toBe(true);
    expect(hostMatches("https://evil.example/fb.watch", ["fb.watch"])).toBe(false);
    expect(hostMatches("https://fb.watch.evil.example/", ["fb.watch"])).toBe(false);
    expect(hostMatches("https://notfacebook.com/", ["facebook.com"])).toBe(false);
  });
});

describe("redirect handling", () => {
  const realFetch = globalThis.fetch;
  const withFetch = async (handler, run) => {
    globalThis.fetch = handler;
    try { return await run(); } finally { globalThis.fetch = realFetch; }
  };
  const redirect = (location) => new Response(null, { status: 302, headers: { location } });

  it("follows a redirect to another public address", async () => {
    const { safeFetch } = await import("./safeFetch.ts");
    const seen = [];
    const res = await withFetch(async (url) => {
      seen.push(url);
      return url.includes("start") ? redirect("https://93.184.216.34/final") : new Response("ok");
    }, () => safeFetch("https://8.8.8.8/start"));
    expect(await res.text()).toBe("ok");
    expect(seen).toEqual(["https://8.8.8.8/start", "https://93.184.216.34/final"]);
  });

  it("refuses a public address that redirects to a private one", async () => {
    const { safeFetch, BlockedUrlError } = await import("./safeFetch.ts");
    const seen = [];
    await expect(withFetch(async (url) => {
      seen.push(url);
      return redirect("http://169.254.169.254/latest/meta-data/");
    }, () => safeFetch("https://8.8.8.8/start"))).rejects.toBeInstanceOf(BlockedUrlError);
    expect(seen).toEqual(["https://8.8.8.8/start"]);
  });

  it("never contacts a private address in the first place", async () => {
    const { safeFetch, BlockedUrlError } = await import("./safeFetch.ts");
    let called = false;
    await expect(withFetch(async () => { called = true; return new Response("x"); },
      () => safeFetch("http://127.0.0.1:8080/"))).rejects.toBeInstanceOf(BlockedUrlError);
    expect(called).toBe(false);
  });
});
