import { describe, expect, test } from "bun:test";
import { CHAT_FOLLOW_THRESHOLD_PX, getChatScrollAction } from "./chatScroll";

const update = (overrides = {}) => ({
  hasMessages: true,
  addedSenderIds: ["other"],
  currentUserId: "me",
  hasCompletedInitialScroll: true,
  distanceFromBottom: 0,
  ...overrides,
});

describe("chat scroll behaviour", () => {
  test("the first loaded thread lands at the latest message", () => {
    expect(getChatScrollAction(update({ hasCompletedInitialScroll: false }))).toBe("jump");
  });

  test("a new incoming message follows only when already near the bottom", () => {
    expect(getChatScrollAction(update({ distanceFromBottom: CHAT_FOLLOW_THRESHOLD_PX }))).toBe("follow");
    expect(getChatScrollAction(update({ distanceFromBottom: CHAT_FOLLOW_THRESHOLD_PX + 1 }))).toBe("notify");
  });

  test("an incoming message is detected even below a pending outgoing bubble", () => {
    expect(getChatScrollAction(update({ addedSenderIds: ["other"], distanceFromBottom: 900 }))).toBe("notify");
  });

  test("my own sent message follows even after reading older messages", () => {
    expect(getChatScrollAction(update({ addedSenderIds: ["me"], distanceFromBottom: 900 }))).toBe("follow");
  });

  test("delivery ticks, edits and deletions never move the reader", () => {
    expect(getChatScrollAction(update({ addedSenderIds: [], distanceFromBottom: 900 }))).toBe("preserve");
    expect(getChatScrollAction(update({ hasMessages: false }))).toBe("preserve");
  });
});
