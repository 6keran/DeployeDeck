import fs from "fs";
import fsp from "fs/promises";
import path from "path";

export interface DockerfileResolution {
  source: "repository" | "custom" | "auto-detected";
  label: string;
  detectedFramework: string;
  buildContext: string;
  dockerfilePath: string;
  dockerfileContent: string;
  containerPort: number;
  portNote: string | null;
  notes: string[];
}

export interface DockerfileValidationResult {
  valid: boolean;
  missingFiles: string[];
  reason: string | null;
}

export function validateRepositoryDockerfile(
  buildContext: string,
  dockerfileContent: string,
): DockerfileValidationResult {
  const missingSet = new Set<string>();
  const normalizedLines = dockerfileContent
    .replace(/\\\r?\n/g, " ")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));

  let rootEntries: string[] = [];
  try {
    rootEntries = fs.readdirSync(buildContext);
  } catch {
    rootEntries = [];
  }

  const copySources = normalizedLines
    .filter((line) => /^COPY\s+/i.test(line))
    .map((line) => line.replace(/^COPY\s+(?:--from=[^\s]+\s+)?/i, ""));

  const hasSubdirPackageCopy = copySources.some((args) => {
    const match = args.match(/([^\s]+\/package[^\s]*\.json)/i);
    if (!match?.[1]) return false;
    const subDir = path.dirname(match[1]);
    return fs.existsSync(path.join(buildContext, subDir, "package.json"));
  });

  const hasPackageJson =
    fs.existsSync(path.join(buildContext, "package.json")) || hasSubdirPackageCopy;
  const hasRequirementsTxt = rootEntries.some((f) => f.toLowerCase() === "requirements.txt");

  for (const line of normalizedLines) {
    if (
      /\b(?:npm\s+(?:install|ci)|yarn(?:\s+install|\s+add|\s*$|\s+--)|pnpm\s+(?:install|i))\b/i.test(
        line,
      ) &&
      !hasPackageJson
    ) {
      missingSet.add("package.json");
    }

    const pipMatch = line.match(
      /\bpip3?\s+install\b.*?(?:-r|--requirement)\s+([^\s"'\\]+)/i,
    );
    if (pipMatch?.[1]) {
      const reqTarget = pipMatch[1].trim();
      const targetExists =
        reqTarget.toLowerCase() === "requirements.txt"
          ? hasRequirementsTxt
          : fs.existsSync(path.join(buildContext, reqTarget));
      if (!targetExists) {
        missingSet.add(
          path.basename(reqTarget).toLowerCase() === "requirements.txt"
            ? "requirements.txt"
            : reqTarget,
        );
      }
    }
  }

  const missingFiles = [...missingSet];
  return {
    valid: missingFiles.length === 0,
    missingFiles,
    reason:
      missingFiles.length > 0
        ? `Repository Dockerfile appears incompatible (missing ${missingFiles.join("/")}) — falling back to Auto-Dockerfile detection.`
        : null,
  };
}

export function hasRootProjectFiles(dir: string): boolean {
  let entries: string[] = [];
  try {
    entries = fs.readdirSync(dir);
  } catch {
    return false;
  }

  const knownFiles = new Set([
    "package.json",
    "requirements.txt",
    "pyproject.toml",
    "index.html",
    "go.mod",
    "pom.xml",
    "build.gradle",
    "build.gradle.kts",
    "cargo.toml",
    "gemfile",
    "composer.json",
    "mix.exs",
    "deno.json",
    "deno.jsonc",
    "manage.py",
    "artisan",
    "server.js",
    "index.js",
    "app.js",
  ]);

  return entries.some((entry) => {
    const lower = entry.toLowerCase();
    if (knownFiles.has(lower)) return true;
    return (
      lower.endsWith(".py") ||
      lower.endsWith(".php") ||
      lower.endsWith(".html") ||
      lower.endsWith(".csproj") ||
      lower.endsWith(".sln")
    );
  });
}

export function detectFullStackMonorepo(
  rootContext: string,
): { frontendDir: string; backendDir: string } | null {
  let dirents: fs.Dirent[] = [];
  try {
    dirents = fs.readdirSync(rootContext, { withFileTypes: true });
  } catch {
    return null;
  }

  const dirs = dirents.filter((d) => d.isDirectory() && !d.name.startsWith(".")).map((d) => d.name);
  const findDirWithPkg = (candidates: string[]): string | null => {
    for (const candidate of candidates) {
      const match = dirs.find((d) => d.toLowerCase() === candidate);
      if (match && fs.existsSync(path.join(rootContext, match, "package.json"))) {
        return match;
      }
    }
    return null;
  };

  const frontendDir = findDirWithPkg(["client", "frontend", "web"]);
  const backendDir = findDirWithPkg(["server", "backend", "api"]);
  if (frontendDir && backendDir) {
    return { frontendDir, backendDir };
  }
  return null;
}

export function detectProjectSubfolder(
  rootContext: string,
): { subfolderPath: string; relativeName: string } | null {
  let dirents: fs.Dirent[] = [];
  try {
    dirents = fs.readdirSync(rootContext, { withFileTypes: true });
  } catch {
    return null;
  }

  const ignored = new Set(["node_modules", "__pycache__", "dist", "build", "target", "vendor"]);
  const subdirs = dirents
    .filter((d) => d.isDirectory() && !d.name.startsWith(".") && !ignored.has(d.name.toLowerCase()))
    .map((d) => d.name);

  const preferredOrder = ["frontend", "client", "app", "web", "src"];
  const orderedDirs: string[] = [];
  for (const pref of preferredOrder) {
    const match = subdirs.find((name) => name.toLowerCase() === pref);
    if (match) orderedDirs.push(match);
  }
  for (const name of subdirs) {
    if (!orderedDirs.includes(name)) orderedDirs.push(name);
  }

  for (const dirName of orderedDirs) {
    const full = path.join(rootContext, dirName);
    let children: string[] = [];
    try {
      children = fs.readdirSync(full);
    } catch {
      continue;
    }
    const hasCoreManifest = children.some((file) => {
      const lower = file.toLowerCase();
      return (
        lower === "package.json" ||
        lower === "requirements.txt" ||
        lower === "index.html" ||
        lower === "pyproject.toml" ||
        lower === "manage.py" ||
        lower === "go.mod" ||
        lower === "pom.xml" ||
        lower === "composer.json"
      );
    });
    if (hasCoreManifest) {
      return { subfolderPath: full, relativeName: dirName };
    }
  }

  return null;
}

export function findDockerfileCaseInsensitive(targetPath: string): string | null {
  if (fs.existsSync(targetPath) && fs.statSync(targetPath).isFile()) {
    return targetPath;
  }
  const dir = path.dirname(targetPath);
  const desired = path.basename(targetPath).toLowerCase();
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    return null;
  }
  for (const entry of fs.readdirSync(dir)) {
    if (entry.toLowerCase() === desired) {
      const candidate = path.join(dir, entry);
      try {
        if (fs.statSync(candidate).isFile()) {
          return candidate;
        }
      } catch {
        // Ignore unreadable entries.
      }
    }
  }
  return null;
}

