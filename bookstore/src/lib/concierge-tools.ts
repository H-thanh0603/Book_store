// Typed concierge tool registry. Tool contracts, argument schemas, and server-side
// execution live together so the route only orchestrates the LLM loop.
import { z } from "zod";
import { getStorefrontBackend, isUnavailable, type CheckoutCard } from "./commerce";
import { quoteStorefrontOrder } from "./storefront";
import { rememberPreference, type MemorySubject } from "./customer-memory";
import { prismaRead, prisma as prismaWrite } from "./db";
import { fenceUntrusted, fenceToolResult } from "./fencing";
import { normalizePlan, type PlanStep } from "./agent-plan";
import { saveServerCart } from "./server-cart";
import { enforceRateLimit } from "./rate-limit";

// Tool contract: search the real catalog only. The model must ground every
// product it mentions in tool results — never from its own knowledge.
const SEARCH_TOOL = {
  type: "function" as const,
  function: {
    name: "search_products",
    description:
      "Tìm kiếm sản phẩm trong catalogue nhà sách (sách, đồ chơi, văn phòng phẩm, quà tặng). " +
      "Trả về sản phẩm thật đang bán kèm giá và tồn kho. Luôn dùng tool này trước khi giới thiệu bất kỳ sản phẩm nào. " +
      "Dùng từ khóa ngắn theo tên sản phẩm/tác giả/thể loại, ví dụ 'trinh thám', 'murakami', 'balo'.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Từ khóa tìm kiếm tiếng Việt" },
      },
      required: ["query"],
    },
  },
};

// Low-risk write: validated server-side (allowlisted keys, length caps, no
// secrets) and scoped to the host-provided identity. Lets the assistant
// remember what the shopper tells it across turns.
const REMEMBER_TOOL = {
  type: "function" as const,
  function: {
    name: "remember_preference",
    description:
      "Lưu điều khách vừa cho biết (thể loại/tác giả/ngân sách/người nhận/dịp/định dạng/ngôn ngữ). Chỉ gọi khi khách nói rõ sở thích. Không lưu tên, SĐT, địa chỉ, số thẻ.",
    parameters: {
      type: "object",
      properties: {
        key: { type: "string", description: "Một trong: genre, author, budget, recipient, occasion, format, language" },
        value: { type: "string", description: "Giá trị cần nhớ, ngắn gọn" },
      },
      required: ["key", "value"],
    },
  },
};

// Read-only checkout card: validates through the same quote engine the human
// checkout runs, then renders the cart for the HOST to complete. The agent
// never creates an order — the shopper presses Thanh toán on checkoutUrl.
const PREPARE_CHECKOUT_TOOL = {
  type: "function" as const,
  function: {
    name: "prepare_checkout",
    description:
      "Chuẩn bị giỏ hàng để khách thanh toán: kiểm tra tồn kho/giá/coupon và trả về checkoutUrl. Chỉ gọi khi khách CHỐT mua (đã rõ món + số lượng + chi nhánh). Không bao giờ tự tạo đơn.",
    parameters: {
      type: "object",
      properties: {
        storeId: { type: "string", description: "ID chi nhánh khách chọn" },
        items: {
          type: "object",
          description: "Danh sách {variantId: số lượng}",
          additionalProperties: { type: "number" },
        },
        couponCode: { type: "string", description: "Mã giảm giá (tùy chọn)" },
      },
      required: ["storeId", "items"],
    },
  },
};

// Two-way cart: the agent adds/removes lines on the SAME server cart the
// shop syncs with. Staged by name but instant by effect — the shopper still
// presses Thanh toán; the agent never checks out.
const SYNC_CART_TOOL = {
  type: "function" as const,
  function: {
    name: "sync_cart",
    description:
      "Cập nhật giỏ hàng của khách (cộng/thêm bớt món). Gọi khi khách yêu cầu thêm/bớt hàng TRƯỚC khi chốt đơn. Không tự thanh toán.",
    parameters: {
      type: "object",
      properties: {
        items: {
          type: "object",
          description: "Toàn bộ giỏ sau cập nhật: {variantId: số lượng}",
          additionalProperties: { type: "number" },
        },
      },
      required: ["items"],
    },
  },
};

