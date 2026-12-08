// Customer privacy rights: portable export plus pseudonymising deletion.
// Financial/tax records are not erased — Vietnamese accounting and tax duties
// require retention — but the customer identity attached to them is scrubbed.
// Operational/AI/support data with no retention justification is deleted.

import { prisma } from "./db";
import { fail } from "./api";

const DELETED_NAME = "Khách đã xóa";
const DELETED_TEXT = "Đã xóa theo yêu cầu chủ dữ liệu";

export async function exportCustomerData(customerId: string) {
  // tenant-ok: customerId is the host-authenticated data subject principal;
  // every relation selected below hangs off that single customer row.
  const customer = await prisma.customer.findUnique({
    where: { id: customerId },
    select: {
      code: true,
      name: true,
      phone: true,
      email: true,
      birthday: true,
      address: true,
      emailVerifiedAt: true,
      loyalty: {
        select: {
          points: true,
          tier: true,
          transactions: {
            orderBy: { createdAt: "desc" },
            select: { points: true, balanceAfter: true, type: true, refType: true, refId: true, createdAt: true },
          },
        },
      },
      orders: {
        orderBy: { createdAt: "desc" },
        select: {
          number: true,
          channel: true,
          type: true,
          status: true,
          subtotal: true,
          discountTotal: true,
          total: true,
          shippingFee: true,
          createdAt: true,
          items: {
            select: {
              quantity: true,
              unitPrice: true,
              discount: true,
              variant: { select: { sku: true, product: { select: { name: true } } } },
            },
          },
          shipment: {
            select: {
              recipientName: true,
              recipientPhone: true,
              address: true,
              carrier: true,
              trackingNumber: true,
              status: true,
              shippedAt: true,
              deliveredAt: true,
            },
          },
        },
      },
      returns: {
        orderBy: { createdAt: "desc" },
        select: { number: true, status: true, reason: true, refundTotal: true, createdAt: true },
      },
      wishlist: {
        orderBy: { createdAt: "desc" },
        select: { createdAt: true, variant: { select: { sku: true, product: { select: { name: true } } } } },
      },
      reviews: {
        orderBy: { createdAt: "desc" },
        select: { authorName: true, rating: true, title: true, body: true, status: true, createdAt: true },
      },
      supportConversations: {
        select: {
          subject: true,
          status: true,
          lastMessageAt: true,
          createdAt: true,
          messages: {
            orderBy: { createdAt: "asc" },
            select: { kind: true, body: true, createdAt: true },
          },
        },
      },
      memories: { select: { key: true, value: true, createdAt: true, updatedAt: true } },
      serverCarts: { select: { storeId: true, items: true, source: true, createdAt: true, updatedAt: true } },
      stockAlerts: {
        select: {
          phone: true,
          email: true,
          variantId: true,
          status: true,
          notifiedAt: true,
          createdAt: true,
        },
      },
      shopperNotifications: {
        orderBy: { createdAt: "desc" },
        select: { kind: true, title: true, body: true, status: true, refId: true, createdAt: true },
      },
      agentFeedback: {
        orderBy: { createdAt: "desc" },
        select: { rating: true, agent: true, modelId: true, turnText: true, note: true, createdAt: true },
      },
      agentChatTurns: {
        orderBy: { createdAt: "asc" },
        select: { chatId: true, role: true, content: true, createdAt: true },
      },
    },
  });
  if (!customer) fail(404, "NOT_FOUND", "Customer not found");
  return {
    formatVersion: 1,
    exportedAt: new Date(),
    profile: {
      code: customer.code,
      name: customer.name,
      phone: customer.phone,
      email: customer.email,
      birthday: customer.birthday,
      address: customer.address,
      emailVerifiedAt: customer.emailVerifiedAt,
    },
    loyalty: customer.loyalty,
    orders: customer.orders,
    returns: customer.returns,
    wishlist: customer.wishlist,
    reviews: customer.reviews,
    supportConversations: customer.supportConversations,
    memories: customer.memories,
    serverCarts: customer.serverCarts,
    stockAlerts: customer.stockAlerts,
    shopperNotifications: customer.shopperNotifications,
    agentFeedback: customer.agentFeedback,
    agentChatTurns: customer.agentChatTurns,
    retentionNotice:
      "Đơn hàng, hóa đơn thuế và chứng từ kế toán được giữ theo thời hạn pháp luật; hồ sơ định danh trực tiếp được ẩn danh khi xóa tài khoản.",
  };
}

