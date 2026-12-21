/**
 * Builds and reads the link placed in the "Reset your password" email.
 *
 * The link opens Aelixto's own "new password" screen. It carries the one-time
 * code sealed together with an expiry time, so the code can only be spent
 * through the `reset-password` function, which refuses it after
 * RECOVERY_LINK_MINUTES. The auth server alone would accept it for an hour,
 * and pointing the email straight at the auth server let mail apps and chat
 * link previews use the code up before the person tapped.
 */
export const RECOVERY_LINK_MINUTES = 10

export type OpenedRecoveryCode =
  | { status: 'ok'; tokenHash: string; expiresAt: number }
  | { status: 'expired' }
  | { status: 'invalid' }

async function sealingKey(secret: string): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`aelixto-recovery-link:${secret}`))
  return crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt', 'decrypt'])
}

function toBase64Url(bytes: Uint8Array): string {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(text: string): Uint8Array {
  const s = atob(text.replace(/-/g, '+').replace(/_/g, '/'))
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out
}

/** Seals a one-time code with the moment it stops working. */
export async function sealRecoveryCode(tokenHash: string, secret: string, expiresAt: number): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const plain = new TextEncoder().encode(JSON.stringify({ h: tokenHash, e: expiresAt }))
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await sealingKey(secret), plain))
  const out = new Uint8Array(iv.length + sealed.length)
  out.set(iv)
  out.set(sealed, iv.length)
  return toBase64Url(out)
}

/** Opens a sealed code; refuses altered codes and ones past their time. */
export async function openRecoveryCode(code: string, secret: string, now: number = Date.now()): Promise<OpenedRecoveryCode> {
  try {
    const bytes = fromBase64Url(code)
    if (bytes.length < 13) return { status: 'invalid' }
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: bytes.slice(0, 12) },
      await sealingKey(secret),
      bytes.slice(12),
    )
    const parsed = JSON.parse(new TextDecoder().decode(plain)) as { h?: unknown; e?: unknown }
    if (typeof parsed.h !== 'string' || !parsed.h || typeof parsed.e !== 'number') return { status: 'invalid' }
    if (now >= parsed.e) return { status: 'expired' }
    return { status: 'ok', tokenHash: parsed.h, expiresAt: parsed.e }
  } catch {
    return { status: 'invalid' }
  }
}

export async function buildRecoveryLink(
  data: { url?: string | null; token_hash?: string | null },
  siteUrl: string,
  secret: string,
  now: number = Date.now(),
): Promise<string> {
  let hash = (data.token_hash || '').trim()
  if (!hash && data.url) {
    try {
      const u = new URL(data.url)
      hash = (u.searchParams.get('token_hash') || u.searchParams.get('token') || '').trim()
    } catch {
      /* fall through to the original link */
    }
  }
  if (!hash) return data.url || siteUrl
  const code = await sealRecoveryCode(hash, secret, now + RECOVERY_LINK_MINUTES * 60_000)
  return `${siteUrl.replace(/\/+$/, '')}/reset-password?code=${code}`
}
