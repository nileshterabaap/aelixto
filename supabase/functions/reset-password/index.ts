import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors'
import { z } from 'npm:zod@3'
import { openRecoveryCode, sealRecoveryCode } from '../_shared/recoveryLink.ts'

/**
 * Spends the sealed code from a "Reset your password" email.
 * The caller is verified by the sealed code itself: it can only come from an
 * email this project sent, and is refused once its 10 minutes are over.
 * Without a password it only reports whether the link is still usable.
 */
const Body = z.object({
  code: z.string().min(20).max(4000),
  password: z.string().min(6).max(72).optional(),
})

// A sealed code holding this prefix continues a reset whose first password
// was refused: the emailed code is already spent, so it carries the reset
// session instead, still ending at the original time.
const RETRY_PREFIX = 'retry:'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  let raw: unknown
  try {
    raw = await req.json()
  } catch {
    return json({ error: 'Invalid JSON' }, 400)
  }
  const parsed = Body.safeParse(raw)
  if (!parsed.success) return json({ error: parsed.error.flatten().fieldErrors }, 400)
  const { code, password } = parsed.data

  const sealSecret = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const opened = await openRecoveryCode(code, sealSecret)
  if (opened.status !== 'ok') return json({ status: 'expired' })
  if (!password) return json({ status: 'valid' })

  const userClient = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: started, error: startError } = opened.tokenHash.startsWith(RETRY_PREFIX)
    ? await userClient.auth.refreshSession({ refresh_token: opened.tokenHash.slice(RETRY_PREFIX.length) })
    : await userClient.auth.verifyOtp({ token_hash: opened.tokenHash, type: 'recovery' })
  // Already used, or refused by the auth server.
  if (startError || !started.session) return json({ status: 'expired' })

  const { error: updateError } = await userClient.auth.updateUser({ password })
  if (!updateError) {
    await userClient.auth.signOut({ scope: 'local' }).catch(() => {})
    return json({ status: 'ok' })
  }

  console.error('Password update refused', { message: updateError.message })
  const nextCode = await sealRecoveryCode(RETRY_PREFIX + started.session.refresh_token, sealSecret, opened.expiresAt)
  return json({ status: 'password_rejected', message: updateError.message, code: nextCode })
})
