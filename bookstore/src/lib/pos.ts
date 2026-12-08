// POS domain — completeSale is atomic: tx + payments + inventory + movements + loyalty.
import { prisma, withTxRetry, TX_OPTIONS } from "./db";
import { fail } from "./api";
import { applyMovement } from "./inventory";
import { evaluatePromotions, mergeLineDiscounts, claimRedemption, CartLine } from "./promotions";
import { nextBusinessNumber, getSystemConfig } from "./api";
import { MovementType, PaymentMethod, Prisma } from "../generated/prisma/client";
import { enqueueEinvoiceForPosTransaction } from "./einvoice";
const LOYALTY_RATE_FALLBACK = 10_000n; // 10.000 VND = 1 point (spec §101: override via SystemConfig "loyalty.vndPerPoint")

export type CompleteSaleInput = {
  shiftId: string;
  storeId: string;
  userId: string;
  items: { variantId: string; quantity: number; unitPrice?: bigint }[];
  customerId?: string | null;
  redeemPoints?: number;
  couponCode?: string | null; // Phase 2
  idempotencyKey: string;
  payments: { method: PaymentMethod; amount: bigint; giftCardCode?: string }[];
};

export async function completeSale(input: CompleteSaleInput) {
  const totalPaid = input.payments.reduce((s, p) => s + p.amount, 0n);
  const rate = BigInt(await getSystemConfig<number>("loyalty.vndPerPoint", Number(LOYALTY_RATE_FALLBACK)));
  const existing = await prisma.payment.findUnique({
    where: { idempotencyKey: input.idempotencyKey }, include: { tx: true },
  });
  if (existing) {
    if (existing.tx.storeId !== input.storeId)
      fail(409, "DUPLICATE", "Idempotency key belongs to another sale");
    return existing.tx;
  }

  try {
    const result = await withTxRetry(() =>
      prisma.$transaction(async (tx) => {
    const shift = await tx.posShift.findUnique({
      where: { id: input.shiftId }, include: { terminal: true },
    });
    if (!shift || shift.status !== "OPEN") fail(400, "VALIDATION", "Shift not open");
    if (shift.terminal.storeId !== input.storeId)
      fail(400, "VALIDATION", "Shift does not belong to store");
    // tenant-ok: this lookup resolves the org boundary for the permission-checked
    // POS store; tenant-owned variants/promotions below are constrained to it.
    const store = await tx.store.findUnique({
      where: { id: input.storeId },
      select: { orgId: true },
    });
    if (!store) fail(404, "NOT_FOUND", "Store not found");
    const orgId = store.orgId;

    // Build lines with retail prices
    const variantIds = input.items.map((i) => i.variantId);
    const variants = await tx.productVariant.findMany({
      where: { id: { in: variantIds }, active: true, orgId },
      include: {
        product: { include: { category: true } },
        prices: {
          // validFrom lte now (audit PRICE-001): without it a future-dated
          // price row wins `orderBy validFrom desc` and is charged today.
          where: {
            priceList: { kind: "retail" },
            validFrom: { lte: new Date() },
            OR: [{ validTo: null }, { validTo: { gt: new Date() } }],
          },
          orderBy: { validFrom: "desc" },
          take: 1,
        },
      },
    });
    if (variants.length !== new Set(variantIds).size)
      fail(404, "NOT_FOUND", "Unknown or inactive variant in cart");

    const lines: (CartLine & { unitPriceResolved: bigint })[] = input.items.map((i) => {
      const v = variants.find((x) => x.id === i.variantId)!;
      const unitPrice = BigInt(i.unitPrice ?? v.prices[0]?.amount ?? 0n);
      return {
        variantId: v.id,
        productId: v.productId,
        categoryId: v.product.categoryId,
        quantity: i.quantity,
        unitPrice,
        unitPriceResolved: unitPrice,
      };
    });

    const subtotal = lines.reduce((s, l) => s + l.unitPriceResolved * BigInt(l.quantity), 0n);

    // Promotions
    const applied = await evaluatePromotions({
      lines,
      storeId: input.storeId,
      channel: "POS",
      customerId: input.customerId,
      couponCode: input.couponCode,
    }, tx);
    const { byVariant, total: discountTotal } = mergeLineDiscounts(applied, lines);

    // Loyalty redemption
    let loyaltyRedeemed = 0;
    let redeemDiscount = 0n;
    if (input.redeemPoints && input.redeemPoints > 0) {
      if (!input.customerId) fail(400, "VALIDATION", "Redeem requires customer");
      await tx.loyaltyAccount.upsert({
        where: { customerId: input.customerId }, create: { customerId: input.customerId }, update: {},
      });
      const reserved = await tx.loyaltyAccount.updateMany({
        where: { customerId: input.customerId, points: { gte: input.redeemPoints } },
        data: { points: { decrement: input.redeemPoints } },
      });
      if (reserved.count !== 1)
        fail(400, "VALIDATION", "Insufficient loyalty points");
      loyaltyRedeemed = input.redeemPoints;
      redeemDiscount = BigInt(loyaltyRedeemed) * rate;
    }

    const total = subtotal - discountTotal - redeemDiscount;
    if (total < 0n) fail(400, "VALIDATION", "Discount exceeds total");
    if (totalPaid !== total)
      fail(400, "VALIDATION", `Payment mismatch: expected ${total}, got ${totalPaid}`);

    const giftCards = new Map<number, { id: string; balance: bigint }>();
    for (const [index, payment] of input.payments.entries()) {
      if (payment.method !== "GIFT_CARD") continue;
      const code = payment.giftCardCode?.trim().toUpperCase();
      if (!code) fail(400, "VALIDATION", "Gift card payment requires giftCardCode");
      // Audit 2026-08-30 SEC-005: cards are org-scoped — a tenant's code can
      // never debit another tenant's card.
      const card = await tx.giftCard.findFirst({
        where: { code, orgId },
      });
      if (!card || !card.active || (card.expiresAt && card.expiresAt <= new Date()))
        fail(400, "VALIDATION", "Gift card is inactive or expired");
      const debited = await tx.giftCard.updateMany({
        where: { id: card.id, active: true, balance: { gte: payment.amount } },
        data: { balance: { decrement: payment.amount } },
      });
      if (debited.count !== 1) fail(400, "VALIDATION", "Insufficient gift card balance");
      const updated = await tx.giftCard.findUniqueOrThrow({ where: { id: card.id } });
      giftCards.set(index, { id: card.id, balance: updated.balance });
    }

    const saleLocation = await tx.stockLocation.findFirst({
      where: { storeId: input.storeId, type: "STORE_STOCKROOM" },
    });
    if (!saleLocation) fail(400, "VALIDATION", `No stockroom for store ${input.storeId}`);

    const earned = total / rate;

    const number = await nextBusinessNumber("TXN");
    const txn = await tx.posTransaction.create({
      data: {
        number,
        shiftId: input.shiftId,
        storeId: input.storeId,
        customerId: input.customerId ?? null,
        status: "COMPLETED",
        subtotal,
        discountTotal: discountTotal + redeemDiscount,
        total,
        loyaltyEarned: Number(earned),
        loyaltyRedeemed,
        items: {
          create: lines.map((l) => ({
            variantId: l.variantId,
            quantity: l.quantity,
            unitPrice: l.unitPriceResolved,
            discount: byVariant.get(l.variantId) ?? 0n,
            promoId: applied[0]?.promoId ?? null,
          })),
        },
        payments: {
          create: input.payments.map((p, index) => ({
            method: p.method,
            amount: p.amount,
            idempotencyKey: index === 0 ? input.idempotencyKey : undefined,
            giftCardId: giftCards.get(index)?.id ?? null,
          })),
        },
      },
    });

    for (const l of lines) {
      await applyMovement(tx, {
        variantId: l.variantId, locationId: saleLocation.id, type: MovementType.SALE,
        quantityDelta: -l.quantity, refType: "pos_transaction", refId: txn.id,
        userId: input.userId,
      });
    }

    for (const [index, card] of giftCards) {
      await tx.giftCardTransaction.create({
        data: { giftCardId: card.id, amount: -input.payments[index].amount, balanceAfter: card.balance, refType: "pos_transaction", refId: txn.id },
      });
    }

    // Loyalty ledger updates
    if (input.customerId && (earned > 0n || loyaltyRedeemed > 0)) {
      const acct = await tx.loyaltyAccount.upsert({
        where: { customerId: input.customerId },
        create: { customerId: input.customerId },
        update: {},
      });
      const net = Number(earned) - loyaltyRedeemed;
      const updated = await tx.loyaltyAccount.update({
        where: { id: acct.id },
        data: { points: { increment: Number(earned) } },
      });
      if (net !== 0)
        await tx.loyaltyTransaction.create({
          data: {
            accountId: acct.id,
            points: net,
            balanceAfter: updated.points,
            type: net > 0 ? "EARN" : "REDEEM",
            refType: "pos_transaction",
            refId: txn.id,
          },
        });
    }

    // Promotion usage counters (+ per-customer, PROMO-001)
    for (const ap of applied) {
      const promotion = await tx.promotion.findUniqueOrThrow({
        where: { id: ap.promoId, orgId }, select: { usageLimit: true, perCustomerLimit: true },
      });
      const claimed = await tx.promotion.updateMany({
        where: {
          id: ap.promoId,
          orgId,
          ...(promotion.usageLimit === null ? {} : { usedCount: { lt: promotion.usageLimit } }),
        },
        data: { usedCount: { increment: 1 } },
      });
      if (claimed.count !== 1) fail(409, "VALIDATION", "Promotion usage limit reached");
      if (input.customerId) await claimRedemption(tx, ap.promoId, input.customerId, promotion.perCustomerLimit);
    }

    // POS-001: hold the shift OPEN at commit time. closeShift claims
    // OPEN→CLOSED on this same row, so a concurrent close serializes here:
    // either this touch wins (the close then aborts) or the close won
    // (count 0 → this sale aborts instead of landing in a closed shift with
    // wrong expectedCash). Placed last so every side effect above rolls back
    // with it.
    const shiftHeld = await tx.posShift.updateMany({
      where: { id: input.shiftId, status: "OPEN" },
      data: { status: "OPEN" },
    });
    if (shiftHeld.count !== 1)
      fail(409, "INVALID_STATUS_TRANSITION", "Shift was closed during checkout");

    return txn;
    }, TX_OPTIONS));
    // Fire-and-forget e-invoice enqueue. A T-VAN outage must never block a paid sale;
    // the row is created DRAFT and the worker picks it up on the next tick.
    enqueueEinvoiceForPosTransaction(result.id).catch((err) =>
      console.error(JSON.stringify({ level: "error", event: "einvoice_enqueue_failed", txnId: result.id, message: err?.message }))
    );
    return result;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const duplicate = await prisma.payment.findUnique({
        where: { idempotencyKey: input.idempotencyKey }, include: { tx: true },
      });
      if (duplicate) {
        if (duplicate.tx.storeId !== input.storeId)
          fail(409, "DUPLICATE", "Idempotency key belongs to another sale");
        enqueueEinvoiceForPosTransaction(duplicate.tx.id).catch(() => {});
        return duplicate.tx;
      }
    }
    throw error;
  }
}

