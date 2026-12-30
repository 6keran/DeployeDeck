"use client";

import { useState, type FormEvent } from "react";
import { AlertCircle, Loader2, LogIn, UserPlus } from "lucide-react";
import { useAuth } from "./auth-provider";
import Logo from "./logo";

type AuthMode = "login" | "register";

export default function LoginScreen({ onSuccess }: { onSuccess?: () => void }) {
  const { login, register } = useAuth();
  const [mode, setMode] = useState<AuthMode>("login");
  const [id, setId] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [inviteCodeNeeded, setInviteCodeNeeded] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError(null);
    setPassword("");
    setConfirmPassword("");
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    if (mode === "login") {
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
      return;
    }

    const username = id.trim().toLowerCase();
    if (!/^[a-z0-9_-]{3,32}$/.test(username)) {
      setError("Username must be 3–32 characters using letters, numbers, underscores, or hyphens.");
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
    if (inviteCodeNeeded && !inviteCode.trim()) {
      setError("Enter the registration invite code.");
      return;
    }

    setSubmitting(true);
    try {
      await register(username, password, inviteCode.trim() || undefined);
      onSuccess?.();
    } catch (registerError) {
      const msg =
        registerError instanceof Error ? registerError.message : "Could not create account.";
      if (/invite code/i.test(msg)) {
        setInviteCodeNeeded(true);
      }
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-dot-grid flex min-h-screen items-center justify-center px-4 py-12">
      <div className="w-full max-w-[380px] overflow-hidden rounded-lg border border-line bg-panel shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
        <div className="border-b border-line bg-chrome px-6 py-5">
          <div className="flex items-center gap-3">
            <Logo />
            <div>
              <h1 className="text-[15px] font-semibold tracking-tight text-fg">
                {mode === "login" ? "Sign in to DeployeDeck" : "Create a DeployeDeck account"}
              </h1>
              <p className="mt-0.5 text-[11.5px] text-dim">
                {mode === "login"
                  ? "Authenticate with your ID and password."
                  : "Register a new account for this workspace."}
              </p>
            </div>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Authentication mode"
          className="grid grid-cols-2 gap-1 border-b border-line bg-chrome p-1.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === "login"}
            onClick={() => switchMode("login")}
            className={`h-8 rounded-md text-[12px] font-medium transition-colors duration-150 ${
              mode === "login"
                ? "border border-line-strong bg-raised text-fg"
                : "border border-transparent text-muted hover:text-fg"
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "register"}
            onClick={() => switchMode("register")}
            className={`h-8 rounded-md text-[12px] font-medium transition-colors duration-150 ${
              mode === "register"
                ? "border border-line-strong bg-raised text-fg"
                : "border border-transparent text-muted hover:text-fg"
            }`}
          >
            Create Account
          </button>
        </div>

        <form onSubmit={submit} autoComplete="off" className="space-y-4 px-6 py-5">
          {error ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-danger/25 bg-danger/[0.06] px-3 py-2"
            >
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger" strokeWidth={1.75} />
              <p className="text-[11.5px] leading-5 text-danger/90">{error}</p>
            </div>
          ) : null}

          <div>
            <label htmlFor="auth-id" className="field-label">
              Username / ID
            </label>
            <input
              id="auth-id"
              name="deploydeck_auth_id"
              type="text"
              value={id}
              onChange={(event) => setId(event.target.value)}
              placeholder={mode === "login" ? "Enter username or admin ID" : "e.g. dev_user"}
              autoFocus
              autoComplete="off"
              spellCheck={false}
              className="input-field font-mono text-[12.5px]"
            />
            {mode === "register" ? (
              <p className="field-hint">3–32 characters: letters, numbers, underscores, or hyphens.</p>
            ) : null}
          </div>

          <div>
            <label htmlFor="auth-password" className="field-label">
              Password
            </label>
            <input
              id="auth-password"
              name="deploydeck_auth_password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder={mode === "register" ? "At least 6 characters" : "Enter password"}
              autoComplete={mode === "register" ? "new-password" : "off"}
              className="input-field font-mono text-[12.5px]"
            />
          </div>

          {mode === "register" ? (
            <div>
              <label htmlFor="auth-confirm-password" className="field-label">
                Confirm Password
              </label>
              <input
                id="auth-confirm-password"
                name="deploydeck_auth_confirm_password"
                type="password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                placeholder="Re-enter password"
                autoComplete="new-password"
                className="input-field font-mono text-[12.5px]"
              />
            </div>
          ) : null}

          {mode === "register" && inviteCodeNeeded ? (
            <div>
              <label htmlFor="auth-invite-code" className="field-label">
                Registration Invite Code
              </label>
              <input
                id="auth-invite-code"
                name="deploydeck_invite_code"
                type="password"
                value={inviteCode}
                onChange={(event) => setInviteCode(event.target.value)}
                placeholder="Enter invite code"
                autoComplete="off"
                className="input-field font-mono text-[12.5px]"
              />
            </div>
          ) : null}

          <button type="submit" disabled={submitting} className="btn-primary h-9 w-full justify-center">
            {submitting ? (
              <Loader2 className="h-[15px] w-[15px] animate-spin" strokeWidth={1.75} />
            ) : mode === "login" ? (
              <LogIn className="h-[15px] w-[15px]" strokeWidth={1.75} />
            ) : (
              <UserPlus className="h-[15px] w-[15px]" strokeWidth={1.75} />
            )}
            {submitting
              ? mode === "login"
                ? "Signing in…"
                : "Creating account…"
              : mode === "login"
                ? "Sign In"
                : "Create Account"}
          </button>

          <div className="border-t border-line pt-3 text-center">
            {mode === "login" ? (
              <button
                type="button"
                onClick={() => switchMode("register")}
                className="text-[11.5px] text-muted transition-colors duration-150 hover:text-fg"
              >
                Don&apos;t have an account? <span className="font-medium text-fg">Create new user</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => switchMode("login")}
                className="text-[11.5px] text-muted transition-colors duration-150 hover:text-fg"
              >
                Already have an account? <span className="font-medium text-fg">Sign in</span>
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
