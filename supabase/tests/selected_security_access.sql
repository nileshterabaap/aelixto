-- Run through the privileged read-query tool; all passed values must be true.
SELECT 'direct conversation insertion denied' AS rule,
  NOT has_table_privilege('authenticated', 'public.conversations', 'INSERT')
  AND NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public'
    AND tablename = 'conversations' AND cmd IN ('INSERT', 'ALL')
    AND roles && ARRAY['public', 'authenticated', 'anon']::name[]) AS passed
UNION ALL
SELECT 'thumbnail insertion backend only',
  EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage'
    AND tablename = 'objects' AND policyname = 'Service role can upload thumbnails'
    AND roles = ARRAY['service_role']::name[] AND cmd = 'INSERT')
UNION ALL
SELECT 'thumbnail updates backend only',
  EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage'
    AND tablename = 'objects' AND policyname = 'Service role can update thumbnails'
    AND roles = ARRAY['service_role']::name[] AND cmd = 'UPDATE'
    AND with_check IS NOT NULL)
UNION ALL
SELECT 'waitlist validates emails and 255 character limit',
  EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public'
    AND tablename = 'ios_waitlist' AND policyname = 'Anyone can join waitlist'
    AND with_check LIKE '%255%' AND with_check LIKE '%email ~%')
UNION ALL
SELECT 'post image catalog owner only',
  EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage'
    AND tablename = 'objects' AND policyname = 'Public can view post images'
    AND roles = ARRAY['authenticated']::name[]
    AND qual LIKE '%foldername%' AND qual LIKE '%auth.uid()%');