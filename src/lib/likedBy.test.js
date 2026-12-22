import { describe, test, expect } from 'bun:test';
import { selectLikedBy } from './likedBy';

const likes = [{ user_id: 'new' }, { user_id: 'friend' }];
const profiles = [{ user_id: 'new', username: 'newest' }, { user_id: 'friend', username: 'abc' }];
describe('liked-by selection', () => {
  test('prioritizes a followed person over a newer liker', () => {
    expect(selectLikedBy(likes, profiles, ['friend'], 124)?.person.username).toBe('abc');
  });
  test('excludes the named person from 124 total likes', () => {
    expect(selectLikedBy(likes, profiles, ['friend'], 124)?.others).toBe(123);
  });
  test('falls back to the newest visible liker', () => {
    expect(selectLikedBy(likes, profiles, [], 2)?.person.username).toBe('newest');
  });
  test('does not name an inaccessible profile', () => {
    expect(selectLikedBy(likes, profiles.slice(0, 1), ['friend'], 2)?.person.username).toBe('newest');
  });
  test('hides the summary when likes are hidden', () => {
    expect(selectLikedBy(likes, profiles, ['friend'], 124, true)).toBeNull();
  });
  test('hides the summary for no likes', () => {
    expect(selectLikedBy([], [], [], 0)).toBeNull();
  });
  test('a single like never shows a summary', () => {
    expect(selectLikedBy(likes.slice(0, 1), profiles, [], 1)).toBeNull();
    expect(selectLikedBy(likes.slice(0, 1), profiles, [], 1, false, 'new')).toBeNull();
  });
  test('at two likes the viewer is You with one other, ahead of a followed liker', () => {
    expect(selectLikedBy(likes, profiles, ['friend'], 2, false, 'new')).toMatchObject({ isYou: true, others: 1 });
  });
  test('the viewer plus 2724 others is 2725 total likes', () => {
    expect(selectLikedBy(likes, profiles, ['friend'], 2725, false, 'new')).toMatchObject({ isYou: true, others: 2724 });
  });
  test('does not say You if the viewer did not like the post', () => {
    expect(selectLikedBy(likes, profiles, ['friend'], 2, false, 'someone-else')).toMatchObject({ isYou: false, person: profiles[1], others: 1 });
  });
  test('You needs a real like, not a profile lookup, and hidden counts still hide it', () => {
    expect(selectLikedBy(likes, [], [], 2, false, 'new')).toMatchObject({ isYou: true, others: 1 });
    expect(selectLikedBy(likes, profiles, [], 2, true, 'new')).toBeNull();
  });
  test('unliking back to one total like removes the summary', () => {
    expect(selectLikedBy([{ user_id: 'friend' }], profiles, ['friend'], 1, false, 'new')).toBeNull();
  });
});