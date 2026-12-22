-- 1. Chats: membership only through start_conversation (SECURITY DEFINER).
DROP POLICY IF EXISTS "Users can add participants to conversations" ON public.conversation_participants;

-- 2. Follows: a private account can only be followed through request_or_follow /
--    respond_to_follow_request, never by a direct insert.
DROP POLICY IF EXISTS "Users can follow others" ON public.follows;
CREATE POLICY "Users can follow others"
ON public.follows
FOR INSERT
TO authenticated
WITH CHECK (
  (select auth.uid()) = follower_id
  AND NOT public.are_blocked(follower_id, following_id)
  AND public.can_view_profile_posts(following_id)
);

-- 3. Feed: reposts only when the caller may see the original author's posts.
DO $$
DECLARE
  r record;
  def text;
  patched text;
  anchor constant text := 'AND r.user_id NOT IN (SELECT hidden_user_id FROM hidden_user_ids)';
BEGIN
  FOR r IN
    SELECT p.oid, p.proname, pg_get_function_identity_arguments(p.oid) AS args
    FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.proname IN ('get_following_feed', 'get_following_feed_v2', 'get_following_feed_v3')
  LOOP
    def := pg_get_functiondef(r.oid);
    IF position('can_view_profile_posts(p.user_id)' in def) > 0 THEN
      CONTINUE;
    END IF;
    IF (length(def) - length(replace(def, anchor, ''))) / length(anchor) <> 1 THEN
      RAISE EXCEPTION 'Unexpected definition for %(%): repost filter not found exactly once', r.proname, r.args;
    END IF;
    patched := replace(def, anchor, anchor || E'\n      AND public.can_view_profile_posts(p.user_id)');
    EXECUTE patched;
  END LOOP;
END $$;