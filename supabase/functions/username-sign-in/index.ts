import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors'
import { z } from 'npm:zod@3'
import { adminClient } from '../_shared/caller.ts'

/**
 * Signs in, or sends a password reset email, for a person who typed their
 * username. The email behind the username is looked up here and never sent
 * back, so nobody can turn a public username into a private email address.
 * The one exception proves ownership first: an unverified account's email is
 * returned only after the correct password, to continue email verification.
 */
const Username = z.string().trim().regex(/^@?[a-zA-Z][a-zA-Z0-9._]{2,29}$/)
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('sign-in'), username: Username, password: z.string().min(1).max(72) }),
  z.object({ action: z.literal('reset'), username: Username, redirectTo: z.string().max(300).optional() }),
])

const DEFAULT_RESET_PAGE = 'https://aelixto.com/reset-password'

/** Reset emails may only lead back to Aelixto's own pages. */
function resetPage(raw: string | undefined): string {
  try {
    const url = new URL(raw ?? '')
    const host = url.hostname.toLowerCase()
    const ours = host === 'aelixto.com' || host.endsWith('.aelixto.com') || host.endsWith('.lovable.app')
    if (url.protocol === 'https:' && ours && url.pathname === '/reset-password') return `${url.origin}/reset-password`
  } catch {
    /* use the default */
  }
  return DEFAULT_RESET_PAGE
}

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
  // A name that cannot be a username belongs to no account.
  if (!parsed.success) return json({ status: 'not_found' })
  const body = parsed.data

  const admin = adminClient()
  const { data: email, error: lookupError } = await admin.rpc('get_email_for_username', {
    _username: body.username.replace(/^@/, ''),
  })
  if (lookupError) {
    console.error('Username lookup failed', { message: lookupError.message })
    return json({ status: 'error' })
  }
  if (!email) return json({ status: 'not_found' })

  const visitor = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  if (body.action === 'reset') {
    const { error } = await visitor.auth.resetPasswordForEmail(email as string, { redirectTo: resetPage(body.redirectTo) })
    if (!error) return json({ status: 'ok' })
    if (error.status === 429 || /rate limit/i.test(error.message)) return json({ status: 'rate_limited' })
    console.error('Reset email refused', { message: error.message })
    return json({ status: 'error' })
  }

  const { data, error } = await visitor.auth.signInWithPassword({ email: email as string, password: body.password })
  if (!error && data.session) {
    return json({
      status: 'ok',
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
    })
  }

  const message = (error?.message ?? '').toLowerCase()
  // The auth server checks the password before it reports an unverified email.
  if (message.includes('not confirmed')) return json({ status: 'unconfirmed', email })
  if (message.includes('invalid login credentials') || message.includes('invalid_credentials')) {
    const { data: method } = await admin.rpc('get_sign_in_method', { _email: email })
    return json({ status: 'wrong_password', method: method === 'social' ? 'social' : 'password' })
  }
  console.error('Username sign-in refused', { message: error?.message })
  return json({ status: 'error' })
})
