import { describe, expect, it, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  searchProducts: vi.fn(),
  prepareCheckout: vi.fn(),
  rememberPreference: vi.fn(),
  enforceRateLimit: vi.fn(),
  prismaRead: {
    productVariant: { findMany: vi.fn(), findFirst: vi.fn() },
    promotion: { findMany: vi.fn() },
  },
  prismaWrite: {
    stockAlert: { upsert: vi.fn() },
  },
  saveServerCart: vi.fn(),
}));

vi.mock("./commerce", () => ({
  getStorefrontBackend: () => ({
    searchProducts: mocks.searchProducts,
    prepareCheckout: mocks.prepareCheckout,
  }),
  isUnavailable: (value: unknown) => typeof value === "object" && value !== null && (value as { unavailable?: boolean }).unavailable === true,
}));

vi.mock("./customer-memory", () => ({
  rememberPreference: mocks.rememberPreference,
}));

vi.mock("./rate-limit", () => ({
  enforceRateLimit: mocks.enforceRateLimit,
}));

vi.mock("./server-cart", () => ({
  saveServerCart: mocks.saveServerCart,
}));

vi.mock("./db", () => ({
  prismaRead: mocks.prismaRead,
  prisma: mocks.prismaWrite,
}));

vi.mock("./storefront", () => ({
  quoteStorefrontOrder: vi.fn(),
}));

import { executeConciergeTool } from "./concierge-tools";

const ctx = {
  subject: { orgId: "org-1", customerId: "cust-1" },
  hostStore: { id: "store-1", name: "Store" },
  orgId: "org-1",
};

describe("concierge tool registry", () => {
  beforeEach(() => vi.clearAllMocks());

  it("rejects unknown tools explicitly instead of treating them as catalog search", async () => {
    const out = await executeConciergeTool("drop_tables", "{}", ctx);
    expect(out.ok).toBe(false);
    expect(out.result).toMatchObject({ ok: false, reason: "unknown tool" });
    expect(mocks.searchProducts).not.toHaveBeenCalled();
  });

  it("rejects malformed tool arguments before execution", async () => {
    const out = await executeConciergeTool("search_products", JSON.stringify({ query: 42 }), ctx);
    expect(out.ok).toBe(false);
    expect(out.result).toMatchObject({ reason: "invalid arguments" });
    expect(mocks.searchProducts).not.toHaveBeenCalled();
  });

  it("validates and normalizes model-authored plans", async () => {
    const out = await executeConciergeTool("update_plan", JSON.stringify({
      steps: [{ title: "Tìm sách", status: "doing" }, { title: "Ghép combo" }],
    }), ctx);
    expect(out.ok).toBe(true);
    expect(out.updatedPlan).toEqual([
      { title: "Tìm sách", status: "doing" },
      { title: "Ghép combo", status: "pending" },
    ]);
  });

  it("executes catalog search through the backend and exposes grounded catalog effects", async () => {
    mocks.searchProducts.mockResolvedValue({
      products: [{
        id: "prod-1", name: "Sách test", category: { name: "Sách" }, author: { name: "Tác giả" },
        variants: [{ id: "var-1", price: 100000, available: 3 }],
      }],
    });
    const out = await executeConciergeTool("search_products", JSON.stringify({ query: "sách" }), ctx);
    expect(out.ok).toBe(true);
    expect(out.catalog).toHaveLength(1);
    expect(out.catalog?.[0]).toMatchObject({ price: 100000, inStock: true });
    expect(out.catalog?.[0].id).toContain("var-1"); // string fields stay fenced for prompt-injection resistance
  });

  it("requires a host-resolved customer subject for memory writes", async () => {
    const out = await executeConciergeTool("remember_preference", JSON.stringify({ key: "genre", value: "trinh thám" }), {
      ...ctx,
      subject: null,
    });
    expect(out.ok).toBe(false);
    expect(mocks.rememberPreference).not.toHaveBeenCalled();
  });
});
