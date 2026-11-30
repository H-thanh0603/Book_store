// GET /api/refs?kind=suppliers|warehouses|locations|variants|categories|brands|authors|publishers
// Small lookup endpoint for the management pages' dropdowns.
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { requireOrgActive, resolveStoreScope } from "@/lib/auth";
import { requireOrgId } from "@/lib/org-scope";
import { apiError, ok } from "@/lib/api";

export async function GET(req: NextRequest) {
  try {
    const auth = await requireOrgActive();
    const orgId = requireOrgId(auth); // Q35 fail-closed: no org-less roam
    const kind = req.nextUrl.searchParams.get("kind");
    if (kind === "suppliers")
      return ok({ suppliers: await prisma.supplier.findMany({ where: { orgId }, select: { id: true, name: true }, orderBy: { name: "asc" } }) });
    if (kind === "warehouses")
      return ok({ warehouses: await prisma.warehouse.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }) });
    if (kind === "locations") {
      const scope = resolveStoreScope(auth);
      return ok({
        locations: await prisma.stockLocation.findMany({
          select: { id: true, name: true, type: true },
          where: scope
            ? { type: "STORE_STOCKROOM", storeId: { in: scope } }
            : { OR: [{ type: "STORE_STOCKROOM" }, { type: "WAREHOUSE" }] },
          orderBy: { name: "asc" },
        }),
      });
    }
    if (kind === "variants")
      return ok({
        variants: await prisma.productVariant.findMany({
          where: { orgId },
          select: { id: true, sku: true, product: { select: { name: true } } },
          take: 500,
          orderBy: { sku: "asc" },
        }),
      });
    if (kind === "categories") {
      const cats = await prisma.category.findMany({
        select: { id: true, name: true, parentId: true },
        orderBy: { name: "asc" },
      });
      return ok({ categories: cats });
    }
    if (kind === "brands")
      return ok({ brands: await prisma.brand.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }) });
    if (kind === "authors")
      return ok({ authors: await prisma.author.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }) });
    if (kind === "publishers")
      return ok({ publishers: await prisma.publisher.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }) });
    return ok({});
  } catch (err) {
    return apiError(err);
  }
}
