export const CHAT_FOLLOW_THRESHOLD_PX = 140;

export type ChatScrollAction = "jump" | "follow" | "notify" | "preserve";

interface ChatScrollInput {
  hasMessages: boolean;
  addedSenderIds: string[];
  currentUserId: string | undefined;
  hasCompletedInitialScroll: boolean;
  distanceFromBottom: number;
}

/** Decide how a thread responds without moving someone who is reading history. */
export const getChatScrollAction = ({
  hasMessages,
  addedSenderIds,
  currentUserId,
  hasCompletedInitialScroll,
  distanceFromBottom,
}: ChatScrollInput): ChatScrollAction => {
  if (!hasMessages) return "preserve";
  if (!hasCompletedInitialScroll) return "jump";
  if (addedSenderIds.length === 0) return "preserve";
  if (addedSenderIds.includes(currentUserId ?? "") || distanceFromBottom <= CHAT_FOLLOW_THRESHOLD_PX) {
    return "follow";
  }
  return "notify";
};