// Back-in-stock subscription: registers a PENDING StockAlert the worker
// fulfils when inventory returns. Read-only wrt orders — pure subscription.
const WATCH_STOCK_TOOL = {
  type: "function" as const,
  function: {
    name: "watch_stock",
    description:
      "Đăng ký nhận thông báo khi món hàng hết hàng có hàng trở lại. Gọi khi khách muốn món hiện chưa có. Chỉ dùng variantId từ kết quả search.",
    parameters: {
      type: "object",
      properties: {
        variantId: { type: "string", description: "ID phiên bản sản phẩm từ kết quả search" },
      },
      required: ["variantId"],
    },
  },
};

// Multi-step plan builder: greedy budget-fit combo over REAL catalog rows,
// totals validated by the same quote engine. Model narrates the result.
const PLAN_COMBO_TOOL = {
  type: "function" as const,
  function: {
    name: "plan_combo",
    description:
      "Lập combo/danh sách mua theo ngân sách từ catalogue thật (VD: 'combo quà dưới 500k gồm sách + bút + gấu'). Trả về từng món kèm tổng đã kiểm tra. Dùng khi khách cần combo/danh sách nhiều món theo ngân sách.",
    parameters: {
      type: "object",
      properties: {
        budget: { type: "number", description: "Ngân sách tối đa (VND)" },
        queries: {
          type: "array",
          items: { type: "string" },
          description: "1-4 nhóm hàng cần có trong combo, mỗi mục 1 từ khóa tìm (VD: ['sách thiếu nhi', 'bút', 'đồ chơi'])",
        },
      },
      required: ["budget", "queries"],
    },
  },
};

// Side-by-side comparison over REAL catalog rows: the model passes 2-4
// variantIds (from search results) and gets back price/stock/category per
// item — all from the DB, so a comparison never invents specs or prices.
const COMPARE_TOOL = {
  type: "function" as const,
  function: {
    name: "compare_products",
    description:
      "So sánh 2-4 sản phẩm cạnh nhau (giá, tồn kho, thể loại, tác giả). Chỉ dùng variantId từ kết quả search_products. Dùng khi khách hỏi 'loại nào tốt', 'khác nhau thế nào', 'so sánh'.",
    parameters: {
      type: "object",
      properties: {
        variantIds: {
          type: "array",
          items: { type: "string" },
          description: "2-4 variantId từ kết quả search",
        },
      },
      required: ["variantIds"],
    },
  },
};

// Customer's usable vouchers: active org promos with a code, not exhausted,
// within time window. Lets the model apply a real coupon instead of
// inventing one ("mã GIAM10" that doesn't exist).
const VOUCHER_TOOL = {
  type: "function" as const,
  function: {
    name: "get_user_vouchers",
    description:
      "Lấy danh sách mã giảm giá khách đang dùng được (mã, giá trị, điều kiện). Gọi khi khách hỏi 'có mã nào không', trước khi chốt đơn, hoặc khi prepare_checkout không kèm coupon.",
    parameters: {
      type: "object",
      properties: {},
    },
  },
};

// Self-authored task plan: the model declares multi-step work (max 5 steps
// via lib/agent-plan), so progress survives across turns and reloads.
// A plan is a declaration only — every step still executes through the
// fixed allowlisted tools; a plan row can never grant a capability.
const UPDATE_PLAN_TOOL = {
  type: "function" as const,
  function: {
    name: "update_plan",
    description:
      "Ghi lại kế hoạch nhiều bước của chính mình khi nhiệm vụ phức tạp (VD: so sánh 3 cuốn, tìm quà cho 2 người). Gọi khi bắt đầu và mỗi khi 1 bước xong/đổi hướng. Khách thấy tiến độ từ đây.",
    parameters: {
      type: "object",
      properties: {
        steps: {
          type: "array",
          items: {
            type: "object",
            properties: {
              title: { type: "string", description: "Tên bước, ngắn gọn" },
              status: { type: "string", description: "pending | doing | done" },
            },
            required: ["title"],
          },
          description: "Tối đa 5 bước",
        },
      },
      required: ["steps"],
    },
  },
};

export type CatalogItem = {
  id: string; productId: string; name: string;
  category: string; price: number | null;
  inStock: boolean; author: string | null;
};

export type ComboPlan = {
  ok: boolean; budget?: number;
  items?: { variantId: string; name: string; price: number; nhom?: string }[];
  total?: number; fitsBudget?: boolean; reason?: string;
};