export function detectContainerPortFromDockerfile(content: string): {
  port: number | null;
  source: "expose" | "nginx" | "apache" | "none";
} {
  let finalStageImage = "";
  let finalStageExposePort: number | null = null;
  let anyExposePort: number | null = null;

  for (const rawLine of content.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const fromMatch = trimmed.match(/^FROM\s+(?:--platform=[^\s]+\s+)?([^\s]+)/i);
    if (fromMatch) {
      finalStageImage = fromMatch[1] || "";
      finalStageExposePort = null;
      continue;
    }

    const exposeMatch = trimmed.match(/^EXPOSE\s+(.+)$/i);
    if (exposeMatch) {
      const tokens = exposeMatch[1].trim().split(/\s+/);
      for (const token of tokens) {
        const portPart = token.split("/")[0];
        if (/^\d+$/.test(portPart)) {
          const parsed = Number(portPart);
          if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 65535) {
            finalStageExposePort = parsed;
            anyExposePort = parsed;
            break;
          }
        }
      }
    }
  }

  if (finalStageExposePort !== null) {
    return { port: finalStageExposePort, source: "expose" };
  }
  if (/(?:^|\/)nginx(?::|@|$)/i.test(finalStageImage)) {
    return { port: 80, source: "nginx" };
  }
  if (/^php:.*-apache/i.test(finalStageImage)) {
    return { port: 80, source: "apache" };
  }
  if (anyExposePort !== null) {
    return { port: anyExposePort, source: "expose" };
  }
  return { port: null, source: "none" };
}

function readTextNormalized(filePath: string): string {
  const buf = fs.readFileSync(filePath);
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return buf.subarray(2).toString("utf16le");
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const swapped = Buffer.from(buf.subarray(2));
    swapped.swap16();
    return swapped.toString("utf16le");
  }
  const utf8 = buf.toString("utf8");
  return utf8.charCodeAt(0) === 0xfeff ? utf8.slice(1) : utf8;
}

function detectPythonDbInit(
  buildContext: string,
  preferredEntry?: string,
): { runLines: string[]; notes: string[] } {
  const runLines: string[] = [];
  const notes: string[] = [];

  const standaloneScripts = ["init_db.py", "create_db.py", "setup_db.py"];
  const matchedScripts = new Set<string>();

  for (const script of standaloneScripts) {
    const scriptPath = path.join(buildContext, script);
    if (fs.existsSync(scriptPath) && fs.statSync(scriptPath).isFile()) {
      matchedScripts.add(script);
      runLines.push(`RUN python ${script}`);
      notes.push(
        `Auto-detected standalone DB init script ${script} — adding DB initialization step to Dockerfile`,
      );
    }
  }

  const entryCandidates = [preferredEntry, "app.py", "main.py"].filter(
    (item): item is string => Boolean(item && !matchedScripts.has(item)),
  );
  const seenEntries = new Set<string>();
  const dbInitRegex = /^\s*def\s+(init_db|initialize_db|create_tables|create_db|setup_db)\s*\(/m;

  for (const entryFile of entryCandidates) {
    if (seenEntries.has(entryFile)) continue;
    seenEntries.add(entryFile);
    const fullPath = path.join(buildContext, entryFile);
    if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) continue;

    try {
      const content = readTextNormalized(fullPath);
      const match = content.match(dbInitRegex);
      if (match?.[1]) {
        const mod = entryFile.replace(/\.py$/i, "");
        if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(mod)) {
          const funcName = match[1];
          runLines.push(`RUN python -c "import ${mod}; ${mod}.${funcName}()"`);
          notes.push(
            `Auto-detected ${funcName}() in ${entryFile} — adding DB initialization step to Dockerfile`,
          );
          break;
        }
      }
    } catch {
      // Ignore unreadable Python entry files.
    }
  }

  return { runLines, notes };
}

function findDjangoWsgiTarget(buildContext: string): string | null {
  try {
    const entries = fs.readdirSync(buildContext, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
      const wsgiPath = path.join(buildContext, entry.name, "wsgi.py");
      if (fs.existsSync(wsgiPath) && fs.statSync(wsgiPath).isFile()) {
        return `${entry.name}.wsgi:application`;
      }
    }
  } catch {
    // Ignore directory read errors.
  }
  return null;
}

function detectNodePackageManager(buildContext: string): {
  name: "pnpm" | "yarn" | "bun" | "npm";
  installCmd: string;
  prodInstallCmd: string;
  buildCmd: string;
  startCmd: string[];
} {
  if (fs.existsSync(path.join(buildContext, "pnpm-lock.yaml"))) {
    return {
      name: "pnpm",
      installCmd: "corepack enable && pnpm install --frozen-lockfile || pnpm install",
      prodInstallCmd: "corepack enable && pnpm install --prod --frozen-lockfile || pnpm install --prod",
      buildCmd: "pnpm run build",
      startCmd: ["pnpm", "start"],
    };
  }
  if (fs.existsSync(path.join(buildContext, "yarn.lock"))) {
    return {
      name: "yarn",
      installCmd: "yarn install --frozen-lockfile || yarn install",
      prodInstallCmd: "yarn install --production --frozen-lockfile || yarn install --production",
      buildCmd: "yarn build",
      startCmd: ["yarn", "start"],
    };
  }
  if (
    fs.existsSync(path.join(buildContext, "bun.lockb")) ||
    fs.existsSync(path.join(buildContext, "bun.lock"))
  ) {
    return {
      name: "bun",
      installCmd: "bun install",
      prodInstallCmd: "bun install --production",
      buildCmd: "bun run build",
      startCmd: ["bun", "run", "start"],
    };
  }
  return {
    name: "npm",
    installCmd: "npm ci || npm install",
    prodInstallCmd: "npm ci --omit=dev || npm install --omit=dev",
    buildCmd: "npm run build",
    startCmd: ["npm", "start"],
  };
}

