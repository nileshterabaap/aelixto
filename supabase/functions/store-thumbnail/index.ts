import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { BlockedUrlError, safeFetch } from '../_shared/safeFetch.ts';
import { callerClient, getCallerId } from '../_shared/caller.ts';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { postId, imageUrl } = await req.json();
    
    if (!postId || !imageUrl) {
      return new Response(
        JSON.stringify({ error: 'Missing postId or imageUrl' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const json = (body: unknown, status: number) =>
      new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

    if (typeof postId !== 'string' || !UUID_RE.test(postId) || typeof imageUrl !== 'string' || imageUrl.length > 4096) {
      return json({ error: 'Invalid postId or imageUrl' }, 400);
    }

    const callerId = await getCallerId(req);
    if (!callerId) return json({ error: 'Sign in required' }, 401);

    // Read the post as the caller, so posts they may not see stay out of reach.
    const { data: post } = await callerClient(req)
      .from('posts')
      .select('id, user_id, thumbnail_url')
      .eq('id', postId)
      .maybeSingle();
    if (!post) return json({ error: 'Post not found' }, 404);

    // The owner may set a new picture. Anyone else may only ask for the
    // picture the post already has to be kept safely, never a different one.
    if (post.user_id !== callerId && post.thumbnail_url !== imageUrl) {
      return json({ error: 'Not allowed' }, 403);
    }

    console.log(`[store-thumbnail] Downloading image for post ${postId}: ${imageUrl.substring(0, 80)}...`);

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseKey);

    // Download the image
    const imageResponse = await safeFetch(imageUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
    });

    if (!imageResponse.ok) {
      console.error(`[store-thumbnail] Failed to fetch image: ${imageResponse.status}`);
      return new Response(
        JSON.stringify({ error: `Failed to fetch image: ${imageResponse.status}` }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const contentType = imageResponse.headers.get('content-type') || 'image/jpeg';
    if (!/^image\//i.test(contentType)) {
      await imageResponse.body?.cancel().catch(() => {});
      return json({ error: 'Not an image' }, 400);
    }
    const imageData = await imageResponse.arrayBuffer();
    if (imageData.byteLength > MAX_IMAGE_BYTES) return json({ error: 'Image too large' }, 400);
    
    // Determine file extension
    let ext = 'jpg';
    if (contentType.includes('png')) ext = 'png';
    else if (contentType.includes('webp')) ext = 'webp';
    else if (contentType.includes('gif')) ext = 'gif';
    else if (contentType.includes('heic')) ext = 'jpg'; // Convert heic to jpg path

    const filePath = `thumbnails/${postId}.${ext}`;

    // Upload to storage
    const { data: uploadData, error: uploadError } = await supabase.storage
      .from('post-thumbnails')
      .upload(filePath, imageData, {
        contentType,
        upsert: true,
      });

    if (uploadError) {
      console.error(`[store-thumbnail] Upload error:`, uploadError);
      return new Response(
        JSON.stringify({ error: uploadError.message }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Get public URL
    const { data: urlData } = supabase.storage
      .from('post-thumbnails')
      .getPublicUrl(filePath);

    const permanentUrl = urlData.publicUrl;

    // Update post with permanent URL
    const { error: updateError } = await supabase
      .from('posts')
      .update({ thumbnail_url: permanentUrl })
      .eq('id', postId);

    if (updateError) {
      console.error(`[store-thumbnail] DB update error:`, updateError);
    }

    console.log(`[store-thumbnail] Successfully stored thumbnail for post ${postId}: ${permanentUrl}`);

    return new Response(
      JSON.stringify({ success: true, url: permanentUrl }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    if (error instanceof BlockedUrlError) {
      return new Response(
        JSON.stringify({ error: 'Invalid or blocked URL' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }
    console.error('[store-thumbnail] Error:', error);
    const message = error instanceof Error ? error.message : 'Unknown error';
    return new Response(
      JSON.stringify({ error: message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
