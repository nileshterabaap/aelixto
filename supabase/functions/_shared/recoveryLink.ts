/**
 * Builds the link placed in the "Reset your password" email.
 *
 * The link opens Aelixto's own "new password" screen and carries the one-time
 * code with it; the code is only spent when the person submits a new password.
 * Pointing the email straight at the auth server spent the code on the first
 * visit, so mail apps and chat link previews used it up before the person
 * tapped, and nothing ever asked for a new password.
 */
export function buildRecoveryLink(
  data: { url?: string | null; token_hash?: string | null },
  siteUrl: string,
): string {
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
  return `${siteUrl.replace(/\/+$/, '')}/reset-password?token_hash=${encodeURIComponent(hash)}&type=recovery`
}