/** Price a cart without side effects — POS UI preview so the client never guesses totals. */
export async function quoteSale(input: Pick<CompleteSaleInput, "items" | "storeId" | "customerId" | "couponCode" | "redeemPoints">) {
  const rate = BigInt(await getSystemConfig<number>("loyalty.vndPerPoint", Number(LOYALTY_RATE_FALLBACK)));
  // tenant-ok: this lookup resolves the org boundary for the POS store selected
  // by the staff client; variants below are constrained to that org.
  const store = await prisma.store.findUnique({
    where: { id: input.storeId },
    select: { orgId: true },
  });
  if (!store) fail(404, "NOT_FOUND", "Store not found");
  const variantIds = input.items.map((i) => i.variantId);
  const variants = await prisma.productVariant.findMany({
    where: { id: { in: variantIds }, active: true, orgId: store.orgId },
    include: {
      product: { include: { category: true } },
      prices: {
        // Same validity window as completeSale (PRICE-001): future-dated rows
        // must not leak into the preview total.
        where: {
          priceList: { kind: "retail" },
          validFrom: { lte: new Date() },
          OR: [{ validTo: null }, { validTo: { gt: new Date() } }],
        },
        orderBy: { validFrom: "desc" },
        take: 1,
      },
    },
  });
  if (variants.length !== new Set(variantIds).size)
    fail(404, "NOT_FOUND", "Unknown or inactive variant in cart");

  const lines: (CartLine & { unitPriceResolved: bigint })[] = input.items.map((i) => {
    const v = variants.find((x) => x.id === i.variantId)!;
    const unitPrice = BigInt(i.unitPrice ?? v.prices[0]?.amount ?? 0n);
    return {
      variantId: v.id, productId: v.productId, categoryId: v.product.categoryId,
      quantity: i.quantity, unitPrice, unitPriceResolved: unitPrice,
    };
  });

  const subtotal = lines.reduce((s, l) => s + l.unitPriceResolved * BigInt(l.quantity), 0n);
  const applied = await evaluatePromotions({
    lines, storeId: input.storeId, channel: "POS", customerId: input.customerId, couponCode: input.couponCode,
  });
  const { total: discountTotal } = mergeLineDiscounts(applied, lines);

  let redeemable = 0;
  let redeemDiscount = 0n;
  const requested = input.redeemPoints ?? 0;
  if (requested > 0 && input.customerId) {
    const acct = await prisma.loyaltyAccount.findUnique({ where: { customerId: input.customerId } });
    if (acct && acct.points >= requested) {
      redeemable = requested;
      redeemDiscount = BigInt(redeemable) * rate;
    }
  }
  let total = subtotal - discountTotal - redeemDiscount;
  if (total < 0n) {
    // cap redemption so discounts never push total negative
    redeemDiscount = subtotal - discountTotal;
    redeemable = Number(redeemDiscount / rate);
    total = 0n;
  }

  // VAT-inclusive breakdown (informational — total unchanged, see lib/tax.ts).
  const { sumIncludedTax } = await import("./tax");
  const rateByVariant = new Map(variants.map((v) => [v.id, Number(v.product.taxRate ?? 0.08)]));
  const taxAmount = sumIncludedTax(
    lines.map((l) => ({ grossMinor: l.unitPriceResolved * BigInt(l.quantity), rate: rateByVariant.get(l.variantId) ?? 0.08 }))
  );

  return {
    lines: lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity, unitPrice: Number(l.unitPriceResolved) })),
    subtotal: Number(subtotal), discountTotal: Number(discountTotal),
    taxAmount: Number(taxAmount),
    redeemDiscount: Number(redeemDiscount), redeemable, total: Number(total),
    promos: applied.map((ap) => ({ name: ap.name, discountTotal: Number(ap.discountTotal) })),
  };
}

