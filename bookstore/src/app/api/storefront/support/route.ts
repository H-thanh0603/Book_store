// Customer-side support chat. One conversation per (org, customer) by schema;
// closing it archives the staff queue state, and a new customer message reopens
// the same thread instead of silently creating a second identity row.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireCustomerAuth } from "@/lib/customer-auth";
import { apiError } from "@/lib/api";
import { enforceRateLimit } from "@/lib/rate-limit";
import { botReply, shouldEscalate } from "@/lib/support";

const MAX_BODY = 2_000;
const MAX_MESSAGES = 200;

async function customerOrgId(customerId: string) {
  const customer = await prisma.customer.findUnique({
    where: { id: customerId },
    select: { orgId: true },
  });
  if (!customer) throw Object.assign(new Error("Customer not found"), { status: 404, code: "NOT_FOUND" });
  return customer.orgId;
}

export async function GET() {
  try {
    const auth = await requireCustomerAuth();
    const orgId = await customerOrgId(auth.customerId);
    const conversation = await prisma.supportConversation.findUnique({
      where: { orgId_customerId: { orgId, customerId: auth.customerId } },
      select: { id: true, subject: true, status: true, lastMessageAt: true },
    });
    if (!conversation) return NextResponse.json({ conversation: null, messages: [] });
    const newestFirst = await prisma.supportMessage.findMany({
      where: { conversationId: conversation.id },
      orderBy: { createdAt: "desc" },
      take: MAX_MESSAGES + 1,
      select: { id: true, kind: true, body: true, createdAt: true },
    });
    const truncated = newestFirst.length > MAX_MESSAGES;
    const messages = newestFirst.slice(0, MAX_MESSAGES).reverse();
    return NextResponse.json({ conversation, messages, truncated });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireCustomerAuth();
    await enforceRateLimit("support-message", auth.customerId, 12, 60_000);
    const orgId = await customerOrgId(auth.customerId);
    const input = (await req.json().catch(() => ({}))) as { body?: string; subject?: string };
    const text = (input.body ?? "").trim();
    const subject = (input.subject ?? "").trim().slice(0, 120) || null;
    if (!text || text.length > MAX_BODY) {
      return NextResponse.json({ code: "VALIDATION", message: `Tin nhắn phải có 1-${MAX_BODY} ký tự` }, { status: 400 });
    }

    const base = await prisma.supportConversation.upsert({
      where: { orgId_customerId: { orgId, customerId: auth.customerId } },
      create: { orgId, customerId: auth.customerId, subject },
      update: subject ? { subject } : {},
      select: { id: true, status: true },
    });

    const now = new Date();
    const result = await prisma.$transaction(async (tx) => {
      const priorMessages = await tx.supportMessage.count({ where: { conversationId: base.id } });
      const userMessage = await tx.supportMessage.create({
        data: { conversationId: base.id, kind: "USER", body: text },
        select: { id: true, kind: true, body: true, createdAt: true },
      });
      const escalate = shouldEscalate(text);
      const bot = escalate || priorMessages === 0
        ? await tx.supportMessage.create({
            data: { conversationId: base.id, kind: "BOT", body: botReply(text) },
            select: { id: true, kind: true, body: true, createdAt: true },
          })
        : null;
      const status = escalate ? "ESCALATED" : base.status === "CLOSED" ? "OPEN" : base.status;
      const conversation = await tx.supportConversation.update({
        where: { id: base.id },
        data: { lastMessageAt: now, status },
        select: { id: true, subject: true, status: true, lastMessageAt: true },
      });
      return { conversation, messages: bot ? [userMessage, bot] : [userMessage] };
    });
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return apiError(error);
  }
}
