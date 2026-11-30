/* eslint-disable @typescript-eslint/no-explicit-any --
   The column maps are intentionally loosely-typed: each `format` callback
   projects a different prisma row shape and exportData() only needs
   key/header/format. Typing every projection precisely adds no safety
   here because the rows come straight from the fetch fns below. */
import { prisma } from '@/lib/db'
import { Prisma } from '@/generated/prisma/client'
import type { ExportColumn } from './generic'
export type { ExportColumn } from './generic'

const EXPORT_PAGE_SIZE = 500
type ExportRow = Record<string, unknown>

// PAY-004: one shared truncated-error factory — HTTP 413 with the overflow
// count so the UI can tell the accountant to narrow the export (date range,
// store) instead of silently shipping a partial file.
export function exportTruncated(remaining: number) {
  return Object.assign(
    new Error(`Export truncated: ${remaining} more rows beyond the 10000-row limit. Narrow the export (date range, store) and retry.`),
    { status: 413, code: 'EXPORT_TRUNCATED' }
  )
}

const productColumns: ExportColumn<any>[] = [
  { key: 'sku', header: 'SKU' },
  { key: 'name', header: 'Tên sản phẩm' },
  { key: 'category', header: 'Danh mục', format: (r) => r.category?.name ?? '' },
  { key: 'brand', header: 'Thương hiệu', format: (r) => r.brand?.name ?? '' },
  { key: 'author', header: 'Tác giả', format: (r) => r.author?.name ?? '' },
  { key: 'retailPrice', header: 'Giá bán (đ)', format: (r) => Number(r.retailPrice ?? 0) },
  { key: 'onHand', header: 'Tồn kho', format: (r) => r.onHand ?? 0 },
  { key: 'status', header: 'Trạng thái' },
]

const orderColumns: ExportColumn<any>[] = [
  { key: 'number', header: 'Mã đơn' },
  { key: 'channel', header: 'Kênh' },
  { key: 'status', header: 'Trạng thái' },
  { key: 'total', header: 'Tổng tiền (đ)', format: (r) => Number(r.total ?? 0) },
  { key: 'createdAt', header: 'Ngày tạo', format: (r) => new Date(r.createdAt).toLocaleDateString('vi-VN') },
  { key: 'customerName', header: 'Khách hàng', format: (r) => r.customer?.name ?? '' },
  { key: 'customerPhone', header: 'SĐT KH', format: (r) => r.customer?.phone ?? '' },
]

const inventoryColumns: ExportColumn<any>[] = [
  { key: 'sku', header: 'SKU' },
  { key: 'productName', header: 'Sản phẩm', format: (r) => r.variant?.product?.name ?? '' },
  { key: 'variantName', header: 'Biến thể', format: (r) => r.variant?.name ?? '' },
  { key: 'locationName', header: 'Vị trí', format: (r) => r.location?.name ?? '' },
  { key: 'onHand', header: 'Tồn thực tế' },
  { key: 'reserved', header: 'Đã giữ' },
  { key: 'available', header: 'Khả dụng', format: (r) => (r.onHand ?? 0) - (r.reserved ?? 0) },
  { key: 'damaged', header: 'Hỏng' },
]

const customerColumns: ExportColumn<any>[] = [
  { key: 'code', header: 'Mã KH' },
  { key: 'name', header: 'Tên khách hàng' },
  { key: 'phone', header: 'Số điện thoại' },
  { key: 'email', header: 'Email' },
  { key: 'points', header: 'Điểm tích lũy', format: (r) => r.loyalty?.points ?? 0 },
  { key: 'totalOrders', header: 'Số đơn hàng', format: (r) => r._count?.orders ?? 0 },
  { key: 'totalSpent', header: 'Tổng chi tiêu (đ)', format: (r) => Number(r._sum?.orders?.total ?? 0) },
]

