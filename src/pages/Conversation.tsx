import { useState, useEffect, useLayoutEffect, useRef, useCallback } from "react";
import { Capacitor } from "@capacitor/core";

const IS_IOS_NATIVE = Capacitor.isNativePlatform() && Capacitor.getPlatform() === "ios";
import { useParams, useNavigate } from "react-router-dom";
import { useReducedMotion } from "framer-motion";
import { ArrowDown, ArrowLeft, Send, Copy, Reply, Pencil, Trash2, Check, CheckCheck, ImagePlus, Loader2, Clock, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SharedPostCard } from "@/components/messages/SharedPostCard";
import { Input } from "@/components/ui/input";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useMessages, Message } from "@/hooks/useMessages";
import { useSession } from "@/hooks/useSession";
import { useImageUpload } from "@/hooks/useImageUpload";
import { supabase } from "@/integrations/supabase/client";
import { dismissChatNotifications } from "@/lib/dismissNativeNotification";
import { useToast } from "@/hooks/use-toast";
import { AelixtoLoader } from "@/components/AelixtoLoader";
import { getChatScrollAction } from "@/lib/chatScroll";
import { lightTapFeedback } from "@/lib/tapFeedback";

interface ConversationUser {
  username: string;
  display_name: string | null;
  avatar_url: string | null;
}

interface MessageMenuState {
  message: Message | null;
  x: number;
  y: number;
}

const EDIT_TIME_LIMIT_MS = 15 * 60 * 1000; // 15 minutes
const IMAGE_PREFIX = "🖼️__IMAGE__:";
const VIDEO_PREFIX = "🎞️__VIDEO__:";

export const parseImageContent = (body: string): string | null => {
  const trimmed = body.trim();
  return trimmed.startsWith(IMAGE_PREFIX)
    ? trimmed.slice(IMAGE_PREFIX.length).trim()
    : null;
};

export const parseVideoContent = (body: string): string | null => {
  const trimmed = body.trim();
  return trimmed.startsWith(VIDEO_PREFIX)
    ? trimmed.slice(VIDEO_PREFIX.length).trim()
    : null;
};

const parseMediaContent = (
  body: string
): { url: string; kind: "image" | "video" } | null => {
  const img = parseImageContent(body);
  if (img) return { url: img, kind: "image" };
  const vid = parseVideoContent(body);
  if (vid) return { url: vid, kind: "video" };
  return null;
};

// Instant header: the person saved for this chat, else the Messages list cache.
const readCachedOtherUser = (conversationId: string | undefined, userId: string | undefined): ConversationUser | null => {
  if (!conversationId || typeof window === "undefined") return null;
  try {
    const own = window.localStorage.getItem(`aelixto-conv-user-${conversationId}`);
    if (own) {
      const parsed = JSON.parse(own);
      if (parsed?.username) return parsed;
    }
    if (userId) {
      const list = JSON.parse(window.localStorage.getItem(`aelixto-conversations-${userId}`) || "[]");
      const match = Array.isArray(list) ? list.find((c: { id?: string }) => c?.id === conversationId) : null;
      const other = match?.other_user;
      if (other?.username) {
        return { username: other.username, display_name: other.display_name ?? null, avatar_url: other.avatar_url ?? null };
      }
    }
  } catch { /* ignore */ }
  return null;
};

