// Hands the iPhone app LinkedIn's public post page so it can draw the post
// itself (LinkedIn's frame stays blank inside the iPhone app). Signed-in
// people only; the address fetched is always www.linkedin.com/embed/feed/update/<post id>.
import { getCallerId, isBackendCall, jsonResponse } from '../_shared/caller.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const AGENTS = [
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  'facebookexternalhit/1.1 (+https://www.facebook.com/externalhit_uatext.php)',
];

function postUrn(rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl);
    if (!/(^|\.)linkedin\.com$/i.test(u.hostname)) return null;
    const path = decodeURIComponent(u.pathname);
    const feed = path.match(/\/feed\/update\/(urn:li:(?:activity|share|ugcPost):\d+)/i);
    if (feed) return feed[1];
    const post = path.match(/\/posts\/[^/]+[_-](ugcPost|activity|share)-(\d+)-/i);
    return post ? `urn:li:${post[1]}:${post[2]}` : null;
  } catch {
    return null;
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    if (!isBackendCall(req) && !(await getCallerId(req))) {
      return jsonResponse({ error: 'Sign in required' }, 401, corsHeaders);
    }
    const body = await req.json().catch(() => null);
    const url = typeof body?.url === 'string' ? body.url.trim() : '';
    const urn = url && url.length <= 2048 ? postUrn(url) : null;
    if (!urn) return jsonResponse({ error: 'Not a LinkedIn post link' }, 400, corsHeaders);

    for (const ua of AGENTS) {
      try {
        const res = await fetch(`https://www.linkedin.com/embed/feed/update/${urn}`, {
          redirect: 'manual',
          headers: { 'User-Agent': ua, 'Accept': 'text/html', 'Accept-Language': 'en-US,en;q=0.9' },
        });
        if (!res.ok) { await res.body?.cancel().catch(() => {}); continue; }
        const html = (await res.text()).replace(/<(script|style|svg)[^>]*>[\s\S]*?<\/\1>/gi, '');
        if (/main-feed-activity-embed-card/.test(html)) return jsonResponse({ html }, 200, corsHeaders);
      } catch {
        // try the next agent
      }
    }
    return jsonResponse({ error: 'Post not available' }, 404, corsHeaders);
  } catch (e) {
    console.error('[linkedin-embed-page]', e);
    return jsonResponse({ error: 'Something went wrong' }, 500, corsHeaders);
  }
});
