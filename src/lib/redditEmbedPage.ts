import type { RedditMedia, RedditPostData } from "./redditPostData";

/**
 * Reads a post out of Reddit's own public post page (embed.reddit.com), the
 * same page other phones show inside the app. Used on iPhone when Reddit
 * refuses the plain data request, so the post still shows fully (with its
 * video) instead of dropping to a simple link card.
 */

const decode = (s: string): string =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));

const text = (s: string) => decode(s.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

const MEDIA_HOST = /^https:\/\/(?:i|preview|cf\.preview|external-preview)\.redd\.it\//i;
const SKIP_LINES = new Set(["View on Reddit", "Read more", "View in app"]);

/** Builds the public post page address for a canonical `/comments/<id>` link. */
export function toRedditEmbedPageUrl(rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl);
    if (!/(^|\.)reddit\.com$/i.test(u.hostname)) return null;
    const m = u.pathname.match(/^\/(r|user|u)\/([^/]+)\/comments\/([a-z0-9_]+)/i);
    if (!m) return null;
    const kind = m[1].toLowerCase() === "r" ? "r" : "user";
    return `https://embed.reddit.com/${kind}/${m[2]}/comments/${m[3]}/?showmedia=true`;
  } catch {
    return null;
  }
}

export function parseRedditEmbedPage(html: unknown, fallbackPermalink: string): RedditPostData | null {
  if (typeof html !== "string" || !/embed-container/.test(html)) return null;
  const clean = html.replace(/<(script|style|svg)[^>]*>[\s\S]*?<\/\1>/gi, "");
  if (/This post has been deleted|This post was removed|removed by the moderators/i.test(clean)) return null;

  let ctx: any = null;
  const ctxMatch = clean.match(/data-faceplate-tracking-context="([^"]*)"/i);
  if (ctxMatch) {
    try { ctx = JSON.parse(decode(ctxMatch[1])); } catch { ctx = null; }
  }
  const type = String(ctx?.post?.type || "").toLowerCase();

  const titleMatch =
    clean.match(/<shreddit-embed-title[^>]*>([\s\S]*?)<\/shreddit-embed-title>/i) ||
    clean.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const title = titleMatch ? text(titleMatch[1]) : "";

  const linkMatch = clean.match(/<embed-event-handler[^>]*\slink="([^"]+)"/i);
  const permalink = linkMatch ? decode(linkMatch[1]) : fallbackPermalink;

  const subMatch = clean.match(/data-testid="subreddit-name"[^>]*>([\s\S]*?)<\/a>/i);
  const subFromLink = permalink.match(/reddit\.com\/r\/([^/]+)\//i);
  const subreddit = (subMatch && text(subMatch[1])) || (subFromLink ? subFromLink[1] : "") || String(ctx?.subreddit?.name || "");

  const authorMatch = clean.match(/href="https:\/\/www\.reddit\.com\/user\/([^/"?]+)/i);
  const iconMatch = clean.match(/<img[^>]*alt="subreddit icon"[^>]*\ssrc="([^"]+)"/i);
  const timeMatch = clean.match(/<faceplate-timeago[^>]*\sts="([^"]+)"/i);
  const created = typeof ctx?.post?.created_timestamp === "number"
    ? ctx.post.created_timestamp / 1000
    : timeMatch ? Date.parse(timeMatch[1]) / 1000 : NaN;

  const count = (testId: string): number | null => {
    const m = clean.match(new RegExp(`data-testid="${testId}"[\\s\\S]{0,900}?<faceplate-number[^>]*\\snumber="(\\d+)"`, "i"));
    return m ? Number(m[1]) : null;
  };

  // Everything between the title and the vote row is the post's own content.
  const startAt = titleMatch ? clean.indexOf(titleMatch[0]) + titleMatch[0].length : 0;
  const voteAttr = clean.indexOf('data-testid="upvote"', startAt);
  const voteAt = voteAttr > startAt ? clean.lastIndexOf("<", voteAttr) : -1;
  const body = clean.slice(startAt, voteAt > startAt ? voteAt : undefined).replace(/<template[\s\S]*?<\/template>/gi, "");

  const ratioMatch = body.match(/--aspect-ratio:\s*([0-9.]+)/);
  const ratio = ratioMatch ? Number(ratioMatch[1]) : 0;
  const width = ratio > 0 ? Math.round(ratio * 1000) : null;
  const height = ratio > 0 ? 1000 : null;

  let media: RedditMedia = { type: "none" };
  const player = body.match(/<shreddit-player[^>]*>/i);
  const playerSrc = player ? player[0].match(/\ssrc="([^"]+)"/i) : null;
  if (playerSrc) {
    const poster = player![0].match(/\sposter="([^"]+)"/i);
    media = { type: "video", hlsUrl: decode(playerSrc[1]), poster: poster ? decode(poster[1]) : null, width, height };
  } else {
    const seen = new Set<string>();
    const images: { url: string; width: number | null; height: number | null }[] = [];
    for (const m of body.matchAll(/<img[^>]*\ssrc="([^"]+)"/gi)) {
      const url = decode(m[1]);
      if (!MEDIA_HOST.test(url) || seen.has(url)) continue;
      seen.add(url);
      images.push({ url, width, height });
    }
    if (images.length) media = { type: "images", images };
  }

  let selftext = "";
  if (media.type === "none") {
    selftext = decode(body.replace(/<[^>]+>/g, "\n"))
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && !SKIP_LINES.has(l) && !/^Sorry, something went wrong/i.test(l))
      .join("\n\n")
      .slice(0, 4000);
  }

  let externalUrl: string | null = null;
  let externalDomain: string | null = null;
  const outbound = typeof ctx?.post?.url === "string" ? ctx.post.url : "";
  if (type === "link" && /^https?:\/\//i.test(outbound)) {
    try {
      const host = new URL(outbound).hostname.replace(/^www\./, "");
      if (!/(^|\.)(reddit\.com|redd\.it)$/i.test(host)) {
        externalUrl = outbound;
        externalDomain = host;
      }
    } catch { /* ignore */ }
  }

  if (!title && media.type === "none" && !selftext) return null;

  return {
    subreddit,
    subredditIcon: iconMatch ? decode(iconMatch[1]) : null,
    author: authorMatch ? decodeURIComponent(authorMatch[1]) : "",
    createdUtc: Number.isFinite(created) ? created : null,
    title,
    selftext,
    score: count("upvote"),
    numComments: count("comments"),
    permalink,
    externalUrl,
    externalDomain,
    nsfw: !!ctx?.post?.nsfw,
    media,
  };
}
