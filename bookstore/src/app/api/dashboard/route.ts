import { prismaRead } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import { requirePermission, resolveStoreScope } from "@/lib/auth";
import { requireOrgId } from "@/lib/org-scope";
import { apiError, ok } from "@/lib/api";
import { zonedStartOfDay, zonedStartOfMonth } from "@/lib/time";


async function setupProgress(orgId: string, storeIds: string[]) {
  const [products, stockedVariants, posTerminals, staff, sales] = await Promise.all([
    prismaRead.product.count({ where: { orgId } }),
    prismaRead.inventoryBalance.count({
      where: { onHand: { gt: 0 }, location: { storeId: { in: storeIds } } },
    }),
    prismaRead.posTerminal.count({ where: { storeId: { in: storeIds }, active: true } }),
    prismaRead.user.count({ where: { orgId, active: true } }),
    prismaRead.posTransaction.count({
      where: { status: "COMPLETED", shift: { terminal: { storeId: { in: storeIds } } } },
    }),
  ]);
  return { products, stockedVariants, posTerminals, staff, sales };
}

// GET /api/dashboard — all metrics computed from real transactions (spec §114 Flow 8).
// Report reads are seconds-stale-tolerant → served from the read replica when configured.
export async function GET() {
  try {
    const auth = await requirePermission("reports.store.view");
    const orgId = requireOrgId(auth);
    // Always bounded to caller's org stores (even for unscoped roles).
    const storeScope = resolveStoreScope(auth, undefined, "reports.store.view") ?? [];
    if (storeScope.length === 0) {
      const customerCount = await prismaRead.customer.count({ where: { orgId } });
      return ok({
        today: { revenue: 0, transactions: 0 },
        month: { revenue: 0, transactions: 0 },
        ordersMTD: 0,
        customers: customerCount,
        lowStock: [],
        topProducts: [],
        recentTransactions: [],
        setup: await setupProgress(orgId, []),
      });
    }
    // Business-day windows follow the store's timezone (APP_TIMEZONE), not host TZ.
    const startOfDay = zonedStartOfDay();
    const startOfMonth = zonedStartOfMonth();

    const transactionStoreFilter = Prisma.sql`AND t."storeId" IN (${Prisma.join(storeScope)})`;
    const locationStoreFilter = Prisma.sql`AND l."storeId" IN (${Prisma.join(storeScope)})`;

    const [todayAgg, monthAgg, orderCount, customerCount, lowStock, topProducts, recentTxns, setup] =
      await Promise.all([
        prismaRead.$queryRaw<{ total: string; count: bigint }[]>`
          SELECT COALESCE(SUM(total),0)::text AS total, COUNT(*) AS count FROM "PosTransaction" t
          WHERE t.status = 'COMPLETED' AND t."createdAt" >= ${startOfDay} ${transactionStoreFilter}`,
        prismaRead.$queryRaw<{ total: string; count: bigint }[]>`
          SELECT COALESCE(SUM(total),0)::text AS total, COUNT(*) AS count FROM "PosTransaction" t
          WHERE t.status = 'COMPLETED' AND t."createdAt" >= ${startOfMonth} ${transactionStoreFilter}`,
        prismaRead.order.count({
          where: { createdAt: { gte: startOfMonth }, storeId: { in: storeScope } },
        }),
        prismaRead.customer.count({ where: { orgId } }),
        // low stock: available <= 5 at any store location
        prismaRead.$queryRaw<{ sku: string; name: string; loc: string; available: number }[]>`
          SELECT v.sku, p.name, l.name AS loc, (b."onHand" - b.reserved) AS available
          FROM "InventoryBalance" b
          JOIN "ProductVariant" v ON v.id = b."variantId"
          JOIN "Product" p ON p.id = v."productId"
          JOIN "StockLocation" l ON l.id = b."locationId"
          WHERE p."orgId" = ${orgId} AND l."storeId" IS NOT NULL AND (b."onHand" - b.reserved) <= 5 ${locationStoreFilter}
          ORDER BY (b."onHand" - b.reserved) ASC LIMIT 20`,
        // top products MTD by revenue
        prismaRead.$queryRaw<{ name: string; units: number; revenue: string }[]>`
          SELECT p.name, SUM(i.quantity) AS units, SUM(i.quantity * i."unitPrice")::text AS revenue
          FROM "PosTransactionItem" i
          JOIN "PosTransaction" t ON t.id = i."txId"
          JOIN "ProductVariant" v ON v.id = i."variantId"
          JOIN "Product" p ON p.id = v."productId"
          WHERE p."orgId" = ${orgId} AND t.status = 'COMPLETED' AND t."createdAt" >= ${startOfMonth} ${transactionStoreFilter}
          GROUP BY p.name ORDER BY SUM(i.quantity * i."unitPrice") DESC LIMIT 10`,
        prismaRead.posTransaction.findMany({
          where: { shift: { terminal: { storeId: { in: storeScope } } } },
          take: 10, orderBy: { createdAt: "desc" },
          include: { shift: { include: { terminal: { include: { store: true } } } } },
        }),
        setupProgress(orgId, storeScope),
      ]);

    return ok({
      today: { revenue: Number(todayAgg[0].total), transactions: Number(todayAgg[0].count) },
      month: { revenue: Number(monthAgg[0].total), transactions: Number(monthAgg[0].count) },
      ordersMTD: orderCount,
      customers: customerCount,
      lowStock,
      topProducts,
      recentTransactions: recentTxns.map((t) => ({
        number: t.number, total: Number(t.total), time: t.createdAt,
        store: t.shift.terminal.store.name,
      })),
      setup,
    });
  } catch (err) {
    return apiError(err);
  }
}