export async function deleteCustomerData(customerId: string) {
  return prisma.$transaction(async (tx) => {
    // tenant-ok: customerId is the host-authenticated data subject principal;
    // destructive/scrubbing writes below are additionally constrained by orgId where the model carries it.
    const customer = await tx.customer.findUnique({
      where: { id: customerId },
      select: { id: true, orgId: true, phone: true, email: true },
    });
    if (!customer) fail(404, "NOT_FOUND", "Customer not found");

    const openOrders = await tx.order.count({
      where: { customerId, status: { notIn: ["DELIVERED", "CANCELLED"] } },
    });
    if (openOrders > 0)
      fail(409, "CONFLICT", "Không thể xóa khi còn đơn hàng đang xử lý. Hãy hoàn tất hoặc hủy đơn trước.");
    const openReturns = await tx.return.count({
      where: { customerId, status: { notIn: ["REFUNDED", "REJECTED"] } },
    });
    if (openReturns > 0)
      fail(409, "CONFLICT", "Không thể xóa khi còn yêu cầu đổi/trả đang xử lý.");

    const orders = await tx.order.findMany({ where: { customerId }, select: { id: true } });
    const orderIds = orders.map((o) => o.id);
    if (orderIds.length > 0) {
      await tx.shipment.updateMany({
        where: { orderId: { in: orderIds } },
        data: { recipientName: DELETED_NAME, recipientPhone: `deleted-${customerId}`, address: DELETED_TEXT },
      });
    }

    // High-risk free-text/behavioral stores: delete, not merely detach.
    await tx.supportMessage.deleteMany({ where: { conversation: { customerId } } });
    await tx.supportConversation.deleteMany({ where: { customerId, orgId: customer.orgId } });
    await tx.productReview.deleteMany({ where: { customerId } });
    await tx.agentFeedback.deleteMany({ where: { customerId, orgId: customer.orgId } });
    await tx.agentChatTurn.deleteMany({ where: { customerId, orgId: customer.orgId } });
    await tx.customerMemory.deleteMany({
      where: { OR: [{ customerId }, { orgId: customer.orgId, phone: customer.phone }] },
    });
    await tx.serverCart.deleteMany({
      where: { OR: [{ customerId }, { orgId: customer.orgId, phone: customer.phone }] },
    });
    await tx.stockAlert.deleteMany({
      where: {
        OR: [
          { customerId },
          { orgId: customer.orgId, phone: customer.phone },
          ...(customer.email ? [{ orgId: customer.orgId, email: customer.email }] : []),
        ],
      },
    });
    await tx.shopperNotification.deleteMany({
      where: {
        OR: [
          { customerId },
          { orgId: customer.orgId, phone: customer.phone },
          ...(customer.email ? [{ orgId: customer.orgId, email: customer.email }] : []),
        ],
      },
    });
    await tx.wishlistItem.deleteMany({ where: { customerId } });
    // PromotionRedemption stays attached to the pseudonymized customer row:
    // it contains no independent direct identifier and is the anti-abuse
    // record preventing a re-registered identity from reusing one-time promos.
    await tx.loyaltyTransaction.deleteMany({ where: { account: { customerId } } });
    await tx.loyaltyAccount.deleteMany({ where: { customerId } });
    await tx.customerSession.deleteMany({ where: { customerId } });

    // Pseudonymize the financial anchor rather than deleting it: order, POS,
    // return, payment, and e-invoice rows keep lawful accounting history while
    // the direct identifiers disappear. E-invoice buyer snapshots are tax
    // records and are intentionally not rewritten here.
    const updated = await tx.customer.update({
      where: { id: customerId, orgId: customer.orgId },
      data: {
        name: DELETED_NAME,
        phone: `deleted-${customerId}`,
        email: null,
        birthday: null,
        address: null,
        passwordHash: null,
        emailVerifiedAt: null,
        emailVerifyTokenHash: null,
        emailVerifyExpiresAt: null,
      },
      select: { id: true },
    });
    return {
      customerId: updated.id,
      anonymizedOrders: orderIds.length,
      retention: "tax-and-accounting-records-retained",
    };
  });
}
