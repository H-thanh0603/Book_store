import { describe, expect, it, vi, beforeEach } from "vitest";
import fc from "fast-check";
import { evaluatePromotions, mergeLineDiscounts, type CartLine } from "./promotions";
import { taxIncludedIn } from "./tax";

const mockPrisma = vi.hoisted(() => ({
  store: { findUnique: vi.fn().mockResolvedValue(null) },
  customer: { findUnique: vi.fn().mockResolvedValue(null) },
  promotion: { findMany: vi.fn() },
  promotionRedemption: { findMany: vi.fn().mockResolvedValue([]) },
}));

vi.mock("./db", () => ({ prisma: mockPrisma }));

const cartLines = fc.uniqueArray(
  fc.record({
    variantId: fc.string({ minLength: 1, maxLength: 12 }),
    productId: fc.constant("product-1"),
    categoryId: fc.constant("category-1"),
    quantity: fc.integer({ min: 1, max: 20 }),
    unitPrice: fc.integer({ min: 1, max: 1_000_000 }).map(BigInt),
  }),
  { minLength: 1, maxLength: 6, selector: (line) => line.variantId },
);

function percentagePromo(value: number) {
  return {
    id: "promo-property", name: "property percentage", type: "percentage", value: BigInt(value),
    active: true, startAt: new Date("2020-01-01"), endAt: null,
    channel: "ALL", stores: [], memberOnly: false, code: null,
    stackable: false, priority: 0, usageLimit: null, usedCount: 0, perCustomerLimit: null,
    minQty: 0, buyQty: null, getQty: null, categoryId: null,
  };
}

describe("money and promotion properties", () => {
  beforeEach(() => vi.clearAllMocks());

  it("percentage promotions never create negative or excessive merged discounts", async () => {
    await fc.assert(fc.asyncProperty(
      cartLines,
      fc.integer({ min: 1, max: 100 }),
      async (lines: CartLine[], percent) => {
        mockPrisma.promotion.findMany.mockResolvedValue([percentagePromo(percent)]);
        const applied = await evaluatePromotions({ lines, channel: "POS" });
        const merged = mergeLineDiscounts(applied, lines);
        const subtotal = lines.reduce((sum, line) => sum + line.unitPrice * BigInt(line.quantity), 0n);
        expect(merged.total).toBeGreaterThanOrEqual(0n);
        expect(merged.total).toBeLessThanOrEqual(subtotal);
        for (const line of lines) {
          const discount = merged.byVariant.get(line.variantId) ?? 0n;
          expect(discount).toBeGreaterThanOrEqual(0n);
          expect(discount).toBeLessThanOrEqual(line.unitPrice * BigInt(line.quantity));
        }
      },
    ), { numRuns: 60 });
  });

  it("mergeLineDiscounts caps even adversarial applied-promo input at line value", () => {
    fc.assert(fc.property(cartLines, (lines: CartLine[]) => {
      const lineDiscounts = new Map(lines.map((line) => [
        line.variantId,
        line.unitPrice * BigInt(line.quantity) * 2n,
      ]));
      const merged = mergeLineDiscounts([
        { promoId: "adversarial", name: "adversarial", discountTotal: 0n, lineDiscounts },
      ], lines);
      const subtotal = lines.reduce((sum, line) => sum + line.unitPrice * BigInt(line.quantity), 0n);
      expect(merged.total).toBe(subtotal);
    }));
  });

  it("included VAT is nonnegative and never exceeds the tax-inclusive gross", () => {
    fc.assert(fc.property(
      fc.integer({ min: 0, max: 10_000_000 }).map(BigInt),
      fc.double({ min: 0, max: 0.3, noNaN: true }),
      (gross, rate) => {
        const tax = taxIncludedIn(gross, rate);
        expect(tax).toBeGreaterThanOrEqual(0n);
        expect(tax).toBeLessThanOrEqual(gross);
      },
    ), { numRuns: 100 });
  });
});
