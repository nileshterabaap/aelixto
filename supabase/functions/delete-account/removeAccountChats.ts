type ChatCleanupClient = {
  from(table: string): {
    delete(): { eq(column: string, value: string): PromiseLike<{ error: unknown }> };
  };
};

/** Account deletion removes its owner's data, not another person's messages. */
export async function removeAccountChats(admin: ChatCleanupClient, userId: string): Promise<unknown> {
  const messages = await admin.from('messages').delete().eq('sender_id', userId);
  if (messages.error) return messages.error;
  const membership = await admin.from('conversation_participants').delete().eq('user_id', userId);
  return membership.error;
}