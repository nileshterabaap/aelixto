import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.4";

import { checkInstagramSource, clearRestoredSourceAlerts } from "../_shared/sourceAvailability.ts";
import { safeFetch } from "../_shared/safeFetch.ts";
import { callerClient, getCallerId, isBackendCall } from "../_shared/caller.ts";

// Someone who does not own a post can ask for a re-check only this often.
const RECHECK_COOLDOWN_MS = 10 * 60 * 1000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

type Verdict = "ok" | "removed" | "unknown";

const UA =
  "Mozilla/5.0 (compatible; AelixtoBot/1.0; +https://aelixto.com)";

function extractFacebookNextUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw);
    if (!/(^|\.)facebook\.com$/i.test(parsed.hostname)) return null;
    const next = parsed.searchParams.get("next");
    if (!next) return null;
    const decoded = decodeURIComponent(next);
    const nextUrl = new URL(decoded);
    if (!/(^|\.)facebook\.com$/i.test(nextUrl.hostname)) return null;
    const looksLikePost =
      /\/story\.php/i.test(nextUrl.pathname) ||
      /\/permalink\.php/i.test(nextUrl.pathname) ||
      /\/(?:photo|photos|posts|videos?|watch|reel)\b/i.test(nextUrl.pathname) ||
      nextUrl.searchParams.has("story_fbid") ||
      nextUrl.searchParams.has("fbid") ||
      nextUrl.searchParams.has("v");
    return looksLikePost ? nextUrl.toString() : null;
  } catch {
    return null;
  }
}

async function fetchWithTimeout(url: string, init: RequestInit = {}, ms = 8000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await safeFetch(url, { ...init, signal: ctrl.signal, redirect: "follow" });
  } finally {
    clearTimeout(t);
  }
}

function ytId(u: string): string | null {
  const m = u.match(
    /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/|v\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/
  );
  return m?.[1] ?? null;
}

export async function validate(platform: string | null, url: string | null): Promise<Verdict> {
  if (!url) return "unknown";
  const p = (platform || "").toLowerCase();
  const meta = Deno.env.get("META_APP_TOKEN");

  try {
    // ===== Instagram =====
    if (p === "instagram" || /instagram\.com\//i.test(url)) {
      return await checkInstagramSource(url, meta, fetchWithTimeout);
    }

    // ===== Facebook =====
    if (p === "facebook" || /facebook\.com\/|fb\.watch\//i.test(url)) {
      if (meta) {
        const ep = /\/videos?\/|\/reel\/|fb\.watch\//i.test(url) ? "oembed_video" : "oembed_post";
        const r = await fetchWithTimeout(
          `https://graph.facebook.com/v18.0/${ep}?url=${encodeURIComponent(url)}&access_token=${meta}`
        );
        if (r.ok) return "ok";
        if (r.status === 404 || r.status === 400) {
          const text = await r.text();
          if (/not found|does not exist|unsupported|cannot be loaded|object with id|unavailable/i.test(text)) {
            return "unknown";
          }
        }
      }
      // Redirect check — private FB content redirects to /login/ or /unsupportedbrowser
      try {
        const r = await fetchWithTimeout(url, { headers: { "User-Agent": UA } });
        const finalUrl = r.url || "";
        if (/\/login\//i.test(finalUrl)) {
          // Facebook photo/share links often redirect anonymous server fetches
          // through /login/?next=<real post URL> even when the post is public
          // and embeddable. Treat those as reachable instead of blocking image
          // posts at creation time.
          if (extractFacebookNextUrl(finalUrl)) return "ok";
          return "unknown";
        }
        if (r.status === 404 || r.status === 410) return "unknown";
      } catch (_e) { /* ignore */ }
      return "unknown";
    }

    // ===== YouTube =====
    if (p === "youtube" || /youtube\.com\/|youtu\.be\//i.test(url)) {
      const id = ytId(url);
      if (!id) return "unknown";
      const r = await fetchWithTimeout(
        `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${id}&format=json`
      );
      if (r.ok) return "ok";
      if (r.status === 404) return "removed";
      return "unknown";
    }

    // ===== TikTok =====
    if (p === "tiktok" || /tiktok\.com\//i.test(url)) {
      const r = await fetchWithTimeout(
        `https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`
      );
      if (r.ok) return "ok";
      if (r.status === 404) return "removed";
      return "unknown";
    }

    // ===== Reddit =====
    if (p === "reddit" || /reddit\.com\//i.test(url)) {
      const jsonUrl = url.replace(/\/?$/, "") + ".json";
      const r = await fetchWithTimeout(jsonUrl, { headers: { "User-Agent": UA } });
      if (r.status === 404) return "removed";
      if (!r.ok) return "unknown";
      try {
        const j = await r.json();
        const post = j?.[0]?.data?.children?.[0]?.data;
        if (!post) return "unknown";
        if (post.removed_by_category || post.removed || post.selftext === "[removed]" || post.selftext === "[deleted]") {
          return "removed";
        }
        return "ok";
      } catch {
        return "unknown";
      }
    }

    if (p === "x" || p === "twitter" || /(^|\/\/|\.)(x|twitter)\.com\//i.test(url)) {
      const r = await fetchWithTimeout(`https://publish.twitter.com/oembed?omit_script=1&url=${encodeURIComponent(url)}`);
      if (r.ok) return "ok";
      return r.status === 404 ? "removed" : "unknown";
    }

    // ===== Generic (Threads, LinkedIn, Pinterest, Quora, articles) =====
    // These platforms aggressively block non-browser User-Agents and frequently
    // return 404/403/410 to anonymous server fetches even when the post is
    // public and embeddable. We cannot reliably distinguish "removed" from
    // "bot-blocked" without an official API/token, so always return "unknown"
    // and never fire a false "post removed" notification for these platforms.
    if (
      p === "threads" || p === "x" || p === "twitter" || p === "linkedin" ||
      p === "pinterest" || p === "quora" || p === "medium" || p === "article" || p === "external" ||
      /threads\.(net|com)|x\.com|twitter\.com|linkedin\.com|pinterest\.com|pin\.it|quora\.com|medium\.com/i.test(url)
    ) {
      return "unknown";
    }

    return "unknown";
  } catch (_e) {
    return "unknown";
  }
}

