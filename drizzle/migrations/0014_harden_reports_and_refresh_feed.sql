-- A new report always starts unresolved; only moderation can resolve it.
DROP POLICY IF EXISTS "Users can submit reports" ON public.reports;
CREATE POLICY "Users can submit reports" ON public.reports
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = reporter_id
    AND status = 'pending'
    AND resolved_at IS NULL
    AND resolution IS NULL
  );

-- The older refresh feed also hides reposts of posts by blocked or private-unfollowed authors.
DO $$
DECLARE
  def text;
  anchor text := E'AND r.user_id NOT IN (SELECT hidden_user_id FROM hidden_user_ids)\n    ),';
  patched text := E'AND r.user_id NOT IN (SELECT hidden_user_id FROM hidden_user_ids)\n        AND public.can_view_profile_posts(p.user_id)\n    ),';
BEGIN
  def := pg_get_functiondef('public.refresh_following_feed_v2(integer, uuid[], timestamptz)'::regprocedure);
  IF position('can_view_profile_posts' in def) > 0 THEN
    RETURN;
  END IF;
  IF (length(def) - length(replace(def, anchor, ''))) / length(anchor) <> 1 THEN
    RAISE EXCEPTION 'refresh_following_feed_v2: expected exactly one repost anchor';
  END IF;
  EXECUTE replace(def, anchor, patched);
END $$;