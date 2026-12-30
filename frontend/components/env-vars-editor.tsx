"use client";

import { useRef, useState, type ChangeEvent } from "react";
import { ClipboardPaste, Eye, EyeOff, KeyRound, Plus, Trash2, Upload } from "lucide-react";
import type { EnvVar } from "@/lib/types";

export interface EnvVarDraft {
  id: string;
  key: string;
  value: string;
  revealed: boolean;
}

const ENV_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

let draftCounter = 0;

function nextDraftId(): string {
  draftCounter += 1;
  return `env-row-${draftCounter}`;
}

export function createEnvVarDraft(key = "", value = "", revealed = false): EnvVarDraft {
  return {
    id: nextDraftId(),
    key,
    value,
    revealed,
  };
}

export function toEnvVarDrafts(vars: EnvVar[]): EnvVarDraft[] {
  return vars.map((entry) => createEnvVarDraft(entry.key, entry.value, false));
}

export function toEnvVarPayloads(drafts: EnvVarDraft[]): EnvVar[] {
  const deduped = new Map<string, string>();
  for (const draft of drafts) {
    const key = draft.key.trim();
    if (!key && !draft.value) continue;
    deduped.set(key, draft.value);
  }
  return Array.from(deduped.entries()).map(([key, value]) => ({ key, value }));
}

export function validateEnvVarDrafts(drafts: EnvVarDraft[]): string | null {
  for (const draft of drafts) {
    const key = draft.key.trim();
    if (!key && !draft.value) continue;
    if (!key) {
      return "Every environment variable with a value must have a key.";
    }
    if (!ENV_KEY_PATTERN.test(key)) {
      return `Invalid environment variable key "${key}". Use letters, numbers, and underscores starting with a letter or underscore.`;
    }
    if (/[\r\n]/.test(draft.value)) {
      return `Environment variable "${key}" cannot contain newline characters.`;
    }
  }
  return null;
}

export function parseDotEnv(content: string): EnvVar[] {
  const entries = new Map<string, string>();
  const lines = content.split(/\r?\n/);

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const match = trimmed.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;

    const key = match[1];
    const rhs = match[2];
    let value = "";

    if (rhs.startsWith('"')) {
      let parsed = "";
      let closed = false;
      for (let i = 1; i < rhs.length; i += 1) {
        const ch = rhs[i];
        if (ch === "\\" && i + 1 < rhs.length) {
          const next = rhs[i + 1];
          if (next === '"' || next === "\\" || next === "$") {
            parsed += next;
            i += 1;
            continue;
          }
          if (next === "n") {
            parsed += " ";
            i += 1;
            continue;
          }
        }
        if (ch === '"') {
          closed = true;
          break;
        }
        parsed += ch;
      }
      value = closed ? parsed : rhs.replace(/^"|"$/g, "");
    } else if (rhs.startsWith("'")) {
      const closingIndex = rhs.indexOf("'", 1);
      value = closingIndex !== -1 ? rhs.slice(1, closingIndex) : rhs.replace(/^'|'$/g, "");
    } else {
      const commentMatch = rhs.match(/\s+#/);
      const unquoted = commentMatch && commentMatch.index !== undefined
        ? rhs.slice(0, commentMatch.index)
        : rhs;
      value = unquoted.trim();
    }

    entries.set(key, value);
  }

  return Array.from(entries.entries()).map(([key, value]) => ({ key, value }));
}

