import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { BlockedUrlError, hostMatches, safeFetch } from "../_shared/safeFetch.ts";

// Only the image hosts the app actually routes here (they refuse direct loads).
const PROXIED_IMAGE_HOSTS = ['quoracdn.net', 'licdn.com'];
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const url = new URL(req.url);
    const imageUrl = url.searchParams.get('u');
    const width = parseInt(url.searchParams.get('w') || '480', 10);

    if (!imageUrl) {
      return new Response('Missing image URL parameter "u"', { 
        status: 400,
        headers: corsHeaders 
      });
    }

    // Validate HTTPS only
    if (!imageUrl.startsWith('https://')) {
      return new Response('Only HTTPS URLs are allowed', { 
        status: 400,
        headers: corsHeaders 
      });
    }

    if (!hostMatches(imageUrl, PROXIED_IMAGE_HOSTS)) {
      return new Response('Image host is not allowed', { status: 403, headers: corsHeaders });
    }

    console.log(`[img-proxy] Fetching: ${imageUrl}`);

    let referer = 'https://www.google.com/';
    try {
      const host = new URL(imageUrl).hostname.toLowerCase();
      if (host.includes('quoracdn.net') || host.startsWith('qph.')) {
        referer = 'https://www.quora.com/';
      } else if (host.includes('licdn.com')) {
        referer = 'https://www.linkedin.com/';
      }
    } catch {
      // keep safe default referer
    }

    // Fetch the image with browser-like headers for CDNs that block hotlinks
    const imageResponse = await safeFetch(imageUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
        'Accept': 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        'Referer': referer,
      },
    });

    if (!imageResponse.ok) {
      console.error(`[img-proxy] Failed to fetch image: ${imageResponse.status}`);
      return new Response('Failed to fetch image', { 
        status: imageResponse.status,
        headers: corsHeaders 
      });
    }

    const contentType = imageResponse.headers.get('content-type') || 'image/jpeg';
    if (!/^image\//i.test(contentType)) {
      await imageResponse.body?.cancel().catch(() => {});
      return new Response('Not an image', { status: 415, headers: corsHeaders });
    }
    const imageData = await imageResponse.arrayBuffer();
    if (imageData.byteLength > MAX_IMAGE_BYTES) {
      return new Response('Image too large', { status: 413, headers: corsHeaders });
    }

    // Return with aggressive caching headers
    return new Response(imageData, {
      headers: {
        ...corsHeaders,
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=604800, immutable', // 7 days
        'CDN-Cache-Control': 'public, max-age=604800',
      },
    });
  } catch (error) {
    if (error instanceof BlockedUrlError) {
      return new Response('Image host is not allowed', { status: 403, headers: corsHeaders });
    }
    console.error('[img-proxy] Error:', error);
    return new Response('Internal server error', { 
      status: 500,
      headers: corsHeaders 
    });
  }
});
