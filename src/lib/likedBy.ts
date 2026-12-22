export interface LikedByProfile {
  user_id: string;
  username: string;
}

/** Likes arrive newest first; inaccessible profiles must never be named. */
export function selectLikedBy(
  likes: { user_id: string }[],
  profiles: LikedByProfile[],
  followingIds: string[],
  total: number,
  hidden = false,
  viewerId?: string,
) {
  if (hidden || total < 2) return null;
  const byId = new Map(profiles.map(profile => [profile.user_id, profile]));
  if (viewerId && likes.some(like => like.user_id === viewerId)) {
    return { person: byId.get(viewerId), isYou: true, others: total - 1 };
  }
  const following = new Set(followingIds);
  const visible = likes.flatMap(like => {
    const profile = byId.get(like.user_id);
    return profile ? [profile] : [];
  });
  const person = visible.find(profile => following.has(profile.user_id)) ?? visible[0];
  if (!person) return null;
  return { person, isYou: false, others: total - 1 };
}