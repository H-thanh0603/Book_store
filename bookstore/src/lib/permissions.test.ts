// RBAC drift guard: every literal requirePermission() call in API routes must
// exist in the canonical catalog provisioned for new tenants. This catches the
// commercial failure mode where a shipped feature exists but even owner/admin
// can never satisfy its permission check.
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";
import { PERMISSION_CODES, ROLE_PERMISSIONS } from "./permissions";

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return path.endsWith(".ts") || path.endsWith(".tsx") ? [path] : [];
  });
}

describe("RBAC permission catalog", () => {
  it("covers every literal backend requirePermission call", () => {
    const used = new Set<string>();
    for (const file of sourceFiles(join(process.cwd(), "src/app/api"))) {
      const source = readFileSync(file, "utf8");
      for (const match of source.matchAll(/requirePermission\(\s*["']([^"']+)["']/g)) used.add(match[1]);
    }
    const catalog = new Set<string>(PERMISSION_CODES);
    expect([...used].filter((code) => !catalog.has(code))).toEqual([]);
  });

  it("grants every catalog permission to owner and admin", () => {
    expect(new Set(ROLE_PERMISSIONS.owner)).toEqual(new Set(PERMISSION_CODES));
    expect(new Set(ROLE_PERMISSIONS.admin)).toEqual(new Set(PERMISSION_CODES));
  });

  it("references only catalog permissions in role grants", () => {
    const catalog = new Set<string>(PERMISSION_CODES);
    const invalid = Object.entries(ROLE_PERMISSIONS).flatMap(([role, codes]) =>
      codes.filter((code) => !catalog.has(code)).map((code) => `${role}:${code}`)
    );
    expect(invalid).toEqual([]);
  });
});
