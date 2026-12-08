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

// Payment/carrier callback schemas. These validate shape and bounded types;
// they never replace gateway signature verification and are applied only after
// the exact signed payload has been verified.
export const vnpaySignedCallbackSchema = z.object({
  vnp_TxnRef: z.string().min(1).max(128),
  vnp_Amount: z.string().regex(/^\d{1,18}$/),
  vnp_ResponseCode: z.string().regex(/^\d{2}$/),
  vnp_TransactionStatus: z.string().regex(/^\d{2}$/),
  vnp_OrderInfo: z.string().max(255).optional(),
}).loose();

export const momoSignedCallbackSchema = z.object({
  amount: z.string().regex(/^\d{1,15}$/),
  orderId: z.string().min(1).max(128),
  partnerCode: z.string().min(1).max(64),
  requestId: z.string().min(1).max(128),
  requestType: z.string().min(1).max(64),
  resultCode: z.string().regex(/^-?\d{1,4}$/),
  orderInfo: z.string().max(255).optional(),
  extraData: z.string().max(1024).optional(),
}).loose();


export const zalopayIpnEnvelopeSchema = z.object({
  data: z.union([z.string().max(10_000), z.record(z.string(), z.unknown())]),
  mac: z.string().min(1).max(128),
}).loose();

export const zalopaySignedDataSchema = z.object({
  app_trans_id: z.string().min(1).max(160),
  amount: z.union([z.string().regex(/^\d{1,15}$/), z.number().int().nonnegative()]),
  status: z.union([z.string().regex(/^\d{1,2}$/), z.number().int()]),
}).loose();

export const carrierWebhookSchema = z.object({
  secret: z.string().max(256).optional(),
  provider: z.string().min(1).max(32),
  trackingNumber: z.string().min(1).max(128),
  status: z.union([z.string().max(64), z.number().int()]).optional(),
}).loose();
