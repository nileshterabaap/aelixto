import { describe, test, expect } from 'bun:test';
import { buildRecoveryLink } from '../../supabase/functions/_shared/recoveryLink';

describe('password reset email link', () => {
  test('opens the new-password screen carrying the one-time code', () => {
    const link = buildRecoveryLink(
      { url: 'https://x.example/auth/v1/verify?token=abc123&type=recovery&redirect_to=https://aelixto.com/auth' },
      'https://aelixto.com',
    );
    expect(link).toBe('https://aelixto.com/reset-password?token_hash=abc123&type=recovery');
  });

  test('prefers an explicit code over the one in the link', () => {
    const link = buildRecoveryLink({ url: 'https://x.example/verify?token=old', token_hash: 'new+1' }, 'https://aelixto.com/');
    expect(link).toBe('https://aelixto.com/reset-password?token_hash=new%2B1&type=recovery');
  });

  test('keeps the original link when no code can be read', () => {
    expect(buildRecoveryLink({ url: 'https://x.example/verify' }, 'https://aelixto.com')).toBe('https://x.example/verify');
  });
});
