import fsp from "fs/promises";
import path from "path";
import { execFile, spawn } from "child_process";
import { promisify } from "util";

const execFileAsync = promisify(execFile);

export interface CaddyRouteEntry {
  projectId: number;
  slug: string;
  hostPort: number;
  customDomains?: string[];
}

export interface CaddySyncResult {
  ok: boolean;
  method: "admin-api" | "systemctl" | "file-only" | "skipped";
  baseDomain: string;
  enableHttps: boolean;
  caddyfilePath: string;
  routeCount: number;
  message: string;
}

export function slugifyProjectName(name: string): string {
  const slug = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");
  return slug || "app";
}

export function buildProjectPublicUrl(
  slug: string,
  baseDomain: string,
  enableHttps = true,
): string {
  const cleanDomain = baseDomain.trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "");
  const cleanSlug = slugifyProjectName(slug);
  const scheme = enableHttps ? "https" : "http";
  return `${scheme}://${cleanSlug}.${cleanDomain}`;
}

export function buildPortalPublicUrl(baseDomain: string, enableHttps = true): string {
  const cleanDomain = baseDomain.trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "");
  const scheme = enableHttps ? "https" : "http";
  return `${scheme}://portal.${cleanDomain}`;
}

export function ipToSslipDomain(ip: string | null): string {
  if (!ip || ip.includes(":")) {
    return "127-0-0-1.sslip.io";
  }
  return `${ip.trim().replace(/\./g, "-")}.sslip.io`;
}

export function buildManagedCaddyfile(options: {
  baseDomain: string;
  enableHttps: boolean;
  portalPort: number;
  apiPort?: number;
  routes: CaddyRouteEntry[];
}): string {
  const { baseDomain, enableHttps, portalPort, apiPort = 4000, routes } = options;
  const cleanDomain = baseDomain.trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "");
  const sitePrefix = enableHttps ? "" : "http://";
  const blocks: string[] = [
    "# Managed automatically by DeployeDeck — do not edit manually.",
  ];

  if (!enableHttps) {
    blocks.push(["{", "    auto_https off", "}"].join("\n"));
  }

  blocks.push(
    [
      `${sitePrefix}${cleanDomain} {`,
      `    reverse_proxy /api/* 127.0.0.1:${apiPort}`,
      `    reverse_proxy /socket.io/* 127.0.0.1:${apiPort}`,
      `    reverse_proxy /analytics.js 127.0.0.1:${apiPort}`,
      `    reverse_proxy 127.0.0.1:${portalPort}`,
      "}",
    ].join("\n"),
  );

  blocks.push(
    [
      `${sitePrefix}portal.${cleanDomain} {`,
      `    reverse_proxy /api/* 127.0.0.1:${apiPort}`,
      `    reverse_proxy /socket.io/* 127.0.0.1:${apiPort}`,
      `    reverse_proxy /analytics.js 127.0.0.1:${apiPort}`,
      `    reverse_proxy 127.0.0.1:${portalPort}`,
      "}",
    ].join("\n"),
  );

  const seenHosts = new Set<string>([
    cleanDomain.toLowerCase(),
    `portal.${cleanDomain}`.toLowerCase(),
  ]);

  for (const route of routes) {
    if (!Number.isInteger(route.hostPort) || route.hostPort < 1 || route.hostPort > 65535) {
      continue;
    }
    const cleanSlug = slugifyProjectName(route.slug);
    const fqdn = `${cleanSlug}.${cleanDomain}`;
    if (!seenHosts.has(fqdn.toLowerCase())) {
      seenHosts.add(fqdn.toLowerCase());
      blocks.push(
        [`${sitePrefix}${fqdn} {`, `    reverse_proxy 127.0.0.1:${route.hostPort}`, "}"].join(
          "\n",
        ),
      );
    }

    for (const domain of route.customDomains || []) {
      const cleanCustom = domain.trim().toLowerCase();
      if (!cleanCustom || seenHosts.has(cleanCustom)) continue;
      seenHosts.add(cleanCustom);
      blocks.push(
        [
          `${sitePrefix}${cleanCustom} {`,
          `    reverse_proxy 127.0.0.1:${route.hostPort}`,
          "}",
        ].join("\n"),
      );
    }
  }

  return `${blocks.join("\n\n")}\n`;
}

