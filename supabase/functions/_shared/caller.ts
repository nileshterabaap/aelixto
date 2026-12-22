// Who is calling a function: a signed-in person, another backend function, or nobody.
import { createClient } from 'npm:@supabase/supabase-js@2';

function bearer(req: Request): string | null {
  const header = req.headers.get('authorization') ?? '';
  const token = header.replace(/^Bearer\s+/i, '').trim();
  return token || null;
}

export function adminClient() {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** A client that reads and writes as the signed-in caller, so access rules apply. */
export function callerClient(req: Request) {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${bearer(req) ?? ''}` } },
  });
}

function tokenRole(token: string): string | null {
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(payload.padEnd(Math.ceil(payload.length / 4) * 4, '='))).role ?? null;
  } catch {
    return null;
  }
}

/**
 * True only for calls made by this project's own backend code.
 * Pass `gatewayVerifiedJwt` only from a function deployed with verify_jwt = true:
 * there the platform has already checked the token's signature, so its role can be trusted.
 */
export function isBackendCall(req: Request, opts: { gatewayVerifiedJwt?: boolean } = {}): boolean {
  const token = bearer(req);
  if (!token) return false;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (serviceKey && token === serviceKey) return true;
  return !!opts.gatewayVerifiedJwt && tokenRole(token) === 'service_role';
}

/** The signed-in person's id, or null for signed-out and invalid callers. */
export async function getCallerId(req: Request): Promise<string | null> {
  const token = bearer(req);
  if (!token || token === Deno.env.get('SUPABASE_ANON_KEY') || isBackendCall(req)) return null;
  try {
    const { data, error } = await adminClient().auth.getUser(token);
    return error ? null : data.user?.id ?? null;
  } catch {
    return null;
  }
}

export function jsonResponse(body: unknown, status: number, corsHeaders: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}
