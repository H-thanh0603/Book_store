import { beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => {
  const prismaMock: any = {
    customer: { findUnique: vi.fn(async () => ({ orgId: "org-1" })) },
    supportConversation: {
      findUnique: vi.fn(),
      upsert: vi.fn(async () => ({ id: "conv-1", status: "OPEN" })),
      update: vi.fn(async ({ data }: any) => ({ id: "conv-1", subject: null, status: data.status, lastMessageAt: data.lastMessageAt })),
    },
    supportMessage: {
      findMany: vi.fn(async () => []),
      count: vi.fn(async () => 0),
      create: vi.fn(async ({ data }: any) => ({ id: `msg-${data.kind}`, kind: data.kind, body: data.body, createdAt: new Date("2026-10-01T00:00:00Z") })),
    },
  };
  prismaMock.$transaction = vi.fn(async (callback: any) => callback(prismaMock));
  return { prismaMock };
});

vi.mock("@/lib/db", () => ({ prisma: hoisted.prismaMock }));
vi.mock("@/lib/customer-auth", () => ({
  requireCustomerAuth: vi.fn(async () => ({ customerId: "customer-1" })),
}));
vi.mock("@/lib/rate-limit", () => ({ enforceRateLimit: vi.fn(async () => {}) }));

import { GET, POST } from "./route";

describe("storefront support chat", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.prismaMock.customer.findUnique.mockResolvedValue({ orgId: "org-1" });
    hoisted.prismaMock.supportConversation.upsert.mockResolvedValue({ id: "conv-1", status: "OPEN" });
    hoisted.prismaMock.supportMessage.count.mockResolvedValue(0);
  });

  it("returns an empty thread for a signed-in customer without a conversation", async () => {
    hoisted.prismaMock.supportConversation.findUnique.mockResolvedValue(null);
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ conversation: null, messages: [] });
    expect(hoisted.prismaMock.supportConversation.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { orgId_customerId: { orgId: "org-1", customerId: "customer-1" } },
    }));
  });

  it("creates the first USER message and one BOT acknowledgement", async () => {
    const req = { json: async () => ({ body: "Em muốn hỏi về đơn hàng" }) } as never;
    const res = await POST(req);
    expect(res.status).toBe(201);
    const kinds = hoisted.prismaMock.supportMessage.create.mock.calls.map((call: any[]) => call[0].data.kind);
    expect(kinds).toEqual(["USER", "BOT"]);
    expect(hoisted.prismaMock.supportConversation.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: "OPEN" }),
    }));
  });

  it("escalates explicit requests for a human", async () => {
    const req = { json: async () => ({ body: "Cho em gặp người thật" }) } as never;
    const res = await POST(req);
    expect(res.status).toBe(201);
    expect(hoisted.prismaMock.supportConversation.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: "ESCALATED" }),
    }));
  });

  it("rejects empty messages", async () => {
    const req = { json: async () => ({ body: "   " }) } as never;
    const res = await POST(req);
    expect(res.status).toBe(400);
    expect(hoisted.prismaMock.supportMessage.create).not.toHaveBeenCalled();
  });
});
