// Pilot schemas for high-risk public/payment/agent boundaries. Keep business-rule
// messages in the domain layer; these schemas prove shape, type, nesting, and caps.
import { z } from "zod";

const id = z.string().trim().min(1).max(128);

export const storefrontCheckoutSchema = z.object({
  idempotencyKey: z.string().min(1).max(128),
  storeId: id,
  fulfillment: z.enum(["delivery", "pickup"]),
  paymentMethod: z.enum(["COD", "VNPAY", "MOMO", "ZALOPAY"]).optional(),
  customer: z.object({
    name: z.string().min(1).max(100),
    phone: z.string().min(1).max(32),
    email: z.string().max(254).optional(),
    address: z.string().max(500).optional(),
  }),
  couponCode: z.string().max(64).optional(),
  items: z.array(z.object({
    variantId: id,
    quantity: z.number().int().positive().max(999),
  })).min(1).max(50),
});

export const paymentRefundPatchSchema = z.object({
  id,
  note: z.string().max(500).nullish(),
});

export const integrationWebhookEnvelopeSchema = z.object({
  eventId: z.string().trim().min(1).max(128),
  event: z.string().trim().min(1).max(80),
  data: z.record(z.string(), z.unknown()),
});

export const conciergeRequestSchema = z.object({
  messages: z.array(z.object({
    role: z.enum(["user", "assistant"]),
    content: z.string().max(4000),
  })).min(1).max(50),
  customer: z.object({
    phone: z.string().max(32).optional(),
    customerId: id.optional(),
    storeId: id.optional(),
  }).optional(),
  chatId: z.string().max(64).optional(),
});
