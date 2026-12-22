import { describe, expect, test } from "bun:test";
import { isPreparedBlock, landPreparedBlock, nextBlockIndex, usesBlockNavigation } from "./blockNavigation";

describe("profile block navigation", () => {
  test("only X and Threads use blocks", () => {
    expect(["x", "twitter", "threads"].map(usesBlockNavigation)).toEqual([true, true, true]);
    expect(["instagram", "facebook", "youtube", "tiktok", "reddit", "pinterest", "spotify", "linkedin", "quora", "article", "external"].map(usesBlockNavigation)).toEqual(Array(11).fill(false));
  });
  test("one forward gesture advances exactly one rank", () => {
    expect(nextBlockIndex(3, 700, 10)).toBe(4);
  });
  test("one backward gesture advances exactly one rank", () => {
    expect(nextBlockIndex(3, -700, 10)).toBe(2);
  });
  test("first and last ranks never wrap", () => {
    expect(nextBlockIndex(0, -1, 10)).toBe(0);
    expect(nextBlockIndex(9, 1, 10)).toBe(9);
  });
  test("only the current and immediate adjacent posts preload", () => {
    expect(Array.from({ length: 7 }, (_, i) => isPreparedBlock(i, 3))).toEqual([false, false, true, true, true, false, false]);
  });
  test("arriving post retains its instance while the departed post is fresh", () => {
    const state = landPreparedBlock({ selected: 3, generations: {} }, 4);
    expect(state.selected).toBe(4);
    expect(state.generations[3]).toBe(1);
    expect(state.generations[4] || 0).toBe(0);
    const back = landPreparedBlock(state, 3);
    expect(back.generations[3]).toBe(1);
    expect(back.generations[4]).toBe(1);
  });
  test("settling on the same post never reloads it", () => {
    const state = { selected: 3, generations: { 2: 1 } };
    expect(landPreparedBlock(state, 3)).toBe(state);
  });
});