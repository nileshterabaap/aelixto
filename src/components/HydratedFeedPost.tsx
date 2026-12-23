import { Heart, MessageCircle, Repeat2, Share, Bookmark, MoreVertical, Trash2, Play, RefreshCw, Pin, PinOff, EyeOff, Eye, MessageCircleOff, MessageCircle as MessageCircleOn, Pencil } from "lucide-react";
import { motion, useAnimation } from "framer-motion";
import { Card } from "@/components/ui/card";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import type { Post } from "@/data/demoData";
import { useState, useRef, memo, useCallback, useEffect, useMemo } from "react";
import { EmbedSkeleton } from "@/components/EmbedSkeleton";

import { usePostActions } from "@/hooks/usePostActions";
import { LikedBySummary } from "@/components/LikedBySummary";
import { LikesSheet } from "@/components/LikesSheet";
import { useRepost } from "@/hooks/useReposts";
import { CommentsDialog } from "@/components/CommentsDialog";
import { SaveToCollectionSheet } from "@/components/saved/SaveToCollectionSheet";
import { CollapsibleCaption } from "@/components/CollapsibleCaption";
import { UsernameLink } from "@/components/UsernameLink";
import youtubeIcon from "@/assets/platforms/youtube.svg";
import instagramIcon from "@/assets/platforms/instagram.svg";
import tiktokIcon from "@/assets/platforms/tiktok.svg";
import redditIcon from "@/assets/platforms/reddit.svg";
import twitterIcon from "@/assets/platforms/x.svg";
import pinterestIcon from "@/assets/platforms/pinterest.svg";
import facebookIcon from "@/assets/platforms/facebook.svg";
import quoraIcon from "@/assets/platforms/quora.svg";
import spotifyIcon from "@/assets/platforms/spotify.svg";
import mediumIcon from "@/assets/platforms/medium.svg";
import threadsIcon from "@/assets/platforms/threads.svg";
import linkedinIcon from "@/assets/platforms/linkedin.svg";
import { HydratedEmbed } from "@/components/HydratedEmbed";
import { deriveThumbnailFromUrl } from "@/lib/deriveThumbnail";
import { YouTubeTitleFallback } from "@/components/YouTubeTitleFallback";
import { resolveRenderer } from "@/lib/resolveRenderer";
import { SharePostSheet } from "@/components/SharePostSheet";
import { PostReportMenu } from "@/components/PostReportMenu";
import { getOriginalPostCaption } from "@/lib/originalCaption";
import { supabase } from "@/integrations/supabase/client";
import { markEmbedReady, startEmbedWatch } from "@/lib/embedReadiness";
import { openExternalUrl } from "@/lib/openExternalUrl";
import { markOriginalVisit } from "@/hooks/useOriginalVisitTracker";
import { embedScrollRoot, preloadMountedEmbeds } from "@/lib/embedPreload";

// Module-level cache: posts that have already completed their reveal cycle
// skip all skeleton/transition machinery on subsequent renders (scroll back, remount, etc.)
const revealedPostsCache = new Set<string>();
// Hydrate posts well ahead of the viewport so the next ~6–7 posts in the
// feed are always ready to display the moment the user scrolls to them.
const HYDRATION_ROOT_MARGIN = '4500px 0px';
const captionHydrationRequested = new Set<string>();

interface HydratedFeedPostProps {
  post: Post & { isRealPost?: boolean; isRepost?: boolean; repostedByUsername?: string };
  userId?: string;
  isActive?: boolean; // Controlled by parent - whether this post is near viewport
  startHydrated?: boolean; // Skip IntersectionObserver, hydrate immediately
  fastReveal?: boolean; // Show the post shell quickly while slow embeds finish inside it
  onDeleted?: () => void;
}