export async function processPost(
  supabase: ReturnType<typeof createClient>,
  post: { id: string; user_id: string; platform: string | null; media_url: string | null; thumbnail_url: string | null; title: string | null; content: string | null; broken_check_count: number; broken_first_seen_at: string | null }
): Promise<{ verdict: Verdict; deleted: boolean }> {
  const verdict = await validate(post.platform, post.media_url);
  const now = new Date().toISOString();

  if (verdict === "ok") {
    await supabase.from("posts").update({
      last_validated_at: now,
      broken_check_count: 0,
      broken_first_seen_at: null,
    }).eq("id", post.id);
    await clearRestoredSourceAlerts(supabase, post, verdict);
    return { verdict, deleted: false };
  }

  if (verdict === "unknown") {
    await supabase.from("posts").update({ last_validated_at: now }).eq("id", post.id);
    return { verdict, deleted: false };
  }

  // verdict === "removed" — notify the author immediately on first detection.
  // We keep the post; the user decides whether to delete it from the notification.
  const newCount = post.broken_check_count + 1;
  await supabase.from("posts").update({
    last_validated_at: now,
    broken_check_count: newCount,
    broken_first_seen_at: post.broken_first_seen_at ?? now,
  }).eq("id", post.id);

  if (newCount > 1) return { verdict, deleted: false };

  const { data: existing } = await supabase
    .from("notifications")
    .select("id")
    .eq("recipient_id", post.user_id)
    .eq("type", "report_outcome")
    .eq("post_id", post.id)
    .eq("metadata->>kind", "source_removed")
    .limit(1)
    .maybeSingle();
  if (existing) return { verdict, deleted: false };

  await supabase.from("notifications").insert({
    recipient_id: post.user_id,
    actor_id: post.user_id, // notifications.actor_id is NOT NULL; self-actor is fine for system notices
    type: "report_outcome",
    post_id: post.id,
    metadata: {
      kind: "source_removed",
      platform: post.platform,
      original_url: post.media_url,
      post_snapshot: {
        title: post.title,
        content: post.content,
        thumbnail_url: post.thumbnail_url,
      },
    },
  });
  return { verdict, deleted: false };
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    // Only signed-in people and this project's own backend may ask for a check.
    const backendCall = isBackendCall(req);
    const callerId = backendCall ? null : await getCallerId(req);
    if (!backendCall && !callerId) {
      return new Response(JSON.stringify({ error: "Sign in required" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json().catch(() => ({} as any));
    const { postId, url, platform } = body || {};

    // Ad-hoc check mode: validate any URL without touching the database.
    // Used during post creation to detect private/removed sources.
    if (!postId && typeof url === "string" && url.trim().length > 0) {
      const verdict = await validate(platform ?? null, url);
      return new Response(JSON.stringify({ verdict }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!postId || typeof postId !== "string" || !UUID_RE.test(postId)) {
      return new Response(JSON.stringify({ error: "postId required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const { data: post, error } = await supabase
      .from("posts")
      .select("id,user_id,platform,media_url,thumbnail_url,title,content,broken_check_count,broken_first_seen_at,last_validated_at")
      .eq("id", postId)
      .maybeSingle();

    if (error || !post) {
      return new Response(JSON.stringify({ error: "post not found" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!backendCall && post.user_id !== callerId) {
      // A viewer can only re-check a post they are allowed to see, and not
      // repeatedly: the result always comes from the post's own saved link.
      const { data: visible } = await callerClient(req).from("posts").select("id").eq("id", postId).maybeSingle();
      if (!visible) {
        return new Response(JSON.stringify({ error: "post not found" }), {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const last = post.last_validated_at ? Date.parse(post.last_validated_at) : 0;
      if (last && Date.now() - last < RECHECK_COOLDOWN_MS) {
        return new Response(JSON.stringify({ verdict: "unknown", deleted: false, skipped: true }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    const result = await processPost(supabase, post as any);
    return new Response(JSON.stringify(result), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: (e as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});