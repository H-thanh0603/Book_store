// Store provisioning contract: in a multi-tenant database the default region
// lookup must stay inside the caller's org, and a new branch must be usable by
// POS immediately (stockroom + terminal), not just exist as a row.
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: {
    userId: "u1",
    email: "owner@x.vn",
    orgId: "org-1",
    orgStatus: "ACTIVE",
    trialEndsAt: null,
    roles: [{ role: "owner", storeId: null, permissions: ["admin.config"] }],
  },
  regionFindFirst: vi.fn(async () => ({ id: "reg-own", orgId: "org-1" })),
  regionFindUnique: vi.fn(async () => ({ id: "reg-own", orgId: "org-1" })),
  storeFindFirst: vi.fn(async () => null),
  storeCreate: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: "store-1", ...data })),
  auditCreate: vi.fn(async () => ({})),
  requirePermission: vi.fn(),
  assertWithinPlanLimits: vi.fn(async () => undefined),
}));

vi.mock("@/lib/db", () => ({
  prisma: {
    region: { findFirst: mocks.regionFindFirst, findUnique: mocks.regionFindUnique },
    store: { findFirst: mocks.storeFindFirst, create: mocks.storeCreate },
    auditLog: { create: mocks.auditCreate },
  },
}));
vi.mock("@/lib/auth", () => ({
  requirePermission: mocks.requirePermission,
  requireOrgActive: vi.fn(),
  resolveStoreScope: vi.fn(() => []),
}));
vi.mock("@/lib/plan-limits", () => ({ assertWithinPlanLimits: mocks.assertWithinPlanLimits }));

import { POST } from "./route";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requirePermission.mockResolvedValue(mocks.auth);
});

describe("POST /api/stores provisioning", () => {
  it("chooses the default region inside the caller org and creates POS-ready infrastructure", async () => {
    const res = await POST({ json: async () => ({ code: "Q7", name: "Chi nhánh Q7" }) } as never);
    expect(res.status).toBe(201);
    expect(mocks.regionFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { orgId: "org-1" },
    }));
    const createArgs = mocks.storeCreate.mock.calls[0][0] as {
      data: {
        stockLocations?: { create?: { type?: string } };
        posTerminals?: { create?: { name?: string } };
      };
    };
    expect(createArgs.data.stockLocations?.create?.type).toBe("STORE_STOCKROOM");
    expect(createArgs.data.posTerminals?.create?.name).toBeTruthy();
  });
});
