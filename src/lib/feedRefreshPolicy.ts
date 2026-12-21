// The feed is a session snapshot: pagination appends; only explicit refreshes
// or a real foreground transition may replace already-rendered posts.
export const followingFeedQueryPolicy = {
  staleTime: Infinity,
  refetchOnWindowFocus: false,
  refetchOnMount: false,
  refetchOnReconnect: false,
} as const;

export function shouldRecoverQuery(key: unknown, needsRecovery: boolean, appEntry: boolean): boolean {
  return key === 'following-feed' ? appEntry : needsRecovery;
}

// Peeking at recent apps or briefly switching away keeps Home exactly as it
// was; only coming back after a long absence counts as entering the app again.
export const HOME_REFRESH_AFTER_AWAY_MS = 30 * 60 * 1000;

export function isAppEntryAfterAway(awayMs: number): boolean {
  return awayMs >= HOME_REFRESH_AFTER_AWAY_MS;
}

export function canStartFeedPull(atTop: boolean, visible: boolean, ignored: boolean, touchCount: number): boolean {
  return atTop && visible && !ignored && touchCount === 1;
}

export function feedPullDistance(dx: number, dy: number, atTop: boolean): number {
  if (!atTop || dy <= 0 || Math.abs(dx) >= dy) return 0;
  return Math.min(100, dy * 0.5 * (1 - dy / (dy + 300)));
}

// The author's own new post joins the current Home snapshot at the top, with
// no refetch and no reordering of what is already shown.
export function prependOwnPost(old: any, post: { id: string } | null | undefined): any {
  if (!post?.id || !old?.pages?.length) return old;
  if (old.pages.some((page: any) => page.posts?.some((p: any) => p.id === post.id))) return old;
  const [first, ...rest] = old.pages;
  return { ...old, pages: [{ ...first, posts: [post, ...(first.posts ?? [])] }, ...rest] };
}
