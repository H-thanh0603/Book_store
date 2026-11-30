// Self-serve org signup. Creates a tenant that is usable immediately:
// Organization (TRIAL), FREE-plan Subscription, one Region, one Store with a
// stockroom/shelf/POS terminal, the complete staff RBAC matrix, and an
// org-wide owner UserRole. The whole bootstrap is one transaction so a failed
// signup can never leave a tenant without an owner or a store that POS cannot open.

import { prisma } from "./db";
import { createSession, hashPassword } from "./auth";
import { PERMISSION_CODES, ROLE_PERMISSIONS } from "./permissions";
import type { Prisma } from "../generated/prisma/client";

const DEFAULT_TRIAL_DAYS = 14;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type SignupTx = Prisma.TransactionClient;

function signupError(status: number, code: string, message: string): never {
  throw Object.assign(new Error(message), { status, code });
}

function slugify(name: string) {
  return name
    .toLowerCase()
    .replace(/đ/g, "d") // Đ/đ don't decompose under NFD; map before normalize
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "org";
}

async function uniqueSlug(tx: SignupTx, base: string): Promise<string> {
  let slug = base;
  let n = 1;
  while (await tx.organization.findUnique({ where: { slug } })) {
    n += 1;
    slug = `${base}-${n}`;
  }
  return slug;
}

async function ensureRolesAndPerms(tx: SignupTx): Promise<Map<string, { id: string }>> {
  const permissions = new Map<string, { id: string }>();
  for (const code of PERMISSION_CODES) {
    const permission = await tx.permission.upsert({
      where: { code },
      create: { code },
      update: {},
      select: { id: true },
    });
    permissions.set(code, permission);
  }

  const roles = new Map<string, { id: string }>();
  for (const [roleName, codes] of Object.entries(ROLE_PERMISSIONS)) {
    const role = await tx.role.upsert({
      where: { name: roleName },
      create: { name: roleName },
      update: {},
      select: { id: true },
    });
    roles.set(roleName, role);
    for (const code of codes) {
      const permission = permissions.get(code);
      if (!permission) throw new Error(`RBAC matrix references unknown permission: ${code}`);
      await tx.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: permission.id } },
        create: { roleId: role.id, permissionId: permission.id },
        update: {},
      });
    }
  }
  return roles;
}

function trialDays(): number {
  const parsed = Number(process.env.SIGNUP_TRIAL_DAYS ?? DEFAULT_TRIAL_DAYS);
  return Number.isInteger(parsed) && parsed > 0 && parsed <= 90 ? parsed : DEFAULT_TRIAL_DAYS;
}

export type SignupInput = {
  orgName: string;
  ownerName?: string;
  email: string;
  password: string;
  storeName?: string;
};

export async function signup(input: SignupInput): Promise<{ orgId: string; userId: string; storeId: string; slug: string }> {
  const orgName = input.orgName.trim();
  const email = input.email.trim().toLowerCase();
  const storeName = input.storeName?.trim() || `${orgName} - Trụ sở`;
  if (orgName.length < 2 || orgName.length > 80) signupError(400, "VALIDATION", "orgName 2-80 chars");
  if (!EMAIL_RE.test(email)) signupError(400, "VALIDATION", "valid email required");
  if (input.password.length < 10) signupError(400, "VALIDATION", "password >= 10 chars");
  if (storeName.length > 120) signupError(400, "VALIDATION", "storeName must be at most 120 chars");

  const passwordHash = hashPassword(input.password);
  const result = await prisma.$transaction(async (tx) => {
    if (await tx.user.findUnique({ where: { email } }))
      signupError(409, "CONFLICT", "Email already registered");

    const freePlan = await tx.plan.upsert({
      where: { code: "FREE" },
      update: {},
      create: {
        code: "FREE",
        name: "Free",
        monthlyPriceCents: 0,
        maxStores: 1,
        maxUsers: 3,
        features: { eInvoice: false, multiStore: false, webhooks: false, maxWebhookEndpoints: 2 },
      },
    });

    const trialEndsAt = new Date(Date.now() + trialDays() * 86_400_000);
    const slug = await uniqueSlug(tx, slugify(orgName));
    const org = await tx.organization.create({
      data: { name: orgName, slug, status: "TRIAL", trialEndsAt },
    });
    const region = await tx.region.create({ data: { name: "Mặc định", orgId: org.id } });
    const compactSlug = slug.replace(/[^a-z0-9]/gi, "").slice(0, 8).toUpperCase() || "STORE";
    const store = await tx.store.create({
      data: {
        code: `${compactSlug}-HQ`,
        name: storeName,
        regionId: region.id,
        orgId: org.id,
      },
    });
    const stockroom = await tx.stockLocation.create({
      data: { name: `${storeName} — Kho sau`, type: "STORE_STOCKROOM", storeId: store.id },
    });
    await tx.stockLocation.create({
      data: { name: `${storeName} — Kệ A`, type: "STORE_SHELF", storeId: store.id, parentId: stockroom.id },
    });
    await tx.posTerminal.create({ data: { storeId: store.id, name: "POS-HQ-01" } });

    await tx.subscription.create({
      data: {
        orgId: org.id,
        planId: freePlan.id,
        status: "TRIAL",
        currentPeriodStart: new Date(),
        currentPeriodEnd: trialEndsAt,
      },
    });

    const roles = await ensureRolesAndPerms(tx);
    const ownerRole = roles.get("owner");
    if (!ownerRole) throw new Error("RBAC bootstrap did not create owner role");
    const user = await tx.user.create({
      data: { email, passwordHash, orgId: org.id, active: true },
    });
    await tx.userRole.create({
      data: { userId: user.id, roleId: ownerRole.id, storeId: null, scopeKey: "*" },
    });

    return { org, user, store };
  });

  await createSession(result.user.id);
  return { orgId: result.org.id, userId: result.user.id, storeId: result.store.id, slug: result.org.slug };
}
