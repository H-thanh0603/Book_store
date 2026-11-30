// Dashboard activation contract: a fresh tenant must receive honest setup
// counts so the UI can guide catalog → stock → first sale → staff invitation.
// Without this, signup technically succeeds but the merchant lands on zeros
// with no path to activation.
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  queryRaw: vi.fn(),
  orderCount: vi.fn(async () => 0),
  customerCount: vi.fn(async () => 0),
  productCount: vi.fn(async () => 0),
  inventoryBalanceCount: vi.fn(async () => 0),
  userCount: vi.fn(async () => 1),
  posTransactionCount: vi.fn(async () => 0),
  posTransactionFindMany: vi.fn(async () => []),
  posTerminalCount: vi.fn(async () => 1),
}));

vi.mock("@/lib/db", () => ({
  prismaRead: {
    $queryRaw: mocks.queryRaw,
    order: { count: mocks.orderCount },
    customer: { count: mocks.customerCount },
    product: { count: mocks.productCount },
    inventoryBalance: { count: mocks.inventoryBalanceCount },
    user: { count: mocks.userCount },
    posTransaction: { count: mocks.posTransactionCount, findMany: mocks.posTransactionFindMany },
    posTerminal: { count: mocks.posTerminalCount },
  },
}));
vi.mock("@/lib/auth", () => ({
  requirePermission: vi.fn(async () => ({
    userId: "u1", orgId: "org-1", orgStatus: "TRIAL", trialEndsAt: new Date(Date.now() + 86_400_000), roles: [],
  })),
  resolveStoreScope: vi.fn(() => ["store-1"]),
}));

import { GET } from "./route";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.queryRaw
    .mockResolvedValueOnce([{ total: "0", count: 0n }])
    .mockResolvedValueOnce([{ total: "0", count: 0n }])
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([]);
});

describe("GET /api/dashboard setup progress", () => {
  it("returns setup counts for first-run onboarding", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.setup).toMatchObject({
      products: 0,
      stockedVariants: 0,
      posTerminals: 1,
      staff: 1,
      sales: 0,
    });
  });
});
