import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireCustomerAuth: vi.fn(async () => ({ customerId: "customer-1" })),
  exportCustomerData: vi.fn(async () => ({ formatVersion: 1, profile: { code: "CUS-1" } })),
}));

vi.mock("@/lib/customer-auth", () => ({ requireCustomerAuth: mocks.requireCustomerAuth }));
vi.mock("@/lib/customer-privacy", () => ({ exportCustomerData: mocks.exportCustomerData }));

import { GET } from "./route";

describe("GET /api/storefront/account/export", () => {
  beforeEach(() => vi.clearAllMocks());

  it("exports only the signed-in customer's portable data as an attachment", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    expect(mocks.exportCustomerData).toHaveBeenCalledWith("customer-1");
    expect(res.headers.get("content-disposition")).toContain("attachment");
    const body = await res.json();
    expect(body.formatVersion).toBe(1);
    expect(body.profile.code).toBe("CUS-1");
  });

  it("does not export when customer authentication fails", async () => {
    mocks.requireCustomerAuth.mockRejectedValueOnce(Object.assign(new Error("unauthorized"), { status: 401 }));
    const res = await GET();
    expect(res.status).toBe(401);
    expect(mocks.exportCustomerData).not.toHaveBeenCalled();
  });
});
