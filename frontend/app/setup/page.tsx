"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Loader2, ShieldCheck } from "lucide-react";
import { api } from "@/lib/api";
import Logo from "@/components/logo";

export default function SetupPage() {
  const router = useRouter();
  const [checking, setChecking] = useState(true);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .getAuthStatus()
      .then((status) => {
        if (cancelled) return;
        if (status.user) {
          router.replace("/");
          return;
        }
        if (status.initialized) {
          router.replace("/login");
          return;
        }
        setChecking(false);
      })
      .catch(() => {
        if (!cancelled) setChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, [router]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    if (username.trim().length < 2) {
      setError("Username must be at least 2 characters.");
      return;
    }
    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      await api.setupAdmin({ username: username.trim(), password });
      router.replace("/");
    } catch (setupError) {
      setError(setupError instanceof Error ? setupError.message : "Could not create admin account.");
    } finally {
      setSubmitting(false);
    }
  };

  if (checking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas text-muted">
        <Loader2 className="h-5 w-5 animate-spin text-accent" />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4 py-12">
      <div className="w-full max-w-[400px] overflow-hidden rounded-xl border border-line bg-panel shadow-[0_30px_90px_rgba(0,0,0,0.6)]">
        <div className="border-b border-line px-6 py-5">
          <div className="flex items-center gap-3">
            <Logo />
            <div>
              <h1 className="text-[15px] font-semibold tracking-[-0.015em] text-fg">
                Initial Admin Setup
              </h1>
              <p className="mt-0.5 text-[11.5px] text-dim">
                Create the administrator account for DeployDeck.
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={submit} className="space-y-4 px-6 py-5">
          {error ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-danger/20 bg-danger/[0.06] px-3 py-2"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger" />
              <p className="text-[11.5px] leading-5 text-danger/90">{error}</p>
            </div>
          ) : null}

          <div>
            <label htmlFor="setup-username" className="field-label">
              Admin username
            </label>
            <input
              id="setup-username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              placeholder="admin"
              autoFocus
              autoComplete="username"
              spellCheck={false}
              className="input-field font-mono text-[12px]"
            />
          </div>

          <div>
            <label htmlFor="setup-password" className="field-label">
              Password
            </label>
            <input
              id="setup-password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="At least 6 characters"
              autoComplete="new-password"
              className="input-field font-mono text-[12px]"
            />
          </div>

          <div>
            <label htmlFor="setup-confirm" className="field-label">
              Confirm password
            </label>
            <input
              id="setup-confirm"
              type="password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              placeholder="Re-enter password"
              autoComplete="new-password"
              className="input-field font-mono text-[12px]"
            />
          </div>

          <button type="submit" disabled={submitting} className="btn-primary w-full justify-center">
            {submitting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5" />
            )}
            {submitting ? "Creating account…" : "Create admin account"}
          </button>
        </form>
      </div>
    </div>
  );
}