const Conversation = () => {
  const { conversationId } = useParams();
  const navigate = useNavigate();
  const { user } = useSession();
  const { toast } = useToast();
  const { messages, loading, loadFailed, retry, sendMessage, retrySend, discardPending, otherStatus } = useMessages(conversationId || null);
  const [newMessage, setNewMessage] = useState("");
  const [otherUser, setOtherUser] = useState<ConversationUser | null>(() => readCachedOtherUser(conversationId, user?.id));
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollAreaRef = useRef<HTMLElement>(null);
  const didInitialScroll = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { uploadImage, uploading } = useImageUpload();
  const [menu, setMenu] = useState<MessageMenuState>({ message: null, x: 0, y: 0 });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const distanceFromBottom = useRef(0);
  const knownMessageIds = useRef<Set<string>>(new Set());
  const [hasNewMessages, setHasNewMessages] = useState(false);
  const [showJumpToLatest, setShowJumpToLatest] = useState(false);
  const [arrivingMessageIds, setArrivingMessageIds] = useState<Set<string>>(new Set());
  const reduceMotion = useReducedMotion();
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuTop, setMenuTop] = useState<number | null>(null);
  // Keep the hold menu fully inside the visible area — above the keyboard
  // (iPhone reports its height via --kb) — flipping above the finger if needed.
  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!menu.message || !el) { setMenuTop(null); return; }
    const kb = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--kb')) || 0;
    const visible = Math.min(window.visualViewport?.height ?? window.innerHeight, window.innerHeight - kb);
    const h = el.offsetHeight;
    const margin = 8;
    let top = menu.y - 10;
    if (top + h > visible - margin) top = menu.y - h - 10; // flip above
    top = Math.max(margin, Math.min(top, visible - h - margin));
    setMenuTop(top);
  }, [menu.message, menu.y]);
  const messageRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [highlightId, setHighlightId] = useState<string | null>(null);
  // Swipe-to-reply state
  const swipeRef = useRef<{
    id: string;
    x: number;
    y: number;
    dir: 1 | -1; // 1 = swipe right (other's msg), -1 = swipe left (own msg)
    active: boolean;
    cancelled: boolean;
  } | null>(null);
  const [swipe, setSwipe] = useState<{ id: string; dx: number } | null>(null);
  const SWIPE_TRIGGER = 55;
  const SWIPE_MAX = 90;

  useEffect(() => {
    if (conversationId && user) {
      setOtherUser((cur) => cur ?? readCachedOtherUser(conversationId, user.id));
      fetchOtherUser();
    }
  }, [conversationId, user]);

  useEffect(() => {
    const addedMessages = messages.filter((message) => !knownMessageIds.current.has(message.id));
    const action = getChatScrollAction({
      hasMessages: messages.length > 0,
      addedSenderIds: addedMessages.map((message) => message.sender_id),
      currentUserId: user?.id,
      hasCompletedInitialScroll: didInitialScroll.current,
      distanceFromBottom: distanceFromBottom.current,
    });
    knownMessageIds.current = new Set(messages.map((message) => message.id));
    if (didInitialScroll.current && addedMessages.length > 0) {
      setArrivingMessageIds((current) => new Set([...current, ...addedMessages.map((message) => message.id)]));
    }

    if (action === "preserve") return;
    if (action === "jump") {
      // Cached and freshly loaded threads land at the latest message at once.
      didInitialScroll.current = true;
      distanceFromBottom.current = 0;
      setHasNewMessages(false);
      setShowJumpToLatest(false);
      const jump = () => {
        const el = scrollAreaRef.current;
        if (el) el.scrollTop = el.scrollHeight;
      };
      jump();
      requestAnimationFrame(jump);
      window.setTimeout(jump, 60);
      return;
    }
    if (action === "follow") {
      scrollToBottom(reduceMotion ? "auto" : "smooth");
      return;
    }
    // Someone reading history stays exactly where they are.
    setHasNewMessages(true);
  }, [messages, user?.id, reduceMotion]);

  // Reset per-chat reading state when switching chats.
  useEffect(() => {
    didInitialScroll.current = false;
    knownMessageIds.current = new Set();
    distanceFromBottom.current = 0;
    setHasNewMessages(false);
    setShowJumpToLatest(false);
    setArrivingMessageIds(new Set());
  }, [conversationId]);

  // Opening the chat clears that chat's phone notifications from the shade
  // (and again when a new message lands while it's open). Fire-and-forget.
  useEffect(() => {
    if (conversationId) void dismissChatNotifications(conversationId);
  }, [conversationId, messages.length]);

  // When the keyboard opens (or the reply bar appears) the message area gets
  // shorter. Keep the same distance from the bottom so the latest messages
  // move up above the text box instead of hiding behind it.
  const threadVisible = !((loading || loadFailed) && messages.length === 0);
  useEffect(() => {
    const el = scrollAreaRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const onScroll = () => {
      const distance = Math.max(0, el.scrollHeight - el.clientHeight - el.scrollTop);
      distanceFromBottom.current = distance;
      const awayFromLatest = distance > 180;
      setShowJumpToLatest((current) => current === awayFromLatest ? current : awayFromLatest);
      if (distance <= 40) setHasNewMessages(false);
    };
    let lastHeight = el.clientHeight;
    const ro = new ResizeObserver(() => {
      const h = el.clientHeight;
      if (h === lastHeight) return;
      lastHeight = h;
      el.scrollTop = el.scrollHeight - h - distanceFromBottom.current;
    });
    onScroll();
    el.addEventListener('scroll', onScroll, { passive: true });
    ro.observe(el);
    return () => {
      el.removeEventListener('scroll', onScroll);
      ro.disconnect();
    };
  }, [threadVisible, conversationId]);

  // When user triggers reply (via swipe or menu), scroll to bottom so the
  // reply banner + input remain visible above the keyboard.
  useEffect(() => {
    if (replyTo) {
      requestAnimationFrame(() => scrollToBottom());
    }
  }, [replyTo]);

  // Close menu on outside tap
  useEffect(() => {
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (menu.message && menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenu({ message: null, x: 0, y: 0 });
      }
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("touchstart", handleOutside);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("touchstart", handleOutside);
    };
  }, [menu.message]);

  const scrollToBottom = (behavior: ScrollBehavior = reduceMotion ? "auto" : "smooth") => {
    const el = scrollAreaRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior });
    else messagesEndRef.current?.scrollIntoView({ behavior });
    setHasNewMessages(false);
  };

  // Retries quietly (the name used to vanish when one request dropped) and
  // remembers the person per chat so the header is filled instantly next time.
  const fetchOtherUser = async (attempt = 0): Promise<void> => {
    if (!conversationId || !user) return;

    try {
      const { data: participants, error: participantError } = await supabase
        .from('conversation_participants')
        .select('user_id')
        .eq('conversation_id', conversationId)
        .neq('user_id', user.id)
        .maybeSingle();

      if (participantError) throw participantError;
      if (!participants) return;

      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('username, display_name, avatar_url')
        .eq('user_id', participants.user_id)
        .maybeSingle();

      if (profileError) throw profileError;
      if (!profile) return;

      setOtherUser(profile);
      try {
        window.localStorage.setItem(`aelixto-conv-user-${conversationId}`, JSON.stringify(profile));
      } catch { /* ignore */ }
    } catch (error) {
      if (attempt < 4) {
        window.setTimeout(() => { void fetchOtherUser(attempt + 1); }, 600 * 2 ** attempt);
        return;
      }
      console.warn('Chat partner could not be loaded after retries:', error);
    }
  };

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !user) return;
    const isVideo = file.type.startsWith("video/");
    const url = await uploadImage(file, "posts", user.id, {
      silent: true,
      allowVideo: true,
    });
    if (!url) return;
    const activeReply = replyTo;
    setReplyTo(null);
    const content = `${isVideo ? VIDEO_PREFIX : IMAGE_PREFIX}${url}`;
    await sendMessage(
      activeReply ? `↪️__REPLY__:${activeReply.id}\n${content}` : content
    );
  };

  // The message shows in the chat immediately (with a clock) and is delivered
  // in the background, so the next one can be typed right away.
  const handleSend = () => {
    const body = newMessage.trim();
    if (!body) return;

    const activeReply = replyTo;
    setNewMessage("");
    setReplyTo(null);

    const content = activeReply ? `↪️__REPLY__:${activeReply.id}\n${body}` : body;

    sendMessage(content);
  };

  const formatTime = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
  };

  const formatDaySeparator = (dateString: string) => {
    const date = new Date(dateString);
    const now = new Date();
    const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const diffDays = Math.round((startOfDay(now) - startOfDay(date)) / (1000 * 60 * 60 * 24));
    if (diffDays === 0) return 'Today';
    if (diffDays === 1) return 'Yesterday';
    if (diffDays > 1 && diffDays < 7) return date.toLocaleDateString('en-US', { weekday: 'long' });
    return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  };

  const isSameDay = (a: string, b: string) => {
    const da = new Date(a);
    const db = new Date(b);
    return da.getFullYear() === db.getFullYear() && da.getMonth() === db.getMonth() && da.getDate() === db.getDate();
  };

  const parseReply = (content: string): { replyToId: string | null; body: string } => {
    const m = content.match(/^↪️__REPLY__:([a-f0-9-]{36})\n([\s\S]*)$/);
    if (m) return { replyToId: m[1], body: m[2] };
    return { replyToId: null, body: content };
  };

  const scrollToMessage = useCallback((id: string) => {
    const el = messageRefs.current[id];
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightId(id);
    window.setTimeout(() => setHighlightId((cur) => (cur === id ? null : cur)), 1400);
  }, []);

  const getDisplayName = (id: string | undefined) => {
    if (!id) return '';
    if (id === user?.id) return 'yourself';
    return otherUser?.display_name || otherUser?.username || '';
  };

  const isPostShareContent = (body: string) => {
    const trimmed = body.trim();
    return /^https?:\/\/.+\/post\/[a-f0-9-]{36}$/.test(trimmed);
  };
  const extractPostId = (body: string) => {
    const m = body.trim().match(/\/post\/([a-f0-9-]{36})$/);
    return m ? m[1] : null;
  };

  // Long press handlers
  const handleTouchStart = useCallback((msg: Message, e: React.TouchEvent) => {
    const touch = e.touches[0];
    swipeRef.current = {
      id: msg.id,
      x: touch.clientX,
      y: touch.clientY,
      dir: msg.sender_id === user?.id ? -1 : 1,
      active: false,
      cancelled: false,
    };
    longPressTimer.current = setTimeout(() => {
      // Drop any text selection the phone started during the hold.
      try { window.getSelection()?.removeAllRanges(); } catch { /* noop */ }
      setMenu({ message: msg, x: touch.clientX, y: touch.clientY });
    }, 500);
  }, [user?.id]);

  const handleTouchMove = useCallback((e: React.TouchEvent) => {
    const s = swipeRef.current;
    if (!s || s.cancelled) return;
    const touch = e.touches[0];
    const dx = touch.clientX - s.x;
    const dy = touch.clientY - s.y;
    const rawDx = s.dir === 1 ? Math.max(0, dx) : Math.min(0, dx);

    if (!s.active) {
      // Cancel if vertical scroll dominates
      if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(rawDx)) {
        s.cancelled = true;
        if (longPressTimer.current) {
          clearTimeout(longPressTimer.current);
          longPressTimer.current = null;
        }
        setSwipe(null);
        return;
      }
      if (Math.abs(rawDx) > 8) {
        s.active = true;
        if (longPressTimer.current) {
          clearTimeout(longPressTimer.current);
          longPressTimer.current = null;
        }
      } else {
        return;
      }
    }

    // Rubber-band beyond max
    let display = rawDx;
    if (Math.abs(rawDx) > SWIPE_MAX) {
      const overflow = Math.abs(rawDx) - SWIPE_MAX;
      display = (SWIPE_MAX + overflow * 0.25) * Math.sign(rawDx);
    }
    setSwipe({ id: s.id, dx: display });
  }, []);

  const handleTouchEnd = useCallback(() => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
    const s = swipeRef.current;
    if (s?.active && swipe && swipe.id === s.id && Math.abs(swipe.dx) >= SWIPE_TRIGGER) {
      const msg = messages.find(m => m.id === s.id);
      if (msg) setReplyTo(msg);
    }
    swipeRef.current = null;
    setSwipe(null);
  }, [swipe, messages]);

  const handleContextMenu = useCallback((msg: Message, e: React.MouseEvent) => {
    e.preventDefault();
    setMenu({ message: msg, x: e.clientX, y: e.clientY });
  }, []);

  // Actions
  const handleCopy = () => {
    if (!menu.message) return;
    navigator.clipboard.writeText(parseReply(menu.message.content).body);
    toast({ description: "Copied to clipboard" });
    setMenu({ message: null, x: 0, y: 0 });
  };

  const handleReply = () => {
    if (!menu.message) return;
    setReplyTo(menu.message);
    setMenu({ message: null, x: 0, y: 0 });
  };

  const handleEditStart = () => {
    if (!menu.message) return;
    setEditingId(menu.message.id);
    setEditText(parseReply(menu.message.content).body);
    setMenu({ message: null, x: 0, y: 0 });
  };

  const handleEditSave = async () => {
    if (!editingId || !editText.trim()) return;
    const original = messages.find(m => m.id === editingId);
    const prefix = original ? (parseReply(original.content).replyToId
      ? `↪️__REPLY__:${parseReply(original.content).replyToId}\n`
      : '') : '';
    try {
      const { error } = await supabase
        .from('messages')
        .update({ content: prefix + editText.trim() })
        .eq('id', editingId)
        .eq('sender_id', user!.id);
      if (error) throw error;
      // Update local state via re-fetch will happen via realtime, but let's optimistically update
      setEditingId(null);
      setEditText("");
    } catch {
      toast({ title: "Error", description: "Failed to edit message", variant: "destructive" });
    }
  };

  const handleUnsend = async () => {
    if (!menu.message) return;
    try {
      const { error } = await supabase
        .from('messages')
        .delete()
        .eq('id', menu.message.id)
        .eq('sender_id', user!.id);
      if (error) throw error;
    } catch {
      toast({ title: "Error", description: "Failed to unsend message", variant: "destructive" });
    }
    setMenu({ message: null, x: 0, y: 0 });
  };

  const canEdit = (msg: Message) => {
    if (msg.sender_id !== user?.id || msg.status) return false;
    return Date.now() - new Date(msg.created_at).getTime() < EDIT_TIME_LIMIT_MS;
  };

  // Messages still on their way aren't on the server yet, so they can't be unsent.
  const canUnsend = (msg: Message) => msg.sender_id === user?.id && !msg.status;

  // Compute WhatsApp-style tick state for one of my messages
  const getTickState = (msg: Message): 'sent' | 'delivered' | 'seen' => {
    if (!otherStatus) return 'sent';
    const created = new Date(msg.created_at).getTime();
    const read = otherStatus.last_read_at ? new Date(otherStatus.last_read_at).getTime() : 0;
    const delivered = otherStatus.last_delivered_at ? new Date(otherStatus.last_delivered_at).getTime() : 0;
    if (read >= created) return 'seen';
    if (delivered >= created) return 'delivered';
    return 'sent';
  };

  if (loading && messages.length === 0) {
    return (
      <div className="screen bg-background flex items-center justify-center">
        <AelixtoLoader size={96} />
      </div>
    );
  }

  if (loadFailed && messages.length === 0) {
    return (
      <div className="screen bg-background flex flex-col items-center justify-center gap-3 px-6 text-center">
        <p className="text-muted-foreground">Couldn't load this chat. Check your connection.</p>
        <Button variant="outline" onClick={retry}>Try again</Button>
      </div>
    );
  }

  return (
    <div
      className="bg-background flex flex-col overflow-hidden"
      style={{ height: 'calc(100dvh - var(--kb))' }}
    >
      {/* Header */}
      <header className="sticky top-0 z-10 bg-background border-b border-border pt-safe">
        <div className="container max-w-2xl mx-auto px-4 py-3 flex items-center gap-4">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => navigate('/messages')}
          >
            <ArrowLeft className="h-5 w-5" />
          </Button>
          
          {otherUser && (
            <div 
              className="flex items-center gap-3 flex-1 cursor-pointer"
              onClick={() => navigate(`/u/${otherUser.username}`)}
            >
              <Avatar className="h-10 w-10">
                <AvatarImage src={otherUser.avatar_url || undefined} />
                <AvatarFallback>
                  {(otherUser.display_name || otherUser.username).charAt(0).toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <div>
                <h2 className="font-semibold">
                  {otherUser.display_name || otherUser.username}
                </h2>
                <p className="text-sm text-muted-foreground">@{otherUser.username}</p>
              </div>
            </div>
          )}
        </div>
      </header>

      {/* Messages */}
      <div className="relative flex-1 min-h-0">
      <main ref={scrollAreaRef} className="h-full overflow-y-auto flex flex-col">
        <div className="container max-w-2xl mx-auto w-full px-4 py-4 space-y-1 animate-fade-in mt-auto">
          {messages.map((message, idx) => {
            const isOwn = message.sender_id === user?.id;
            const { replyToId, body } = parseReply(message.content);
            const repliedMessage = replyToId ? messages.find(m => m.id === replyToId) : null;
            const repliedBody = repliedMessage ? parseReply(repliedMessage.content).body : null;
            const postMatch = body.match(/\/post\/([a-f0-9-]{36})$/);
            const isPostShare = postMatch && body.trim().match(/^https?:\/\/.+\/post\/[a-f0-9-]{36}$/);
            const isEditing = editingId === message.id;
            const prev = idx > 0 ? messages[idx - 1] : null;
            const senderChanged = !prev || prev.sender_id !== message.sender_id;
            const showDaySeparator = !prev || !isSameDay(prev.created_at, message.created_at);

            return (
              <div key={message.id}>
                {showDaySeparator && (
                  <div className="flex justify-center py-3">
                    <span className="text-[11px] text-muted-foreground bg-muted/60 rounded-full px-3 py-1">
                      {formatDaySeparator(message.created_at)}
                    </span>
                  </div>
                )}
                <div
                  ref={(el) => { messageRefs.current[message.id] = el; }}
                  className={`flex ${isOwn ? 'justify-end' : 'justify-start'} ${
                    senderChanged && !showDaySeparator ? 'mt-2' : ''
                  } relative transition-colors duration-500 rounded-lg ${
                    highlightId === message.id ? 'bg-primary/10' : ''
                  } ${arrivingMessageIds.has(message.id) ? 'message-arrive' : ''} ${
                    isEditing ? '' : 'select-none [-webkit-touch-callout:none] [-webkit-tap-highlight-color:transparent]'
                  }`}
                  onTouchStart={(e) => handleTouchStart(message, e)}
                  onTouchMove={(e) => handleTouchMove(e)}
                  onTouchEnd={handleTouchEnd}
                  onTouchCancel={handleTouchEnd}
                  onContextMenu={(e) => handleContextMenu(message, e)}
                >
                  {/* Reply icon revealed during swipe */}
                  {swipe?.id === message.id && (
                    <div
                      className={`absolute top-1/2 -translate-y-1/2 flex items-center justify-center rounded-full transition-colors ${
                        isOwn ? 'right-2' : 'left-2'
                      }`}
                      style={{
                        width: 32,
                        height: 32,
                        opacity: Math.min(1, Math.abs(swipe.dx) / SWIPE_TRIGGER),
                        background:
                          Math.abs(swipe.dx) >= SWIPE_TRIGGER
                            ? 'hsl(var(--primary) / 0.15)'
                            : 'hsl(var(--muted))',
                      }}
                    >
                      <Reply
                        className="h-4 w-4"
                        style={{
                          color:
                            Math.abs(swipe.dx) >= SWIPE_TRIGGER
                              ? 'hsl(var(--primary))'
                              : 'hsl(var(--muted-foreground))',
                        }}
                      />
                    </div>
                  )}
                  <div
                    className="w-full flex"
                    style={{
                      justifyContent: isOwn ? 'flex-end' : 'flex-start',
                      transform:
                        swipe?.id === message.id
                          ? `translate3d(${swipe.dx}px, 0, 0)`
                          : undefined,
                      transition: swipe?.id === message.id ? 'none' : 'transform 180ms ease',
                      touchAction: 'pan-y',
                    }}
                  >
                {isPostShare && postMatch ? (
                  <SharedPostCard postId={postMatch[1]} isOwn={isOwn} />
                ) : isEditing ? (
                  <div className="max-w-[70%] flex flex-col gap-1">
                    <Input
                      value={editText}
                      onChange={(e) => setEditText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleEditSave();
                        if (e.key === 'Escape') { setEditingId(null); setEditText(""); }
                      }}
                      autoFocus
                      className="text-sm"
                    />
                    <div className="flex gap-2 justify-end">
                      <button
                        onClick={() => { setEditingId(null); setEditText(""); }}
                        className="text-[10px] text-muted-foreground"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={handleEditSave}
                        className="text-[10px] text-primary font-semibold"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className={`max-w-[70%] flex flex-col ${isOwn ? 'items-end' : 'items-start'}`}>
                    {replyToId && repliedMessage && (() => {
                      const repliedIsPost = isPostShareContent(repliedBody || '');
                      const repliedPostId = repliedIsPost ? extractPostId(repliedBody || '') : null;
                      const authorLabel = message.sender_id === repliedMessage.sender_id
                        ? (isOwn ? 'You replied to yourself' : `${getDisplayName(message.sender_id)} replied to themselves`)
                        : (isOwn ? `You replied to ${getDisplayName(repliedMessage.sender_id)}` : 'Replied to you');
                      return (
                        <>
                          <span className={`text-[11px] text-muted-foreground mb-1 px-1 ${isOwn ? 'text-right' : 'text-left'}`}>
                            {authorLabel}
                          </span>
                          <button
                            type="button"
                            onClick={() => scrollToMessage(repliedMessage.id)}
                            className={`max-w-full flex ${isOwn ? 'justify-end' : 'justify-start'} focus:outline-none`}
                            style={{ marginBottom: -10 }}
                          >
                            {repliedIsPost && repliedPostId ? (
                              <div className="opacity-60 pointer-events-none scale-90 origin-bottom">
                                <SharedPostCard postId={repliedPostId} isOwn={isOwn} />
                              </div>
                            ) : (
                              <div
                                className={`rounded-2xl px-3 py-1.5 text-sm opacity-60 max-w-full ${
                                  isOwn ? 'bg-primary/40 text-primary-foreground' : 'bg-muted text-foreground'
                                }`}
                                style={{ paddingBottom: 14 }}
                              >
                                <span className="line-clamp-2 break-words">
                                  {parseImageContent(repliedBody || '')
                                    ? 'Photo'
                                    : parseVideoContent(repliedBody || '')
                                      ? 'Video'
                                      : repliedBody}
                                </span>
                              </div>
                            )}
                          </button>
                        </>
                      );
                    })()}
                    {(() => { const media = parseMediaContent(body); return (
                    <div
                      className={`rounded-lg ${media ? 'p-1' : 'px-3 py-1.5'} ${
                        isOwn
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-muted text-foreground'
                      } ${replyToId && repliedMessage ? 'relative z-10' : ''}`}
                    >
                      {media?.kind === 'image' && (
                        <a
                          href={media.url}
                          target="_blank"
                          rel="noreferrer"
                          className="block"
                        >
                          <img
                            src={media.url}
                            alt="Shared photo"
                            loading="lazy"
                            onLoad={() => {
                              if (distanceFromBottom.current <= 140) scrollToBottom();
                            }}
                            className="rounded-md max-h-[320px] w-auto max-w-full object-cover"
                          />
                        </a>
                      )}
                      {media?.kind === 'video' && (
                        <video
                          src={media.url}
                          controls
                          playsInline
                          preload="metadata"
                          onLoadedMetadata={() => {
                            if (distanceFromBottom.current <= 140) scrollToBottom();
                          }}
                          className="rounded-md max-h-[320px] w-auto max-w-full"
                        />
                      )}
                      <p className={`text-sm whitespace-pre-wrap break-words [overflow-wrap:anywhere] ${media ? 'px-2 pb-0.5' : ''}`}>
                        {media ? '' : body}
                        <span
                          className={`float-right ml-2 text-[10px] leading-none select-none relative top-[6px] ${
                            isOwn ? 'text-primary-foreground/70' : 'text-muted-foreground'
                          }`}
                        >
                          {formatTime(message.created_at)}
                          {isOwn && (() => {
                            if (message.status === 'sending') {
                              // On its way (like WhatsApp's clock).
                              return <Clock aria-label="Sending" className="inline-block ml-1 h-3 w-3 align-[-2px] text-primary-foreground/60" />;
                            }
                            if (message.status === 'failed') {
                              return <AlertCircle aria-label="Not sent" className="inline-block ml-1 h-3 w-3 align-[-2px] text-primary-foreground" />;
                            }
                            const state = getTickState(message);
                            if (state === 'seen') {
                              // 2 solid ticks — full opacity (reads as "black/dark" on own bubble)
                              return <CheckCheck className="inline-block ml-1 h-3 w-3 align-[-2px] text-primary-foreground" />;
                            }
                            if (state === 'delivered') {
                              return <CheckCheck className="inline-block ml-1 h-3 w-3 align-[-2px] text-primary-foreground/50" />;
                            }
                            return <Check className="inline-block ml-1 h-3 w-3 align-[-2px] text-primary-foreground/50" />;
                          })()}
                        </span>
                      </p>
                    </div>
                    ); })()}
                    {isOwn && message.status === 'failed' && (
                      <button
                        type="button"
                        onClick={() => retrySend(message.id)}
                        className="mt-1 px-1 flex items-center gap-1 text-[11px] text-destructive"
                      >
                        <AlertCircle className="h-3 w-3" /> Not sent. Tap to retry
                      </button>
                    )}
                  </div>
                )}
                  </div>
                </div>
              </div>
            );
          })}
          <div ref={messagesEndRef} />
        </div>
      </main>
      {(showJumpToLatest || hasNewMessages) && (
        <div className="pointer-events-none absolute inset-x-0 bottom-4 z-20 flex justify-center">
          <button
            type="button"
            aria-label={hasNewMessages ? "Jump to new messages" : "Jump to latest messages"}
            onClick={() => scrollToBottom()}
            className="pointer-events-auto flex items-center gap-2 rounded-full bg-foreground px-4 py-2 text-sm font-medium text-background shadow-lg"
          >
            <ArrowDown className="h-4 w-4" />
            {hasNewMessages ? "New messages" : "Latest messages"}
          </button>
        </div>
      )}
      </div>

      {/* Context Menu Overlay */}
      {menu.message && (
        <div
          ref={menuRef}
          className="fixed z-50 bg-popover border border-border rounded-xl shadow-lg py-1.5 min-w-[160px] animate-in fade-in zoom-in-95 select-none [-webkit-touch-callout:none] [-webkit-tap-highlight-color:transparent]"
          style={{
            left: Math.min(menu.x, window.innerWidth - 180),
            top: menuTop ?? Math.min(menu.y - 10, window.innerHeight - 200),
          }}
        >
          <button
            onClick={handleReply}
            className="flex items-center gap-3 w-full px-4 py-2.5 text-sm text-foreground hover:bg-accent transition-colors"
          >
            <Reply className="h-4 w-4" /> Reply
          </button>
          <button
            onClick={handleCopy}
            className="flex items-center gap-3 w-full px-4 py-2.5 text-sm text-foreground hover:bg-accent transition-colors"
          >
            <Copy className="h-4 w-4" /> Copy
          </button>
          {canEdit(menu.message) && (
            <button
              onClick={handleEditStart}
              className="flex items-center gap-3 w-full px-4 py-2.5 text-sm text-foreground hover:bg-accent transition-colors"
            >
              <Pencil className="h-4 w-4" /> Edit
            </button>
          )}
          {canUnsend(menu.message) && (
            <button
              onClick={handleUnsend}
              className="flex items-center gap-3 w-full px-4 py-2.5 text-sm text-destructive hover:bg-destructive/10 transition-colors"
            >
              <Trash2 className="h-4 w-4" /> Unsend
            </button>
          )}
          {menu.message.status === 'failed' && (
            <button
              onClick={() => {
                if (menu.message) discardPending(menu.message.id);
                setMenu({ message: null, x: 0, y: 0 });
              }}
              className="flex items-center gap-3 w-full px-4 py-2.5 text-sm text-destructive hover:bg-destructive/10 transition-colors"
            >
              <Trash2 className="h-4 w-4" /> Delete
            </button>
          )}
        </div>
      )}

      {/* Reply banner */}
      {replyTo && (
        <div className="bg-muted/50 border-t border-border px-4 py-2 flex items-center justify-between">
          <div className="text-xs text-muted-foreground truncate flex-1">
            Replying to:{' '}
            <span className="text-foreground">
              {parseImageContent(parseReply(replyTo.content).body)
                ? 'Photo'
                : parseVideoContent(parseReply(replyTo.content).body)
                  ? 'Video'
                  : parseReply(replyTo.content).body}
            </span>
          </div>
          <button onClick={() => setReplyTo(null)} className="text-xs text-muted-foreground ml-2">✕</button>
        </div>
      )}

      {/* Input */}
      <div className="sticky bottom-0 bg-background border-t border-border pb-safe">
        <div className="container max-w-2xl mx-auto px-4 py-4">
          <form
            autoComplete="off"
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            className="flex gap-2"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,video/*"
              className="hidden"
              onChange={handleImagePick}
            />
            <Button
              type="button"
              size="icon"
              variant="ghost"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              aria-label="Send a photo or video"
            >
              {uploading ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <ImagePlus className="h-5 w-5" />
              )}
            </Button>
            <Input
              placeholder="Type a message..."
              value={newMessage}
              onChange={(e) => setNewMessage(e.target.value)}
              onFocus={() => {
                // Backup for the keyboard opening: if the latest messages were
                // on screen, keep them just above the text box.
                if (distanceFromBottom.current > 120) return;
                window.setTimeout(() => {
                  const el = scrollAreaRef.current;
                  if (el) el.scrollTop = el.scrollHeight;
                }, 320);
              }}
              className="flex-1"
              // type="search" + autocomplete off suppresses Chrome Android's
              // key/location/card autofill toolbar above the keyboard.
              // iOS has no autofill bar, but autocorrect="off" there removes
              // the keyboard's word suggestions — so keep them on for iPhone.
              type={IS_IOS_NATIVE ? "text" : "search"}
              enterKeyHint="send"
              autoComplete="off"
              autoCorrect={IS_IOS_NATIVE ? "on" : "off"}
              autoCapitalize="sentences"
              spellCheck={IS_IOS_NATIVE}
              name={`msg-${conversationId ?? "new"}`}
              inputMode="text"
              data-form-type="other"
              data-lpignore="true"
              aria-autocomplete="none"
            />
            <Button
              type="submit"
              size="icon"
              aria-label="Send message"
              disabled={!newMessage.trim()}
              // Keep the keyboard open after sending, like Telegram.
              onPointerDown={(e) => {
                e.preventDefault();
                lightTapFeedback();
              }}
              onMouseDown={(e) => e.preventDefault()}
            >
              <Send className="h-5 w-5" />
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
};

export default Conversation;
