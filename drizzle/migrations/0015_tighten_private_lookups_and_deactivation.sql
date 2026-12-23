-- Blocks may only be looked up by one of the two people involved (or the backend).
-- Deactivation hides an account from everyone else, signed in or not.
CREATE OR REPLACE FUNCTION public.are_blocked(_a uuid, _b uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT CASE
    WHEN _a IS NOT DISTINCT FROM _b THEN false
    ELSE COALESCE(
      EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.user_id IN (_a, _b) AND p.deactivated_at IS NOT NULL
      )
      OR (
        _a IS NOT NULL AND _b IS NOT NULL
        AND (auth.uid() IN (_a, _b) OR COALESCE(auth.role(), '') NOT IN ('anon', 'authenticated'))
        AND EXISTS (
          SELECT 1 FROM public.blocked_users b
          WHERE (b.user_id = _a AND b.blocked_user_id = _b)
             OR (b.user_id = _b AND b.blocked_user_id = _a)
        )
      ),
      false)
  END
$function$;

CREATE OR REPLACE FUNCTION public.can_view_profile_posts(_target uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(
    _target IS NOT NULL
    AND (
      NOT COALESCE(((SELECT p.settings FROM public.profiles p WHERE p.user_id = _target) ->> 'is_private')::boolean, false)
      OR auth.uid() = _target
      OR (
        auth.uid() IS NOT NULL
        AND NOT public.are_blocked(auth.uid(), _target)
        AND EXISTS (
          SELECT 1
          FROM public.follows f
          WHERE f.follower_id = auth.uid()
            AND f.following_id = _target
        )
      )
    )
    AND (
      COALESCE(auth.uid() = _target, false)
      OR NOT public.are_blocked(auth.uid(), _target)
    ),
    false
  )
$function$;

-- The viewer is always the person asking, never an id they supply.
CREATE OR REPLACE FUNCTION public.can_view_follow_list(_target uuid, _viewer uuid, _kind text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  s jsonb;
  perm text;
BEGIN
  IF COALESCE(auth.role(), '') IN ('anon', 'authenticated') THEN
    _viewer := auth.uid();
  END IF;

  IF _target IS NULL THEN RETURN true; END IF;
  IF _viewer = _target THEN RETURN true; END IF;

  SELECT settings INTO s FROM public.profiles WHERE user_id = _target;
  IF s IS NULL THEN RETURN true; END IF;

  IF _kind = 'followers' THEN
    perm := COALESCE(s->>'who_can_see_followers',
                    CASE WHEN (s->>'is_private')::boolean THEN 'followers' ELSE 'everyone' END);
  ELSE
    perm := COALESCE(s->>'who_can_see_following',
                    CASE WHEN (s->>'is_private')::boolean THEN 'followers' ELSE 'everyone' END);
  END IF;

  IF perm = 'everyone' THEN RETURN true; END IF;
  IF perm = 'no_one'   THEN RETURN false; END IF;
  IF perm = 'followers' THEN
    IF _viewer IS NULL THEN RETURN false; END IF;
    RETURN EXISTS (
      SELECT 1 FROM public.follows
      WHERE follower_id = _viewer AND following_id = _target
    );
  END IF;

  RETURN true;
END;
$function$;

-- A person can only check their own role / their own chat membership.
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role app_role)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT (COALESCE(auth.role(), '') NOT IN ('anon', 'authenticated') OR COALESCE(_user_id = auth.uid(), false))
    AND EXISTS (
      SELECT 1 FROM public.user_roles
      WHERE user_id = _user_id AND role = _role
    )
$function$;

CREATE OR REPLACE FUNCTION public.is_conversation_participant(_conversation_id uuid, _user_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT (COALESCE(auth.role(), '') NOT IN ('anon', 'authenticated') OR COALESCE(_user_id = auth.uid(), false))
    AND EXISTS (
      SELECT 1
      FROM public.conversation_participants
      WHERE conversation_id = _conversation_id
        AND user_id = _user_id
    )
$function$;

-- Mutual followers: only for the signed-in person, and only where follow lists are visible to them.
CREATE OR REPLACE FUNCTION public.get_mutual_followers(viewer_id uuid, profile_owner_id uuid)
 RETURNS TABLE(username text, display_name text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT p.username, p.display_name
  FROM follows f1
  JOIN follows f2 ON f1.following_id = f2.follower_id
  JOIN profiles p ON p.user_id = f1.following_id
  WHERE auth.uid() IS NOT NULL
    AND f1.follower_id = auth.uid()
    AND f2.following_id = profile_owner_id
    AND NOT public.are_blocked(auth.uid(), profile_owner_id)
    AND NOT public.are_blocked(auth.uid(), p.user_id)
    AND (
      profile_owner_id = auth.uid()
      OR public.can_view_follow_list(profile_owner_id, auth.uid(), 'followers')
      OR public.can_view_follow_list(f2.follower_id, auth.uid(), 'following')
    )
  LIMIT 3;
$function$;

CREATE OR REPLACE FUNCTION public.get_mutual_followers_with_count(viewer_id uuid, profile_owner_id uuid)
 RETURNS TABLE(username text, display_name text, total_count integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH mutuals AS (
    SELECT p.username, p.display_name, p.user_id
    FROM follows f1
    JOIN follows f2 ON f1.following_id = f2.follower_id
    JOIN profiles p ON p.user_id = f1.following_id
    WHERE auth.uid() IS NOT NULL
      AND f1.follower_id = auth.uid()
      AND f2.following_id = profile_owner_id
      AND NOT public.are_blocked(auth.uid(), profile_owner_id)
      AND NOT public.are_blocked(auth.uid(), p.user_id)
      AND (
        profile_owner_id = auth.uid()
        OR public.can_view_follow_list(profile_owner_id, auth.uid(), 'followers')
        OR public.can_view_follow_list(f2.follower_id, auth.uid(), 'following')
      )
  )
  SELECT m.username, m.display_name, (SELECT count(*)::int FROM mutuals) AS total_count
  FROM mutuals m LIMIT 3;
$function$;

REVOKE EXECUTE ON FUNCTION public.get_mutual_followers(uuid, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.get_mutual_followers_with_count(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_mutual_followers(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_mutual_followers_with_count(uuid, uuid) TO authenticated, service_role;

-- Notification choices are read only by the notification triggers.
REVOKE EXECUTE ON FUNCTION public.notif_flag_allowed(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notif_flag_allowed(uuid, text) TO service_role;

-- Messages from a deactivated account are hidden while it stays deactivated
-- (the profile read rule already hides deactivated profiles from everyone else).
DROP POLICY IF EXISTS "Users can view messages in their conversations" ON public.messages;
CREATE POLICY "Users can view messages in their conversations"
ON public.messages
FOR SELECT
USING (
  EXISTS (
    SELECT 1 FROM public.conversation_participants cp
    WHERE cp.conversation_id = messages.conversation_id AND cp.user_id = auth.uid()
  )
  AND (
    sender_id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = messages.sender_id)
  )
);

-- People can lower or reset their own score, never raise it; views raise it.
CREATE OR REPLACE FUNCTION public.protect_aelix_score()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.aelix_score := 0;
    ELSIF NEW.aelix_score IS NULL OR NEW.aelix_score > OLD.aelix_score THEN
      NEW.aelix_score := OLD.aelix_score;
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_protect_aelix_score ON public.profiles;
CREATE TRIGGER trg_protect_aelix_score
BEFORE INSERT OR UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.protect_aelix_score();

-- Saved link previews are only used by the server.
DROP POLICY IF EXISTS "Authenticated users can view link previews" ON public.link_previews;
