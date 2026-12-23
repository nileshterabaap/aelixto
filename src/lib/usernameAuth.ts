import { supabase } from "@/integrations/supabase/client";

/**
 * Sign-in and password reset for a person who typed their username.
 * The server finds the email behind the username and never sends it back,
 * so a public username cannot be turned into a private email address.
 */
export type UsernameSignInResult =
  | { status: "ok"; access_token: string; refresh_token: string }
  | { status: "not_found" }
  | { status: "wrong_password"; method: "password" | "social" }
  /** Password was right but the email is not verified yet. */
  | { status: "unconfirmed"; email: string }
  | { status: "error" };

export type UsernameResetResult = "ok" | "not_found" | "rate_limited" | "error";

async function call(body: Record<string, unknown>): Promise<Record<string, unknown> | null> {
  try {
    const { data, error } = await supabase.functions.invoke("username-sign-in", { body });
    if (error || !data || typeof data !== "object") return null;
    return data as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function signInWithUsername(username: string, password: string): Promise<UsernameSignInResult> {
  const data = await call({ action: "sign-in", username, password });
  switch (data?.status) {
    case "ok":
      return typeof data.access_token === "string" && typeof data.refresh_token === "string"
        ? { status: "ok", access_token: data.access_token, refresh_token: data.refresh_token }
        : { status: "error" };
    case "not_found":
      return { status: "not_found" };
    case "wrong_password":
      return { status: "wrong_password", method: data.method === "social" ? "social" : "password" };
    case "unconfirmed":
      return typeof data.email === "string" ? { status: "unconfirmed", email: data.email } : { status: "error" };
    default:
      return { status: "error" };
  }
}

export async function requestResetForUsername(username: string, redirectTo: string): Promise<UsernameResetResult> {
  const data = await call({ action: "reset", username, redirectTo });
  const status = data?.status;
  return status === "ok" || status === "not_found" || status === "rate_limited" ? status : "error";
}
