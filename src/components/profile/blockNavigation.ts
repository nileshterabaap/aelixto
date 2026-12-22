export function usesBlockNavigation(platform: string): boolean {
  return ["x", "twitter", "threads"].includes(platform.toLowerCase());
}

/** Momentum must not turn a single gesture into several post changes. */
export function nextBlockIndex(current: number, direction: number, count: number): number {
  if (count <= 0) return 0;
  return Math.max(0, Math.min(count - 1, current + Math.sign(direction)));
}

/** Only the current post and its immediate neighbours own embeds. */
export function isPreparedBlock(index: number, selected: number): boolean {
  return Math.abs(index - selected) <= 1;
}

/** Preserve the arriving embed; destroy only the instance being left. */
export function landPreparedBlock(
  state: { selected: number; generations: Record<number, number> },
  selected: number,
) {
  if (selected === state.selected) return state;
  return {
    selected,
    generations: {
      ...state.generations,
      [state.selected]: (state.generations[state.selected] || 0) + 1,
    },
  };
}