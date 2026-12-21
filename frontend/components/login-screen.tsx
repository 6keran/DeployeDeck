"use client";

import { useState, type FormEvent } from "react";
import { AlertCircle, Loader2, LogIn } from "lucide-react";
import { useAuth } from "./auth-provider";
import Logo from "./logo";

export default function LoginScreen({ onSuccess }: { onSuccess?: () => void }) {
  const { login } = useAuth();
  const [id, setId] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    const trimmedId = id.trim();
    if (!trimmedId || !password) {
      setError("Enter both ID and password.");
      return;
    }

    setSubmitting(true);
    try {
      await login(trimmedId, password);
      onSuccess?.();
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : "Invalid ID or password.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4 py-12">
      <div className="w-full max-w-[380px] overflow-hidden rounded-xl border border-line bg-panel">
        <div className="border-b border-line px-6 py-5">
          <div className="flex items-center gap-3">
            <Logo />
            <div>
              <h1 className="text-[15px] font-semibold text-fg">
                Sign in to DeployDeck
              </h1>
              <p className="mt-0.5 text-[11.5px] text-dim">
                Enter your administrator ID and password to unlock this session.
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={submit} autoComplete="off" className="space-y-4 px-6 py-5">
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
            <label htmlFor="login-id" className="field-label">
              Admin ID
            </label>
            <input
              id="login-id"
              name="deploydeck_admin_id"
              type="text"
              value={id}
              onChange={(event) => setId(event.target.value)}
              placeholder="Enter admin ID"
              autoFocus
              autoComplete="off"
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
              name="deploydeck_admin_password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Enter password"
              autoComplete="off"
              className="input-field font-mono text-[12px]"
            />
          </div>

          <button type="submit" disabled={submitting} className="btn-primary w-full justify-center">
            {submitting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <LogIn className="h-3.5 w-3.5" />
            )}
            {submitting ? "Signing in…" : "Sign In"}
          </button>
        </form>
      </div>
    </div>
  );
}
