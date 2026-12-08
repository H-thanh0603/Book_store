// Explicit order-fulfillment state machine. Routes may claim rows with the
// exact current status, but the legal edges live here — not scattered across
// route-local arrays an agent can copy inconsistently.
import type { OrderStatus, PosTxStatus, ReturnStatus, ShiftStatus } from "../generated/prisma/client";
import { fail } from "./api";

export type OrderFulfillmentAction =
  | "cancel"
  | "deliver"
  | "start_pick"
  | "pack"
  | "ready"
  | "ship"
  | "collect";

export type OrderFulfillmentTransition = {
  from: readonly OrderStatus[];
  to: OrderStatus;
  auditEvent: string;
};

export const ORDER_FULFILLMENT_TRANSITIONS: Record<OrderFulfillmentAction, OrderFulfillmentTransition> = {
  cancel: {
    from: ["NEW", "CONFIRMED", "ALLOCATED", "PICKING", "PACKED", "READY"],
    to: "CANCELLED",
    auditEvent: "order.cancel",
  },
  deliver: {
    from: ["SHIPPED", "READY"],
    to: "DELIVERED",
    auditEvent: "order.deliver",
  },
  start_pick: {
    from: ["PAID", "CONFIRMED", "ALLOCATED"],
    to: "PICKING",
    auditEvent: "order.start_pick",
  },
  pack: {
    from: ["PICKING"],
    to: "PACKED",
    auditEvent: "order.pack",
  },
  ready: {
    from: ["PACKED"],
    to: "READY",
    auditEvent: "order.ready",
  },
  ship: {
    from: ["PAID", "CONFIRMED", "ALLOCATED", "PICKING", "PACKED", "READY"],
    to: "SHIPPED",
    auditEvent: "order.ship",
  },
  collect: {
    from: ["PAID", "CONFIRMED", "ALLOCATED", "PICKING", "PACKED", "READY"],
    to: "DELIVERED",
    auditEvent: "order.collect",
  },
};

export function assertOrderFulfillmentTransition(
  action: OrderFulfillmentAction,
  from: OrderStatus,
): OrderFulfillmentTransition {
  const transition = ORDER_FULFILLMENT_TRANSITIONS[action];
  if (!transition.from.includes(from)) {
    const verb = action === "ship" || action === "collect" ? "fulfill" : action;
    fail(409, "INVALID_STATUS_TRANSITION", `Cannot ${verb} ${from} order`);
  }
  return transition;
}

// ── POS / returns / web-payment state machines ─────────────────────────────

export const POS_SHIFT_TRANSITIONS = {
  close: { from: ["OPEN"], to: "CLOSED" },
} as const satisfies Record<string, { from: readonly ShiftStatus[]; to: ShiftStatus }>;

export const POS_TRANSACTION_TRANSITIONS = {
  refund: { from: ["COMPLETED"], to: "RETURNED" },
} as const satisfies Record<string, { from: readonly PosTxStatus[]; to: PosTxStatus }>;

export const RETURN_TRANSITIONS = {
  receive: { from: ["REQUESTED"], to: "RECEIVED" },
  refund: { from: ["RECEIVED"], to: "REFUNDED" },
  reject: { from: ["REQUESTED"], to: "REJECTED" },
} as const satisfies Record<string, { from: readonly ReturnStatus[]; to: ReturnStatus }>;

export function assertPosTransactionTransition(
  action: keyof typeof POS_TRANSACTION_TRANSITIONS,
  from: PosTxStatus,
) {
  const transition = POS_TRANSACTION_TRANSITIONS[action];
  if (!(transition.from as readonly PosTxStatus[]).includes(from))
    fail(409, "INVALID_STATUS_TRANSITION", `Cannot ${action} ${from} transaction`);
  return transition;
}

export function assertReturnTransition(
  action: keyof typeof RETURN_TRANSITIONS,
  from: ReturnStatus,
) {
  const transition = RETURN_TRANSITIONS[action];
  if (!(transition.from as readonly ReturnStatus[]).includes(from))
    fail(409, "INVALID_STATUS_TRANSITION", `Cannot ${action} a return in status ${from}`);
  return transition;
}

export type WebPaymentSettlementStatus = "PAID" | "FAILED" | "REFUND_REQUIRED";

/** Terminal WebPayment state for a signed callback. A successful gateway
 *  capture is PAID only when the matching order claim also succeeded; money
 *  captured after expiry/cancel is always REFUND_REQUIRED. */
export function webPaymentSettlementStatus(success: boolean, orderClaimed: boolean): WebPaymentSettlementStatus {
  if (!success) return "FAILED";
  return orderClaimed ? "PAID" : "REFUND_REQUIRED";
}
