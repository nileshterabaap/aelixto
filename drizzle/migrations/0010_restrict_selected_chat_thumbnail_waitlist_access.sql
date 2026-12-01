DROP POLICY IF EXISTS "Authenticated users can create conversations" ON public.conversations;
REVOKE INSERT ON TABLE public.conversations FROM anon, authenticated;
ALTER POLICY "Service role can upload thumbnails" ON storage.objects TO service_role WITH CHECK (bucket_id = 'post-thumbnails');
ALTER POLICY "Service role can update thumbnails" ON storage.objects TO service_role USING (bucket_id = 'post-thumbnails') WITH CHECK (bucket_id = 'post-thumbnails');
ALTER POLICY "Anyone can join waitlist" ON public.ios_waitlist WITH CHECK (char_length(email) <= 255 AND email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$');