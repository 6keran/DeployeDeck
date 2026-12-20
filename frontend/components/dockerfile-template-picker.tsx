"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, FileCode2, Loader2, RotateCcw, Save } from "lucide-react";

export interface DockerfileTemplateOption {
  id: string;
  group:
    | "JavaScript / TypeScript"
    | "Python"
    | "PHP"
    | "Static"
    | "Go / Rust / Compiled"
    | "Java / JVM"
    | "Ruby / .NET / Elixir";
  label: string;
  port: number;
  content: string;
}

export const DOCKERFILE_TEMPLATES: DockerfileTemplateOption[] = [
  {
    id: "nextjs",
    group: "JavaScript / TypeScript",
    label: "Next.js (Node 22 — Port 3000)",
    port: 3000,
    content: [
      "FROM node:22-alpine",
      "WORKDIR /app",
      "COPY package*.json ./",
      "RUN npm ci || npm install",
      "COPY . .",
      "RUN npm run build",
      "EXPOSE 3000",
      'CMD ["npm", "start"]',
    ].join("\n"),
  },
  {
    id: "spa",
    group: "JavaScript / TypeScript",
    label: "Vite / React / Vue / Angular SPA (Nginx — Port 80)",
    port: 80,
    content: [
      "FROM node:22-alpine AS builder",
      "WORKDIR /app",
      "COPY package*.json ./",
      "RUN npm ci || npm install",
      "COPY . .",
      "RUN npm run build",
      "",
      "FROM nginx:alpine",
      "COPY --from=builder /app/dist /usr/share/nginx/html",
      "RUN printf 'server {\\n  listen 80;\\n  root /usr/share/nginx/html;\\n  index index.html;\\n  location / {\\n    try_files $uri $uri/ /index.html;\\n  }\\n}\\n' > /etc/nginx/conf.d/default.conf",
      "EXPOSE 80",
    ].join("\n"),
  },
  {
    id: "node",
    group: "JavaScript / TypeScript",
    label: "Node.js / Express / NestJS (Node 22 — Port 3000)",
    port: 3000,
    content: [
      "FROM node:22-alpine",
      "WORKDIR /app",
      "COPY package*.json ./",
      "RUN npm ci --omit=dev || npm install --omit=dev",
      "COPY . .",
      "EXPOSE 3000",
      'CMD ["npm", "start"]',
    ].join("\n"),
  },
  {
    id: "bun",
    group: "JavaScript / TypeScript",
    label: "Bun (bun:1-alpine — Port 3000)",
    port: 3000,
    content: [
      "FROM oven/bun:1-alpine",
      "WORKDIR /app",
      "COPY package.json bun.lock* ./",
      "RUN bun install",
      "COPY . .",
      "ENV HOST=0.0.0.0",
      "ENV PORT=3000",
      "EXPOSE 3000",
      'CMD ["bun", "run", "start"]',
    ].join("\n"),
  },
  {
    id: "deno",
    group: "JavaScript / TypeScript",
    label: "Deno (denoland/deno:alpine — Port 8000)",
    port: 8000,
    content: [
      "FROM denoland/deno:alpine",
      "WORKDIR /app",
      "COPY . .",
      "EXPOSE 8000",
      'CMD ["run", "--allow-net", "--allow-env", "--allow-read", "main.ts"]',
    ].join("\n"),
  },
  {
    id: "django",
    group: "Python",
    label: "Python (Django / Gunicorn — Port 8000)",
    port: 8000,
    content: [
      "FROM python:3.11-slim",
      "WORKDIR /app",
      "COPY requirements.txt .",
      "RUN pip install --no-cache-dir -r requirements.txt gunicorn",
      "COPY . .",
      "RUN python manage.py collectstatic --noinput || true",
      "EXPOSE 8000",
      'CMD ["gunicorn", "-b", "0.0.0.0:8000", "project.wsgi:application"]',
    ].join("\n"),
  },
  {
    id: "fastapi",
    group: "Python",
    label: "Python (FastAPI / Uvicorn — Port 8000)",
    port: 8000,
    content: [
      "FROM python:3.11-slim",
      "WORKDIR /app",
      "COPY requirements.txt .",
      "RUN pip install --no-cache-dir -r requirements.txt uvicorn",
      "COPY . .",
      "EXPOSE 8000",
      'CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]',
    ].join("\n"),
  },
  {
    id: "flask",
    group: "Python",
    label: "Python (Flask / Gunicorn — Port 8000)",
    port: 8000,
    content: [
      "FROM python:3.11-slim",
      "WORKDIR /app",
      "COPY requirements.txt .",
      "RUN pip install --no-cache-dir -r requirements.txt gunicorn",
      "COPY . .",
      "EXPOSE 8000",
      'CMD ["gunicorn", "-b", "0.0.0.0:8000", "app:app"]',
    ].join("\n"),
  },
  {
    id: "streamlit",
    group: "Python",
    label: "Python (Streamlit — Port 8501)",
    port: 8501,
    content: [
      "FROM python:3.11-slim",
      "WORKDIR /app",
      "COPY requirements.txt .",
      "RUN pip install --no-cache-dir -r requirements.txt",
      "COPY . .",
      "EXPOSE 8501",
      'CMD ["streamlit", "run", "app.py", "--server.address=0.0.0.0", "--server.port=8501"]',
    ].join("\n"),
  },
  {
    id: "python-generic",
    group: "Python",
    label: "Generic Python Script (Port 8000)",
    port: 8000,
    content: [
      "FROM python:3.11-slim",
      "WORKDIR /app",
      "COPY requirements.txt .",
      "RUN pip install --no-cache-dir -r requirements.txt",
      "COPY . .",
      "EXPOSE 8000",
      'CMD ["python", "app.py"]',
    ].join("\n"),
  },
  {
    id: "laravel",
    group: "PHP",
    label: "PHP (Laravel + Apache — Port 80)",
    port: 80,
    content: [
      "FROM php:8.3-apache",
      "RUN apt-get update && apt-get install -y git unzip libzip-dev && docker-php-ext-install pdo_mysql mbstring zip && a2enmod rewrite && rm -rf /var/lib/apt/lists/*",
      "COPY --from=composer:2 /usr/bin/composer /usr/bin/composer",
      "WORKDIR /var/www/html",
      "COPY . .",
      "RUN composer install --no-dev --optimize-autoloader",
      "RUN sed -ri -e 's!/var/www/html!/var/www/html/public!g' /etc/apache2/sites-available/*.conf /etc/apache2/apache2.conf",
      "EXPOSE 80",
    ].join("\n"),
  },
  {
    id: "php",
    group: "PHP",
    label: "Plain PHP (Apache — Port 80)",
    port: 80,
    content: ["FROM php:8.3-apache", "COPY . /var/www/html/", "EXPOSE 80"].join("\n"),
  },
  {
    id: "static",
    group: "Static",
    label: "Static HTML / CSS / JS (Nginx — Port 80)",
    port: 80,
    content: ["FROM nginx:alpine", "COPY . /usr/share/nginx/html", "EXPOSE 80"].join("\n"),
  },
  {
    id: "go",
    group: "Go / Rust / Compiled",
    label: "Go Binary (Multi-stage Alpine — Port 8080)",
    port: 8080,
    content: [
      "FROM golang:1.23-alpine AS builder",
      "WORKDIR /app",
      "COPY go.* ./",
      "RUN go mod download",
      "COPY . .",
      "RUN CGO_ENABLED=0 GOOS=linux go build -o /server .",
      "",
      "FROM alpine:latest",
      "RUN apk add --no-cache ca-certificates",
      "WORKDIR /app",
      "COPY --from=builder /server /app/server",
      "EXPOSE 8080",
      'CMD ["/app/server"]',
    ].join("\n"),
  },
  {
    id: "rust",
    group: "Go / Rust / Compiled",
    label: "Rust (Multi-stage Cargo — Port 8080)",
    port: 8080,
    content: [
      "FROM rust:1-slim AS builder",
      "WORKDIR /app",
      "COPY . .",
      "RUN cargo build --release",
      'RUN BIN=$(find /app/target/release -maxdepth 1 -type f -executable | head -n1) && cp "$BIN" /app/server',
      "",
      "FROM debian:bookworm-slim",
      "RUN apt-get update && apt-get install -y ca-certificates && rm -rf /var/lib/apt/lists/*",
      "WORKDIR /app",
      "COPY --from=builder /app/server /app/server",
      "EXPOSE 8080",
      'CMD ["/app/server"]',
    ].join("\n"),
  },
  {
    id: "java-maven",
    group: "Java / JVM",
    label: "Java / Spring Boot (Maven — Port 8080)",
    port: 8080,
    content: [
      "FROM maven:3.9-eclipse-temurin-21-alpine AS builder",
      "WORKDIR /app",
      "COPY pom.xml .",
      "COPY . .",
      "RUN mvn package -DskipTests",
      "",
      "FROM eclipse-temurin:21-jre-alpine",
      "WORKDIR /app",
      "COPY --from=builder /app/target/*.jar /app/app.jar",
      "EXPOSE 8080",
      'CMD ["java", "-jar", "/app/app.jar"]',
    ].join("\n"),
  },
  {
    id: "java-gradle",
    group: "Java / JVM",
    label: "Java / Spring Boot (Gradle — Port 8080)",
    port: 8080,
    content: [
      "FROM gradle:8-jdk21-alpine AS builder",
      "WORKDIR /app",
      "COPY . .",
      "RUN gradle bootJar --no-daemon -x test || gradle build --no-daemon -x test",
      "",
      "FROM eclipse-temurin:21-jre-alpine",
      "WORKDIR /app",
      "COPY --from=builder /app/build/libs/*.jar /app/app.jar",
      "EXPOSE 8080",
      'CMD ["java", "-jar", "/app/app.jar"]',
    ].join("\n"),
  },
  {
    id: "ruby",
    group: "Ruby / .NET / Elixir",
    label: "Ruby / Rails (ruby:3.3-slim — Port 3000)",
    port: 3000,
    content: [
      "FROM ruby:3.3-slim",
      "RUN apt-get update && apt-get install -y build-essential git libpq-dev && rm -rf /var/lib/apt/lists/*",
      "WORKDIR /app",
      "COPY Gemfile Gemfile.lock* ./",
      "RUN bundle install",
      "COPY . .",
      "EXPOSE 3000",
      'CMD ["bundle", "exec", "rails", "server", "-b", "0.0.0.0", "-p", "3000"]',
    ].join("\n"),
  },
  {
    id: "dotnet",
    group: "Ruby / .NET / Elixir",
    label: ".NET / C# (dotnet 8.0 — Port 8080)",
    port: 8080,
    content: [
      "FROM mcr.microsoft.com/dotnet/sdk:8.0 AS builder",
      "WORKDIR /app",
      "COPY . .",
      "RUN dotnet publish -c Release -o /out",
      "",
      "FROM mcr.microsoft.com/dotnet/aspnet:8.0",
      "WORKDIR /app",
      "COPY --from=builder /out .",
      "ENV ASPNETCORE_URLS=http://+:8080",
      "EXPOSE 8080",
      'CMD ["dotnet", "App.dll"]',
    ].join("\n"),
  },
  {
    id: "elixir",
    group: "Ruby / .NET / Elixir",
    label: "Elixir / Phoenix (elixir:1.17-alpine — Port 4000)",
    port: 4000,
    content: [
      "FROM elixir:1.17-alpine",
      "RUN apk add --no-cache build-base git",
      "WORKDIR /app",
      "RUN mix local.hex --force && mix local.rebar --force",
      "COPY mix.exs mix.lock* ./",
      "RUN mix deps.get && mix deps.compile",
      "COPY . .",
      "RUN mix compile",
      "EXPOSE 4000",
      'CMD ["mix", "phx.server"]',
    ].join("\n"),
  },
];