const formatTimestamp = (date: Date) => {
  const now = Date.now();
  const diff = now - date.getTime();
  const minutes = Math.floor(diff / 60000);
  const hours = Math.floor(minutes / 60);
  
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m ago`;
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
};

const getPlatformIcon = (platform?: string) => {
  if (!platform) return null;
  
  const icons: Record<string, { name: string; icon: string }> = {
    youtube: { name: 'YouTube', icon: youtubeIcon },
    tiktok: { name: 'TikTok', icon: tiktokIcon },
    instagram: { name: 'Instagram', icon: instagramIcon },
    reddit: { name: 'Reddit', icon: redditIcon },
    twitter: { name: 'X', icon: twitterIcon },
    x: { name: 'X', icon: twitterIcon },
    pinterest: { name: 'Pinterest', icon: pinterestIcon },
    facebook: { name: 'Facebook', icon: facebookIcon },
    spotify: { name: 'Spotify', icon: spotifyIcon },
    quora: { name: 'Quora', icon: quoraIcon },
    medium: { name: 'Medium', icon: mediumIcon },
    threads: { name: 'Threads', icon: threadsIcon },
    linkedin: { name: 'LinkedIn', icon: linkedinIcon },
  };
  
  return icons[platform] || null;
};

const detectPlatformFromUrl = (url?: string) => {
  if (!url) return null;
  if (url.includes('spotify.com')) return 'spotify';
  if (url.includes('instagram.com')) return 'instagram';
  if (url.includes('facebook.com') || url.includes('fb.watch') || url.includes('fb.me')) return 'facebook';
  if (url.includes('threads.net') || url.includes('threads.com')) return 'threads';
  if (url.includes('linkedin.com')) return 'linkedin';
  if (url.includes('tiktok.com')) return 'tiktok';
  return null;
};

export const HydratedFeedPost = ({ post, userId, isActive = true, startHydrated = false, fastReveal = false, onDeleted }: HydratedFeedPostProps) => {
  // If this post was already revealed in a previous render, skip ALL skeleton/transition work
  const alreadyRevealed = revealedPostsCache.has(post.id);

  const [commentsOpen, setCommentsOpen] = useState(false);
  const [likesOpen, setLikesOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [collectionSheetOpen, setCollectionSheetOpen] = useState(false);
  const [isHydrated, setIsHydrated] = useState(startHydrated || alreadyRevealed);

  // Unified embed state machine: 'loading' → 'ready' | 'error'
  type EmbedState = 'loading' | 'ready' | 'error';
  const [embedState, setEmbedState] = useState<EmbedState>(alreadyRevealed ? 'ready' : 'loading');
  const [skeletonVisible, setSkeletonVisible] = useState(!alreadyRevealed);
  const [isSharpened, setIsSharpened] = useState(alreadyRevealed);

  const cardMeasureRef = useRef<HTMLDivElement>(null);
  const [measuredHeight, setMeasuredHeight] = useState<number | null>(null);
  const likeControls = useAnimation();
  const repostControls = useAnimation();
  const commentControls = useAnimation();
  const saveControls = useAnimation();
  const [displayLikeCount, setDisplayLikeCount] = useState<number>(Number((post as any).likes_count ?? (post as any).likes ?? 0));
  const [displayCommentCount] = useState<number>(Number((post as any).comments_count ?? (post as any).comments ?? 0));
  const [displayRepostCount, setDisplayRepostCount] = useState<number>(Number((post as any).reposts_count ?? (post as any).shares ?? 0));
  const [hydratedSourceCaption, setHydratedSourceCaption] = useState("");
  const [hydratedPreviewImageUrl, setHydratedPreviewImageUrl] = useState<string | null>(null);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const embedRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = embedRef.current;
    if (!isHydrated || !root) return;
    return preloadMountedEmbeds(root);
  }, [isHydrated, post.id]);

  // Only hydrate embeds that are actually near the viewport.
  // Hydrating too many posts at once keeps the main thread busy on mobile
  // and makes follow-up swipes feel delayed while momentum scrolling.
  const [isNearViewport, setIsNearViewport] = useState(startHydrated || alreadyRevealed);

  useEffect(() => {
    if (startHydrated || alreadyRevealed || isNearViewport) return;
    const el = embedRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setIsNearViewport(true);
          observer.disconnect(); // One-shot: never fires again, no re-renders during scroll
        }
      },
      { root: embedScrollRoot(el), rootMargin: HYDRATION_ROOT_MARGIN, threshold: 0 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [startHydrated, alreadyRevealed, isNearViewport]);

  // Hydrate immediately when near viewport — no velocity gating.
  useEffect(() => {
    if (isHydrated || !isNearViewport) return;
    setIsHydrated(true);
  }, [isNearViewport, isHydrated]);

  // Once hydration begins, start a slow-embed watchdog so the feed can
  // demote this post if its embed doesn't finish loading in time.
  useEffect(() => {
    if (!isHydrated || alreadyRevealed) return;
    startEmbedWatch(post.id);
  }, [isHydrated, alreadyRevealed, post.id]);

  // If a post was pre-revealed from cache, treat it as ready immediately.
  useEffect(() => {
    if (alreadyRevealed) markEmbedReady(post.id);
  }, [alreadyRevealed, post.id]);

  // Unified embed detection: detect when embed content is ready or error
  // Single 4s fallback timeout for ALL platforms
  useEffect(() => {
    if (!isHydrated || embedState !== 'loading' || alreadyRevealed) return;
    const el = embedRef.current;
    if (!el) return;

    let settled = false;
    const handledIframes = new WeakSet<HTMLIFrameElement>();
    const handledImages = new WeakSet<HTMLImageElement>();
    const handledVideos = new WeakSet<HTMLVideoElement>();

    const markReady = () => {
      if (settled) return;
      settled = true;
      setEmbedState('ready');
    };

    const getRendererStatuses = () =>
      Array.from(el.querySelectorAll<HTMLElement>('[data-embed-status]'))
        .map((node) => node.dataset.embedStatus)
        .filter((status): status is 'loading' | 'ready' => status === 'loading' || status === 'ready');

    const attachIframeHandlers = () => {
      const iframes = el.querySelectorAll('iframe');
      let hasLoadedIframe = false;

      if (iframes.length > 0) {
        iframes.forEach((iframe) => {
          if ((iframe as HTMLIFrameElement).dataset.embedLoaded === 'true') {
            hasLoadedIframe = true;
            return;
          }

          if (handledIframes.has(iframe as HTMLIFrameElement)) return;
          handledIframes.add(iframe as HTMLIFrameElement);

          const handleIframeSettled = () => {
            (iframe as HTMLIFrameElement).dataset.embedLoaded = 'true';
            markReady();
          };

          iframe.addEventListener('load', handleIframeSettled, { once: true });
          iframe.addEventListener('error', handleIframeSettled, { once: true });
        });
      }

      return iframes.length > 0 ? hasLoadedIframe : false;
    };

    const attachImageHandlers = (image: HTMLImageElement) => {
      if (image.complete && image.naturalWidth > 0) return true;
      if (handledImages.has(image)) return false;

      handledImages.add(image);
      image.addEventListener('load', markReady, { once: true });
      image.addEventListener('error', markReady, { once: true });
      return false;
    };

    const attachVideoHandlers = (video: HTMLVideoElement) => {
      if (video.readyState >= 2) return true;
      if (handledVideos.has(video)) return false;

      handledVideos.add(video);
      video.addEventListener('loadeddata', markReady, { once: true });
      video.addEventListener('canplay', markReady, { once: true });
      video.addEventListener('error', markReady, { once: true });
      return false;
    };

    // Only reveal once actual media is settled, not when wrapper DOM first appears.
    const checkContent = () => {
      const rendererStatuses = getRendererStatuses();

      if (rendererStatuses.includes('loading')) {
        return false;
      }

      const mediaNodes = Array.from(
        el.querySelectorAll('img[src]:not([src=""]), video[src]:not([src=""]), iframe')
      );

      if (mediaNodes.length === 0) {
        if (rendererStatuses.includes('ready')) {
          markReady();
          return true;
        }
        return false;
      }

      const iframes = mediaNodes.filter((node): node is HTMLIFrameElement => node instanceof HTMLIFrameElement);
      if (iframes.length > 0) {
        // Reveal as soon as an iframe is mounted — waiting for its `load`
        // event keeps our skeleton on top of SDK-driven embeds (Twitter,
        // Reddit, Pinterest, YouTube, Facebook) for 5–8s. The iframe's
        // own loading UI is a better UX than our skeleton at that point.
        attachIframeHandlers();
        markReady();
        return true;
      }

      const videos = mediaNodes.filter((node): node is HTMLVideoElement => node instanceof HTMLVideoElement);
      if (videos.length > 0) {
        if (videos.some(attachVideoHandlers)) {
          markReady();
        }
        return true;
      }

      const images = mediaNodes.filter((node): node is HTMLImageElement => node instanceof HTMLImageElement);
      if (images.length > 0) {
        if (images.some(attachImageHandlers)) {
          markReady();
        }
        return true;
      }

      if (rendererStatuses.includes('ready')) {
        markReady();
        return true;
      }

      return false;
    };

    if (checkContent()) {
      const hardFallback = setTimeout(markReady, 12000);
      return () => { settled = true; clearTimeout(hardFallback); };
    }

    const observer = new MutationObserver(() => { checkContent(); });
    observer.observe(el, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-embed-status'],
    });

    // Listen for custom embedReady events dispatched by platform-specific renderers
    // (e.g. TwitterEmbed fires this after createTweet resolves)
    const handleEmbedReady = () => { markReady(); };
    el.addEventListener('embedReady', handleEmbedReady);

    // Soft fallback: reveal early if no renderer is still actively loading.
    const isFacebookPost = detectedPlatform === 'facebook';
    const softTimeout = fastReveal ? 180 : isFacebookPost ? 2500 : 1500;
    const fallback = setTimeout(() => {
      if (settled) return;
      if (fastReveal) {
        markReady();
        return;
      }
      if (checkContent()) return;
      if (!getRendererStatuses().includes('loading')) {
        markReady();
      }
    }, softTimeout);

    // Hard fallback: never leave a post stuck forever.
    const hardFallback = setTimeout(markReady, 12000);

    return () => {
      settled = true;
      observer.disconnect();
      el.removeEventListener('embedReady', handleEmbedReady);
      clearTimeout(fallback);
      clearTimeout(hardFallback);
    };
  }, [isHydrated, embedState, alreadyRevealed, fastReveal]);

  // Unified reveal sequence: when embedState becomes 'ready', reveal card and sharpen
  useEffect(() => {
    if (embedState !== 'ready' || alreadyRevealed) return;
    // Broadcast readiness so the feed can stop treating this post as a reorder candidate.
    markEmbedReady(post.id);
    let cancelled = false;

    // Remove skeleton quickly
    const skeletonTimer = setTimeout(() => {
      if (!cancelled) {
        setSkeletonVisible(false);
        revealedPostsCache.add(post.id);
      }
    }, 200);

    // Sharpen immediately after skeleton removal
    const sharpenTimer = setTimeout(() => {
      if (!cancelled) setIsSharpened(true);
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(skeletonTimer);
      clearTimeout(sharpenTimer);
    };
  }, [embedState, alreadyRevealed, post.id]);

  // Resolve the embed type for rendering — must be before effects that use isTextOnly
  const r = useMemo(() => resolveRenderer(post), [
    post.id,
    post.mediaUrl,
    post.mediaType,
    post.platform,
    post.embed_html,
  ]);
  const isTextOnly = r.kind === 'none';

  // Measure card height and sync to skeleton wrapper to prevent layout shift
  const roRef = useRef<ResizeObserver | null>(null);

  useEffect(() => {
    if (alreadyRevealed || isTextOnly) return;
    const card = cardMeasureRef.current;
    if (!card) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const h = entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height;
        if (h > 0) setMeasuredHeight(h);
      }
    });
    roRef.current = ro;
    ro.observe(card);
    return () => { ro.disconnect(); roRef.current = null; };
  }, [alreadyRevealed, isTextOnly]);

  // Disconnect ResizeObserver once skeleton is gone — no longer needed
  useEffect(() => {
    if (!skeletonVisible && roRef.current) {
      roRef.current.disconnect();
      roRef.current = null;
    }
  }, [skeletonVisible]);

  // Once hydrated, stay hydrated - prevents expensive re-initialization on scroll back

  
  // Normalize field access
  const thumbnailUrl = post.thumbnailUrl || (post as any).thumbnail_url;
  const previewImageUrl = hydratedPreviewImageUrl || (post as any).preview_image_url;
  const mediaUrl = post.mediaUrl || (post as any).media_url;
  
  // Detect platform
  const detectedPlatform = post.platform || detectPlatformFromUrl(mediaUrl);
  const isYouTubePost = detectedPlatform === 'youtube';
  const shouldRenderMediaTitle = isYouTubePost || r.kind === 'image' || r.kind === 'video';
  const platform = getPlatformIcon(detectedPlatform);
  const originalPostCaption = useMemo(() => getOriginalPostCaption({
    previewText: hydratedSourceCaption || (post as any).preview_text,
    title: post.title,
    userCaption: post.content,
    platform: detectedPlatform,
  }), [hydratedSourceCaption, post.content, post.title, detectedPlatform, (post as any).preview_text]);
  
  // Always call hooks unconditionally
  const postActionsResult = usePostActions(post.id, userId || '', {
    isRepost: !!post.isRepost,
    onDeleted,
  });
  const repostActionsResult = useRepost(post.id, userId || '');
  
  const canUseActions = post.isRealPost && !!userId;
  
  const postActions = canUseActions 
    ? postActionsResult
    : { 
        isLiked: false, 
        isSaved: false, 
        toggleLike: () => false, 
        toggleSave: () => {}, 
        deletePost: () => {},
        isDeleting: false 
      };

  const repostActions = canUseActions
    ? repostActionsResult
    : { isReposted: false, toggleRepost: () => {}, isReposting: false };

  const { isLiked, isSaved, toggleLike, toggleSave, deletePost, isDeleting } = postActions;
  const togglePin = (postActions as any).togglePin as ((v: { pinned: boolean; platform?: string | null }) => void) | undefined;
  const toggleHideCounts = (postActions as any).toggleHideCounts as ((v: boolean) => void) | undefined;
  const toggleCommentsDisabled = (postActions as any).toggleCommentsDisabled as ((v: boolean) => void) | undefined;
  const editCaption = (postActions as any).editCaption as ((v: string) => void) | undefined;
  const isPinned = !!(post as any).pinned_at;
  const hideCounts = !!(post as any).hide_counts;
  const commentsDisabled = !!(post as any).comments_disabled;
  const [editOpen, setEditOpen] = useState(false);
  const [editDraft, setEditDraft] = useState<string>(post.content || "");
  useEffect(() => { setEditDraft(post.content || ""); }, [post.id, post.content]);
  const { isReposted, toggleRepost } = repostActions;

  useEffect(() => {
    setDisplayLikeCount(Number((post as any).likes_count ?? (post as any).likes ?? 0));
    setDisplayRepostCount(Number((post as any).reposts_count ?? (post as any).shares ?? 0));
  }, [post.id, (post as any).likes_count, (post as any).likes, (post as any).reposts_count, (post as any).shares]);

  useEffect(() => {
    setHydratedSourceCaption("");
    setHydratedPreviewImageUrl(null);
  }, [post.id]);

  useEffect(() => {
    const isHydratablePlatform =
      detectedPlatform === 'facebook' || detectedPlatform === 'linkedin';
    const captionLooksClipped =
      !!originalPostCaption &&
      (/(?:\.\.\.|…)\s*$/.test(originalPostCaption) || originalPostCaption.length < 220);
    const needsHydration =
      isHydratablePlatform &&
      !!mediaUrl &&
      (!originalPostCaption ||
        (detectedPlatform === 'linkedin' && captionLooksClipped) ||
        (!thumbnailUrl && !previewImageUrl));
    if (!needsHydration) return;
    if (captionHydrationRequested.has(post.id)) return;
    captionHydrationRequested.add(post.id);

    supabase.functions
      .invoke('fetch-post-preview', {
        body: {
          postId: post.isRealPost ? post.id : undefined,
          url: mediaUrl,
          platform: detectedPlatform,
          previewOnly: !post.isRealPost,
        },
      })
      .then(({ data }) => {
        const recovered = getOriginalPostCaption({
          previewText: data?.preview_text,
          title: data?.title,
          userCaption: post.content,
          platform: detectedPlatform,
        });
        if (recovered) setHydratedSourceCaption(recovered);
        const recoveredImage = data?.thumbnail_url || data?.preview_image_url;
        if (recoveredImage && !thumbnailUrl && !previewImageUrl) setHydratedPreviewImageUrl(recoveredImage);
      })
      .catch(() => {
        captionHydrationRequested.delete(post.id);
      });
  }, [detectedPlatform, originalPostCaption, mediaUrl, post.id, post.isRealPost, post.content, thumbnailUrl, previewImageUrl]);

  const handleLikeClick = useCallback(() => {
    if (!canUseActions) return;
    const nowLiked = toggleLike();
    setDisplayLikeCount((current) => Math.max(0, current + (nowLiked ? 1 : -1)));
    if (nowLiked) {
      likeControls.start({ scale: [1, 1.4, 1], transition: { type: 'spring', stiffness: 500, damping: 15, duration: 0.3 } });
    } else {
      likeControls.start({ scale: [1, 0.85, 1], transition: { duration: 0.3, ease: 'easeOut' } });
    }
  }, [canUseActions, toggleLike, likeControls]);

  const handleRepostClick = useCallback(() => {
    if (!canUseActions) return;
    setDisplayRepostCount((current) => Math.max(0, current + (isReposted ? -1 : 1)));
    toggleRepost();
    repostControls.start({ rotate: [0, 360], transition: { duration: 0.4, ease: 'easeOut' } });
  }, [canUseActions, isReposted, toggleRepost, repostControls]);

  const handlePlayClick = useCallback(() => {
    setIsHydrated(true);
  }, []);

  // Derive thumbnail: prefer stored, then derive from URL
  const effectiveThumbnail = thumbnailUrl || previewImageUrl || deriveThumbnailFromUrl(mediaUrl, post.platform);

  const showCard = isTextOnly || embedState === 'ready' || embedState === 'error';

  return (
    <div className="relative">
      {/* Skeleton placeholder — occupies space until card reveals */}
      {!isTextOnly && skeletonVisible && (
        <div
          className="rounded-xl overflow-hidden transition-opacity duration-300 ease-in-out"
          style={{
            opacity: showCard ? 0 : 1,
            pointerEvents: showCard ? 'none' : 'auto',
            ...(measuredHeight ? { minHeight: measuredHeight } : {}),
          }}
        >
          <EmbedSkeleton platform={detectedPlatform || undefined} />
        </div>
      )}

      {/* Real card — mirrors the profile grid thumbnail reveal: pure opacity
          fade with the same 300ms duration. No blur → sharpen step. */}
      <div
        ref={cardMeasureRef}
        className={`overflow-hidden rounded-xl ${!isTextOnly && skeletonVisible ? 'absolute inset-0' : ''}`}
        style={{
          opacity: showCard ? 1 : 0,
          visibility: showCard ? 'visible' : 'hidden',
          transition: 'opacity 300ms ease-out',
        }}
      >
    <Card className="glass-post-card overflow-hidden rounded-[2rem]">
      {/* Repost Indicator */}
      {post.isRepost && post.repostedByUsername && (
        <div className="flex items-center gap-2 px-5 pt-4 text-sm text-muted-foreground">
          <Repeat2 className="w-4 h-4" />
          <span>Reposted by <UsernameLink username={post.repostedByUsername} className="font-semibold text-foreground">@{post.repostedByUsername}</UsernameLink></span>
        </div>
      )}
      
      {/* Standardized Header: avatar, bold username, timestamp + platform icon top-right */}
      <div className="flex items-center gap-3 px-5 pt-4 pb-3">
        <Avatar className="h-12 w-12 shrink-0">
          {post.author.avatar ? (
            <AvatarImage src={post.author.avatar} alt={post.author.username} />
          ) : null}
          <AvatarFallback />
        </Avatar>
        <div className="flex-1 min-w-0">
          <UsernameLink username={post.author.username} className="font-bold text-base block leading-tight">
            {post.author.name || post.author.username.replace('@', '')}
          </UsernameLink>
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground mt-0.5">
            <span>{formatTimestamp(post.timestamp)}</span>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0 text-foreground">
          {platform && (
            mediaUrl ? (
              <button
                type="button"
                aria-label={`Open on ${platform.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  markOriginalVisit(post.id);
                  void openExternalUrl(mediaUrl);
                }}
                className="p-0 bg-transparent border-0 cursor-pointer"
              >
                <img
                  src={platform.icon}
                  alt={platform.name}
                  className={`object-contain ${detectedPlatform === 'threads' ? 'w-5 h-5' : detectedPlatform === 'facebook' || detectedPlatform === 'quora' || detectedPlatform === 'spotify' ? 'w-6 h-6' : 'w-8 h-8'}`}
                />
              </button>
            ) : (
              <img
                src={platform.icon}
                alt={platform.name}
                className={`object-contain ${detectedPlatform === 'threads' ? 'w-5 h-5' : detectedPlatform === 'facebook' || detectedPlatform === 'quora' || detectedPlatform === 'spotify' ? 'w-6 h-6' : 'w-8 h-8'}`}
              />
            )
          )}
          {post.isRealPost && !!userId && (post as any).user_id === userId && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
                <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0">
                  <MoreVertical className="h-5 w-5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="bg-background z-[100] w-56">
                {!post.isRepost && togglePin && (
                  <DropdownMenuItem
                    onClick={() => togglePin({ pinned: !isPinned, platform: (post as any).platform })}
                    className="cursor-pointer"
                  >
                    {isPinned ? (
                      <><PinOff className="h-4 w-4 mr-2" />Unpin from profile</>
                    ) : (
                      <><Pin className="h-4 w-4 mr-2" />Pin to profile</>
                    )}
                  </DropdownMenuItem>
                )}
                {toggleHideCounts && (
                  <DropdownMenuItem
                    onClick={() => toggleHideCounts(!hideCounts)}
                    className="cursor-pointer"
                  >
                    {hideCounts ? (
                      <><Eye className="h-4 w-4 mr-2" />Show interaction count</>
                    ) : (
                      <><EyeOff className="h-4 w-4 mr-2" />Hide interaction count</>
                    )}
                  </DropdownMenuItem>
                )}
                {toggleCommentsDisabled && (
                  <DropdownMenuItem
                    onClick={() => toggleCommentsDisabled(!commentsDisabled)}
                    className="cursor-pointer"
                  >
                    {commentsDisabled ? (
                      <><MessageCircleOn className="h-4 w-4 mr-2" />Turn on commenting</>
                    ) : (
                      <><MessageCircleOff className="h-4 w-4 mr-2" />Turn off commenting</>
                    )}
                  </DropdownMenuItem>
                )}
                {editCaption && (
                  <DropdownMenuItem
                    onClick={() => setEditOpen(true)}
                    className="cursor-pointer"
                  >
                    <Pencil className="h-4 w-4 mr-2" />
                    Edit caption
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => deletePost()}
                  disabled={isDeleting}
                  className="text-destructive focus:text-destructive cursor-pointer"
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {post.isRealPost && userId && (post as any).user_id && (post as any).user_id !== userId && (
            <PostReportMenu
              postId={post.id}
              authorUserId={(post as any).user_id}
              authorUsername={post.author?.username}
            />
          )}
        </div>
      </div>

      {/* Caption */}
      {post.content?.trim() && (
        <div className="px-5 pb-3">
          <CollapsibleCaption content={post.content} />
        </div>
      )}


      {(() => {
        if (!originalPostCaption) return null;
        // Reddit's own embed already renders the post title/body and a
        // "Read more" toggle. Showing the same text above the iframe
        // duplicates it, so skip the original caption for Reddit.
        // Reddit/Threads/X embeds render the post text inside the iframe;
        // showing the original caption above duplicates it.
        if (detectedPlatform === 'reddit' || detectedPlatform === 'threads' || detectedPlatform === 'twitter' || detectedPlatform === 'linkedin' || detectedPlatform === 'tiktok') return null;
        return (
          <div className="px-5 pb-3">
            <CollapsibleCaption
              content={originalPostCaption}
              className="text-sm text-muted-foreground"
            />
          </div>
        );
      })()}

      {/* FLUSH CONTENT: Edge-to-edge thumbnail/embed — skip entirely for posts with no media */}
      {r.kind !== 'none' ? (
        <div ref={embedRef} className="relative" style={{ contain: 'layout paint' }}>
          {/* Error state — clean fallback with refresh */}
          {embedState === 'error' && (
            <div className="flex flex-col items-center justify-center py-12 gap-3 text-muted-foreground">
              <p className="text-sm">Could not load post</p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setEmbedState('loading');
                  setIsHydrated(false);
                  setSkeletonVisible(true);
                  setIsSharpened(false);
                  // Re-trigger hydration
                  setTimeout(() => setIsHydrated(true), 50);
                }}
                className="gap-2"
              >
                <RefreshCw className="h-4 w-4" />
                Retry
              </Button>
            </div>
          )}

          {/* Embed layer — always fully visible; parent card handles reveal */}
          {embedState !== 'error' && (
            <div>
              <HydratedEmbed
                post={post}
                renderer={r}
                thumbnailUrl={effectiveThumbnail}
                isHydrated={isHydrated}
                onPlayClick={handlePlayClick}
              />
            </div>
          )}
        </div>
      ) : (
        <div ref={embedRef} />
      )}

      {/* Title for video/image posts */}
      {shouldRenderMediaTitle && (
        <div className="px-5 pt-3">
          {isYouTubePost ? (
            <YouTubeTitleFallback mediaUrl={mediaUrl} title={post.title} />
          ) : (
            post.title && <h2 className="text-lg font-bold">{post.title}</h2>
          )}
        </div>
      )}

      {/* Interaction Bar - tight spacing, professional layout */}
      {/* For Instagram: pull bar up to cover native action buttons */}
      <div className={`flex items-center justify-around px-3 py-3 relative z-10 bg-background ${detectedPlatform === 'instagram' ? '-mt-10' : ''}`}>
        <div className="flex items-center gap-1">
          <motion.button
            aria-label={isLiked ? "Unlike post" : "Like post"}
            onClick={handleLikeClick}
            animate={likeControls}
            whileTap={{ scale: 0.9 }}
            className="action-btn p-1.5 flex items-center gap-1"
          >
            <Heart
              className="h-6 w-6 stroke-[1.5]"
              style={{
                fill: isLiked ? '#ef4444' : 'none',
                color: isLiked ? '#ef4444' : 'currentColor',
                transition: 'fill 200ms ease, color 200ms ease',
              }}
            />
          </motion.button>
          {!(post as any).hide_likes && !hideCounts && displayLikeCount > 0 && (
            <button
              aria-label={`View ${displayLikeCount} ${displayLikeCount === 1 ? 'like' : 'likes'}`}
              className="text-xs font-semibold text-muted-foreground py-1.5 pr-1.5"
              onClick={(event) => { event.stopPropagation(); setLikesOpen(true); }}
            >{displayLikeCount}</button>
          )}
        </div>
        <motion.button 
          onClick={() => {
            if (commentsDisabled) return;
            setCommentsOpen(true);
            commentControls.start({ scale: [1, 1.2, 1], transition: { duration: 0.2, ease: 'easeOut' } });
          }}
          disabled={commentsDisabled}
          animate={commentControls}
          whileTap={{ scale: 0.9 }}
          className={`action-btn p-1.5 flex items-center gap-1 ${commentsDisabled ? 'opacity-40' : ''}`}
        >
          {commentsDisabled ? (
            <MessageCircleOff className="h-6 w-6 stroke-[1.5] fill-none" />
          ) : (
            <MessageCircle className="h-6 w-6 stroke-[1.5] fill-none" />
          )}
          {!hideCounts && !commentsDisabled && displayCommentCount > 0 && (
            <span className="text-xs font-semibold text-muted-foreground">{displayCommentCount}</span>
          )}
        </motion.button>
        <motion.button 
          onClick={handleRepostClick}
          animate={repostControls}
          whileTap={{ scale: 0.9 }}
          className="action-btn p-1.5 flex items-center gap-1"
        >
          <Repeat2 
            className="h-7 w-7 stroke-[2]"
            style={{ 
              color: isReposted ? '#22c55e' : 'currentColor',
              transition: 'color 200ms ease',
            }}
          />
          {!hideCounts && displayRepostCount > 0 && (
            <span className="text-xs font-semibold text-muted-foreground">{displayRepostCount}</span>
          )}
        </motion.button>
        <motion.button 
          onClick={() => setShareOpen(true)}
          whileTap={{ scale: 0.9 }}
          className="action-btn p-1.5"
        >
          <Share className="h-6 w-6 stroke-[1.5]" />
        </motion.button>
        <motion.button
          onClick={() => {
            toggleSave();
            saveControls.start({ scale: [1, 1.3, 1], transition: { type: 'spring', stiffness: 500, damping: 15, duration: 0.3 } });
          }}
          animate={saveControls}
          whileTap={{ scale: 0.9 }}
          onPointerDown={() => {
            longPressTimer.current = setTimeout(() => {
              if (canUseActions) setCollectionSheetOpen(true);
            }, 500);
          }}
          onPointerUp={() => { if (longPressTimer.current) clearTimeout(longPressTimer.current); }}
          onPointerLeave={() => { if (longPressTimer.current) clearTimeout(longPressTimer.current); }}
          className="action-btn p-1.5 select-none [-webkit-touch-callout:none]"
        >
          <Bookmark 
            className="h-6 w-6 stroke-[1.5]"
            style={{
              fill: isSaved ? 'currentColor' : 'none',
              transition: 'fill 200ms ease',
            }}
          />
        </motion.button>
      </div>
      
      <LikedBySummary postId={post.id} userId={userId} enabled={!!post.isRealPost} hidden={hideCounts || !!(post as any).hide_likes} />
      <LikesSheet key={userId ?? 'public'} open={likesOpen && !hideCounts && !(post as any).hide_likes} onOpenChange={setLikesOpen} postId={post.id} />

      {post.isRealPost && (
        <CommentsDialog 
          open={commentsOpen} 
          onOpenChange={setCommentsOpen}
          postId={post.id}
          postAuthorId={(post as any).user_id}
        />
      )}

      <SharePostSheet
        open={shareOpen}
        onOpenChange={setShareOpen}
        postId={post.id}
      />

      {post.isRealPost && userId && (
        <SaveToCollectionSheet
          open={collectionSheetOpen}
          onOpenChange={setCollectionSheetOpen}
          postId={post.id}
          userId={userId}
        />
      )}

      {editCaption && (
        <Dialog open={editOpen} onOpenChange={setEditOpen}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>Edit caption</DialogTitle>
            </DialogHeader>
            <Textarea
              value={editDraft}
              onChange={(e) => setEditDraft(e.target.value)}
              rows={6}
              maxLength={2200}
              placeholder="Write a caption..."
            />
            <DialogFooter>
              <Button variant="ghost" onClick={() => setEditOpen(false)}>Cancel</Button>
              <Button
                onClick={() => {
                  editCaption(editDraft.trim());
                  setEditOpen(false);
                }}
              >
                Save
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </Card>
      </div>
    </div>
  );
};

// Deep memoization to prevent re-renders
const arePropsEqual = (prev: HydratedFeedPostProps, next: HydratedFeedPostProps) => {
  if (prev.userId !== next.userId) return false;
  if (prev.isActive !== next.isActive) return false;
  if (prev.startHydrated !== next.startHydrated) return false;
  if (prev.post.id !== next.post.id) return false;
  
  const p = prev.post;
  const n = next.post;
  
  return (
    p.content === n.content &&
    p.title === n.title &&
    p.mediaUrl === n.mediaUrl &&
    p.thumbnailUrl === n.thumbnailUrl &&
    (p as any).preview_text === (n as any).preview_text &&
    (p as any).preview_title === (n as any).preview_title &&
    (p as any).preview_image_url === (n as any).preview_image_url &&
    p.platform === n.platform &&
    (p as any).hide_counts === (n as any).hide_counts &&
    (p as any).hide_likes === (n as any).hide_likes &&
    p.saves === n.saves &&
    p.isRepost === n.isRepost &&
    p.repostedByUsername === n.repostedByUsername &&
    p.author.username === n.author.username &&
    p.author.avatar === n.author.avatar
  );
};

export const MemoizedHydratedFeedPost = memo(HydratedFeedPost, arePropsEqual);