async function tryWriteCaddyfile(
  targetPath: string,
  content: string,
): Promise<{ ok: boolean; error: string | null }> {
  try {
    await fsp.mkdir(path.dirname(targetPath), { recursive: true });
    await fsp.writeFile(targetPath, content, "utf8");
    return { ok: true, error: null };
  } catch (err) {
    const directErr = err instanceof Error ? err.message : String(err);
    if (process.platform !== "win32") {
      try {
        await new Promise<void>((resolve, reject) => {
          const child = spawn("sudo", ["-n", "tee", targetPath], {
            stdio: ["pipe", "ignore", "pipe"],
          });
          let stderr = "";
          child.stderr?.on("data", (chunk) => {
            stderr += String(chunk);
          });
          child.on("error", reject);
          child.on("close", (code) => {
            if (code === 0) resolve();
            else reject(new Error(stderr.trim() || `sudo tee exited ${code}`));
          });
          child.stdin?.write(content);
          child.stdin?.end();
        });
        return { ok: true, error: null };
      } catch (sudoErr) {
        const sudoMsg = sudoErr instanceof Error ? sudoErr.message : String(sudoErr);
        return { ok: false, error: `${directErr} (sudo tee: ${sudoMsg})` };
      }
    }
    return { ok: false, error: directErr };
  }
}

export async function syncCaddyRoutes(options: {
  baseDomain: string;
  enableHttps: boolean;
  portalPort?: number;
  apiPort?: number;
  caddyAdminUrl?: string;
  caddyfilePath?: string;
  backupCaddyfilePath?: string;
  routes: CaddyRouteEntry[];
}): Promise<CaddySyncResult> {
  const {
    baseDomain,
    enableHttps,
    portalPort = 3000,
    apiPort = 4000,
    caddyAdminUrl = "http://127.0.0.1:2019",
    caddyfilePath = "/etc/caddy/Caddyfile",
    backupCaddyfilePath,
    routes,
  } = options;

  const caddyfile = buildManagedCaddyfile({
    baseDomain,
    enableHttps,
    portalPort,
    apiPort,
    routes,
  });

  if (backupCaddyfilePath) {
    await tryWriteCaddyfile(backupCaddyfilePath, caddyfile);
  }

  const writeResult = await tryWriteCaddyfile(caddyfilePath, caddyfile);

  // Method 1: Caddy Admin API (zero-downtime live reload without requiring sudo)
  const adminLoadUrl = `${caddyAdminUrl.replace(/\/+$/, "")}/load`;
  let adminError: string | null = null;
  try {
    const response = await fetch(adminLoadUrl, {
      method: "POST",
      headers: { "Content-Type": "text/caddyfile" },
      body: caddyfile,
      signal: AbortSignal.timeout(4_000),
    });
    if (response.ok) {
      return {
        ok: true,
        method: "admin-api",
        baseDomain,
        enableHttps,
        caddyfilePath,
        routeCount: routes.length,
        message: writeResult.ok
          ? `Caddy routes reloaded via Admin API (${routes.length} project route(s)).`
          : `Caddy routes reloaded via Admin API (${routes.length} project route(s)); note ${caddyfilePath} write skipped (${writeResult.error}).`,
      };
    }
    const errBody = await response.text().catch(() => "");
    adminError = `HTTP ${response.status}${errBody ? `: ${errBody.trim().slice(0, 240)}` : ""}`;
  } catch (err) {
    adminError = err instanceof Error ? err.message : String(err);
  }

  // Method 2: systemctl reload caddy (when /etc/caddy/Caddyfile was updated on Linux)
  if (writeResult.ok && process.platform !== "win32") {
    try {
      await execFileAsync("sudo", ["-n", "systemctl", "reload", "caddy"], { timeout: 5_000 });
      return {
        ok: true,
        method: "systemctl",
        baseDomain,
        enableHttps,
        caddyfilePath,
        routeCount: routes.length,
        message: `Caddyfile updated at ${caddyfilePath} and reloaded via systemctl.`,
      };
    } catch (reloadErr) {
      const reloadMsg = reloadErr instanceof Error ? reloadErr.message : String(reloadErr);
      return {
        ok: false,
        method: "file-only",
        baseDomain,
        enableHttps,
        caddyfilePath,
        routeCount: routes.length,
        message: `Wrote ${caddyfilePath}, but Caddy reload failed (Admin API: ${adminError}; systemctl: ${reloadMsg}).`,
      };
    }
  }

  return {
    ok: false,
    method: writeResult.ok ? "file-only" : "skipped",
    baseDomain,
    enableHttps,
    caddyfilePath,
    routeCount: routes.length,
    message: writeResult.ok
      ? `Wrote ${caddyfilePath}, but Caddy Admin API reload failed (${adminError}).`
      : `Caddy sync failed — Admin API (${adminError}); file write (${writeResult.error}).`,
  };
}
