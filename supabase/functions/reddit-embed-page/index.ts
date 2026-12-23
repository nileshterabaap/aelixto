// Hands the iPhone app Reddit's public post page so it can draw the post
// itself when Reddit refuses the phone's own request. Signed-in people only,
// Reddit post links only (the address fetched is always embed.reddit.com).
import { getCallerId, isBackendCall, jsonResponse } from '../_shared/caller.ts';
import { cleanRedditPostUrl, fetchRedditEmbedHtml, isRedditShareLink } from '../_shared/redditPublic.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    if (!isBackendCall(req) && !(await getCallerId(req))) {
      return jsonResponse({ error: 'Sign in required' }, 401, corsHeaders);
    }
    const body = await req.json().catch(() => null);
    const url = typeof body?.url === 'string' ? body.url.trim() : '';
    if (!url || url.length > 2048 || !(isRedditShareLink(url) || cleanRedditPostUrl(url))) {
      return jsonResponse({ error: 'Not a Reddit post link' }, 400, corsHeaders);
    }
    const page = await fetchRedditEmbedHtml(url);
    if (!page) return jsonResponse({ error: 'Post not available' }, 404, corsHeaders);
    // Only the post's own markup is needed; dropping scripts keeps the reply small.
    const html = page.html.replace(/<(script|style|svg)[^>]*>[\s\S]*?<\/\1>/gi, '');
    return jsonResponse({ canonicalUrl: page.canonicalUrl, html }, 200, corsHeaders);
  } catch (e) {
    console.error('[reddit-embed-page]', e);
    return jsonResponse({ error: 'Something went wrong' }, 500, corsHeaders);
  }
});
