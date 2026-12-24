import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useSession } from './useSession';
import { onMessageThreadRead } from '@/lib/messageReadEvents';
import { preloadImageWithPromise } from '@/lib/preloadImages';
import { sortChats } from '@/lib/chatListOrder';

export interface ConversationWithDetails {
  id: string;
  updated_at: string;
  other_user: {
    id: string;
    username: string;
    display_name: string | null;
    avatar_url: string | null;
  };
  last_message: {
    content: string;
    created_at: string;
    sender_id: string;
  } | null;
  unread_count: number;
  /** When I pinned this chat (null = not pinned). */
  pinned_at: string | null;
  /** I turned off notifications for this chat. */
  muted: boolean;
}

const STALE_FETCH_MS = 8000;

export const useConversations = () => {
  const { user } = useSession();
  const cacheKey = user ? `aelixto-conversations-${user.id}` : null;

  const readCache = (): ConversationWithDetails[] => {
    if (!cacheKey || typeof window === 'undefined') return [];
    try {
      const raw = window.localStorage.getItem(cacheKey);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };

  const [conversations, setConversations] = useState<ConversationWithDetails[]>(readCache);
  const [loading, setLoading] = useState(conversations.length === 0);
  // My last_read_at per conversation, so a realtime UPDATE that only touched
  // last_delivered_at (written by this very hook) doesn't trigger a refetch.
  const knownReadAt = useRef(new Map<string, string | null>());
  // The fetch currently running. A pull-to-refresh awaits it instead of
  // returning instantly, and one stuck longer than STALE_FETCH_MS (a dead
  // connection after the app resumes) no longer blocks a fresh fetch.
  const inFlight = useRef<{ gen: number; since: number; promise: Promise<void> } | null>(null);
  const fetchGen = useRef(0);
  const rerunQueued = useRef(false);

  useEffect(() => {
    if (!user) {
      setConversations([]);
      setLoading(false);
      return;
    }

    // Seed from cache immediately on user change for instant render
    const cached = readCache();
    if (cached.length > 0) {
      setConversations(cached);
      setLoading(false);
    }

    fetchConversations();

    const stopListeningForReadEvents = onMessageThreadRead((conversationId) => {
      setConversations(prev => {
        const next = prev.map(conversation =>
          conversation.id === conversationId
            ? { ...conversation, unread_count: 0 }
            : conversation,
        );
        if (cacheKey) {
          try {
            window.localStorage.setItem(cacheKey, JSON.stringify(next));
          } catch {
            /* quota exceeded - ignore */
          }
        }
        return next;
      });
    });

    // Subscribe to realtime updates
    const channel = supabase
      .channel(`conversations-updates-${Math.random().toString(36).slice(2)}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'messages'
        },
        (payload) => {
          // Mark incoming messages as delivered for the current user
          const msg = (payload.new as { conversation_id?: string; sender_id?: string } | null) ?? null;
          if (msg && msg.sender_id && msg.sender_id !== user.id && msg.conversation_id) {
            supabase
              .from('conversation_participants')
              .update({ last_delivered_at: new Date().toISOString() })
              .eq('conversation_id', msg.conversation_id)
              .eq('user_id', user.id)
              .then(() => { /* fire-and-forget */ });
          }
          fetchConversations();
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'conversation_participants',
          filter: `user_id=eq.${user.id}`,
        },
        (payload) => {
          // Only a read-state change (e.g. read on another device) matters
          // here. Delivered-only updates are written by this hook itself;
          // refetching on them created an endless request loop.
          const row = payload.new as { conversation_id?: string; last_read_at?: string | null } | null;
          if (!row?.conversation_id) return;
          if (knownReadAt.current.get(row.conversation_id) === (row.last_read_at ?? null)) return;
          fetchConversations();
        }
      )
      .subscribe();

    const onResume = () => { if (document.visibilityState === 'visible') fetchConversations(); };
    document.addEventListener('visibilitychange', onResume);
    const poll = window.setInterval(onResume, 30000);

    return () => {
      document.removeEventListener('visibilitychange', onResume);
      window.clearInterval(poll);
      stopListeningForReadEvents();
      supabase.removeChannel(channel);
    };
  }, [user]);

  const fetchConversations = (): Promise<void> => {
    if (!user) return Promise.resolve();
    // Coalesce bursts (several realtime events at once) into one fetch plus
    // at most one follow-up, instead of parallel duplicate request chains.
    const current = inFlight.current;
    if (current && Date.now() - current.since < STALE_FETCH_MS) {
      rerunQueued.current = true;
      return current.promise;
    }
    const gen = ++fetchGen.current;
    const promise = runFetch(gen);
    inFlight.current = { gen, since: Date.now(), promise };
    return promise;
  };

  const runFetch = async (gen: number): Promise<void> => {
    if (!user) return;
    // A newer fetch replaced this one (this one was stuck): drop its result.
    const superseded = () => gen !== fetchGen.current;

    try {
      // Get all conversations for current user
      const { data: participantRows, error: participantError } = await supabase
        .from('conversation_participants')
        .select('conversation_id, last_read_at, last_delivered_at, pinned_at, muted')
        .eq('user_id', user.id);

      if (participantError) throw participantError;
      const participantData = (participantRows || []) as Array<{
        conversation_id: string;
        last_read_at: string | null;
        last_delivered_at: string | null;
        pinned_at: string | null;
        muted: boolean;
      }>;
      participantData.forEach(p => knownReadAt.current.set(p.conversation_id, p.last_read_at ?? null));

      if (superseded()) return;
      if (participantData.length === 0) {
        setConversations([]);
        setLoading(false);
        return;
      }

      const conversationIds = participantData.map(p => p.conversation_id);

      // Get conversation details
      const { data: conversationData, error: conversationError } = await supabase
        .from('conversations')
        .select('id, updated_at')
        .in('id', conversationIds)
        .order('updated_at', { ascending: false });

      if (conversationError) throw conversationError;

      // Get other participants
      const { data: otherParticipants, error: otherError } = await supabase
        .from('conversation_participants')
        .select('conversation_id, user_id')
        .in('conversation_id', conversationIds)
        .neq('user_id', user.id);

      if (otherError) throw otherError;

      // Get profiles for other participants
      const otherUserIds = otherParticipants?.map(p => p.user_id) || [];
      const { data: profiles, error: profileError } = await supabase
        .from('profiles')
        .select('user_id, username, display_name, avatar_url')
        .in('user_id', otherUserIds);

      if (profileError) throw profileError;

      // Get last messages for each conversation
      const { data: messages, error: messageError } = await supabase
        .from('messages')
        .select('conversation_id, content, created_at, sender_id')
        .in('conversation_id', conversationIds)
        .order('created_at', { ascending: false });

      if (messageError) throw messageError;

      // Mark delivered (senders' second tick) only where someone else's
      // message is newer than my delivered mark — never as a blanket write.
      const undelivered = participantData
        .filter(p => {
          const newestFromOther = messages?.find(
            m => m.conversation_id === p.conversation_id && m.sender_id !== user.id,
          );
          if (!newestFromOther) return false;
          const deliveredAt = p.last_delivered_at ? new Date(p.last_delivered_at).getTime() : 0;
          return new Date(newestFromOther.created_at).getTime() > deliveredAt;
        })
        .map(p => p.conversation_id);
      if (undelivered.length > 0) {
        supabase
          .from('conversation_participants')
          .update({ last_delivered_at: new Date().toISOString() })
          .eq('user_id', user.id)
          .in('conversation_id', undelivered)
          .then(() => { /* fire-and-forget */ });
      }

      // Combine all data
      const conversationsWithDetails: ConversationWithDetails[] = conversationData?.map(conv => {
        const otherParticipant = otherParticipants?.find(p => p.conversation_id === conv.id);
        const profile = profiles?.find(p => p.user_id === otherParticipant?.user_id);
        const lastMessage = messages?.find(m => m.conversation_id === conv.id);
        const participant = participantData.find(p => p.conversation_id === conv.id);
        
        // Count unread messages
        const conversationMessages = messages?.filter(m => m.conversation_id === conv.id) || [];
        const unreadCount = conversationMessages.filter(m => 
          m.sender_id !== user.id && 
          new Date(m.created_at) > new Date(participant?.last_read_at || 0)
        ).length;

        return {
          id: conv.id,
          updated_at: conv.updated_at,
          other_user: {
            id: profile?.user_id || '',
            username: profile?.username || 'Unknown',
            display_name: profile?.display_name || null,
            avatar_url: profile?.avatar_url || null,
          },
          last_message: lastMessage ? {
            content: lastMessage.content,
            created_at: lastMessage.created_at,
            sender_id: lastMessage.sender_id,
          } : null,
          unread_count: unreadCount,
          pinned_at: participant?.pinned_at ?? null,
          muted: !!participant?.muted,
        };
      }) || [];

      // Pinned chats first, then by latest message time.
      const ordered = sortChats(conversationsWithDetails);
      if (superseded()) return;

      // Render immediately — avatars warm up in the background (no blocking wait)
      setConversations(ordered);
      if (cacheKey) {
        try {
          window.localStorage.setItem(cacheKey, JSON.stringify(ordered));
        } catch {
          /* quota exceeded - ignore */
        }
      }

      conversationsWithDetails
        .map(c => c.other_user.avatar_url)
        .filter((u): u is string => !!u)
        .forEach(u => { void preloadImageWithPromise(u); });
    } catch (error) {
      console.error('Error fetching conversations:', error);
    } finally {
      if (!superseded()) {
        setLoading(false);
        inFlight.current = null;
        if (rerunQueued.current) {
          rerunQueued.current = false;
          void fetchConversations();
        }
      }
    }
  };

  const deleteConversation = async (conversationId: string) => {
    setConversations(prev => {
      const next = prev.filter(c => c.id !== conversationId);
      if (cacheKey) {
        try {
          window.localStorage.setItem(cacheKey, JSON.stringify(next));
        } catch {
          /* quota exceeded - ignore */
        }
      }
      return next;
    });

    // Discard any older fetch that could put the just-deleted row back.
    fetchGen.current += 1;
    inFlight.current = null;
    const { data, error } = await supabase.rpc('delete_conversation', {
      _conversation_id: conversationId,
    });

    if (error || data !== true) {
      console.error('Error deleting conversation:', error);
      fetchConversations();
      throw error ?? new Error('Could not delete chat');
    }

    try {
      window.localStorage.removeItem(`aelixto-messages-${conversationId}`);
      window.localStorage.removeItem(`aelixto-messages-${user?.id}-${conversationId}`);
    } catch {
      /* ignore */
    }
  };

  /** Optimistically patch my own settings for one chat, reverting on failure. */
  const updateMyChatSettings = async (
    conversationId: string,
    patch: { pinned_at?: string | null; muted?: boolean },
  ) => {
    if (!user) throw new Error('Not signed in');
    let previous: ConversationWithDetails | undefined;
    const apply = (fn: (c: ConversationWithDetails) => ConversationWithDetails) => {
      setConversations(prev => {
        const next = sortChats(prev.map(c => (c.id === conversationId ? fn(c) : c)));
        if (cacheKey) {
          try {
            window.localStorage.setItem(cacheKey, JSON.stringify(next));
          } catch {
            /* quota exceeded - ignore */
          }
        }
        return next;
      });
    };
    apply(c => {
      previous = c;
      return { ...c, ...patch };
    });

    const { error } = await supabase
      .from('conversation_participants')
      .update(patch)
      .eq('conversation_id', conversationId)
      .eq('user_id', user.id);

    if (error) {
      console.error('Error updating chat settings:', error);
      if (previous) {
        const restore = previous;
        apply(() => restore);
      }
      throw error;
    }
  };

  const setPinned = (conversationId: string, pinned: boolean) =>
    updateMyChatSettings(conversationId, { pinned_at: pinned ? new Date().toISOString() : null });

  const setMuted = (conversationId: string, muted: boolean) =>
    updateMyChatSettings(conversationId, { muted });

  return { conversations, loading, refetch: fetchConversations, deleteConversation, setPinned, setMuted };
};
