export function usesBlockNavigation(platform: string): boolean {
  return ["x", "twitter", "threads"].includes(platform.toLowerCase());
}

/** Momentum must not turn a single gesture into several post changes. */
export function nextBlockIndex(current: number, direction: number, count: number): number {
  if (count <= 0) return 0;
  return Math.max(0, Math.min(count - 1, current + Math.sign(direction)));
}
/**
 * Posts that own a live player: the landed one plus its two neighbours, so a
 * swipe lands on a post that is already loaded and has never been played.
 */
export function preloadedBlockIndexes(selected: number, count: number): number[] {
  return [selected - 1, selected, selected + 1].filter((index) => index >= 0 && index < count);
}

/**
 * A neighbour is preloaded only while it has never been played: the shared
 * media lifecycle blanks and later revives a played post that sits off-screen,
 * and a revived X/Threads player is the one that fails to play.
 */
export function ownsPlayer(index: number, selected: number, count: number, played: boolean, neighboursReady: boolean): boolean {
  if (index === selected) return true;
  return neighboursReady && !played && preloadedBlockIndexes(selected, count).includes(index);
}
