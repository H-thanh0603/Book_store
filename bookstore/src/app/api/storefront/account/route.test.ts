import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  customerFindUnique: vi.fn(),
  requireCustomerAuth: vi.fn(async () => ({ customerId: "customer-1", email: "me@x.vn", phone: "0900000000", name: "Me" })),
  checkCustomerPassword: vi.fn(async () => false),
  destroyCustomerSession: vi.fn(async () => {}),
  deleteCustomerData: vi.fn(async () => ({ customerId: "customer-1", anonymizedOrders: 2, retention: "tax-and-accounting-records-retained" })),
}));

vi.mock("@/lib/db", () => ({ prisma: { customer: { findUnique: mocks.customerFindUnique } } }));
vi.mock("@/lib/customer-auth", () => ({
  requireCustomerAuth: mocks.requireCustomerAuth,
  checkCustomerPassword: mocks.checkCustomerPassword,
  destroyCustomerSession: mocks.destroyCustomerSession,
}));
vi.mock("@/lib/customer-privacy", () => ({ deleteCustomerData: mocks.deleteCustomerData }));

import { DELETE, GET } from "./route";

describe("GET /api/storefront/account", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns the signed-in member's points, tier, and newest point activity", async () => {
    mocks.customerFindUnique.mockResolvedValue({
      code: "CUS-001",
      birthday: null,
      loyalty: {
        points: 125,
        tier: "Gold",
        transactions: [
          { id: "tx-1", points: 20, balanceAfter: 125, type: "EARN", createdAt: new Date("2026-09-19T08:00:00Z") },
        ],
      },
    });

    const response = await GET();
    const body = await response.json();

    expect(body).toEqual({
      member: {
        code: "CUS-001",
        birthday: null,
        points: 125,
        tier: "Gold",
        transactions: [{ id: "tx-1", points: 20, balanceAfter: 125, type: "EARN", createdAt: "2026-09-19T08:00:00.000Z" }],
      },
    });
    expect(mocks.customerFindUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "customer-1" },
    }));
  });
});

describe("DELETE /api/storefront/account", () => {
  beforeEach(() => vi.clearAllMocks());

  function request(password: string) {
    return { json: async () => ({ password }) } as never;
  }

  it("rejects deletion without the current password", async () => {
    const res = await DELETE(request("wrong-password"));
    expect(res.status).toBe(403);
    expect(mocks.deleteCustomerData).not.toHaveBeenCalled();
    expect(mocks.destroyCustomerSession).not.toHaveBeenCalled();
  });

  it("pseudonymizes the account and destroys every session after password confirmation", async () => {
    mocks.checkCustomerPassword.mockResolvedValue(true);
    const res = await DELETE(request("correct-password"));
    expect(res.status).toBe(200);
    expect(mocks.deleteCustomerData).toHaveBeenCalledWith("customer-1");
    expect(mocks.destroyCustomerSession).toHaveBeenCalled();
    const body = await res.json();
    expect(body.deleted).toBe(true);
    expect(body.retention).toBe("tax-and-accounting-records-retained");
  });
});