export type ComparedRow = {
  variantId: string; found: boolean; sku?: string; variantName?: string;
  productName?: string; description?: string; price?: number | null;
  available?: number; inStock?: boolean;
};

export type ConciergeToolContext = {
  // The concierge host currently resolves memory/write subjects only from a
  // customer session, never from body-supplied phone text.
  subject: Extract<MemorySubject, { customerId: string }> | null;
  hostStore: { id: string; name: string } | null;
  orgId: string | null;
};

type ConciergeToolExecution = {
  result: unknown;
  ok: boolean;
  catalog?: CatalogItem[];
  checkoutCard?: CheckoutCard;
  comboPlan?: ComboPlan;
  comparison?: ComparedRow[];
  updatedPlan?: PlanStep[];
  maxContentLength?: number;
};

export const CONCIERGE_TOOL_DEFINITIONS = {
  update_plan: UPDATE_PLAN_TOOL,
  search_products: SEARCH_TOOL,
  compare_products: COMPARE_TOOL,
  get_user_vouchers: VOUCHER_TOOL,
  remember_preference: REMEMBER_TOOL,
  prepare_checkout: PREPARE_CHECKOUT_TOOL,
  sync_cart: SYNC_CART_TOOL,
  watch_stock: WATCH_STOCK_TOOL,
  plan_combo: PLAN_COMBO_TOOL,
} as const;

async function searchConciergeProducts(query: string): Promise<CatalogItem[]> {
  try {
    // Shopping-agent contract: the agent loop reads only backend results.
    const result = await getStorefrontBackend().searchProducts({ q: query });
    if (isUnavailable(result)) return [];
    return result.products.slice(0, 12).map((p) => {
      const first = p.variants[0];
      return fenceToolResult({
        id: first?.id ?? p.id,
        productId: p.id,
        name: p.name,
        category: p.category?.name ?? "Sách",
        price: first?.price ?? null,
        inStock: (first?.available ?? 0) > 0,
        author: p.author?.name ?? null,
      }) as CatalogItem;
    });
  } catch {
    return [];
  }
}

const searchArgsSchema = z.object({ query: z.string().max(80) });
const rememberArgsSchema = z.object({ key: z.string().max(40), value: z.string().max(220) });
const cartItemsSchema = z.record(z.string(), z.number().positive().max(999));
const checkoutArgsSchema = z.object({
  storeId: z.string().min(1).max(128),
  items: cartItemsSchema,
  couponCode: z.string().max(64).optional(),
});
const syncCartArgsSchema = z.object({ items: cartItemsSchema });
const watchStockArgsSchema = z.object({ variantId: z.string().min(1).max(128) });
const planComboArgsSchema = z.object({
  budget: z.number().positive().max(50_000_000),
  queries: z.array(z.string().trim().min(1).max(40)).min(1).max(4),
});
const compareArgsSchema = z.object({ variantIds: z.array(z.string().min(1).max(128)).min(2).max(4) });
const updatePlanArgsSchema = z.object({
  steps: z.array(z.object({
    title: z.string().min(1).max(120),
    status: z.enum(["pending", "doing", "done"]).optional(),
  })).min(1).max(5),
});
const emptyArgsSchema = z.object({}).loose();

type RegisteredTool = {
  schema: z.ZodTypeAny;
  requiresSubject?: boolean;
  execute: (args: unknown, ctx: ConciergeToolContext) => Promise<ConciergeToolExecution>;
};

function tool<S extends z.ZodTypeAny>(
  schema: S,
  execute: (args: z.output<S>, ctx: ConciergeToolContext) => Promise<ConciergeToolExecution>,
  requiresSubject = false,
): RegisteredTool {
  return { schema, requiresSubject, execute: execute as (args: unknown, ctx: ConciergeToolContext) => Promise<ConciergeToolExecution> };
}

async function executeSearch(args: z.output<typeof searchArgsSchema>): Promise<ConciergeToolExecution> {
  const catalog = await searchConciergeProducts(args.query.slice(0, 80));
  return { result: { products: catalog }, ok: true, catalog };
}

