import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";

// The impersonation banner ("Ver como org" from the admin panel) must be
// reachable from /app as well: without it, an admin who views the platform
// as another org has no visible way back (the exit only existed in the
// platform shell). Source-level guard, no DOM renderer.

const tsx = readFileSync(resolve(__dirname, "agent-app.tsx"), "utf-8");

describe("agent-app impersonation exit", () => {
  it("reads the impersonated org from impersonate.ts", () => {
    expect(tsx).toMatch(/getImpersonateOrg\(\)/);
    expect(tsx).toMatch(/from "\.\.\/platform\/impersonate"/);
  });
  it("offers an exit that clears the impersonation", () => {
    expect(tsx).toMatch(/setImpersonateOrg\(null\)/);
    expect(tsx).toMatch(/Salir de la vista/);
  });
});