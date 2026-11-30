// Signup lib unit test. Mocks the prisma surface and auth helpers so the test
// exercises tenant bootstrap semantics: org-wide owner, FREE trial subscription,
// usable default store infrastructure, and a complete RBAC matrix.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { PERMISSION_CODES, ROLE_PERMISSIONS } from "./permissions";

type Row = Record<string, unknown> & { id: string };

const orgs: Row[] = [];
const regions: Row[] = [];
const stores: Row[] = [];
const stockLocations: Row[] = [];
const posTerminals: Row[] = [];
const users: Row[] = [];
const userRoles: Row[] = [];
const perms: Row[] = [];
const roles: Row[] = [];
const rolePerms: Row[] = [];
const plans: Row[] = [];
const subscriptions: Row[] = [];

function nextId(prefix: string, rows: Row[]) {
  return `${prefix}-${rows.length + 1}`;
}

function upsertBy(rows: Row[], key: string, value: unknown, data: Record<string, unknown>, prefix: string) {
  let row = rows.find((r) => r[key] === value);
  if (!row) {
    row = { id: nextId(prefix, rows), ...data } as Row;
    rows.push(row);
  }
  return row;
}

const tx = {
  plan: {
    upsert: vi.fn(async ({ where, create }: { where: { code: string }; create: Record<string, unknown> }) =>
      upsertBy(plans, "code", where.code, create, "plan")),
  },
  organization: {
    findUnique: vi.fn(async ({ where: { slug } }: { where: { slug: string } }) =>
      orgs.find((o) => o.slug === slug) ?? null),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const row = { id: nextId("org", orgs), ...data } as Row;
      orgs.push(row);
      return row;
    }),
  },
  region: {
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const row = { id: nextId("reg", regions), ...data } as Row;
      regions.push(row);
      return row;
    }),
  },
  store: {
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const row = { id: nextId("store", stores), ...data } as Row;
      stores.push(row);
      return row;
    }),
  },
  stockLocation: {
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const row = { id: nextId("loc", stockLocations), ...data } as Row;
      stockLocations.push(row);
      return row;
    }),
  },
  posTerminal: {
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const row = { id: nextId("terminal", posTerminals), ...data } as Row;
      posTerminals.push(row);
      return row;
    }),
  },
  subscription: {
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const row = { id: nextId("sub", subscriptions), ...data } as Row;
      subscriptions.push(row);
      return row;
    }),
  },
  permission: {
    upsert: vi.fn(async ({ where, create }: { where: { code: string }; create: Record<string, unknown> }) =>
      upsertBy(perms, "code", where.code, create, "perm")),
  },
  role: {
    upsert: vi.fn(async ({ where, create }: { where: { name: string }; create: Record<string, unknown> }) =>
      upsertBy(roles, "name", where.name, create, "role")),
    findUniqueOrThrow: vi.fn(async ({ where: { name } }: { where: { name: string } }) => {
      const row = roles.find((r) => r.name === name);
      if (!row) throw new Error("not found");
      return row;
    }),
  },
  rolePermission: {
    upsert: vi.fn(async ({ create }: { create: { roleId: string; permissionId: string } }) => {
      const key = `${create.roleId}:${create.permissionId}`;
      let row = rolePerms.find((r) => r.key === key);
      if (!row) {
        row = { id: nextId("rp", rolePerms), key, ...create } as Row;
        rolePerms.push(row);
      }
      return row;
    }),
  },
  user: {
    findUnique: vi.fn(async ({ where: { email } }: { where: { email: string } }) =>
      users.find((u) => u.email === email) ?? null),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const row = { id: nextId("user", users), ...data } as Row;
      users.push(row);
      return row;
    }),
  },
  userRole: {
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
      const row = { id: nextId("ur", userRoles), ...data } as Row;
      userRoles.push(row);
      return row;
    }),
  },
};

vi.mock("./db", () => ({
  prisma: {
    $transaction: vi.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx)),
  },
}));

vi.mock("./auth", () => ({
  hashPassword: vi.fn((password: string) => `hashed:${password}`),
  createSession: vi.fn(async () => {}),
}));

import { signup } from "./signup";

beforeEach(() => {
  for (const rows of [orgs, regions, stores, stockLocations, posTerminals, users, userRoles, perms, roles, rolePerms, plans, subscriptions]) rows.length = 0;
  vi.clearAllMocks();
});

describe("signup", () => {
  it("creates a usable org-wide owner tenant in one transaction", async () => {
    const out = await signup({ orgName: "Nhà Sách Cá Chép", email: "owner@casach.vn", password: "supersecret12" });

    expect(out.slug).toBe("nha-sach-ca-chep");
    expect(orgs).toHaveLength(1);
    expect(orgs[0].status).toBe("TRIAL");
    expect(orgs[0].trialEndsAt).toBeInstanceOf(Date);
    expect(stores).toHaveLength(1);
    expect(users).toHaveLength(1);

    expect(userRoles).toHaveLength(1);
    expect(userRoles[0].storeId).toBeNull();
    expect(userRoles[0].scopeKey).toBe("*");

    expect(plans[0].code).toBe("FREE");
    expect(subscriptions).toHaveLength(1);
    expect(subscriptions[0].orgId).toBe(orgs[0].id);
    expect(subscriptions[0].status).toBe("TRIAL");

    expect(stockLocations.map((l) => l.type).sort()).toEqual(["STORE_SHELF", "STORE_STOCKROOM"]);
    expect(posTerminals).toHaveLength(1);
    expect(posTerminals[0].storeId).toBe(stores[0].id);

    expect(new Set(perms.map((p) => p.code))).toEqual(new Set(PERMISSION_CODES));
    expect(new Set(roles.map((r) => r.name))).toEqual(new Set(Object.keys(ROLE_PERMISSIONS)));
    const ownerRole = roles.find((r) => r.name === "owner")!;
    const ownerPermIds = new Set(rolePerms.filter((rp) => rp.roleId === ownerRole.id).map((rp) => rp.permissionId));
    expect(ownerPermIds.size).toBe(perms.length);
  });

  it("dedupes slug when the name collides", async () => {
    await signup({ orgName: "Cá Chép", email: "a@x.vn", password: "supersecret12" });
    const out = await signup({ orgName: "Cá Chép", email: "b@x.vn", password: "supersecret12" });
    expect(out.slug).toBe("ca-chep-2");
  });

  it("normalizes Vietnamese diacritics in the slug", async () => {
    const out = await signup({ orgName: "Nhà Sách Đông A", email: "da@x.vn", password: "supersecret12" });
    expect(out.slug).toBe("nha-sach-dong-a");
  });

  it("rejects duplicate owner email before creating a partial tenant", async () => {
    users.push({ id: "existing", email: "owner@casach.vn" });
    await expect(signup({ orgName: "Cá Chép", email: "owner@casach.vn", password: "supersecret12" })).rejects.toMatchObject({ status: 409 });
    expect(orgs).toHaveLength(0);
  });
});