const revenueColumns: ExportColumn<any>[] = [
  { key: 'date', header: 'Ngày' },
  { key: 'orders', header: 'Số đơn' },
  { key: 'revenue', header: 'Doanh thu (đ)' },
  { key: 'avgOrderValue', header: 'Giá trị TB/đơn (đ)' },
]

// Every export type requires the permission that would normally grant
// read access to the same data in the UI (audit 2026-08-30 SEC-002: the
// route previously accepted ANY authenticated account, so a cashier-tier
// user could walk out with the full cross-org customer PII base).
export const EXPORT_TYPES = {
  products: { permission: 'product.view', columns: () => productColumns, fetch: fetchProducts, iterate: iterateProducts },
  orders: { permission: 'reports.store.view', columns: () => orderColumns, fetch: fetchOrders, iterate: iterateOrders },
  inventory: { permission: 'inventory.view', columns: () => inventoryColumns, fetch: fetchInventory, iterate: iterateInventory },
  customers: { permission: 'customer.view', columns: () => customerColumns, fetch: fetchCustomers, iterate: iterateCustomers },
  revenue: { permission: 'reports.financial.view', columns: () => revenueColumns, fetch: fetchRevenue, iterate: iterateRevenue },
} as const

function productExportInclude(storeScope: string[] | null) {
  return {
    category: { select: { name: true } },
    brand: { select: { name: true } },
    author: { select: { name: true } },
    variants: {
      include: {
        prices: { where: { priceList: { kind: 'retail' } }, take: 1 },
        balances: {
          ...(storeScope ? { where: { location: { storeId: { in: storeScope } } } } : {}),
          select: { onHand: true, reserved: true },
        },
      },
    },
  }
}

function productWhere(storeScope: string[] | null, orgId?: string | null): Prisma.ProductWhereInput {
  return {
    status: 'active',
    ...(orgId ? { orgId } : {}),
    ...(storeScope ? { variants: { some: { active: true, balances: { some: { location: { storeId: { in: storeScope } } } } } } } : {}),
  }
}

function flattenProductRows(products: any[]): ExportRow[] {
  return products.flatMap((p) =>
    p.variants.filter((v: any) => v.active).map((v: any) => ({
      sku: v.sku,
      name: p.name,
      category: p.category,
      brand: p.brand,
      author: p.author,
      retailPrice: v.prices[0]?.amount ?? 0n,
      onHand: v.balances.reduce((sum: number, b: any) => sum + b.onHand, 0),
      status: 'active',
    }))
  )
}

async function fetchProducts(storeScope: string[] | null, orgId?: string | null) {
  // Product rows fan out to one export row per active variant. Count that
  // output shape before buffering so the sync request path keeps its 10k-row
  // contract even for multi-variant catalogs.
  const where = productWhere(storeScope, orgId)
  const rowCount = await prisma.productVariant.count({
    where: { active: true, product: where },
  })
  if (rowCount > 10000) throw exportTruncated(rowCount - 10000)
  const products = await prisma.product.findMany({
    where,
    include: productExportInclude(storeScope),
    orderBy: { name: 'asc' },
  })
  return flattenProductRows(products)
}

async function* iterateProducts(storeScope: string[] | null, orgId?: string | null): AsyncGenerator<ExportRow, void, unknown> {
  let cursor: string | undefined
  for (;;) {
    const products = await prisma.product.findMany({
      where: productWhere(storeScope, orgId),
      include: productExportInclude(storeScope),
      orderBy: { id: 'asc' },
      take: EXPORT_PAGE_SIZE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    })
    if (products.length === 0) return
    for (const row of flattenProductRows(products)) yield row
    if (products.length < EXPORT_PAGE_SIZE) return
    cursor = products[products.length - 1].id
  }
}

function orderWhere(storeScope: string[] | null, orgId?: string | null): Prisma.OrderWhereInput {
  // P0-1: Order has no orgId column — scope via store.orgId OR customer.orgId.
  // Previously the second arg (auth.orgId) was silently dropped and an
  // org-wide caller (storeScope=null) exported every tenant's orders + PII.
  return {
    ...(storeScope ? { storeId: { in: storeScope } } : {}),
    ...(orgId ? { OR: [{ store: { orgId } }, { customer: { orgId } }] } : {}),
  }
}