const TEMPLATE_GROUPS: Array<DockerfileTemplateOption["group"]> = [
  "JavaScript / TypeScript",
  "Python",
  "PHP",
  "Static",
  "Go / Rust / Compiled",
  "Java / JVM",
  "Ruby / .NET / Elixir",
];

export default function DockerfileTemplatePicker({
  customDockerfile,
  onChangeCustomDockerfile,
  onSuggestedPort,
  onSaveOverride,
  savingOverride = false,
  disabled = false,
}: {
  customDockerfile: string;
  onChangeCustomDockerfile: (next: string) => void;
  onSuggestedPort?: (port: number) => void;
  onSaveOverride?: () => void;
  savingOverride?: boolean;
  disabled?: boolean;
}) {
  const [selectedId, setSelectedId] = useState<string>("");
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    },
    [],
  );

  const selected = DOCKERFILE_TEMPLATES.find((tpl) => tpl.id === selectedId) ?? null;

  const handleSelectTemplate = (id: string) => {
    setSelectedId(id);
    const tpl = DOCKERFILE_TEMPLATES.find((item) => item.id === id);
    if (!tpl) return;
    onChangeCustomDockerfile(tpl.content);
    onSuggestedPort?.(tpl.port);
  };

  const handleAutoDetectDefault = () => {
    setSelectedId("");
    onChangeCustomDockerfile("");
  };

  const copyDockerfile = async () => {
    const text = customDockerfile.trim() ? customDockerfile : selected?.content || "";
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
    }
    setCopied(true);
    if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopied(false), 2_000);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-fg">
            <FileCode2 className="h-3.5 w-3.5 text-dim" />
            Dockerfile &amp; Template
          </span>
          <p className="mt-0.5 text-[10.5px] text-dim">
            Select a stack template to customize and deploy without committing a Dockerfile to GitHub.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleAutoDetectDefault}
            disabled={disabled || !customDockerfile.trim()}
            className="btn-ghost h-7 px-2 text-[10.5px] disabled:opacity-40"
          >
            <RotateCcw className="h-3 w-3" />
            Auto-Detect (Default)
          </button>
          <button
            type="button"
            onClick={() => void copyDockerfile()}
            disabled={disabled || (!customDockerfile.trim() && !selected)}
            className="btn-secondary h-7 px-2.5 text-[10.5px] disabled:opacity-40"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-accent" strokeWidth={1.5} /> : <Copy className="h-3.5 w-3.5" strokeWidth={1.5} />}
            {copied ? "Copied" : "Copy Dockerfile"}
          </button>
          {onSaveOverride ? (
            <button
              type="button"
              onClick={onSaveOverride}
              disabled={disabled || savingOverride}
              className="btn-primary h-7 px-2.5 text-[10.5px]"
            >
              {savingOverride ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Save className="h-3 w-3" />
              )}
              {savingOverride ? "Saving…" : "Save Override"}
            </button>
          ) : null}
        </div>
      </div>

      <select
        value={selectedId}
        onChange={(e) => handleSelectTemplate(e.target.value)}
        disabled={disabled}
        aria-label="Dockerfile Template Picker"
        className="input-field h-8 text-[11.5px]"
      >
        <option value="">Choose a template to load into editor…</option>
        {TEMPLATE_GROUPS.map((group) => (
          <optgroup key={group} label={group}>
            {DOCKERFILE_TEMPLATES.filter((tpl) => tpl.group === group).map((tpl) => (
              <option key={tpl.id} value={tpl.id}>
                {tpl.label}
              </option>
            ))}
          </optgroup>
        ))}
      </select>

      <textarea
        rows={7}
        value={customDockerfile}
        onChange={(e) => onChangeCustomDockerfile(e.target.value)}
        disabled={disabled}
        spellCheck={false}
        aria-label="Custom Dockerfile editor"
        placeholder="Auto-Detect active: DeployeDeck uses your repo's Dockerfile (case-insensitive) or auto-generates one for Next.js, Vite/React, Node.js, Python, PHP, Static HTML, Go, or Java. Pick a template above to customize."
        className="input-field min-h-[140px] bg-[#0a0b0d] py-2.5 font-mono text-[11px] leading-[1.6] text-fg"
      />
    </div>
  );
}