function detectJsOrTsStack(buildContext: string): {
  label: string;
  framework: string;
  dockerfile: string;
  containerPort: number;
  notes?: string[];
} | null {
  const pkgPath = path.join(buildContext, "package.json");
  const hasPkg = fs.existsSync(pkgPath);
  const pm = detectNodePackageManager(buildContext);

  // Deno
  if (
    fs.existsSync(path.join(buildContext, "deno.json")) ||
    fs.existsSync(path.join(buildContext, "deno.jsonc"))
  ) {
    const entryCandidates = ["main.ts", "server.ts", "mod.ts", "index.ts", "app.ts", "main.js"];
    const entry =
      entryCandidates.find((name) => fs.existsSync(path.join(buildContext, name))) || "main.ts";
    return {
      label: "Deno",
      framework: "Auto-detected (Deno)",
      containerPort: 8000,
      dockerfile: [
        "FROM denoland/deno:alpine",
        "WORKDIR /app",
        "COPY . .",
        `RUN deno cache ${entry} || true`,
        "ENV PORT=8000",
        "EXPOSE 8000",
        `CMD ["run", "--allow-net", "--allow-env", "--allow-read", "${entry}"]`,
      ].join("\n"),
    };
  }

  if (hasPkg) {
    let pkg: {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
      scripts?: Record<string, string>;
      main?: string;
    } = {};
    try {
      pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as typeof pkg;
    } catch {
      pkg = {};
    }
    const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };

    // Next.js
    if (deps.next) {
      const baseImage = pm.name === "bun" ? "oven/bun:1-alpine" : "node:22-alpine";
      return {
        label: "Next.js",
        framework: "Auto-detected (Next.js)",
        containerPort: 3000,
        dockerfile: [
          `FROM ${baseImage}`,
          "WORKDIR /app",
          "COPY package*.json ./",
          `RUN ${pm.installCmd}`,
          "COPY . .",
          "COPY .env* ./",
          `RUN ${pm.buildCmd}`,
          "ENV HOSTNAME=0.0.0.0 PORT=3000",
          "EXPOSE 3000",
          `CMD ${JSON.stringify(pm.startCmd)}`,
        ].join("\n"),
      };
    }

    // Check SvelteKit Static Adapter before SSR
    if (deps["@sveltejs/kit"]) {
      let svelteConfigText = "";
      for (const cfg of ["svelte.config.js", "svelte.config.ts", "svelte.config.mjs"]) {
        const cfgPath = path.join(buildContext, cfg);
        if (fs.existsSync(cfgPath) && fs.statSync(cfgPath).isFile()) {
          try {
            svelteConfigText += `\n${readTextNormalized(cfgPath)}`;
          } catch {
            // Ignore unreadable svelte config.
          }
        }
      }
      if (
        deps["@sveltejs/adapter-static"] ||
        svelteConfigText.includes("@sveltejs/adapter-static")
      ) {
        const builderImage = pm.name === "bun" ? "oven/bun:1-alpine" : "node:22-alpine";
        return {
          label: "SvelteKit (Static)",
          framework: "Auto-detected (SvelteKit (Static))",
          containerPort: 80,
          dockerfile: [
            `FROM ${builderImage} AS builder`,
            "WORKDIR /app",
            "COPY . .",
            `RUN ${pm.installCmd}`,
            `RUN ${pm.buildCmd}`,
            "",
            "FROM nginx:alpine",
            "COPY --from=builder /app/build /usr/share/nginx/html",
            "RUN printf 'server {\\n  listen 80;\\n  root /usr/share/nginx/html;\\n  index index.html;\\n  location / {\\n    try_files $uri $uri/ $uri.html /index.html;\\n  }\\n}\\n' > /etc/nginx/conf.d/default.conf",
            "EXPOSE 80",
          ].join("\n"),
        };
      }
    }

    // Astro Static (when no SSR adapter is installed)
    if (
      deps.astro &&
      !deps["@astrojs/node"] &&
      !deps["@astrojs/vercel"] &&
      !deps["@astrojs/netlify"] &&
      !deps["@astrojs/cloudflare"] &&
      !pkg.scripts?.start
    ) {
      const builderImage = pm.name === "bun" ? "oven/bun:1-alpine" : "node:22-alpine";
      return {
        label: "Astro (Static)",
        framework: "Auto-detected (Astro (Static))",
        containerPort: 80,
        dockerfile: [
          `FROM ${builderImage} AS builder`,
          "WORKDIR /app",
          "COPY package*.json ./",
          `RUN ${pm.installCmd}`,
          "COPY . .",
          "COPY .env* ./",
          `RUN ${pm.buildCmd}`,
          "",
          "FROM nginx:alpine",
          "COPY --from=builder /app/dist /usr/share/nginx/html",
          "RUN printf 'server {\\n  listen 80;\\n  root /usr/share/nginx/html;\\n  index index.html;\\n  location / {\\n    try_files $uri $uri/ $uri.html /index.html;\\n  }\\n}\\n' > /etc/nginx/conf.d/default.conf",
          "EXPOSE 80",
        ].join("\n"),
      };
    }

    // Nuxt / SvelteKit / Remix / Astro SSR
    if (
      deps.nuxt ||
      deps["@sveltejs/kit"] ||
      deps["@remix-run/node"] ||
      deps["@remix-run/serve"] ||
      deps.astro
    ) {
      const ssrLabel = deps.nuxt
        ? "Nuxt"
        : deps["@sveltejs/kit"]
          ? "SvelteKit"
          : deps.astro
            ? "Astro"
            : "Remix";
      const baseImage = pm.name === "bun" ? "oven/bun:1-alpine" : "node:22-alpine";
      const runCmd = pkg.scripts?.start
        ? `CMD ${JSON.stringify(pm.startCmd)}`
        : deps.nuxt
          ? 'CMD ["node", ".output/server/index.mjs"]'
          : deps["@sveltejs/kit"]
            ? 'CMD ["node", "build"]'
            : deps.astro
              ? 'CMD ["sh", "-c", "if [ -f dist/server/entry.mjs ]; then node dist/server/entry.mjs; else npm run preview -- --host 0.0.0.0 --port 3000; fi"]'
              : `CMD ${JSON.stringify(pm.startCmd)}`;
      return {
        label: `${ssrLabel} (SSR)`,
        framework: `Auto-detected (${ssrLabel})`,
        containerPort: 3000,
        dockerfile: [
          `FROM ${baseImage}`,
          "WORKDIR /app",
          "COPY . .",
          `RUN ${pm.installCmd}`,
          `RUN ${pm.buildCmd}`,
          "ENV HOST=0.0.0.0 PORT=3000 NITRO_HOST=0.0.0.0 NITRO_PORT=3000",
          "EXPOSE 3000",
          runCmd,
        ].join("\n"),
      };
    }

    // React / Vite / Vue / Angular / CRA SPA
    if (
      deps.vite ||
      deps["react-scripts"] ||
      deps["@angular/core"] ||
      deps["@angular/cli"] ||
      deps["@vue/cli-service"]
    ) {
      const outDir = deps["react-scripts"] ? "build" : "dist";
      const label = deps.vite
        ? "Vite / React SPA"
        : deps["react-scripts"]
          ? "React SPA"
          : deps["@angular/core"] || deps["@angular/cli"]
            ? "Angular SPA"
            : "Vue SPA";
      const builderImage = pm.name === "bun" ? "oven/bun:1-alpine" : "node:22-alpine";
      return {
        label,
        framework: `Auto-detected (${label})`,
        containerPort: 80,
        dockerfile: [
          `FROM ${builderImage} AS builder`,
          "WORKDIR /app",
          "COPY package*.json ./",
          `RUN ${pm.installCmd}`,
          "COPY . .",
          "COPY .env* ./",
          `RUN ${pm.buildCmd}`,
          "RUN if [ -d /app/dist ] && [ -n \"$(find /app/dist -maxdepth 2 -type d -name browser 2>/dev/null)\" ]; then B=$(find /app/dist -maxdepth 2 -type d -name browser | head -n1); mkdir -p /app/spa-out && cp -r \"$B\"/. /app/spa-out/; elif [ -d /app/" +
            outDir +
            " ]; then cp -r /app/" +
            outDir +
            " /app/spa-out; fi",
          "",
          "FROM nginx:alpine",
          "COPY --from=builder /app/spa-out /usr/share/nginx/html",
          "RUN printf 'server {\\n  listen 80;\\n  root /usr/share/nginx/html;\\n  index index.html;\\n  location / {\\n    try_files $uri $uri/ /index.html;\\n  }\\n}\\n' > /etc/nginx/conf.d/default.conf",
          "EXPOSE 80",
        ].join("\n"),
      };
    }

    // Bun runtime app
    if (pm.name === "bun") {
      const entry =
        ["server.ts", "index.ts", "app.ts", "server.js", "index.js"].find((f) =>
          fs.existsSync(path.join(buildContext, f)),
        ) || "index.ts";
      const cmd = pkg.scripts?.start ? 'CMD ["bun", "run", "start"]' : `CMD ["bun", "run", "${entry}"]`;
      return {
        label: "Bun",
        framework: "Auto-detected (Bun)",
        containerPort: 3000,
        dockerfile: [
          "FROM oven/bun:1-alpine",
          "WORKDIR /app",
          "COPY . .",
          "RUN bun install",
          "ENV HOST=0.0.0.0 PORT=3000",
          "EXPOSE 3000",
          cmd,
        ].join("\n"),
      };
    }

    // Node.js / Express / NestJS / Fastify
    const jsEntry = ["server.js", "index.js", "app.js"].find((f) =>
      fs.existsSync(path.join(buildContext, f)),
    );
    const isNest = Boolean(deps["@nestjs/core"]);
    if (pkg.scripts?.start || isNest || deps.express || deps.fastify || jsEntry) {
      const label = isNest
        ? "NestJS"
        : deps.fastify
          ? "Fastify / Node.js"
          : deps.express
            ? "Express / Node.js"
            : "Node.js";
      const cmd = pkg.scripts?.start
        ? `CMD ${JSON.stringify(pm.startCmd)}`
        : isNest && pkg.scripts?.["start:prod"]
          ? `CMD ["${pm.name}", "run", "start:prod"]`
          : `CMD ["node", "${jsEntry || pkg.main || "index.js"}"]`;
      const hasBuild = Boolean(pkg.scripts?.build);
      const lines = [
        "FROM node:22-alpine",
        "WORKDIR /app",
        "COPY package*.json ./",
        `RUN ${isNest || hasBuild ? pm.installCmd : pm.prodInstallCmd}`,
        "COPY . .",
      ];
      if (hasBuild) {
        lines.push(`RUN ${pm.buildCmd}`);
      }
      lines.push("ENV HOST=0.0.0.0 PORT=3000", "EXPOSE 3000", cmd);
      return {
        label,
        framework: `Auto-detected (${label})`,
        containerPort: 3000,
        dockerfile: lines.join("\n"),
      };
    }
  } else {
    const jsEntry = ["server.js", "index.js", "app.js"].find((f) =>
      fs.existsSync(path.join(buildContext, f)),
    );
    if (jsEntry) {
      return {
        label: "Node.js",
        framework: "Auto-detected (Node.js)",
        containerPort: 3000,
        dockerfile: [
          "FROM node:22-alpine",
          "WORKDIR /app",
          "COPY . .",
          "ENV HOST=0.0.0.0 PORT=3000",
          "EXPOSE 3000",
          `CMD ["node", "${jsEntry}"]`,
        ].join("\n"),
      };
    }
  }

  return null;
}