/**
 * Refund a completed POS transaction — whole or partial per-item.
 * Cumulative guard: prior REFUND txs (mirrored negatives, refType pos_refund)
 * are summed per variant, so two partials can never exceed the sold qty.
 * Partial keeps orig COMPLETED (still refundable until fully returned);
 * a whole refund flips it RETURNED. No migration — negatives are the ledger.
 */
export async function refundSale(
  txNumber: string, shiftId: string, userId: string,
  opts: { storeId?: string; reason?: string; items?: { variantId: string; quantity: number }[] } = {},
) {
  return withTxRetry(() =>
    prisma.$transaction(async (tx) => {
    const orig = await tx.posTransaction.findUnique({
      where: { number: txNumber },
      include: { items: true, payments: true },
    });
    if (!orig) fail(404, "NOT_FOUND", "Transaction not found");
    if (opts.storeId && orig.storeId !== opts.storeId) fail(403, "FORBIDDEN", "Transaction belongs to another store");
    assertPosTransactionTransition("refund", orig.status);
    const shift = await tx.posShift.findUnique({ where: { id: shiftId }, include: { terminal: true } });
    if (!shift || shift.status !== "OPEN") fail(400, "VALIDATION", "Refund shift not open");
    if (shift.terminal.storeId !== orig.storeId) fail(403, "FORBIDDEN", "Refund shift belongs to another store");

    // Partial selection: default = whole txn. Each requested qty must be a
    // positive integer within the REMAINING (sold − already refunded) qty.
    // MED-12: refund txs carry origTxId → the sale they reverse. Prior
    // partials are a direct indexed join — no audit-scan cap, no seq-scan.
    // Legacy refunds (origTxId NULL, audit row pruned) fall back to the
    // audit-trail path below for rows still inside the migration window.
    const priorRefundTxIds = (
      await tx.posTransaction.findMany({
        where: { origTxId: orig.id },
        select: { id: true },
      })
    ).map((r) => r.id);
    // Legacy fallback: refunds recorded before origTxId existed only show up
    // in the audit trail. Bounded to this tx's audit rows — still indexed via
    // AuditLog(entity, entityId) once we filter by refundedTx number on rows
    // that point back at this sale's id-space. Rare path post-backfill.
    if (priorRefundTxIds.length === 0) {
      const legacy = await tx.auditLog.findMany({
        where: {
          action: "pos.refund", entityId: { not: null },
          createdAt: { gte: orig.createdAt },
        },
        select: { entityId: true, after: true },
        orderBy: { createdAt: "desc" },
        take: 500,
      });
      priorRefundTxIds.push(
        ...legacy
          .filter((a) => (a.after as { refundedTx?: unknown } | null)?.refundedTx === txNumber)
          .map((a) => a.entityId as string),
      );
    }
    const priorItems = priorRefundTxIds.length
      ? await tx.posTransactionItem.findMany({
          where: { txId: { in: priorRefundTxIds } },
          select: { variantId: true, quantity: true },
        })
      : [];
    const refundedQty = new Map<string, number>();
    for (const r of priorItems)
      refundedQty.set(r.variantId, (refundedQty.get(r.variantId) ?? 0) + -r.quantity);
    const targets = (opts.items?.length ? opts.items : orig.items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })))
      .map((req) => {
        if (!Number.isInteger(req.quantity) || req.quantity <= 0)
          fail(400, "VALIDATION", "each refund item needs a positive integer quantity");
        const line = orig.items.find((i) => i.variantId === req.variantId);
        const already = refundedQty.get(req.variantId) ?? 0;
        if (!line || already + req.quantity > line.quantity)
          fail(400, "VALIDATION", `Cannot refund ${req.quantity} of ${line?.quantity ?? 0} (already refunded ${already})`);
        const share = req.quantity / line.quantity;
        return {
          variantId: line.variantId, quantity: req.quantity, unitPrice: line.unitPrice,
          discount: BigInt(Math.round(Number(line.discount) * share)),
        };
      });
    const isWhole = targets.length === orig.items.length &&
      targets.every((t) => {
        const line = orig.items.find((i) => i.variantId === t.variantId)!;
        return t.quantity === line.quantity && (refundedQty.get(t.variantId) ?? 0) === 0;
      });
    // Whole refunds retire the original (single RETUNED claim); partials
    // leave it COMPLETED so the remainder stays refundable. Both paths
    // claim — concurrent doubles serialize here.
    if (isWhole) {
      const claimed = await tx.posTransaction.updateMany({
        where: { id: orig.id, status: POS_TRANSACTION_TRANSITIONS.refund.from[0] }, data: { status: POS_TRANSACTION_TRANSITIONS.refund.to },
      });
      if (claimed.count !== 1) fail(409, "INVALID_STATUS_TRANSITION", "Transaction was already refunded");
    } else {
      await tx.$queryRaw`SELECT id FROM "PosTransaction" WHERE id = ${orig.id} FOR UPDATE`;
      const fresh = await tx.posTransaction.findUniqueOrThrow({ where: { id: orig.id }, select: { status: true } });
      if (fresh.status !== "COMPLETED") fail(409, "INVALID_STATUS_TRANSITION", "Transaction was already refunded");
    }

    const location = await tx.stockLocation.findFirst({
      where: { storeId: orig.storeId, type: "STORE_STOCKROOM" },
    });
    if (!location) fail(400, "VALIDATION", `No stockroom for store ${orig.storeId}`);
    for (const t of targets)
      await applyMovement(tx, {
        variantId: t.variantId, locationId: location.id, type: MovementType.RETURN,
        quantityDelta: t.quantity, refType: "pos_refund", refId: orig.id, userId,
      });

    // Gift-card + loyalty reverse only on whole refunds: a partial would
    // need pro-rata splits of card restores and point claws across shared
    // payments — whole keeps the money math exact, partial covers stock+cash.
    if (isWhole) {
      for (const p of orig.payments) {
        if (p.method !== "GIFT_CARD" || !p.giftCardId || p.amount <= 0n) continue;
        const card = await tx.giftCard.update({ where: { id: p.giftCardId }, data: { balance: { increment: p.amount } } });
        await tx.giftCardTransaction.create({
          data: { giftCardId: card.id, amount: p.amount, balanceAfter: card.balance, refType: "pos_refund", refId: orig.id },
        });
      }

      // Reverse loyalty: claw back earned, restore redeemed. Fail if points were already spent.
      if (orig.customerId && (orig.loyaltyEarned > 0 || orig.loyaltyRedeemed > 0)) {
        const acct = await tx.loyaltyAccount.upsert({
          where: { customerId: orig.customerId },
          create: { customerId: orig.customerId },
          update: {},
        });
        const net = orig.loyaltyRedeemed - orig.loyaltyEarned;
        const adjusted = await tx.loyaltyAccount.updateMany({
          where: { id: acct.id, ...(net < 0 ? { points: { gte: -net } } : {}) },
          data: { points: { increment: net } },
        });
        if (adjusted.count !== 1) fail(400, "VALIDATION", "Customer no longer has enough points to revoke");
        const updated = await tx.loyaltyAccount.findUniqueOrThrow({ where: { id: acct.id } });
        if (net !== 0)
          await tx.loyaltyTransaction.create({
            data: {
              accountId: acct.id, points: net, balanceAfter: updated.points,
              type: net > 0 ? "EARN" : "REDEEM", refType: "pos_refund", refId: orig.id,
            },
          });
      }
    } else if (orig.payments.some((p) => p.method === "GIFT_CARD" && p.giftCardId)) {
      fail(400, "VALIDATION", "Partial refund unavailable on gift-card sales — refund the whole transaction");
    }

    const number = await nextBusinessNumber("REF");
    const subtotal = targets.reduce((s, t) => s + t.unitPrice * BigInt(t.quantity), 0n);
    const discountTotal = targets.reduce((s, t) => s + t.discount, 0n);
    const refund = await tx.posTransaction.create({
      data: {
        number, shiftId, storeId: orig.storeId, customerId: orig.customerId, status: "COMPLETED",
        origTxId: orig.id, // MED-12: direct link so later partials resolve indexed
        subtotal: -subtotal, discountTotal: -discountTotal, total: -(subtotal - discountTotal),
        loyaltyEarned: isWhole ? -orig.loyaltyEarned : 0,
        loyaltyRedeemed: isWhole ? -orig.loyaltyRedeemed : 0,
        items: {
          create: targets.map((t) => ({
            variantId: t.variantId, quantity: -t.quantity, unitPrice: t.unitPrice, discount: -t.discount,
          })),
        },
        // Cash out only: card/gift splits stay on the original — the drawer
        // hands back subtotal-discount in cash. Whole keeps the old mirror.
        payments: {
          create: isWhole
            ? orig.payments.map((p) => ({ method: p.method, amount: -p.amount }))
            : [{ method: "CASH" as const, amount: -(subtotal - discountTotal) }],
        },
      },
    });
    void opts.reason; // recorded in the audit log by the route
    // POS-001: same shift-hold as completeSale — the mirrored refund tx lands
    // on this shift, so it must still be OPEN at commit time.
    const refundShiftHeld = await tx.posShift.updateMany({
      where: { id: shiftId, status: "OPEN" },
      data: { status: "OPEN" },
    });
    if (refundShiftHeld.count !== 1)
      fail(409, "INVALID_STATUS_TRANSITION", "Shift was closed during refund");
    return refund;
  }, TX_OPTIONS));
}

