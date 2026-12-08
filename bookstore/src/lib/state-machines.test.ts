import { describe, expect, it } from "vitest";
import {
  assertOrderFulfillmentTransition,
  assertPosTransactionTransition,
  assertReturnTransition,
  ORDER_FULFILLMENT_TRANSITIONS,
  POS_SHIFT_TRANSITIONS,
  webPaymentSettlementStatus,
} from "./state-machines";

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

describe("POS, return, and web-payment state machines", () => {
  it("closes shifts only from OPEN", () => {
    expect(POS_SHIFT_TRANSITIONS.close.from).toEqual(["OPEN"]);
    expect(POS_SHIFT_TRANSITIONS.close.to).toBe("CLOSED");
  });

  it("refunds only completed POS transactions", () => {
    expect(assertPosTransactionTransition("refund", "COMPLETED").to).toBe("RETURNED");
    expect(() => assertPosTransactionTransition("refund", "RETURNED")).toThrow(/Cannot refund RETURNED transaction/);
    expect(() => assertPosTransactionTransition("refund", "CANCELLED")).toThrow(/Cannot refund CANCELLED transaction/);
  });

  it("walks returns through the explicit receive-before-refund chain", () => {
    expect(assertReturnTransition("receive", "REQUESTED").to).toBe("RECEIVED");
    expect(assertReturnTransition("refund", "RECEIVED").to).toBe("REFUNDED");
    expect(() => assertReturnTransition("refund", "REQUESTED")).toThrow(/Cannot refund a return in status REQUESTED/);
    expect(() => assertReturnTransition("receive", "REFUNDED")).toThrow();
  });

  it("keeps captured-after-cancel money out of PAID state", () => {
    expect(webPaymentSettlementStatus(false, false)).toBe("FAILED");
    expect(webPaymentSettlementStatus(true, true)).toBe("PAID");
    expect(webPaymentSettlementStatus(true, false)).toBe("REFUND_REQUIRED");
  });
});
