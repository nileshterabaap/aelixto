import { describe, expect, test } from "bun:test";
import { nextBlockIndex, ownsPlayer, preloadedBlockIndexes, usesBlockNavigation } from "./blockNavigation";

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
  test("the previous and next posts are preloaded beside the current one", () => {
    expect(preloadedBlockIndexes(3, 10)).toEqual([2, 3, 4]);
    expect(preloadedBlockIndexes(0, 10)).toEqual([0, 1]);
    expect(preloadedBlockIndexes(9, 10)).toEqual([8, 9]);
  });
  test("posts further away never hold a player", () => {
    expect(ownsPlayer(5, 3, 10, false, true)).toBe(false);
    expect(ownsPlayer(1, 3, 10, false, true)).toBe(false);
  });
  test("a played neighbour is not preloaded, but still loads when landed on", () => {
    expect(ownsPlayer(2, 3, 10, true, true)).toBe(false);
    expect(ownsPlayer(3, 3, 10, true, true)).toBe(true);
    expect(ownsPlayer(4, 3, 10, false, true)).toBe(true);
  });
  test("neighbours wait until the opened post has had its head start", () => {
    expect(ownsPlayer(4, 3, 10, false, false)).toBe(false);
    expect(ownsPlayer(3, 3, 10, false, false)).toBe(true);
  });
});