export async function openShift(terminalId: string, cashierId: string, openingCash: bigint) {
  const existing = await prisma.posShift.findFirst({
    where: { terminalId, status: "OPEN" },
  });
  if (existing) fail(409, "VALIDATION", "Terminal already has an open shift");
  try {
    return await prisma.posShift.create({ data: { terminalId, cashierId, openingCash } });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")
      fail(409, "VALIDATION", "Terminal already has an open shift");
    throw error;
  }
}

export async function closeShift(shiftId: string, closingCash: bigint, userId?: string) {
  return withTxRetry(() =>
    prisma.$transaction(async (tx) => {
    // POS-001: claim OPEN→CLOSED FIRST, then snapshot the transactions. The
    // old order (snapshot → claim) let a sale commit in between: missed from
    // expectedCash yet attached to a closed shift. Claim-first serializes on
    // the shift row — and every sale/refund path re-holds OPEN before commit
    // (see completeSale/refundSale), so anything committing after this claim
    // aborts, and everything snapshotted below is final.
    const claimed = await tx.posShift.updateMany({
      where: { id: shiftId, status: POS_SHIFT_TRANSITIONS.close.from[0] },
      data: { status: POS_SHIFT_TRANSITIONS.close.to, closedAt: new Date() },
    });
    if (claimed.count !== 1) fail(400, "VALIDATION", "Shift not open");
    const shift = await tx.posShift.findUnique({
      where: { id: shiftId },
      // A RETURNED (refunded) original still took real cash into the drawer at
      // sale time; its mirrored negative lives on a COMPLETED refund tx. Count
      // both or every refund silently understates the drawer by the sale amount.
      include: {
        transactions: {
          where: { status: { in: ["COMPLETED", "RETURNED"] } },
          include: { payments: true },
        },
      },
    });
    if (!shift) fail(404, "NOT_FOUND", "Shift not found");
    let cashTotal = 0n;
    for (const t of shift.transactions)
      for (const p of t.payments) if (p.method === "CASH") cashTotal += p.amount;
    const expected = shift.openingCash + cashTotal;
    const closed = await tx.posShift.update({
      where: { id: shiftId },
      data: {
        closingCash,
        expectedCash: expected,
        variance: closingCash - expected,
      },
    });
    await tx.auditLog.create({
      data: {
        actorId: userId ?? null, action: "shift.close", entity: "PosShift", entityId: shiftId,
        after: { variance: Number(closed.variance) },
      },
    });
    return closed;
  }, TX_OPTIONS));
}
import { POS_SHIFT_TRANSITIONS, POS_TRANSACTION_TRANSITIONS, assertPosTransactionTransition } from "./state-machines";
