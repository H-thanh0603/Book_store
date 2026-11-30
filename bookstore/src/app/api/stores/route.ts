// Agent 2: Store CRUD. GET is a lookup (existing behavior preserved), POST/PATCH add management.
import { NextRequest } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { requirePermission, requireOrgActive, resolveStoreScope } from "@/lib/auth";
import { requireOrgId } from "@/lib/org-scope";
import { assertWithinPlanLimits } from "@/lib/plan-limits";
import { apiError, ok, fail, reqStr, optBool, requireRef } from "@/lib/api";

export async function GET() {
  try {
    const auth = await requireOrgActive();
    const orgId = requireOrgId(auth); // Q35 fail-closed
    const scope = resolveStoreScope(auth);
    const stores = await prisma.store.findMany({
      // Tenant isolation (#7): org-wide role must not list other orgs' stores.
      where: {
        orgId,
        ...(scope ? { id: { in: scope } } : {}),
      },
      select: { id: true, name: true, code: true },
      // Consistency cap (audit perf): stores per org are bounded by plan limits.
      take: 500,
    });
    return ok({ stores });
  } catch (err) {
    return apiError(err);
  }
}

// POST /api/stores { code, name, regionId? } — creates store + default stockroom location
export async function POST(req: NextRequest) {
  try {
    const auth = await requirePermission("admin.config");
    // Plan limit (BILL-001): FREE orgs can't out-grow their paid tier.
    await assertWithinPlanLimits(auth, { stores: 1 });
    const b = await req.json();
    const code = reqStr(b.code, "code", 16);
    const name = reqStr(b.name, "name");
    const orgId = requireOrgId(auth);
    // Multi-tenant default: without an explicit regionId, choose a region in
    // the caller's own org. The old unscoped findFirst usually picked the demo
    // tenant's first region, so a second store became impossible for real tenants.
    const requestedRegionId = b.regionId ? String(b.regionId) : null;
    const region = requireRef(
      requestedRegionId
        ? await prisma.region.findUnique({ where: { id: requestedRegionId }, select: { id: true, orgId: true } })
        : await prisma.region.findFirst({ where: { orgId }, select: { id: true, orgId: true } }),
      "Region",
    );
    // SEC-004/005: the store inherits its org from the region, and the region
    // must belong to the caller's org (legacy superuser without org bypasses).
    if (region.orgId !== orgId)
      fail(403, "FORBIDDEN", "Region belongs to another organization");
    if (await prisma.store.findFirst({ where: { code, orgId: region.orgId } }))
      fail(409, "DUPLICATE", `Store code ${code} exists`);
    try {
      const store = await prisma.store.create({
        data: {
          code, name, regionId: region.id, orgId: region.orgId,
          stockLocations: { create: { name: `${name} — Kho sau`, type: "STORE_STOCKROOM" } },
          // A branch that cannot open POS is not provisioned. Pair the default
          // stockroom with a first terminal, mirroring self-serve signup.
          posTerminals: { create: { name: `${code}-POS-01` } },
        },
        include: { stockLocations: true, posTerminals: true },
      });
      await prisma.auditLog.create({
        data: { actorId: auth.userId, action: "store.create", entity: "Store", entityId: store.id, after: { code: store.code, name: store.name } },
      });
      return ok({ store }, 201);
    } catch (err) {
      // Unique-code race lost → clean 409 instead of a raw 500.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")
        fail(409, "DUPLICATE", `Store code ${code} exists`);
      throw err;
    }
  } catch (err) {
    return apiError(err);
  }
}

// PATCH /api/stores { id, name?, active?, opensAt?, closesAt? }
export async function PATCH(req: NextRequest) {
  try {
    const auth = await requirePermission("admin.config");
    const b = await req.json();
    if (!b.id) fail(400, "VALIDATION", "id required");
    const before = requireRef(await prisma.store.findUnique({ where: { id: b.id } }), "Store");
    if ((before as { orgId?: string }).orgId !== requireOrgId(auth))
      fail(404, "NOT_FOUND", "Store not found");
    const data: Record<string, unknown> = {};
    if ("name" in b) data.name = reqStr(b.name, "name");
    const active = optBool(b.active, "active");
    if (active !== undefined) data.active = active;
    const store = await prisma.store.update({ where: { id: b.id }, data });
    await prisma.auditLog.create({
      data: { actorId: auth.userId, action: "store.update", entity: "Store", entityId: store.id, before: { name: before.name, active: before.active }, after: { name: store.name, active: store.active } },
    });
    return ok({ store });
  } catch (err) {
    return apiError(err);
  }
}
