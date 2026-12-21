import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";

type Stage = "checking" | "form" | "expired" | "done";

/**
 * Opened from the "Reset your password" email. Asks for a new password and
 * its confirmation. The emailed code works once, for 10 minutes, and is spent
 * only on submit by the `reset-password` function, which enforces both.
 */
const ResetPassword = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [code, setCode] = useState(() => new URLSearchParams(window.location.search).get("code"));
  const [fromEmailCode] = useState(() => !!code);
  const [stage, setStage] = useState<Stage>("checking");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);

  // Show the expired state straight away instead of after typing a password.
  useEffect(() => {
    if (!fromEmailCode) return;
    let cancelled = false;
    supabase.functions.invoke("reset-password", { body: { code } }).then(({ data }) => {
      if (cancelled) return;
      // A failed check still shows the form; submitting decides for real.
      setStage(data?.status === "expired" ? "expired" : "form");
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromEmailCode]);

  // Older emails arrive already signed in for recovery, or with an error.
  useEffect(() => {
    if (fromEmailCode) return;
    if (/error(_code|_description)?=/.test(window.location.hash + window.location.search)) {
      setStage("expired");
      return;
    }
    let done = false;
    const settle = (hasSession: boolean) => {
      if (done) return;
      done = true;
      setStage(hasSession ? "form" : "expired");
    };
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (session && (event === "PASSWORD_RECOVERY" || event === "SIGNED_IN" || event === "INITIAL_SESSION")) settle(true);
    });
    const timer = window.setTimeout(async () => {
      const { data } = await supabase.auth.getSession();
      settle(!!data.session);
    }, 2500);
    return () => {
      subscription.unsubscribe();
      window.clearTimeout(timer);
    };
  }, [fromEmailCode]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 6) {
      toast({ title: "Password too short", description: "Use at least 6 characters." });
      return;
    }
    if (password !== confirm) {
      toast({ title: "Passwords don't match", description: "Type the same password in both boxes." });
      return;
    }
    setSaving(true);
    let rejected: string | null = null;
    if (fromEmailCode) {
      const { data, error } = await supabase.functions.invoke("reset-password", { body: { code, password } });
      setSaving(false);
      if (error || !data) {
        toast({ title: "Couldn't update password", description: "Please check your connection and try again." });
        return;
      }
      if (data.status === "expired") {
        setStage("expired");
        return;
      }
      if (data.status === "password_rejected") {
        if (!data.code) {
          setStage("expired");
          return;
        }
        setCode(data.code);
        rejected = data.message || "Please choose a different password.";
      }
    } else {
      const { error } = await supabase.auth.updateUser({ password });
      setSaving(false);
      if (error) rejected = error.message;
    }
    if (rejected) {
      const weak = /weak|easy to guess|pwned/i.test(rejected);
      const same = /different from the old/i.test(rejected);
      toast({
        title: "Couldn't update password",
        description: weak
          ? "This password can't be used. Please choose a different one."
          : same
            ? "Choose a password you haven't used before."
            : rejected,
      });
      return;
    }
    setStage("done");
  };

  return (
    <div className="screen bg-background flex items-center justify-center p-6">
      <div className="w-full max-w-sm space-y-6">
        {stage === "checking" && (
          <div className="flex justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
        )}

        {stage === "form" && (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1 text-center">
              <h1 className="text-2xl font-bold">Create new password</h1>
              <p className="text-sm text-muted-foreground">Choose a new password for your Aelixto account.</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="reset-new-password">New password</Label>
              <Input id="reset-new-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" autoComplete="new-password" required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="reset-confirm-password">Confirm password</Label>
              <Input id="reset-confirm-password" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="••••••••" autoComplete="new-password" required />
            </div>
            <Button type="submit" className="w-full" disabled={saving || !password || !confirm}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Update password"}
            </Button>
          </form>
        )}

        {stage === "expired" && (
          <div className="space-y-4 text-center">
            <h1 className="text-2xl font-bold">This link has expired</h1>
            <p className="text-sm text-muted-foreground">
              Reset links work only once and expire after 10 minutes. Tap “Forgot password?” again to get a new one.
            </p>
            <Button className="w-full" onClick={() => navigate("/auth", { replace: true })}>Back to sign in</Button>
          </div>
        )}

        {stage === "done" && (
          <div className="space-y-4 text-center">
            <h1 className="text-2xl font-bold">Password updated</h1>
            <p className="text-sm text-muted-foreground">
              You can now sign in to Aelixto with your new password, in the app or here.
            </p>
            <Button className="w-full" onClick={() => navigate("/", { replace: true })}>Continue</Button>
          </div>
        )}
      </div>
    </div>
  );
};

export default ResetPassword;
