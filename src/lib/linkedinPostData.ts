import { Capacitor, CapacitorHttp } from "@capacitor/core";
import { supabase } from "@/integrations/supabase/client";

/**
 * iPhone app only: LinkedIn refuses to show its post frame inside the app
 * (capacitor:// pages never match its allowed parents), which left a blank
 * white box. Instead the app reads LinkedIn's public post page — on the phone
 * first, through Aelixto's server as a backup — and draws the post itself.
 */

export const LINKEDIN_FRAME_BLOCKED = Capacitor.isNativePlatform() && Capacitor.getPlatform() === "ios";

export type LinkedInMedia =
  | { type: "video"; src: string; poster: string | null; aspectRatio: number | null }
  | { type: "images"; images: string[] }
  | { type: "none" };

export interface LinkedInPostData {
  author: string;
  authorUrl: string | null;
  avatar: string | null;
  timeAgo: string;
  text: string;
  reactions: number | null;
  comments: number | null;
  permalink: string;
  media: LinkedInMedia;
}

const decode = (s: string): string =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));

/** The post's LinkedIn id (`urn:li:activity:123`), from any common post link. */
export function linkedInPostUrn(rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl);
    if (!/(^|\.)linkedin\.com$/i.test(u.hostname)) return null;
    const path = decodeURIComponent(u.pathname);
    const feed = path.match(/\/feed\/update\/(urn:li:(?:activity|share|ugcPost):\d+)/i);
    if (feed) return feed[1];
    const post = path.match(/\/posts\/[^/]+[_-](ugcPost|activity|share)-(\d+)-/i);
    if (post) return `urn:li:${post[1]}:${post[2]}`;
    return null;
  } catch {
    return null;
  }
}

export const linkedInEmbedPageUrl = (urn: string) => `https://www.linkedin.com/embed/feed/update/${urn}`;

const isLicdn = (u: string) => /^https:\/\/[a-z0-9.-]+\.licdn\.com\//i.test(u);

/** Pure parser for LinkedIn's public post page. */
export function parseLinkedInEmbedPage(html: unknown, fallbackPermalink: string): LinkedInPostData | null {
  if (typeof html !== "string" || !/main-feed-activity-embed-card/.test(html)) return null;
  const clean = html.replace(/<(script|style|svg)[^>]*>[\s\S]*?<\/\1>/gi, "");
  const start = clean.indexOf("main-feed-activity-embed-card");
  const card = clean.slice(start);

  const nameMatch = card.match(/<a[^>]*data-tracking-control-name="public_post_embed_feed-actor-name"[^>]*>([\s\S]*?)<\/a>/i);
  const author = nameMatch ? decode(nameMatch[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim() : "";
  const authorHref = nameMatch ? nameMatch[0].match(/\shref="([^"]+)"/i) : null;
  const avatarMatch = card.match(/aria-label="View (?:profile|organization page) for[^"]*"[^>]*data-delayed-url="([^"]+)"/i)
    || card.match(/data-delayed-url="(https:\/\/media\.licdn\.com\/dms\/image\/[^"]*(?:profile-displayphoto|company-logo)[^"]*)"/i);
  const timeMatch = card.match(/<time[^>]*>\s*([^<]+?)\s*</i);

  const textMatch = card.match(/<p[^>]*data-test-id="main-feed-activity-embed-card__commentary"[^>]*>([\s\S]*?)<\/p>/i);
  const text = textMatch
    ? decode(textMatch[1].replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "")).replace(/[ \t]+\n/g, "\n").trim()
    : "";

  const urnMatch = card.match(/data-activity-urn="(urn:li:activity:\d+)"/i) || clean.match(/data-activity-urn="(urn:li:activity:\d+)"/i);
  const permalink = urnMatch ? `https://www.linkedin.com/feed/update/${urnMatch[1]}` : fallbackPermalink;

  const count = (attr: string): number | null => {
    const m = card.match(new RegExp(`${attr}="(\\d+)"`, "i"));
    return m ? Number(m[1]) : null;
  };

  // The post's own media sits between its text and the reactions row.
  const from = textMatch ? card.indexOf(textMatch[0]) + textMatch[0].length : 0;
  const actionsAt = card.indexOf("main-feed-activity-embed-card__social-actions", from);
  const body = card.slice(from, actionsAt > from ? actionsAt : undefined);

  let media: LinkedInMedia = { type: "none" };
  const video = body.match(/<video[^>]*>/i);
  if (video) {
    let src = "";
    const sources = video[0].match(/data-sources="([^"]+)"/i);
    if (sources) {
      try {
        const list = JSON.parse(decode(sources[1])) as { src?: string; type?: string; "data-bitrate"?: number }[];
        const mp4 = list.filter((s) => s?.src && isLicdn(s.src) && (!s.type || /mp4/i.test(s.type)));
        mp4.sort((a, b) => (b["data-bitrate"] || 0) - (a["data-bitrate"] || 0));
        src = mp4[0]?.src || "";
      } catch { /* ignore */ }
    }
    const poster = video[0].match(/data-poster-url="([^"]+)"/i);
    const ratio = video[0].match(/data-aspect-ratio="([0-9.]+)"/i);
    if (src) {
      media = { type: "video", src, poster: poster ? decode(poster[1]) : null, aspectRatio: ratio ? Number(ratio[1]) || null : null };
    } else if (poster) {
      media = { type: "images", images: [decode(poster[1])] };
    }
  }
  if (media.type === "none") {
    const images: string[] = [];
    for (const m of body.matchAll(/<img[^>]*data-delayed-url="([^"]+)"/gi)) {
      const url = decode(m[1]);
      if (!isLicdn(url) || /static\.licdn\.com|profile-displayphoto|company-logo/i.test(url) || images.includes(url)) continue;
      images.push(url);
    }
    if (images.length) media = { type: "images", images };
  }

  if (!author && !text && media.type === "none") return null;

  return {
    author,
    authorUrl: authorHref ? decode(authorHref[1]) : null,
    avatar: avatarMatch && isLicdn(decode(avatarMatch[1])) ? decode(avatarMatch[1]) : null,
    timeAgo: timeMatch ? decode(timeMatch[1]).trim() : "",
    text,
    reactions: count("data-num-reactions"),
    comments: count("data-num-comments"),
    permalink,
    media,
  };
}