const registry: Record<string, RegisteredTool> = {
  search_products: tool(searchArgsSchema, executeSearch),
  update_plan: tool(updatePlanArgsSchema, async (args) => {
    const plan = normalizePlan(args.steps);
    if (!plan) return { result: { ok: false, reason: "steps không hợp lệ (tối đa 5 bước, mỗi bước có title)" }, ok: false };
    return { result: { ok: true, plan }, ok: true, updatedPlan: plan };
  }),
  remember_preference: tool(rememberArgsSchema, async (args, ctx) => {
    const saved = await rememberPreference(ctx.subject!, args.key, args.value);
    return { result: saved, ok: saved.saved === true };
  }, true),
  prepare_checkout: tool(checkoutArgsSchema, async (args) => {
    const items = Object.entries(args.items).map(([variantId, quantity]) => ({ variantId, quantity: Number(quantity) }));
    const result = await getStorefrontBackend().prepareCheckout({
      storeId: args.storeId,
      items,
      couponCode: args.couponCode ?? null,
    });
    if (isUnavailable(result)) return { result: { ok: false, reason: result.reason }, ok: false };
    return {
      result: {
        ok: true,
        ...(result.checkoutUrl ? { checkoutUrl: result.checkoutUrl } : { note: "link thanh toán tạm thiếu cấu hình" }),
        total: result.quote.total,
        items: result.items,
      },
      ok: true,
      checkoutCard: result,
    };
  }),
  sync_cart: tool(syncCartArgsSchema, async (args, ctx) => {
    const subject = ctx.subject!;
    await enforceRateLimit("concierge-write", `cust:${subject.customerId}`, 30, 60_000);
    const lines = Object.entries(args.items).map(([variantId, quantity]) => ({ variantId, quantity: Number(quantity) }));
    const saved = await saveServerCart(subject, ctx.hostStore?.id ?? null, lines, "agent");
    console.info(JSON.stringify({ level: "info", event: "agent_write", tool: "sync_cart", customerId: subject.customerId, lines: saved.items.length }));
    return { result: { ok: true, items: saved.items, note: "Giỏ đã cập nhật — khách thấy ngay trên web" }, ok: true };
  }, true),
  watch_stock: tool(watchStockArgsSchema, async (args, ctx) => {
    const subject = ctx.subject!;
    await enforceRateLimit("concierge-write", `cust:${subject.customerId}`, 30, 60_000);
    const variant = await prismaRead.productVariant.findFirst({
      where: { id: args.variantId, active: true, product: { orgId: subject.orgId } },
      select: { id: true, product: { select: { name: true, orgId: true } } },
    });
    if (!variant) return { result: { ok: false, reason: "variantId không hợp lệ" }, ok: false };
    await prismaWrite.stockAlert.upsert({
      where: { orgId_customerId_variantId: { orgId: variant.product.orgId, customerId: subject.customerId, variantId: args.variantId } },
      create: { orgId: variant.product.orgId, customerId: subject.customerId, variantId: args.variantId },
      update: { status: "PENDING", notifiedAt: null },
    });
    console.info(JSON.stringify({ level: "info", event: "agent_write", tool: "watch_stock", customerId: subject.customerId, variantId: args.variantId }));
    return { result: { ok: true, name: fenceUntrusted(variant.product.name), note: "Có hàng sẽ nhắn qua thông báo + email nếu có" }, ok: true };
  }, true),
  plan_combo: tool(planComboArgsSchema, async (args, ctx) => {
    const budget = Math.min(Math.max(Math.floor(args.budget), 10_000), 50_000_000);
    const queries = args.queries.filter((q) => q.trim()).slice(0, 4).map((q) => q.trim().slice(0, 40));
    const picked: { variantId: string; name: string; price: number; group: string }[] = [];
    let remaining = budget;
    let searchBudget = 8;
    for (const group of queries) {
      if (searchBudget <= 0) break;
      searchBudget--;
      let found = await searchConciergeProducts(group);
      if (found.length === 0 && searchBudget > 0) {
        const firstWord = group.split(/\s+/)[0] ?? group;
        if (firstWord && firstWord !== group) {
          searchBudget--;
          found = await searchConciergeProducts(firstWord);
        }
      }
      const candidates = found.filter((c) => (c.price ?? 0) > 0 && (c.price ?? 0) <= remaining);
      if (candidates.length === 0) continue;
      const cheapest = candidates.reduce((a, b) => ((a.price ?? 0) <= (b.price ?? 0) ? a : b));
      picked.push({ variantId: cheapest.id, name: cheapest.name, price: cheapest.price ?? 0, group });
      remaining -= cheapest.price ?? 0;
    }
    const plan: ComboPlan = picked.length === 0
      ? { ok: false, reason: "không ghép được món nào trong ngân sách" }
      : await (async () => {
          const quote = await quoteStorefrontOrder({
            storeId: ctx.hostStore?.id ?? null,
            items: picked.map((p) => ({ variantId: p.variantId, quantity: 1 })),
          });
          return {
            ok: true,
            budget,
            items: picked.map(({ group, ...rest }) => ({ ...rest, nhom: group })),
            subtotal: quote.subtotal,
            total: quote.total,
            fitsBudget: quote.total <= budget,
          } as ComboPlan;
        })();
    return { result: plan, ok: plan.ok, comboPlan: plan };
  }),
  compare_products: tool(compareArgsSchema, async (args, ctx) => {
    const rows = await prismaRead.productVariant.findMany({
      where: { id: { in: args.variantIds }, active: true, product: { orgId: ctx.orgId ?? "__no_org__" } },
      select: {
        id: true, sku: true, name: true,
        product: { select: { id: true, name: true, description: true } },
        prices: {
          where: { priceList: { kind: { in: ["online", "retail"] } } },
          select: { amount: true, priceList: { select: { kind: true } } },
          orderBy: { validFrom: "desc" },
          take: 2,
        },
        balances: { select: { onHand: true, reserved: true } },
      },
    });
    const byId = new Map(rows.map((r) => [r.id, r]));
    const items: ComparedRow[] = args.variantIds.map((variantId) => {
      const r = byId.get(variantId);
      if (!r) return { variantId, found: false };
      const price = r.prices.find((p) => p.priceList.kind === "online") ?? r.prices.find((p) => p.priceList.kind === "retail");
      const available = r.balances.reduce((sum, b) => sum + b.onHand - b.reserved, 0);
      return fenceToolResult({
        variantId: r.id, sku: r.sku, variantName: r.name,
        productName: r.product.name,
        description: (r.product.description ?? "").slice(0, 300),
        price: price ? Number(price.amount) : null,
        available, inStock: available > 0,
      }) as ComparedRow;
    });
    const result = { ok: true, items };
    return { result, ok: true, comparison: items.filter((item) => item.found), maxContentLength: 6000 };
  }),
  get_user_vouchers: tool(emptyArgsSchema, async (_args, ctx) => {
    const now = new Date();
    const rows = await prismaRead.promotion.findMany({
      where: {
        active: true,
        code: { not: null },
        startAt: { lte: now },
        OR: [{ endAt: null }, { endAt: { gt: now } }],
        orgId: ctx.orgId ?? "__no_org__",
      },
      select: {
        code: true, name: true, type: true, value: true,
        minQty: true, usageLimit: true, usedCount: true,
        perCustomerLimit: true, endAt: true,
      },
      orderBy: { priority: "desc" },
      take: 10,
    });
    return {
      result: {
        ok: true,
        vouchers: rows
          .filter((p) => p.usageLimit == null || p.usedCount < p.usageLimit)
          .map((p) => ({
            code: p.code, name: p.name, type: p.type,
            value: Number(p.value),
            minQty: p.minQty,
            perCustomerLimit: p.perCustomerLimit,
            endAt: p.endAt,
          })),
      },
      ok: true,
      maxContentLength: 4000,
    };
  }),
};

function parseToolArguments(raw: string, schema: z.ZodTypeAny): unknown | null {
  let json: unknown;
  try {
    json = JSON.parse(raw || "{}");
  } catch {
    return null;
  }
  const parsed = schema.safeParse(json);
  return parsed.success ? parsed.data : null;
}

export async function executeConciergeTool(
  name: string,
  rawArguments: string,
  ctx: ConciergeToolContext,
): Promise<ConciergeToolExecution> {
  const entry = registry[name];
  if (!entry) return { result: { ok: false, reason: "unknown tool" }, ok: false };
  if (entry.requiresSubject && !ctx.subject) return { result: { ok: false, reason: "cần đăng nhập khách" }, ok: false };
  const args = parseToolArguments(rawArguments, entry.schema);
  if (args === null) return { result: { ok: false, reason: "invalid arguments" }, ok: false };
  try {
    return await entry.execute(args, ctx);
  } catch {
    return { result: { ok: false, reason: "tool failed" }, ok: false };
  }
}
