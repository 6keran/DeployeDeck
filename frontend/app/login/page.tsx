"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Loader2, LogIn } from "lucide-react";
import { api } from "@/lib/api";
import Logo from "@/components/logo";

export default function LoginPage() {
  const router = useRouter();
  const [checking, setChecking] = useState(true);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .getAuthStatus()
      .then((status) => {
        if (cancelled) return;
        if (!status.initialized) {
          router.replace("/setup");
          return;
        }
        if (status.user) {
          router.replace("/");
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
    if (!username.trim() || !password) {
      setError("Enter both username and password.");
      return;
    }

    setSubmitting(true);
    try {
      await api.login({ username: username.trim(), password });
      router.replace("/");
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : "Invalid credentials.");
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
      <div className="w-full max-w-[380px] overflow-hidden rounded-xl border border-line bg-panel shadow-[0_30px_90px_rgba(0,0,0,0.6)]">
        <div className="border-b border-line px-6 py-5">
          <div className="flex items-center gap-3">
            <Logo />
            <div>
              <h1 className="text-[15px] font-semibold tracking-[-0.015em] text-fg">
                Sign in to DeployDeck
              </h1>
              <p className="mt-0.5 text-[11.5px] text-dim">
                Authenticate to manage projects and containers.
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
            <label htmlFor="login-username" className="field-label">
              Username
            </label>
            <input
              id="login-username"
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
            <label htmlFor="login-password" className="field-label">
              Password
            </label>
            <input
              id="login-password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="••••••••"
              autoComplete="current-password"
              className="input-field font-mono text-[12px]"
            />
          </div>

          <button type="submit" disabled={submitting} className="btn-primary w-full justify-center">
            {submitting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <LogIn className="h-3.5 w-3.5" />
            )}
            {submitting ? "Signing in…" : "Sign in"}
          </button>
        </form>
      </div>
    </div>
  );
}
