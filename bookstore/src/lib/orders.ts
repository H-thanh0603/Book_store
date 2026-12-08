import { prisma, withTxRetry, TX_OPTIONS } from "./db";
import { fail, nextBusinessNumber } from "./api";
import { applyMovement } from "./inventory";
import { evaluatePromotions, mergeLineDiscounts, claimRedemption, type CartLine } from "./promotions";
import { OrderType, Prisma } from "../generated/prisma/client";

export type CreateOrderInput = {
  channel: "WEB" | "APP" | "MARKETPLACE" | "CALL_CENTER";
  type?: keyof typeof OrderType;
  storeId?: string | null;
  customerId: string;
  locationId?: string | null;
  externalId?: string | null;
  couponCode?: string | null;
  shipping?: { recipientName: string; recipientPhone: string; address: string } | null;
  items: { variantId: string; quantity: number }[];
};

export async function createReservedOrder(
  input: CreateOrderInput,
  actorId?: string,
  client?: Prisma.TransactionClient,
) {
  if (!["WEB", "APP", "MARKETPLACE", "CALL_CENTER"].includes(input.channel))
    fail(400, "VALIDATION", "Invalid order channel");
  if (input.type && !Object.values(OrderType).includes(input.type))
    fail(400, "VALIDATION", "Invalid order type");
  if (typeof input.customerId !== "string" || !input.customerId || !Array.isArray(input.items) || input.items.length === 0)
    fail(400, "VALIDATION", "customerId and items required");
  if (input.storeId != null && typeof input.storeId !== "string") fail(400, "VALIDATION", "Invalid storeId");
  if (input.locationId != null && typeof input.locationId !== "string") fail(400, "VALIDATION", "Invalid locationId");
  if (input.couponCode != null && typeof input.couponCode !== "string") fail(400, "VALIDATION", "Invalid couponCode");
  if (input.shipping && (!input.shipping.recipientName.trim() || !input.shipping.recipientPhone.trim() || !input.shipping.address.trim()))
    fail(400, "VALIDATION", "Shipping recipient, phone and address are required");
  if (new Set(input.items.map((item) => item.variantId)).size !== input.items.length)
    fail(400, "VALIDATION", "A variant may appear only once");
  for (const item of input.items)
    if (typeof item.variantId !== "string" || !item.variantId || !Number.isInteger(item.quantity) || item.quantity <= 0)
      fail(400, "VALIDATION", "Each item needs a variantId and positive integer quantity");

  const db = client ?? prisma;
  // SEC-004: variant ids are client-controlled — scope them to the fulfillment
  // org (store's org, or the location's store org). Cross-tenant variant ids
  // fail closed as unknown variants below.
  let orderOrgId: string | null = null;
  if (input.storeId) {
    // tenant-ok: this lookup resolves the org boundary for the requested store;
    // variants below are constrained to the resulting orgId.
    const s = await db.store.findUnique({ where: { id: input.storeId }, select: { orgId: true } });
    if (!s) fail(404, "NOT_FOUND", "Store not found");
    orderOrgId = s.orgId;
  } else if (input.locationId) {
    const l = await db.stockLocation.findUnique({
      where: { id: input.locationId },
      select: { store: { select: { orgId: true } } },
    });
    orderOrgId = l?.store?.orgId ?? null;
  }
  const variants = await db.productVariant.findMany({
    where: {
      id: { in: input.items.map((item) => item.variantId) },
      active: true,
      ...(orderOrgId ? { orgId: orderOrgId } : {}),
    },
    include: {
      product: true,
      prices: {
        // validFrom lte now (audit PRICE-001) — same fix as the POS path;
        // without it a future-dated price row wins `orderBy validFrom desc`.
        where: {
          priceList: { kind: { in: ["online", "retail"] } },
          validFrom: { lte: new Date() },
          OR: [{ validTo: null }, { validTo: { gt: new Date() } }],
        },
        include: { priceList: true }, orderBy: { validFrom: "desc" },
      },
    },
  });
  if (variants.length !== input.items.length) fail(404, "NOT_FOUND", "Unknown or inactive variant in order");

  const lines: CartLine[] = input.items.map((item) => {
    const variant = variants.find((candidate) => candidate.id === item.variantId)!;
    const unitPrice = variant.prices.find((price) => price.priceList.kind === "online")?.amount
      ?? variant.prices.find((price) => price.priceList.kind === "retail")?.amount ?? 0n;
    return {
      variantId: variant.id, productId: variant.productId, categoryId: variant.product.categoryId,
      quantity: item.quantity, unitPrice,
    };
  });
  const applied = await evaluatePromotions({
    lines, storeId: input.storeId,
    // PromoChannel has no APP/MARKETPLACE/CALL_CENTER members — those channels
    // only match ALL-scoped promos; WEB promos must not leak into them.
    channel: input.channel === "WEB" ? "WEB" : "ALL",
    customerId: input.customerId, couponCode: input.couponCode,
  }, db);
  const discounts = mergeLineDiscounts(applied, lines);
  const subtotal = lines.reduce((sum, line) => sum + line.unitPrice * BigInt(line.quantity), 0n);
  // N3b: zone-based delivery fee, computed server-side from the address —
  // never client-supplied. Pickup orders and staff orders without a shipping
  // address ship free.
  const { quoteShipping } = await import("./shipping");
  const shippingFee = input.shipping ? (await quoteShipping({ address: input.shipping.address, subtotal })).fee : 0n;

  const create = async (tx: Prisma.TransactionClient) => {
    // Customer must exist and be active-ish (real FK target, not a guessed id).
    const customer = await tx.customer.findUnique({
      where: { id: input.customerId, ...(orderOrgId ? { orgId: orderOrgId } : {}) },
    });
    if (!customer) fail(404, "NOT_FOUND", "Unknown customer");

    const location = await tx.stockLocation.findFirst({
      where: input.locationId
        ? { id: input.locationId, active: true }
        : input.storeId
          ? { storeId: input.storeId, type: "STORE_STOCKROOM", active: true }
          : { type: "WAREHOUSE", active: true },
    });
    if (!location) fail(400, "VALIDATION", "No fulfillment location");
    // A pickup/store order must fulfill from that store; location must belong to it.
    if (input.locationId && input.storeId && location.storeId !== input.storeId)
      fail(400, "VALIDATION", "Location does not belong to the requested store");

    const order = await tx.order.create({
      data: {
        number: await nextBusinessNumber("ORD"), channel: input.channel, type: input.type ?? "delivery",
        storeId: input.storeId ?? null, customerId: input.customerId,
        externalId: input.externalId?.trim() || null, status: "CONFIRMED",
        subtotal, discountTotal: discounts.total, total: subtotal - discounts.total + shippingFee,
        shippingFee,
        items: { create: lines.map((line) => ({
          variantId: line.variantId, quantity: line.quantity, unitPrice: line.unitPrice,
          discount: discounts.byVariant.get(line.variantId) ?? 0n,
        })) },
        shipment: input.shipping ? { create: {
          recipientName: input.shipping.recipientName.trim(),
          recipientPhone: input.shipping.recipientPhone.trim(),
          address: input.shipping.address.trim(),
        } } : undefined,
        statusHistory: { create: { fromStatus: null, toStatus: "CONFIRMED", userId: actorId } },
      },
      include: { items: true },
    });
    for (const line of lines) await applyMovement(tx, {
      variantId: line.variantId, locationId: location.id, type: "RESERVATION",
      quantityDelta: 0, reservedDelta: line.quantity, refType: "order", refId: order.id, userId: actorId,
    });
    // Promotion usage counters (+ per-customer, PROMO-001) — atomic claim
    // identical to the POS path so a usage-limited promo can never be
    // over-applied by concurrent web/webhook orders.
    for (const promo of applied) {
      const row = await tx.promotion.findUniqueOrThrow({
        where: { id: promo.promoId, ...(orderOrgId ? { orgId: orderOrgId } : {}) }, select: { usageLimit: true, perCustomerLimit: true },
      });
      const claimed = await tx.promotion.updateMany({
        where: {
          id: promo.promoId,
          ...(orderOrgId ? { orgId: orderOrgId } : {}),
          ...(row.usageLimit === null ? {} : { usedCount: { lt: row.usageLimit } }),
        },
        data: { usedCount: { increment: 1 } },
      });
      if (claimed.count !== 1) fail(409, "VALIDATION", "Promotion usage limit reached");
      if (input.customerId) await claimRedemption(tx, promo.promoId, input.customerId, row.perCustomerLimit);
    }
    // P1: web orders earn loyalty like POS (10.000 VND = 1 point, same
    // SystemConfig rate). Ledger row per order so clawback on return/refund
    // has a refType/refId to reverse. Guest orders without customerId skip.
    const { getSystemConfig } = await import("./api");
    const rate = BigInt(await getSystemConfig<number>("loyalty.vndPerPoint", 10_000));
    const earned = rate > 0n ? (subtotal - discounts.total + shippingFee) / rate : 0n;
    if (earned > 0n) {
      const acct = await tx.loyaltyAccount.upsert({
        where: { customerId: input.customerId },
        create: { customerId: input.customerId },
        update: {},
      });
      const updated = await tx.loyaltyAccount.update({
        where: { id: acct.id },
        data: { points: { increment: Number(earned) } },
      });
      await tx.loyaltyTransaction.create({
        data: {
          accountId: acct.id,
          points: Number(earned),
          balanceAfter: updated.points,
          type: "EARN",
          refType: "order",
          refId: order.id,
        },
      });
    }
    return order;
  };
  return client ? create(client) : withTxRetry(() => prisma.$transaction(create, TX_OPTIONS));
}
