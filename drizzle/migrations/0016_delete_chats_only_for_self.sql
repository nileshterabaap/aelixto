ALTER TABLE public.conversation_participants ADD COLUMN deleted_at timestamptz;
CREATE OR REPLACE FUNCTION public.delete_conversation(_conversation_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public AS $$
DECLARE _uid uuid := auth.uid();
BEGIN
 IF _uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
 UPDATE public.conversation_participants SET deleted_at = clock_timestamp(), last_read_at = clock_timestamp(), pinned_at = NULL
 WHERE conversation_id = _conversation_id AND user_id = _uid;
 RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.delete_conversation(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_conversation(uuid) TO authenticated, service_role;
DROP POLICY "Users can view their conversations" ON public.conversations;
CREATE POLICY "Users can view their conversations" ON public.conversations FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.conversation_participants cp WHERE cp.conversation_id = conversations.id AND cp.user_id = auth.uid() AND (cp.deleted_at IS NULL OR EXISTS (SELECT 1 FROM public.messages m WHERE m.conversation_id = conversations.id AND m.created_at > cp.deleted_at))));
DROP POLICY "Users can view messages in their conversations" ON public.messages;
CREATE POLICY "Users can view messages in their conversations" ON public.messages FOR SELECT TO authenticated
USING (EXISTS (SELECT 1 FROM public.conversation_participants cp WHERE cp.conversation_id = messages.conversation_id AND cp.user_id = auth.uid() AND (cp.deleted_at IS NULL OR messages.created_at > cp.deleted_at)) AND (sender_id = auth.uid() OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = messages.sender_id)));
COMMENT ON COLUMN public.conversation_participants.deleted_at IS 'Only this participant hides messages at or before this time; future messages restore the chat without old history.';