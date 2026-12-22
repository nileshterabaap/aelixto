import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { safeFetch } from "../_shared/safeFetch.ts";

// This function only ever expands Pinterest links.
function isPinterestHost(raw: string): boolean {
  try {
    const host = new URL(raw).hostname.toLowerCase();
    return host === 'pin.it' || /(^|\.)pinterest\.[a-z]{2,3}(\.[a-z]{2})?$/.test(host);
  } catch {
    return false;
  }
}

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

serve(async (req) => {
  // Handle CORS preflight requests
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { url: targetUrl } = await req.json();

    if (!targetUrl) {
      return new Response(
        JSON.stringify({ error: 'Missing url parameter' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (typeof targetUrl !== 'string' || targetUrl.length > 2048 || !isPinterestHost(targetUrl)) {
      return new Response(
        JSON.stringify({ error: 'Not a Pinterest link' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log('[expand-pin] Expanding URL:', targetUrl);

    // Follow redirects, checking every hop is a public address
    const response = await safeFetch(targetUrl, {
      method: 'HEAD',
      redirect: 'follow',
    });

    const finalUrl = response.url;
    console.log('[expand-pin] Final URL:', finalUrl);

    // Validate it's a Pinterest pin URL
    if (!isPinterestHost(finalUrl) || !new URL(finalUrl).pathname.includes('/pin/')) {
      return new Response(
        JSON.stringify({ error: 'Not a valid Pinterest pin URL' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({ finalUrl }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error) {
    console.error('[expand-pin] Error:', error);
    return new Response(
      JSON.stringify({ error: 'Failed to expand URL' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
