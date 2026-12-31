import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "deploydeck-backend-test-"));

process.env.NODE_ENV = "test";
process.env.DATA_DIR = tempDir;
process.env.DATABASE_PATH = path.join(tempDir, "test.db");
process.env.ENABLE_CADDY = "false";
process.env.ADMIN_ID = "ci_admin";
process.env.ADMIN_PASSWORD = "ci_test_password_only";
process.env.JWT_SECRET = "ci_test_jwt_secret_minimum_32_characters";

let baseUrl = "";
let serverMod: Awaited<typeof import("./server")>;

test.before(async () => {
  serverMod = await import("./server");
  await new Promise<void>((resolve) => {
    serverMod.httpServer.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = serverMod.httpServer.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  await new Promise<void>((resolve) => {
    serverMod.httpServer.close(() => resolve());
  });
  try {
    serverMod.db.close();
  } catch {
    // Ignore close errors if already closed.
  }
  fs.rmSync(tempDir, { recursive: true, force: true });
});

test("GET /api/auth/status is public", async () => {
  const response = await fetch(`${baseUrl}/api/auth/status`);
  assert.equal(response.status, 200);
  const body = (await response.json()) as { initialized: boolean; user: unknown };
  assert.equal(body.initialized, true);
  assert.equal(body.user, null);
});

test("GET /api/health returns ok and boolean docker status without error details", async () => {
  const response = await fetch(`${baseUrl}/api/health`);
  assert.equal(response.status, 200);
  const body = (await response.json()) as Record<string, unknown>;
  assert.equal(body.ok, true);
  assert.equal(typeof body.docker, "boolean");
  assert.equal("error" in body, false);
});

test("Protected route GET /api/projects returns 401 without a token", async () => {
  const response = await fetch(`${baseUrl}/api/projects`);
  assert.equal(response.status, 401);
  const body = (await response.json()) as { error?: string };
  assert.ok(body.error);
});

test("POST /api/auth/login rate limits after 5 failed attempts with 429", async () => {
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    const response = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "ci_admin", password: "wrong-password" }),
    });
    assert.equal(response.status, 401, `Attempt ${attempt} should return 401`);
  }

  const limited = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id: "ci_admin", password: "wrong-password" }),
  });
  assert.equal(limited.status, 429);
  const body = (await limited.json()) as { error?: string };
  assert.deepEqual(body, { error: "Too many login attempts. Try again later." });
});

test("ENABLE_CADDY=false skips Caddy sync cleanly", async () => {
  const { result } = await serverMod.runCaddySync();
  assert.equal(result.ok, true);
  assert.equal(result.method, "skipped");
  assert.match(result.message, /ENABLE_CADDY=false/i);
});
