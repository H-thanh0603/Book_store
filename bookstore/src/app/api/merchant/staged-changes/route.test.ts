// Route-level authorization contract for the AI approval surface. The lib
// checks per-kind permissions, but the HTTP boundary must still enforce the
// central org gate and must not expose the review queue to users without
// reports.store.view.
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: {
    userId: "u1",
    email: "owner@x.vn",
    orgId: "org-1",
    orgStatus: "ACTIVE",
    trialEndsAt: null,
    roles: [{ role: "owner", storeId: null, permissions: ["reports.store.view", "promotion.manage"] }],
  },
  requireAuth: vi.fn(),
  requireOrgActive: vi.fn(),
  requirePermission: vi.fn(),
  listStagedChanges: vi.fn(async () => []),
  proposeStagedChange: vi.fn(async () => ({ proposed: true as const, id: "sc-1", kind: "promotion.create" })),
  reviewStagedChange: vi.fn(async () => ({ reviewed: true as const, status: "REJECTED" as const })),
}));

vi.mock("@/lib/auth", () => ({
  requireAuth: mocks.requireAuth,
  requireOrgActive: mocks.requireOrgActive,
  requirePermission: mocks.requirePermission,
}));
vi.mock("@/lib/staged-changes", () => ({
  listStagedChanges: mocks.listStagedChanges,
  proposeStagedChange: mocks.proposeStagedChange,
  reviewStagedChange: mocks.reviewStagedChange,
}));

import { GET, POST } from "./route";
import { POST as rejectStagedChange } from "./[id]/reject/route";

function forbidden() {
  throw Object.assign(new Error("Forbidden"), { status: 403 });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireAuth.mockResolvedValue(mocks.auth);
  mocks.requireOrgActive.mockResolvedValue(mocks.auth);
  mocks.requirePermission.mockResolvedValue(mocks.auth);
});

describe("GET /api/merchant/staged-changes authorization", () => {
  it("requires reports.store.view before exposing the approval queue", async () => {
    mocks.requirePermission.mockImplementation(forbidden);
    const res = await GET({ nextUrl: new URL("http://localhost/api/merchant/staged-changes") } as never);
    expect(res.status).toBe(403);
    expect(mocks.requirePermission).toHaveBeenCalledWith("reports.store.view");
    expect(mocks.listStagedChanges).not.toHaveBeenCalled();
  });
});

describe("POST /api/merchant/staged-changes authorization", () => {
  it("enforces the central org gate before proposing a staged write", async () => {
    mocks.requireOrgActive.mockImplementation(forbidden);
    const res = await POST({
      json: async () => ({ kind: "promotion.create", title: "x", payload: { name: "x", type: "percentage", value: 10 } }),
    } as never);
    expect(res.status).toBe(403);
    expect(mocks.proposeStagedChange).not.toHaveBeenCalled();
  });
});

describe("POST /api/merchant/staged-changes/[id]/reject authorization", () => {
  it("enforces the central org gate before review", async () => {
    mocks.requireOrgActive.mockImplementation(forbidden);
    const res = await rejectStagedChange(
      { json: async () => ({}) } as never,
      { params: Promise.resolve({ id: "sc-1" }) },
    );
    expect(res.status).toBe(403);
    expect(mocks.reviewStagedChange).not.toHaveBeenCalled();
  });
});
