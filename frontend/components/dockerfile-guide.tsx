"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";

const DOCKERFILES = {
  HTML: ["FROM nginx:alpine", "COPY . /usr/share/nginx/html", "EXPOSE 80"].join("\n"),
  React: [
    "FROM node:22-alpine AS builder",
    "WORKDIR /app",
    "COPY package*.json ./",
    "RUN npm install",
    "COPY . .",
    "RUN npm run build",
    "",
    "FROM nginx:alpine",
    "COPY --from=builder /app/dist /usr/share/nginx/html",
    "EXPOSE 80",
  ].join("\n"),
} as const;

export default function DockerfileGuide({ className = "" }: { className?: string }) {
  const [template, setTemplate] = useState<keyof typeof DOCKERFILES>("HTML");
  const [copied, setCopied] = useState(false);
  const copiedTimeout = useRef<number | null>(null);
  const dockerfile = DOCKERFILES[template];

  useEffect(
    () => () => {
      if (copiedTimeout.current !== null) window.clearTimeout(copiedTimeout.current);
    },
    [],
  );

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(dockerfile);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = dockerfile;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
    }

    setCopied(true);
    if (copiedTimeout.current !== null) window.clearTimeout(copiedTimeout.current);
    copiedTimeout.current = window.setTimeout(() => setCopied(false), 2_000);
  };

  return (
    <div className={`space-y-2.5 ${className}`}>
      <p className="text-[11.5px] leading-5 text-muted">
        Add a Dockerfile to the root of your Git repository before deploying.
      </p>
      <div className="overflow-hidden rounded-md border border-line bg-[#0a0b0d]">
        <div className="flex items-center justify-between border-b border-line px-2 py-1.5">
          <div className="flex items-center gap-1" role="group" aria-label="Dockerfile template">
            {(["HTML", "React"] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={template === option}
                onClick={() => setTemplate(option)}
                className={`rounded px-2 py-1 text-[10.5px] transition ${
                  template === option
                    ? "bg-white/[0.08] text-fg"
                    : "text-dim hover:bg-white/[0.04] hover:text-fg"
                }`}
              >
                {option}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void copy()}
            className="inline-flex items-center gap-1.5 rounded px-2 py-1 text-[10.5px] text-dim transition hover:bg-white/[0.05] hover:text-fg"
          >
            {copied ? <Check className="h-3 w-3 text-accent" /> : <Copy className="h-3 w-3" />}
            {copied ? "Copied!" : "Copy"}
          </button>
        </div>
        <pre className="overflow-x-auto p-3 font-mono text-[11px] leading-[1.65] text-muted">
          <code>{dockerfile}</code>
        </pre>
      </div>
    </div>
  );
}