export default function EnvVarsEditor({
  rows,
  onChange,
  disabled = false,
  compact = false,
}: {
  rows: EnvVarDraft[];
  onChange: (next: EnvVarDraft[]) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importNote, setImportNote] = useState<string | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState("");

  const allRevealed = rows.length > 0 && rows.every((row) => row.revealed);

  const addRow = () => {
    setImportNote(null);
    onChange([...rows, createEnvVarDraft()]);
  };

  const updateRow = (id: string, patch: Partial<Pick<EnvVarDraft, "key" | "value" | "revealed">>) => {
    onChange(rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  };

  const removeRow = (id: string) => {
    onChange(rows.filter((row) => row.id !== id));
  };

  const toggleAll = () => {
    const nextRevealed = !allRevealed;
    onChange(rows.map((row) => ({ ...row, revealed: nextRevealed })));
  };

  const mergeParsedVars = (parsed: EnvVar[], sourceLabel: string) => {
    if (parsed.length === 0) {
      setImportNote(`No valid KEY=VALUE entries found in ${sourceLabel}.`);
      return;
    }

    const next = rows.filter((row) => row.key.trim() !== "" || row.value !== "");
    const indexByKey = new Map<string, number>();
    next.forEach((row, index) => {
      const normalizedKey = row.key.trim();
      if (normalizedKey) indexByKey.set(normalizedKey, index);
    });

    for (const entry of parsed) {
      const existingIndex = indexByKey.get(entry.key);
      if (existingIndex !== undefined) {
        next[existingIndex] = { ...next[existingIndex], value: entry.value };
      } else {
        indexByKey.set(entry.key, next.length);
        next.push(createEnvVarDraft(entry.key, entry.value, false));
      }
    }

    onChange(next);
    setImportNote(
      `Loaded ${parsed.length} variable${parsed.length === 1 ? "" : "s"} from ${sourceLabel}.`,
    );
  };

  const handleBulkApply = () => {
    const parsed = parseDotEnv(bulkText);
    mergeParsedVars(parsed, "pasted text");
    if (parsed.length > 0) {
      setBulkText("");
      setBulkOpen(false);
    }
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    try {
      const text = await file.text();
      mergeParsedVars(parseDotEnv(text), file.name);
    } catch {
      setImportNote(`Could not read ${file.name}.`);
    }
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-fg">
            <KeyRound className="h-3.5 w-3.5 text-dim" />
            Environment Variables
          </span>
          {rows.length > 0 ? (
            <span className="rounded border border-line bg-raised px-1.5 py-0.5 font-mono text-[10px] text-dim">
              {rows.length}
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {rows.length > 0 ? (
            <button
              type="button"
              onClick={toggleAll}
              disabled={disabled}
              className="btn-ghost h-7 px-2 text-[10.5px]"
            >
              {allRevealed ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
              {allRevealed ? "Hide all" : "Show all"}
            </button>
          ) : null}

          <input
            ref={fileInputRef}
            type="file"
            accept=".env,.txt,.env.local,.env.production,.env.development,text/plain"
            onChange={(event) => void handleFileChange(event)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => setBulkOpen((v) => !v)}
            disabled={disabled}
            className={`btn-secondary h-7 px-2.5 text-[11px] ${bulkOpen ? "border-[#fafafa]" : ""}`}
          >
            <ClipboardPaste className="h-3 w-3" strokeWidth={1.75} />
            Bulk Paste .env
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={disabled}
            className="btn-secondary h-7 px-2.5 text-[11px]"
          >
            <Upload className="h-3 w-3" strokeWidth={1.75} />
            Attach .env file
          </button>

          <button
            type="button"
            onClick={addRow}
            disabled={disabled}
            className="btn-secondary h-7 px-2.5 text-[11px]"
          >
            <Plus className="h-3 w-3" strokeWidth={1.75} />
            Add variable
          </button>
        </div>
      </div>

      {bulkOpen ? (
        <div className="space-y-2 rounded-md border border-line bg-canvas p-3">
          <p className="text-[11px] text-muted">
            Paste <code className="font-mono text-fg">KEY=VALUE</code> lines below. Existing keys
            will be updated cleanly; comments and blank lines are ignored.
          </p>
          <textarea
            rows={5}
            value={bulkText}
            onChange={(e) => setBulkText(e.target.value)}
            disabled={disabled}
            placeholder={"PORT=3000\nDATABASE_URL=postgres://...\n# comment ignored"}
            spellCheck={false}
            className="input-field min-h-[104px] bg-[#050507] py-2 font-mono text-[12px] leading-[1.6]"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setBulkOpen(false);
                setBulkText("");
              }}
              className="btn-ghost h-7 px-2 text-[11px]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleBulkApply}
              disabled={!bulkText.trim() || disabled}
              className="btn-primary h-7 px-3 text-[11px]"
            >
              Parse &amp; Merge
            </button>
          </div>
        </div>
      ) : null}

      {importNote ? (
        <p className="text-[11px] text-[#22c55e]">{importNote}</p>
      ) : null}

      {rows.length === 0 ? (
        <div className="rounded-md border border-dashed border-line bg-canvas px-3 py-3 text-[11px] text-dim">
          No environment variables configured. Add key-value pairs, paste raw{" "}
          <code className="font-mono text-muted">.env</code> text, or attach a file.
        </div>
      ) : (
        <div
          className={`space-y-2 rounded-md border border-line bg-canvas p-2.5 ${
            compact ? "max-h-60 overflow-y-auto" : ""
          }`}
        >
          {rows.map((row) => (
            <div
              key={row.id}
              className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,0.9fr)_minmax(0,1.2fr)_auto]"
            >
              <input
                value={row.key}
                onChange={(event) => updateRow(row.id, { key: event.target.value })}
                placeholder="KEY"
                disabled={disabled}
                aria-label="Environment variable key"
                autoComplete="off"
                spellCheck={false}
                className="input-field h-8 font-mono text-[11.5px]"
              />
              <div className="relative">
                <input
                  type={row.revealed ? "text" : "password"}
                  value={row.value}
                  onChange={(event) => updateRow(row.id, { value: event.target.value })}
                  placeholder="value"
                  disabled={disabled}
                  aria-label="Environment variable value"
                  autoComplete="new-password"
                  spellCheck={false}
                  className="input-field h-8 pr-8 font-mono text-[11.5px]"
                />
                <button
                  type="button"
                  onClick={() => updateRow(row.id, { revealed: !row.revealed })}
                  disabled={disabled}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-dim transition hover:text-fg"
                  aria-label={row.revealed ? "Hide value" : "Show value"}
                  title={row.revealed ? "Hide value" : "Show value"}
                >
                  {row.revealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
              <button
                type="button"
                onClick={() => removeRow(row.id)}
                disabled={disabled}
                className="icon-btn h-8 w-8 shrink-0 hover:border-danger/30 hover:text-danger"
                aria-label="Delete environment variable"
                title="Delete variable"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      <p className="field-hint">
        Available during <code className="font-mono text-muted">docker build</code> via{" "}
        <code className="font-mono text-muted">.env.local</code> and at runtime via{" "}
        <code className="font-mono text-muted">--env-file</code>. Never printed in build logs.
      </p>
    </div>
  );
}
