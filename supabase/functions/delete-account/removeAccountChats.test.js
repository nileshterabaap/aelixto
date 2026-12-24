import { test, expect } from 'bun:test';
import { removeAccountChats } from './removeAccountChats';

test('deleting an account keeps the other person’s history and membership', async () => {
  const rows = {
    conversations: [{ id: 'chat' }],
    messages: [{ sender_id: 'me', content: 'mine' }, { sender_id: 'other', content: 'theirs' }],
    conversation_participants: [{ user_id: 'me' }, { user_id: 'other' }],
  };
  const client = { from: table => ({ delete: () => ({ eq: async (column, id) => {
    rows[table] = rows[table].filter(row => row[column] !== id);
    return { error: null };
  } }) }) };
  expect(await removeAccountChats(client, 'me')).toBeNull();
  expect(rows.conversations).toEqual([{ id: 'chat' }]);
  expect(rows.messages).toEqual([{ sender_id: 'other', content: 'theirs' }]);
  expect(rows.conversation_participants).toEqual([{ user_id: 'other' }]);
});

test('a failed content cleanup does not remove membership', async () => {
  const calls = [];
  const failure = new Error('offline');
  const client = { from: table => {
    calls.push(table);
    return { delete: () => ({ eq: async () => ({ error: failure }) }) };
  } };
  expect(await removeAccountChats(client, 'me')).toBe(failure);
  expect(calls).toEqual(['messages']);
});