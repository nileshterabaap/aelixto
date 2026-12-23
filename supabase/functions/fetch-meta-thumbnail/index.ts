import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { getCallerId, isBackendCall } from '../_shared/caller.ts';
import { downloadImage } from '../_shared/imageDownload.ts';
import { hostMatches, isPublicHttpUrl } from '../_shared/safeFetch.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// The only sites this function looks posts up for, per platform.
const PLATFORM_HOSTS: Record<string, string[]> = {
  instagram: ['instagram.com', 'instagr.am'],
  facebook: ['facebook.com', 'fb.watch', 'fb.me'],
  twitter: ['twitter.com', 'x.com'],
};

// Store thumbnail permanently in Supabase storage to avoid CDN expiration
async function storeThumbnailPermanently(imageUrl: string): Promise<string | null> {
  try {
    // Generate a unique ID for this thumbnail
    const thumbnailId = crypto.randomUUID();
    
    console.log(`[fetch-meta-thumbnail] Downloading and storing thumbnail: ${imageUrl.substring(0, 60)}...`);
    
    const image = await downloadImage(imageUrl);
    if (!image) {
      console.error('[fetch-meta-thumbnail] No usable image');
      return null;
    }
    const { data: imageData, contentType, ext } = image;

    const filePath = `thumbnails/${thumbnailId}.${ext}`;

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseKey);

    // Upload to storage
    const { error: uploadError } = await supabase.storage
      .from('post-thumbnails')
      .upload(filePath, imageData, {
        contentType,
        upsert: true,
      });

    if (uploadError) {
      console.error('[fetch-meta-thumbnail] Storage upload error:', uploadError);
      return null;
    }

    // Get public URL
    const { data: urlData } = supabase.storage
      .from('post-thumbnails')
      .getPublicUrl(filePath);

    console.log(`[fetch-meta-thumbnail] Stored thumbnail permanently: ${urlData.publicUrl}`);
    return urlData.publicUrl;
  } catch (error) {
    console.error('[fetch-meta-thumbnail] Store thumbnail error:', error);
    return null;
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    // Only signed-in people (and this project's own backend) may ask.
    if (!isBackendCall(req) && !(await getCallerId(req))) {
      return new Response(
        JSON.stringify({ error: 'Sign in required' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const { url, platform } = await req.json().catch(() => ({}));

    if (!url || typeof url !== 'string' || url.length > 2048) {
      return new Response(
        JSON.stringify({ error: 'Missing URL' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // The link must be a post on the platform it claims to be from.
    const hosts = PLATFORM_HOSTS[String(platform)];
    if (!hosts || !isPublicHttpUrl(url) || !hostMatches(url, hosts)) {
      return new Response(
        JSON.stringify({ error: 'Invalid or blocked URL' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log(`[fetch-meta-thumbnail] Fetching for ${platform}: ${url}`);

    const metaToken = Deno.env.get('META_APP_TOKEN');
    
    let thumbnail = '';
    let title = '';

    if (platform === 'instagram' || platform === 'facebook') {
      if (!metaToken) {
        console.error('[fetch-meta-thumbnail] META_APP_TOKEN not configured');
        return new Response(
          JSON.stringify({ error: 'META_APP_TOKEN not configured' }),
          { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      // Use Meta Graph API oEmbed endpoints
      const oembedUrl =
        platform === 'instagram'
          ? `https://graph.facebook.com/v18.0/instagram_oembed?url=${encodeURIComponent(url)}&access_token=${metaToken}`
          : `https://graph.facebook.com/v18.0/oembed_post?url=${encodeURIComponent(url)}&access_token=${metaToken}`;

      console.log(`[fetch-meta-thumbnail] Calling Meta oEmbed API: ${platform}`);

      const response = await fetch(oembedUrl);

      if (response.ok) {
        const data = await response.json();
        console.log(`[fetch-meta-thumbnail] Meta response:`, JSON.stringify(data).substring(0, 200));
        
        const rawThumbnail = data.thumbnail_url || '';
        title = data.title || '';
        
        // CRITICAL: Store thumbnail permanently to avoid CDN expiration
        if (rawThumbnail) {
          const permanentUrl = await storeThumbnailPermanently(rawThumbnail);
          thumbnail = permanentUrl || rawThumbnail; // Fallback to raw if storage fails
        }
      } else {
        const errorText = await response.text();
        console.error(`[fetch-meta-thumbnail] Meta API error: ${response.status} - ${errorText}`);

        // Fallback for Instagram - try public oEmbed
        if (platform === 'instagram') {
          try {
            const publicResponse = await fetch(`https://api.instagram.com/oembed?url=${encodeURIComponent(url)}`);
            if (publicResponse.ok) {
              const publicData = await publicResponse.json();
              const rawThumbnail = publicData.thumbnail_url || '';
              title = publicData.title || '';
              
              // Store permanently
              if (rawThumbnail) {
                const permanentUrl = await storeThumbnailPermanently(rawThumbnail);
                thumbnail = permanentUrl || rawThumbnail;
              }
              console.log(`[fetch-meta-thumbnail] Instagram public oEmbed worked, stored permanently`);
            }
          } catch (e) {
            console.error(`[fetch-meta-thumbnail] Instagram public oEmbed failed:`, e);
          }
        }
      }
    } else if (platform === 'twitter') {
      // Twitter/X - use publish.twitter.com oEmbed
      const oembedUrl = `https://publish.twitter.com/oembed?url=${encodeURIComponent(url)}`;
      
      console.log(`[fetch-meta-thumbnail] Calling Twitter oEmbed API`);
      
      const response = await fetch(oembedUrl);
      
      if (response.ok) {
        const data = await response.json();
        console.log(`[fetch-meta-thumbnail] Twitter response received`);
        
        // Twitter oEmbed returns HTML, extract image from it
        const html = data.html || '';
        
        // Try to extract profile image or media from the embed HTML
        const imgMatch = html.match(/https:\/\/pbs\.twimg\.com\/[^"'\s]+/);
        if (imgMatch) {
          thumbnail = imgMatch[0];
        }
        
        // Get author name as title
        title = data.author_name || '';
      } else {
        console.error(`[fetch-meta-thumbnail] Twitter API error: ${response.status}`);
      }
    }

    console.log(`[fetch-meta-thumbnail] Result - thumbnail: ${thumbnail ? thumbnail.substring(0, 60) + '...' : 'none'}, title: ${title}`);

    return new Response(
      JSON.stringify({ thumbnail, title }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    console.error('[fetch-meta-thumbnail] Error:', error);
    const message = error instanceof Error ? error.message : 'Unknown error';
    return new Response(
      JSON.stringify({ error: message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
