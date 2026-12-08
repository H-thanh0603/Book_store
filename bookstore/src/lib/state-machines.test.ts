import { describe, expect, it } from "vitest";
import { assertOrderFulfillmentTransition, ORDER_FULFILLMENT_TRANSITIONS } from "./state-machines";

describe("order fulfillment state machine", () => {
  it("keeps terminal states closed", () => {
    for (const transition of Object.values(ORDER_FULFILLMENT_TRANSITIONS)) {
      expect(transition.from).not.toContain("DELIVERED");
      expect(transition.from).not.toContain("CANCELLED");
    }
  });

  it("never lets manual cancel bypass the refund flow for captured money", () => {
    expect(() => assertOrderFulfillmentTransition("cancel", "PAID")).toThrow(/Cannot cancel PAID order/);
    expect(() => assertOrderFulfillmentTransition("cancel", "SHIPPED")).toThrow(/INVALID_STATUS_TRANSITION|Cannot cancel/);
  });

  it("allows the warehouse picking chain only in order", () => {
    expect(assertOrderFulfillmentTransition("start_pick", "PAID").to).toBe("PICKING");
    expect(assertOrderFulfillmentTransition("pack", "PICKING").to).toBe("PACKED");
    expect(assertOrderFulfillmentTransition("ready", "PACKED").to).toBe("READY");
    expect(() => assertOrderFulfillmentTransition("pack", "READY")).toThrow();
  });
});
