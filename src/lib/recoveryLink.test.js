import { describe, test, expect } from 'bun:test';
import { buildRecoveryLink, openRecoveryCode } from '../../supabase/functions/_shared/recoveryLink';

const SECRET = 'test-secret';
const NOW = 1_800_000_000_000;
const MINUTE = 60_000;
const codeOf = (link) => new URL(link).searchParams.get('code');

describe('password reset email link', () => {
  test('opens the new-password screen without exposing the one-time code', async () => {
    const link = await buildRecoveryLink(
      { url: 'https://x.example/auth/v1/verify?token=abc123&type=recovery&redirect_to=https://aelixto.com/auth' },
      'https://aelixto.com/', SECRET, NOW,
    );
    expect(link.startsWith('https://aelixto.com/reset-password?code=')).toBe(true);
    expect(link.includes('abc123')).toBe(false);
    expect(await openRecoveryCode(codeOf(link), SECRET, NOW)).toEqual({ status: 'ok', tokenHash: 'abc123', expiresAt: NOW + 10 * MINUTE });
  });

  test('prefers an explicit code over the one in the link', async () => {
    const link = await buildRecoveryLink({ url: 'https://x.example/verify?token=old', token_hash: 'new+1' }, 'https://aelixto.com', SECRET, NOW);
    expect((await openRecoveryCode(codeOf(link), SECRET, NOW)).tokenHash).toBe('new+1');
  });

  test('works just before 10 minutes and is refused at 10 minutes', async () => {
    const code = codeOf(await buildRecoveryLink({ token_hash: 'abc' }, 'https://aelixto.com', SECRET, NOW));
    expect((await openRecoveryCode(code, SECRET, NOW + 10 * MINUTE - 1)).status).toBe('ok');
    expect(await openRecoveryCode(code, SECRET, NOW + 10 * MINUTE)).toEqual({ status: 'expired' });
  });

  test('refuses an altered or foreign code', async () => {
    const code = codeOf(await buildRecoveryLink({ token_hash: 'abc' }, 'https://aelixto.com', SECRET, NOW));
    const altered = code.slice(0, -2) + (code.endsWith('AA') ? 'BB' : 'AA');
    expect(await openRecoveryCode(altered, SECRET, NOW)).toEqual({ status: 'invalid' });
    expect(await openRecoveryCode(code, 'other-secret', NOW)).toEqual({ status: 'invalid' });
    expect(await openRecoveryCode('abc', SECRET, NOW)).toEqual({ status: 'invalid' });
  });

  test('keeps the original link when no code can be read', async () => {
    expect(await buildRecoveryLink({ url: 'https://x.example/verify' }, 'https://aelixto.com', SECRET, NOW)).toBe('https://x.example/verify');
  });
});