function detectFullStackMonorepoDockerfile(buildContext: string): {
  label: string;
  framework: string;
  dockerfile: string;
  containerPort: number;
  notes?: string[];
} | null {
  const monorepo = detectFullStackMonorepo(buildContext);
  if (!monorepo) return null;

  // If root itself is already a standalone Next.js/Vite/React app (not a monorepo coordinator), let JS/TS stack handle it.
  const rootPkgPath = path.join(buildContext, "package.json");
  if (fs.existsSync(rootPkgPath)) {
    try {
      const rootPkg = JSON.parse(readTextNormalized(rootPkgPath)) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      const rootDeps = { ...(rootPkg.dependencies || {}), ...(rootPkg.devDependencies || {}) };
      if (
        rootDeps.next ||
        rootDeps.vite ||
        rootDeps["react-scripts"] ||
        rootDeps["@sveltejs/kit"] ||
        rootDeps.nuxt
      ) {
        return null;
      }
    } catch {
      // Ignore unreadable root package.json.
    }
  }

  const { frontendDir, backendDir } = monorepo;
  const backendAbs = path.join(buildContext, backendDir);
  let backendPkg: { main?: string; scripts?: Record<string, string> } = {};
  try {
    backendPkg = JSON.parse(readTextNormalized(path.join(backendAbs, "package.json"))) as typeof backendPkg;
  } catch {
    backendPkg = {};
  }

  const backendEntry =
    ["index.js", "server.js", "app.js"].find((f) => fs.existsSync(path.join(backendAbs, f))) ||
    (backendPkg.main && fs.existsSync(path.join(backendAbs, backendPkg.main))
      ? backendPkg.main.replace(/^\.\//, "")
      : null) ||
    "index.js";

  const backendStartCmd = backendPkg.scripts?.start
    ? "PORT=4000 npm start"
    : `PORT=4000 node /app/server/${backendEntry}`;

  const nginxConf = [
    "server {",
    "    listen 80;",
    "    root /usr/share/nginx/html;",
    "    index index.html;",
    "",
    "    location /socket.io/ {",
    "        proxy_pass http://127.0.0.1:4000;",
    "        proxy_http_version 1.1;",
    "        proxy_set_header Upgrade $http_upgrade;",
    '        proxy_set_header Connection "upgrade";',
    "        proxy_set_header Host $host;",
    "        proxy_set_header X-Real-IP $remote_addr;",
    "        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;",
    "    }",
    "",
    "    location /api/ {",
    "        proxy_pass http://127.0.0.1:4000;",
    "        proxy_http_version 1.1;",
    "        proxy_set_header Host $host;",
    "        proxy_set_header X-Real-IP $remote_addr;",
    "        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;",
    "    }",
    "",
    "    location / {",
    "        try_files $uri $uri/ /index.html;",
    "    }",
    "}",
  ].join("\\n");

  const lines = [
    "FROM node:22-alpine AS frontend-builder",
    "WORKDIR /app/frontend",
    `COPY ${frontendDir}/package*.json ./`,
    "RUN npm ci || npm install",
    `COPY ${frontendDir}/ .`,
    "COPY .env* ./",
    "RUN npm run build",
    'RUN mkdir -p /app/frontend-out && if [ -d /app/frontend/dist ]; then cp -r /app/frontend/dist/. /app/frontend-out/; elif [ -d /app/frontend/build ]; then cp -r /app/frontend/build/. /app/frontend-out/; else echo "Missing frontend dist/ or build/ directory" >&2; exit 1; fi',
    "",
    "FROM node:22-alpine",
    "RUN apk add --no-cache nginx && mkdir -p /run/nginx /etc/nginx/http.d",
    "WORKDIR /app/server",
    `COPY ${backendDir}/package*.json ./`,
    "RUN npm ci || npm install",
    `COPY ${backendDir}/ .`,
  ];

  if (backendPkg.scripts?.build) {
    lines.push("RUN npm run build");
  }

  lines.push(
    "COPY --from=frontend-builder /app/frontend-out /usr/share/nginx/html",
    `RUN printf '${nginxConf}\\n' > /etc/nginx/http.d/default.conf`,
    "ENV PORT=4000",
    "EXPOSE 80",
    `CMD ["sh", "-c", "${backendStartCmd} & nginx -g 'daemon off;'"]`,
  );

  return {
    label: "Full-Stack Monorepo (Client + Server)",
    framework: "Auto-detected (Full-Stack Monorepo (Client + Server))",
    containerPort: 80,
    dockerfile: lines.join("\n"),
    notes: [
      `Auto-detected split monorepo (${frontendDir}/ + ${backendDir}/) — building frontend into Nginx and running backend on port 4000.`,
    ],
  };
}

export function generateFrameworkDockerfile(buildContext: string): {
  label: string;
  framework: string;
  dockerfile: string;
  containerPort: number;
  notes?: string[];
} {
  const monorepoResult = detectFullStackMonorepoDockerfile(buildContext);
  if (monorepoResult) return monorepoResult;

  // Python (Django, FastAPI, Flask, Streamlit, CLI, Generic)
  const rootEntries = fs.readdirSync(buildContext);
  const reqFileName = rootEntries.find((f) => f.toLowerCase() === "requirements.txt") || null;
  const reqTxtPath = reqFileName ? path.join(buildContext, reqFileName) : null;
  const pyprojectFileName = rootEntries.find((f) => f.toLowerCase() === "pyproject.toml") || null;
  const pyprojectPath = pyprojectFileName ? path.join(buildContext, pyprojectFileName) : null;
  const hasReqTxt = Boolean(reqTxtPath && fs.statSync(reqTxtPath).isFile());
  const hasPyproject = Boolean(pyprojectPath && fs.statSync(pyprojectPath).isFile());
  const pyEntry =
    ["main.py", "app.py", "streamlit_app.py", "server.py"].find((f) =>
      fs.existsSync(path.join(buildContext, f)),
    ) || rootEntries.find((f) => f.toLowerCase().endsWith(".py") && f !== "manage.py");
  const hasManagePy = fs.existsSync(path.join(buildContext, "manage.py"));

  if (hasReqTxt || hasPyproject || pyEntry || hasManagePy) {
    const reqLower = hasReqTxt && reqTxtPath ? readTextNormalized(reqTxtPath).toLowerCase() : "";
    const pyprojectLower =
      hasPyproject && pyprojectPath ? readTextNormalized(pyprojectPath).toLowerCase() : "";
    const depText = `${reqLower}\n${pyprojectLower}`.toLowerCase();

    const appFirst =
      ["app.py", "main.py", "server.py"].find((f) =>
        fs.existsSync(path.join(buildContext, f)),
      ) || pyEntry || "app.py";
    const mainFirst =
      ["main.py", "app.py", "server.py"].find((f) =>
        fs.existsSync(path.join(buildContext, f)),
      ) || pyEntry || "main.py";

    let label = "Python";
    let port = 8000;
    let cmd = `CMD ["python", "${appFirst}"]`;
    let preferredEntry = appFirst;
    let isDjango = false;
    let isPythonCli = false;
    const extraInstalls: string[] = [];
    const extraNotes: string[] = [];

    if (depText.includes("django") || hasManagePy) {
      isDjango = true;
      label = "Python (Django)";
      const wsgiTarget = findDjangoWsgiTarget(buildContext);
      if (wsgiTarget) {
        extraInstalls.push("gunicorn");
        cmd = hasManagePy
          ? `CMD ["sh", "-c", "python manage.py migrate --noinput || true; gunicorn -b 0.0.0.0:8000 ${wsgiTarget}"]`
          : `CMD ["gunicorn", "-b", "0.0.0.0:8000", "${wsgiTarget}"]`;
      } else {
        cmd =
          'CMD ["sh", "-c", "python manage.py migrate --noinput || true; python manage.py runserver 0.0.0.0:8000"]';
      }
    } else if (depText.includes("streamlit")) {
      label = "Python (Streamlit)";
      port = 8501;
      const stFile =
        ["app.py", "streamlit_app.py", "main.py"].find((f) =>
          fs.existsSync(path.join(buildContext, f)),
        ) || appFirst;
      preferredEntry = stFile;
      cmd = `CMD ["streamlit", "run", "${stFile}", "--server.address=0.0.0.0", "--server.port=8501"]`;
    } else if (depText.includes("fastapi") || depText.includes("uvicorn")) {
      label = "Python (FastAPI)";
      preferredEntry = mainFirst;
      const mod = mainFirst.replace(/\.py$/i, "");
      extraInstalls.push("uvicorn");
      cmd = `CMD ["uvicorn", "${mod}:app", "--host", "0.0.0.0", "--port", "8000"]`;
    } else if (depText.includes("flask") || depText.includes("gunicorn")) {
      label = "Python (Flask)";
      preferredEntry = appFirst;
      const mod = appFirst.replace(/\.py$/i, "");
      extraInstalls.push("gunicorn");
      cmd = `CMD ["gunicorn", "-b", "0.0.0.0:8000", "${mod}:app"]`;
    } else {
      const hasWebDep = /\b(?:flask|fastapi|django|http\.server|aiohttp|tornado)\b/i.test(depText);
      const cliCandidates = [...new Set(["main.py", "app.py", pyEntry].filter(Boolean))] as string[];
      for (const candidate of cliCandidates) {
        const candidatePath = path.join(buildContext, candidate);
        if (!fs.existsSync(candidatePath) || !fs.statSync(candidatePath).isFile()) continue;
        try {
          const entryContent = readTextNormalized(candidatePath);
          const importsWebFramework =
            /\b(?:from|import)\s+(?:flask|fastapi|django|http\.server|aiohttp|tornado)\b/i.test(
              entryContent,
            );
          if (!hasWebDep && !importsWebFramework && /\binput\s*\(/.test(entryContent)) {
            isPythonCli = true;
            label = "Python (CLI)";
            port = 7681;
            preferredEntry = candidate;
            cmd = `CMD ["ttyd", "-W", "-p", "7681", "python", "-u", "${candidate}"]`;
            extraNotes.push(
              "Auto-detected Python (CLI) — wrapping with ttyd web terminal on port 7681",
            );
            break;
          }
        } catch {
          // Ignore unreadable candidate file.
        }
      }
    }

    const dbInit = detectPythonDbInit(buildContext, preferredEntry);
    const notes = [...extraNotes, ...dbInit.notes];

    const lines = ["FROM python:3.11-slim", "WORKDIR /app"];
    if (isPythonCli) {
      lines.push(
        'RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates && rm -rf /var/lib/apt/lists/* && ARCH=$(uname -m) && if [ "$ARCH" = "aarch64" ] || [ "$ARCH" = "arm64" ]; then BIN="ttyd.aarch64"; else BIN="ttyd.x86_64"; fi && curl -fsSL "https://github.com/tsl0922/ttyd/releases/latest/download/${BIN}" -o /usr/local/bin/ttyd && chmod +x /usr/local/bin/ttyd',
      );
    }
    const uniqueExtras = [...new Set(extraInstalls)];
    if (hasReqTxt && reqFileName) {
      lines.push(`COPY ${reqFileName} .`);
      const extraSuffix = uniqueExtras.length > 0 ? ` ${uniqueExtras.join(" ")}` : "";
      lines.push(`RUN pip install --no-cache-dir -r ${reqFileName}${extraSuffix}`);
    } else if (uniqueExtras.length > 0) {
      lines.push(`RUN pip install --no-cache-dir ${uniqueExtras.join(" ")}`);
    }
    lines.push("COPY . .");
    if (hasPyproject && !hasReqTxt) {
      lines.push("RUN pip install --no-cache-dir .");
    }
    for (const dbLine of dbInit.runLines) {
      lines.push(dbLine);
    }
    if (isDjango && hasManagePy) {
      lines.push("RUN python manage.py collectstatic --noinput || true");
      notes.push(
        "Auto-detected Django manage.py — running migrate on container startup and collectstatic during build",
      );
    }
    lines.push(`EXPOSE ${port}`, cmd);

    return {
      label,
      framework: `Auto-detected (${label})`,
      containerPort: port,
      dockerfile: lines.join("\n"),
      notes,
    };
  }

  // Java / Kotlin (Maven or Gradle)
  if (fs.existsSync(path.join(buildContext, "pom.xml"))) {
    return {
      label: "Java / Maven",
      framework: "Auto-detected (Java / Maven)",
      containerPort: 8080,
      dockerfile: [
        "FROM maven:3.9-eclipse-temurin-21 AS builder",
        "WORKDIR /app",
        "COPY . .",
        "RUN mvn clean package -DskipTests",
        "",
        "FROM eclipse-temurin:21-jre-alpine",
        "WORKDIR /app",
        "COPY --from=builder /app/target/*.jar /app/app.jar",
        "EXPOSE 8080",
        'CMD ["java", "-Dserver.port=8080", "-jar", "/app/app.jar"]',
      ].join("\n"),
    };
  }

  if (
    fs.existsSync(path.join(buildContext, "build.gradle")) ||
    fs.existsSync(path.join(buildContext, "build.gradle.kts"))
  ) {
    return {
      label: "Java / Gradle",
      framework: "Auto-detected (Java / Gradle)",
      containerPort: 8080,
      dockerfile: [
        "FROM gradle:8-jdk21 AS builder",
        "WORKDIR /app",
        "COPY . .",
        "RUN gradle bootJar --no-daemon || gradle build -x test --no-daemon",
        "",
        "FROM eclipse-temurin:21-jre-alpine",
        "WORKDIR /app",
        "COPY --from=builder /app/build/libs/*.jar /app/app.jar",
        "EXPOSE 8080",
        'CMD ["java", "-Dserver.port=8080", "-jar", "/app/app.jar"]',
      ].join("\n"),
    };
  }

  // Go
  if (fs.existsSync(path.join(buildContext, "go.mod"))) {
    return {
      label: "Go",
      framework: "Auto-detected (Go)",
      containerPort: 8080,
      dockerfile: [
        "FROM golang:1.22-alpine AS builder",
        "ENV GOTOOLCHAIN=auto",
        "WORKDIR /app",
        "COPY go.* ./",
        "RUN go mod download",
        "COPY . .",
        "RUN CGO_ENABLED=0 GOOS=linux go build -o /app/server .",
        "",
        "FROM alpine:latest",
        "RUN apk add --no-cache ca-certificates",
        "WORKDIR /app",
        "COPY --from=builder /app/server /app/server",
        "ENV PORT=8080",
        "EXPOSE 8080",
        'CMD ["/app/server"]',
      ].join("\n"),
    };
  }

  // Rust
  const cargoTomlPath = path.join(buildContext, "Cargo.toml");
  if (fs.existsSync(cargoTomlPath)) {
    let binName = "";
    try {
      const cargo = fs.readFileSync(cargoTomlPath, "utf8");
      const nameMatch = cargo.match(/^\s*name\s*=\s*["']([^"']+)["']/m);
      if (nameMatch?.[1]) binName = nameMatch[1];
    } catch {
      binName = "";
    }
    return {
      label: "Rust",
      framework: "Auto-detected (Rust)",
      containerPort: 8080,
      dockerfile: [
        "FROM rust:1.80-slim AS builder",
        "WORKDIR /app",
        "COPY . .",
        "RUN cargo build --release",
        binName
          ? `RUN cp /app/target/release/${binName} /app/server`
          : 'RUN BIN=$(find /app/target/release -maxdepth 1 -type f -executable | head -n1) && cp "$BIN" /app/server',
        "",
        "FROM debian:bookworm-slim",
        "RUN apt-get update && apt-get install -y ca-certificates && rm -rf /var/lib/apt/lists/*",
        "WORKDIR /app",
        "COPY --from=builder /app/server /app/server",
        "ENV HOST=0.0.0.0 PORT=8080",
        "EXPOSE 8080",
        'CMD ["/app/server"]',
      ].join("\n"),
    };
  }

  // PHP (Laravel / Plain PHP + Composer)
  const hasArtisan = fs.existsSync(path.join(buildContext, "artisan"));
  const hasComposer = fs.existsSync(path.join(buildContext, "composer.json"));
  const hasPhp =
    hasComposer ||
    fs.existsSync(path.join(buildContext, "index.php")) ||
    rootEntries.some((f) => f.toLowerCase().endsWith(".php"));

  if (hasArtisan && hasComposer) {
    return {
      label: "PHP (Laravel)",
      framework: "Auto-detected (Laravel)",
      containerPort: 80,
      dockerfile: [
        "FROM php:8.3-apache",
        "RUN apt-get update && apt-get install -y git unzip libzip-dev && docker-php-ext-install pdo_mysql mbstring zip && a2enmod rewrite && rm -rf /var/lib/apt/lists/*",
        "COPY --from=composer:2 /usr/bin/composer /usr/bin/composer",
        "WORKDIR /var/www/html",
        "COPY . .",
        "RUN composer install --no-dev --optimize-autoloader",
        "RUN sed -ri -e 's!/var/www/html!/var/www/html/public!g' /etc/apache2/sites-available/*.conf /etc/apache2/apache2.conf",
        "EXPOSE 80",
      ].join("\n"),
    };
  }

  if (hasPhp) {
    const lines = ["FROM php:8.3-apache"];
    if (hasComposer) {
      lines.push(
        "RUN apt-get update && apt-get install -y git unzip libzip-dev && docker-php-ext-install zip && rm -rf /var/lib/apt/lists/*",
        "COPY --from=composer:2 /usr/bin/composer /usr/bin/composer",
        "WORKDIR /var/www/html",
        "COPY . .",
        "RUN composer install --no-dev --optimize-autoloader",
      );
    } else {
      lines.push("COPY . /var/www/html/");
    }
    lines.push("EXPOSE 80");
    return {
      label: "PHP",
      framework: "Auto-detected (PHP)",
      containerPort: 80,
      dockerfile: lines.join("\n"),
    };
  }

  // Node.js / JS / TS Frameworks (package.json, Deno, JS entry)
  const jsResult = detectJsOrTsStack(buildContext);
  if (jsResult) return jsResult;

  // Ruby / Rails
  const gemfilePath = path.join(buildContext, "Gemfile");
  if (fs.existsSync(gemfilePath)) {
    let isRails = fs.existsSync(path.join(buildContext, "config", "application.rb"));
    try {
      if (fs.readFileSync(gemfilePath, "utf8").toLowerCase().includes("rails")) isRails = true;
    } catch {
      // Ignore read errors.
    }
    const cmd = isRails
      ? 'CMD ["bundle", "exec", "rails", "server", "-b", "0.0.0.0", "-p", "3000"]'
      : 'CMD ["bundle", "exec", "rackup", "-o", "0.0.0.0", "-p", "3000"]';
    return {
      label: isRails ? "Ruby on Rails" : "Ruby",
      framework: isRails ? "Auto-detected (Rails)" : "Auto-detected (Ruby)",
      containerPort: 3000,
      dockerfile: [
        "FROM ruby:3.3-slim",
        "RUN apt-get update && apt-get install -y build-essential libyaml-dev && rm -rf /var/lib/apt/lists/*",
        "WORKDIR /app",
        "COPY Gemfile* ./",
        "RUN bundle install",
        "COPY . .",
        "ENV PORT=3000",
        "EXPOSE 3000",
        cmd,
      ].join("\n"),
    };
  }

  // .NET / C#
  const hasDotnet = rootEntries.some((f) => /\.(csproj|sln)$/i.test(f));
  if (hasDotnet) {
    return {
      label: ".NET / C#",
      framework: "Auto-detected (.NET)",
      containerPort: 8080,
      dockerfile: [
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
        'CMD ["sh", "-c", "exec dotnet \\"$(ls *.dll | head -n1)\\""]',
      ].join("\n"),
    };
  }

  // Elixir / Phoenix
  if (fs.existsSync(path.join(buildContext, "mix.exs"))) {
    return {
      label: "Elixir / Phoenix",
      framework: "Auto-detected (Elixir / Phoenix)",
      containerPort: 4000,
      dockerfile: [
        "FROM elixir:1.17-alpine",
        "WORKDIR /app",
        "RUN mix local.hex --force && mix local.rebar --force",
        "COPY . .",
        "RUN mix deps.get && mix compile",
        "ENV PHX_HOST=0.0.0.0 PORT=4000",
        "EXPOSE 4000",
        'CMD ["mix", "phx.server"]',
      ].join("\n"),
    };
  }

  // Static HTML/CSS/JS
  const hasHtml =
    fs.existsSync(path.join(buildContext, "index.html")) ||
    rootEntries.some((f) => f.toLowerCase().endsWith(".html"));
  if (!fs.existsSync(path.join(buildContext, "package.json")) && hasHtml) {
    return {
      label: "Static HTML",
      framework: "Auto-detected (Static HTML)",
      containerPort: 80,
      dockerfile: ["FROM nginx:alpine", "COPY . /usr/share/nginx/html", "EXPOSE 80"].join("\n"),
    };
  }

  const fileList = rootEntries.filter((f) => f !== ".git").slice(0, 15).join(", ") || "(empty)";
  throw new Error(
    `No Dockerfile found and could not auto-detect project stack. Root files found: [${fileList}]. Add a Dockerfile to the repository or use the Custom Dockerfile editor in Project Settings.`,
  );
}

export async function ensureBuildDockerignore(
  targetDir: string,
): Promise<"created" | "appended" | "unchanged"> {
  const dockerignorePath = path.join(targetDir, ".dockerignore");
  const requiredRules = [
    "**/node_modules",
    ".git",
    "**/__pycache__",
    "**/.venv",
    "!.env.local",
  ];

  if (!fs.existsSync(dockerignorePath)) {
    await fsp.mkdir(targetDir, { recursive: true });
    await fsp.writeFile(dockerignorePath, `${requiredRules.join("\n")}\n`, "utf8");
    return "created";
  }

  const raw = readTextNormalized(dockerignorePath);
  const existingLines = new Set(
    raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean),
  );

  const missing: string[] = [];
  if (!existingLines.has("**/node_modules")) missing.push("**/node_modules");
  if (!existingLines.has(".git") && !existingLines.has("**/.git")) missing.push(".git");
  if (!existingLines.has("**/__pycache__")) missing.push("**/__pycache__");
  if (!existingLines.has("**/.venv")) missing.push("**/.venv");
  if (!existingLines.has("!.env.local")) missing.push("!.env.local");

  if (missing.length === 0) {
    return "unchanged";
  }

  const prefix = raw.length === 0 || raw.endsWith("\n") ? "" : "\n";
  await fsp.writeFile(dockerignorePath, `${raw}${prefix}${missing.join("\n")}\n`, "utf8");
  return "appended";
}

export async function resolveAutoFallbackDockerfile(options: {
  buildContext: string;
  dockerfileName?: string;
  configuredRootDir?: string;
}): Promise<DockerfileResolution> {
  const { buildContext, dockerfileName = "Dockerfile", configuredRootDir = "." } = options;
  const isDefaultRoot = !configuredRootDir.trim() || configuredRootDir.trim() === ".";
  let targetContext = buildContext;
  const prefixNotes: string[] = [];

  if (isDefaultRoot && !hasRootProjectFiles(targetContext) && !detectFullStackMonorepo(targetContext)) {
    const sub = detectProjectSubfolder(targetContext);
    if (sub) {
      targetContext = sub.subfolderPath;
      prefixNotes.push(
        `No root project files found — auto-detected subfolder: ./${sub.relativeName}`,
      );
    }
  }

  const targetDockerfilePath = path.join(targetContext, dockerfileName);
  const generated = generateFrameworkDockerfile(targetContext);
  await fsp.writeFile(targetDockerfilePath, `${generated.dockerfile}\n`, "utf8");
  return {
    source: "auto-detected",
    label: generated.label,
    detectedFramework: generated.framework,
    buildContext: targetContext,
    dockerfilePath: targetDockerfilePath,
    dockerfileContent: generated.dockerfile,
    containerPort: generated.containerPort,
    portNote: null,
    notes: [...prefixNotes, ...(generated.notes || [])],
  };
}

export async function resolveDeploymentDockerfile(options: {
  buildContext: string;
  requestedDockerfilePath: string;
  customDockerfile: string | null;
  configuredContainerPort: number;
  configuredRootDir?: string;
}): Promise<DockerfileResolution> {
  const {
    buildContext,
    requestedDockerfilePath,
    customDockerfile,
    configuredContainerPort,
    configuredRootDir = ".",
  } = options;
  const trimmedCustom = (customDockerfile || "").replace(/\r\n/g, "\n").trim();
  const isDefaultRoot = !configuredRootDir.trim() || configuredRootDir.trim() === ".";
  const dockerfileBasename = path.basename(requestedDockerfilePath) || "Dockerfile";

  let effectiveContext = buildContext;
  let effectiveDockerfilePath = requestedDockerfilePath;
  const prefixNotes: string[] = [];

  // Auto-Subfolder Detection when default root lacks manifest files and has no root Dockerfile
  const rootExistingDockerfile = findDockerfileCaseInsensitive(effectiveDockerfilePath);
  if (
    isDefaultRoot &&
    !rootExistingDockerfile &&
    !trimmedCustom &&
    !hasRootProjectFiles(effectiveContext) &&
    !detectFullStackMonorepo(effectiveContext)
  ) {
    const sub = detectProjectSubfolder(effectiveContext);
    if (sub) {
      effectiveContext = sub.subfolderPath;
      effectiveDockerfilePath = path.join(effectiveContext, dockerfileBasename);
      prefixNotes.push(
        `No project files found in repo root — auto-detected build folder: ./${sub.relativeName}`,
      );
    }
  }

  // Priority 1: Existing Dockerfile in repository (case-insensitive)
  const existing = findDockerfileCaseInsensitive(effectiveDockerfilePath);
  if (existing) {
    const content = await fsp.readFile(existing, "utf8");
    if (!trimmedCustom) {
      const validation = validateRepositoryDockerfile(effectiveContext, content);
      if (!validation.valid) {
        const fallback = await resolveAutoFallbackDockerfile({
          buildContext: effectiveContext,
          dockerfileName: "Dockerfile",
          configuredRootDir: effectiveContext === buildContext ? configuredRootDir : ".",
        });
        return {
          ...fallback,
          notes: [
            ...prefixNotes,
            validation.reason ||
              "Repository Dockerfile appears incompatible — falling back to Auto-Dockerfile detection.",
            ...fallback.notes,
          ],
        };
      }
    }

    const parsed = detectContainerPortFromDockerfile(content);
    let port = configuredContainerPort;
    let portNote: string | null = null;
    if (parsed.port !== null && (configuredContainerPort === 3000 || parsed.port !== 3000)) {
      port = parsed.port;
      portNote = `Detected container port ${port} from Dockerfile${
        parsed.source !== "expose" ? ` (${parsed.source} base image)` : ""
      }`;
    } else if (parsed.port !== null) {
      portNote = `Dockerfile specifies port ${parsed.port}; keeping configured container port ${port}`;
    }
    return {
      source: "repository",
      label: "Dockerfile",
      detectedFramework: "Dockerfile",
      buildContext: effectiveContext,
      dockerfilePath: existing,
      dockerfileContent: content,
      containerPort: port,
      portNote,
      notes: prefixNotes,
    };
  }

  // Priority 2: Custom Dockerfile saved in SQLite
  if (trimmedCustom) {
    await fsp.writeFile(effectiveDockerfilePath, `${trimmedCustom}\n`, "utf8");
    const parsed = detectContainerPortFromDockerfile(trimmedCustom);
    let port = configuredContainerPort;
    let portNote: string | null = null;
    if (parsed.port !== null && (configuredContainerPort === 3000 || parsed.port !== 3000)) {
      port = parsed.port;
      portNote = `Detected container port ${port} from custom Dockerfile${
        parsed.source !== "expose" ? ` (${parsed.source} base image)` : ""
      }`;
    }
    return {
      source: "custom",
      label: "Custom Dockerfile",
      detectedFramework: "Custom Dockerfile",
      buildContext: effectiveContext,
      dockerfilePath: effectiveDockerfilePath,
      dockerfileContent: trimmedCustom,
      containerPort: port,
      portNote,
      notes: prefixNotes,
    };
  }

  // Priority 3: Universal Auto-Detector
  const generated = generateFrameworkDockerfile(effectiveContext);
  await fsp.writeFile(effectiveDockerfilePath, `${generated.dockerfile}\n`, "utf8");
  return {
    source: "auto-detected",
    label: generated.label,
    detectedFramework: generated.framework,
    buildContext: effectiveContext,
    dockerfilePath: effectiveDockerfilePath,
    dockerfileContent: generated.dockerfile,
    containerPort: generated.containerPort,
    portNote: null,
    notes: [...prefixNotes, ...(generated.notes || [])],
  };
}