async function fetchOrders(storeScope: string[] | null, orgId?: string | null) {
  const where = orderWhere(storeScope, orgId)
  const orders = await prisma.order.findMany({
    where,
    include: { customer: { select: { name: true, phone: true } } },
    orderBy: { createdAt: 'desc' },
    take: 10000,
  })
  const remaining = await prisma.order.count({
    where: {
      ...where,
      createdAt: { lt: orders[orders.length - 1]?.createdAt ?? new Date() },
    },
  })
  if (remaining > 0) throw exportTruncated(remaining)
  return orders
}

async function* iterateOrders(storeScope: string[] | null, orgId?: string | null): AsyncGenerator<ExportRow, void, unknown> {
  let cursor: string | undefined
  for (;;) {
    const orders = await prisma.order.findMany({
      where: orderWhere(storeScope, orgId),
      include: { customer: { select: { name: true, phone: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: EXPORT_PAGE_SIZE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    })
    if (orders.length === 0) return
    for (const order of orders) yield order as unknown as ExportRow
    if (orders.length < EXPORT_PAGE_SIZE) return
    cursor = orders[orders.length - 1].id
  }
}

function inventoryWhere(storeScope: string[] | null, orgId?: string | null): Prisma.InventoryBalanceWhereInput {
  // P0-1: a balance row joins a variant (org-scoped) with a location whose
  // store may belong to another org (created via unscoped transfers before
  // the fix). Filter BOTH sides; locations without a store fall back to the
  // variant's org.
  return {
    location: {
      active: true,
      ...(storeScope ? { storeId: { in: storeScope } } : {}),
      ...(orgId ? { OR: [{ store: { orgId } }, { storeId: null }] } : {}),
    },
    variant: { active: true, ...(orgId ? { orgId } : {}) },
  }
}

async function fetchInventory(storeScope: string[] | null, orgId?: string | null) {
  const where = inventoryWhere(storeScope, orgId)
  const balances = await prisma.inventoryBalance.findMany({
    where,
    include: {
      variant: { include: { product: { select: { name: true } } } },
      location: { select: { name: true } },
    },
    orderBy: { onHand: 'desc' },
    take: 10000,
  })
  // PAY-004 (audit 2026-08-30): take:10000 silently truncated exports, so
  // accounting could file incomplete data without ever knowing. Each fetch
  // now counts past its last row's cursor and fails loudly instead.
  const remaining = await prisma.inventoryBalance.count({
    where: {
      ...where,
      onHand: { lte: balances[balances.length - 1]?.onHand ?? 0 },
      id: { notIn: balances.map((b) => b.id) },
    },
  })
  if (remaining > 0) throw exportTruncated(remaining)
  return balances
}

async function* iterateInventory(storeScope: string[] | null, orgId?: string | null): AsyncGenerator<ExportRow, void, unknown> {
  let cursor: string | undefined
  for (;;) {
    const balances = await prisma.inventoryBalance.findMany({
      where: inventoryWhere(storeScope, orgId),
      include: {
        variant: { include: { product: { select: { name: true } } } },
        location: { select: { name: true } },
      },
      orderBy: { id: 'asc' },
      take: EXPORT_PAGE_SIZE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    })
    if (balances.length === 0) return
    for (const balance of balances) yield balance as unknown as ExportRow
    if (balances.length < EXPORT_PAGE_SIZE) return
    cursor = balances[balances.length - 1].id
  }
}

async function fetchCustomers(_storeScope?: string[] | null, orgId?: string | null) {
  // SEC-004: Customer.orgId exists — scope the export instead of relying on
  // the permission alone. The old shape loaded up to 1000 orders PER customer
  // in one query — replaced with a single grouped aggregation over the same
  // take:10000 customer page.
  const customers = await prisma.customer.findMany({
    where: orgId ? { orgId } : {},
    select: {
      id: true, code: true, name: true, phone: true, email: true,
      loyalty: { select: { points: true } },
    },
    // Customer has no createdAt column — order by code (CUS-xxxxx) instead.
    orderBy: { code: 'asc' },
    take: 10000,
  })
  const remaining = await prisma.customer.count({
    where: {
      ...(orgId ? { orgId } : {}),
      code: { gt: customers[customers.length - 1]?.code ?? '' },
    },
  })
  if (remaining > 0) throw exportTruncated(remaining)
  const agg = await prisma.order.groupBy({
    by: ['customerId'],
    where: { customerId: { in: customers.map((c) => c.id) } },
    _count: { _all: true },
    _sum: { total: true },
  })
  const byCustomer = new Map(agg.map((a) => [a.customerId, a]))
  return customers.map((c) => {
    const a = byCustomer.get(c.id)
    return {
      ...c,
      _count: { orders: a?._count._all ?? 0 },
      _sum: { orders: { total: a?._sum.total ?? 0n } },
    }
  })
}

async function* iterateCustomers(_storeScope: string[] | null, orgId?: string | null): AsyncGenerator<ExportRow, void, unknown> {
  let cursor: string | undefined
  for (;;) {
    const customers = await prisma.customer.findMany({
      where: orgId ? { orgId } : {},
      select: {
        id: true, code: true, name: true, phone: true, email: true,
        loyalty: { select: { points: true } },
      },
      orderBy: [{ code: 'asc' }, { id: 'asc' }],
      take: EXPORT_PAGE_SIZE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    })
    if (customers.length === 0) return
    const agg = await prisma.order.groupBy({
      by: ['customerId'],
      where: { customerId: { in: customers.map((c) => c.id) } },
      _count: { _all: true },
      _sum: { total: true },
    })
    const byCustomer = new Map(agg.map((a) => [a.customerId, a]))
    for (const customer of customers) {
      const a = byCustomer.get(customer.id)
      yield {
        ...customer,
        _count: { orders: a?._count._all ?? 0 },
        _sum: { orders: { total: a?._sum.total ?? 0n } },
      } as unknown as ExportRow
    }
    if (customers.length < EXPORT_PAGE_SIZE) return
    cursor = customers[customers.length - 1].id
  }
}

async function fetchRevenue(storeScope: string[] | null, orgId?: string | null) {
  const since = new Date(Date.now() - 30 * 86_400_000)
  // P0-1: scope revenue to the caller's org via the order's store or customer.
  // Previously an unscoped caller saw every tenant's revenue.
  const storeFilter = storeScope ? Prisma.sql`AND o."storeId" IN (${Prisma.join(storeScope)})` : Prisma.empty
  const orgFilter = orgId
    ? Prisma.sql`AND (s."orgId" = ${orgId} OR c."orgId" = ${orgId})`
    : Prisma.empty
  const rows = await prisma.$queryRaw<{ date: string; orders: number; revenue: number }[]>`
    SELECT DATE(o."createdAt") AS date, COUNT(*)::int AS orders, COALESCE(SUM(o.total), 0)::int AS revenue
    FROM "Order" o
    LEFT JOIN "Store" s ON s.id = o."storeId"
    LEFT JOIN "Customer" c ON c.id = o."customerId"
    WHERE o."createdAt" >= ${since} AND o.status NOT IN ('CANCELLED')${storeFilter}${orgFilter}
    GROUP BY DATE(o."createdAt")
    ORDER BY date DESC
  `
  return rows.map((r) => ({
    ...r,
    avgOrderValue: r.orders > 0 ? Math.round(r.revenue / r.orders) : 0,
  }))
}

async function* iterateRevenue(storeScope: string[] | null, orgId?: string | null): AsyncGenerator<ExportRow, void, unknown> {
  for (const row of await fetchRevenue(storeScope, orgId)) yield row as unknown as ExportRow
}


export type ExportTypeName = keyof typeof EXPORT_TYPES;
