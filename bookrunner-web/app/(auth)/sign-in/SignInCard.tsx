"use client";

import { useState } from "react";
import { APP_NAME } from "@/lib/brand";
import { googleSignInOptions } from "../_lib/google";
import { getBrowserSupabase } from "../_lib/supabase-browser";

interface Props {
  configured: boolean;
  next: string;
  error: string | null;
}

export function SignInCard({ configured, next, error }: Props) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(
    error ? "Sign-in didn't finish. Try again, or try with sample data." : null,
  );

  async function signIn() {
    const supabase = getBrowserSupabase();
    if (!supabase) return;
    setBusy(true);
    setProblem(null);
    try {
      const { error: oauthError } = await supabase.auth.signInWithOAuth(googleSignInOptions(window.location.origin, next));
      if (oauthError) throw oauthError;
      // On success the browser is already on its way to Google, so stay "busy".
    } catch {
      setBusy(false);
      setProblem("Couldn't start Google sign-in. Try again in a moment.");
    }
  }

  return (
    <section className="op-card op-signin-card" aria-labelledby="signin-title">
      <h1 id="signin-title" className="op-signin-title">{APP_NAME}</h1>
      <p className="op-muted">Log a coffee chat in seconds. Bookrunner keeps track of who you met, what you promised and who introduced you.</p>

      {!configured && (
        <p className="op-note op-note-warn">
          Sign-in isn&apos;t set up on this machine yet. Add <code>NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
          <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code> to <code>.env.local</code>, then restart the dev server.
        </p>
      )}
      {problem && <p className="op-note op-note-warn" role="alert">{problem}</p>}

      <div className="op-signin-actions">
        <button type="button" className="op-btn op-btn-primary" onClick={signIn} disabled={!configured || busy} aria-busy={busy}>
          {busy ? "Opening Google…" : "Sign in with Google"}
        </button>
        <button type="button" className="op-btn op-btn-quiet" disabled aria-describedby="demo-soon">
          Try with sample data
        </button>
        <p id="demo-soon" className="op-small op-muted">Sample data is coming soon.</p>
      </div>

      <p className="op-small op-muted">We only ask Google for your name, email and profile picture. No Gmail, no Calendar.</p>
    </section>
  );
}
