import { describe, expect, test } from 'bun:test';
import { shouldSuspendOnHandoff } from './mediaHandoff';

describe('playing another post', () => {
  test('keeps a visible previously played post intact', () => {
    expect(shouldSuspendOnHandoff(true, false, false)).toBe(false);
  });
  test('keeps an untouched visible post intact', () => {
    expect(shouldSuspendOnHandoff(true, true, false)).toBe(false);
  });
  test('stops a played iframe after it is off-screen', () => {
    expect(shouldSuspendOnHandoff(false, false, false)).toBe(true);
  });
  test('does not destroy never-played off-screen posts', () => {
    expect(shouldSuspendOnHandoff(false, true, false)).toBe(false);
  });
  test('does not repeat a completed suspension cycle', () => {
    expect(shouldSuspendOnHandoff(false, false, true)).toBe(false);
  });
});