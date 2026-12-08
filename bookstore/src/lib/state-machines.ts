// Explicit order-fulfillment state machine. Routes may claim rows with the
// exact current status, but the legal edges live here — not scattered across
// route-local arrays an agent can copy inconsistently.
import type { OrderStatus } from "../generated/prisma/client";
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