const HEADERS = {
  Accept: "text/html",
  "Accept-Language": "en-US,en;q=0.9",
  "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
};
const CACHE_KEY = "aelixto.linkedinCard.v1";
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const memory = new Map<string, LinkedInPostData>();
const inflight = new Map<string, Promise<LinkedInPostData | null>>();

const readStore = (): Record<string, { t: number; d: LinkedInPostData }> => {
  try { return JSON.parse(localStorage.getItem(CACHE_KEY) || "{}"); } catch { return {}; }
};

const writeStore = (urn: string, d: LinkedInPostData) => {
  try {
    const store = readStore();
    const now = Date.now();
    for (const k of Object.keys(store)) if (now - store[k].t > CACHE_TTL_MS) delete store[k];
    store[urn] = { t: now, d };
    const keys = Object.keys(store);
    if (keys.length > 100) keys.sort((a, b) => store[a].t - store[b].t).slice(0, keys.length - 100).forEach((k) => delete store[k]);
    localStorage.setItem(CACHE_KEY, JSON.stringify(store));
  } catch { /* storage full or unavailable */ }
};

export function getCachedLinkedInPost(url: string): LinkedInPostData | null {
  const urn = linkedInPostUrn(url);
  if (!urn) return null;
  const hit = memory.get(urn);
  if (hit) return hit;
  const stored = readStore()[urn];
  if (stored && Date.now() - stored.t < CACHE_TTL_MS) {
    memory.set(urn, stored.d);
    return stored.d;
  }
  return null;
}

const withTimeout = <T,>(p: Promise<T>, ms: number) =>
  Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), ms))]);

async function fromPhone(urn: string, permalink: string): Promise<LinkedInPostData | null> {
  try {
    const res = await withTimeout(CapacitorHttp.get({ url: linkedInEmbedPageUrl(urn), headers: HEADERS, responseType: "text" }), 8000);
    if (res.status < 200 || res.status >= 300) return null;
    return parseLinkedInEmbedPage(res.data, permalink);
  } catch {
    return null;
  }
}

async function fromServer(url: string, permalink: string): Promise<LinkedInPostData | null> {
  try {
    const { data, error } = await withTimeout(supabase.functions.invoke("linkedin-embed-page", { body: { url } }), 12000);
    if (error || !data?.html) return null;
    return parseLinkedInEmbedPage(data.html, permalink);
  } catch {
    return null;
  }
}

export function fetchLinkedInPost(url: string): Promise<LinkedInPostData | null> {
  const urn = linkedInPostUrn(url);
  if (!urn) return Promise.resolve(null);
  const cached = getCachedLinkedInPost(url);
  if (cached) return Promise.resolve(cached);
  const existing = inflight.get(urn);
  if (existing) return existing;

  const job = (async () => {
    try {
      const parsed = (await fromPhone(urn, url)) || (await fromServer(url, url));
      if (!parsed) return null;
      memory.set(urn, parsed);
      writeStore(urn, parsed);
      return parsed;
    } finally {
      inflight.delete(urn);
    }
  })();
  inflight.set(urn, job);
  return job;
}
