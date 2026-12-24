-- Isolated fixtures and role checks. The inner exception rolls all fixtures back.
DO $$
DECLARE
 me uuid; other_id uuid; outsider uuid; chat uuid := gen_random_uuid();
 original_role text := current_user; cutoff timestamptz; passed boolean := false;
BEGIN
 SELECT user_id INTO me FROM public.profiles ORDER BY created_at LIMIT 1;
 SELECT user_id INTO other_id FROM public.profiles WHERE user_id <> me ORDER BY created_at LIMIT 1;
 SELECT user_id INTO outsider FROM public.profiles WHERE user_id NOT IN (me, other_id) ORDER BY created_at LIMIT 1;
 IF outsider IS NULL THEN RAISE EXCEPTION 'Three profiles required for isolated test'; END IF;
 BEGIN
  INSERT INTO public.conversations(id) VALUES(chat);
  INSERT INTO public.conversation_participants(conversation_id,user_id) VALUES(chat,me),(chat,other_id);
  INSERT INTO public.messages(conversation_id,sender_id,content,created_at)
  VALUES(chat,me,'isolated test own',clock_timestamp()-interval '2 minutes'),(chat,other_id,'isolated test other',clock_timestamp()-interval '1 minute');
  PERFORM set_config('request.jwt.claims',json_build_object('sub',me,'role','authenticated')::text,true);
  PERFORM set_config('role','authenticated',true);
  IF NOT public.delete_conversation(chat) THEN RAISE EXCEPTION 'Own delete refused'; END IF;
  IF EXISTS(SELECT 1 FROM public.conversations WHERE id=chat) THEN RAISE EXCEPTION 'Deleted chat still listed'; END IF;
  IF EXISTS(SELECT 1 FROM public.messages WHERE conversation_id=chat) THEN RAISE EXCEPTION 'Old history still visible'; END IF;
  PERFORM set_config('request.jwt.claims',json_build_object('sub',other_id,'role','authenticated')::text,true);
  IF (SELECT count(*) FROM public.messages WHERE conversation_id=chat) <> 2 THEN RAISE EXCEPTION 'Other history lost'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.conversations WHERE id=chat) THEN RAISE EXCEPTION 'Other chat lost'; END IF;
  PERFORM set_config('request.jwt.claims',json_build_object('sub',outsider,'role','authenticated')::text,true);
  IF public.delete_conversation(chat) THEN RAISE EXCEPTION 'Outsider deleted chat'; END IF;
  PERFORM set_config('role',original_role,true);
  SELECT deleted_at INTO cutoff FROM public.conversation_participants WHERE conversation_id=chat AND user_id=me;
  INSERT INTO public.messages(conversation_id,sender_id,content,created_at) VALUES(chat,other_id,'isolated new message',cutoff+interval '1 second');
  PERFORM set_config('request.jwt.claims',json_build_object('sub',me,'role','authenticated')::text,true);
  PERFORM set_config('role','authenticated',true);
  IF NOT EXISTS(SELECT 1 FROM public.conversations WHERE id=chat) THEN RAISE EXCEPTION 'New message did not restore chat'; END IF;
  IF (SELECT count(*) FROM public.messages WHERE conversation_id=chat) <> 1 THEN RAISE EXCEPTION 'Old messages restored with new'; END IF;
  RAISE EXCEPTION USING ERRCODE='ZX001', MESSAGE='all chat isolation checks passed';
 EXCEPTION WHEN SQLSTATE 'ZX001' THEN
  passed := true;
 END;
 IF NOT passed THEN RAISE EXCEPTION 'Checks did not finish'; END IF;
 RAISE NOTICE 'PASS: own deletion, other history, outsider denial, new-message return; fixtures rolled back';
END $$;
