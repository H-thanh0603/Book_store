"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import Nav from "../nav";
import {
  TrendingUp,
  ShoppingBag,
  Users,
  DollarSign,
  AlertTriangle,
  Award,
  ArrowUpRight,
  RefreshCw,
  Boxes,
  Truck,
  Sparkles,
  CheckCircle2,
  Circle,
} from "lucide-react";
import { csrfHeaders } from "@/lib/csrf-client";

type Dash = {
  today: { revenue: number; transactions: number };
  month: { revenue: number; transactions: number };
  ordersMTD: number;
  customers: number;
  lowStock: { sku: string; name: string; loc: string; available: number }[];
  topProducts: { name: string; units: number; revenue: string }[];
  setup?: {
    products: number;
    stockedVariants: number;
    posTerminals: number;
    staff: number;
    sales: number;
  };
};

export default function DashboardPage() {
  const [d, setD] = useState<Dash | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [explanation, setExplanation] = useState<string | null>(null);
  const [explaining, setExplaining] = useState(false);

  async function loadData() {
    setLoading(true);
    try {
      const r = await fetch("/api/dashboard");
      if (r.ok) {
        setD(await r.json());
        setErr(null);
      } else {
        setErr((await r.json()).message ?? "Lỗi tải dữ liệu");
      }
    } catch {
      setErr("Không thể kết nối đến máy chủ.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => void loadData(), 0);
    return () => window.clearTimeout(timer);
  }, []);

  async function explain() {
    if (!d || explaining) return;
    setExplaining(true);
    try {
      const r = await fetch("/api/merchant", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await csrfHeaders()) },
        body: JSON.stringify({
          skill: "explain",
          messages: [{ role: "user", content: "Giải thích biến động kinh doanh trong số liệu này." }],
          context: d,
        }),
      });
      const j = await r.json();
      setExplanation(r.ok ? j.text : `Lỗi: ${j.message ?? r.status}`);
    } catch {
      setExplanation("Lỗi: không thể kết nối đến trợ lý.");
    } finally {
      setExplaining(false);
    }
  }

  const vnd = (n: number) => n.toLocaleString("vi-VN") + " ₫";

  const maxUnits = d?.topProducts?.length
    ? Math.max(...d.topProducts.map((p) => Number(p.units) || 1))
    : 1;

  const setupSteps = d?.setup
    ? [
        {
          key: "catalog",
          title: "Tạo sản phẩm đầu tiên",
          detail: "Catalog là điều kiện để nhập kho, bán POS và hiển thị storefront.",
          href: "/products",
          complete: d.setup.products > 0,
        },
        {
          key: "stock",
          title: "Nhập tồn kho đầu kỳ",
          detail: "POS chỉ bán được khi ít nhất một biến thể có tồn khả dụng.",
          href: "/inventory",
          complete: d.setup.stockedVariants > 0,
        },
        {
          key: "first-sale",
          title: "Ghi nhận đơn đầu tiên",
          detail: "Mở ca POS và hoàn tất một giao dịch thật để kích hoạt báo cáo.",
          href: "/pos",
          complete: d.setup.sales > 0,
        },
        {
          key: "team",
          title: "Mời nhân viên đầu tiên",
          detail: "Tách quyền thu ngân, kho và kế toán thay vì dùng chung owner.",
          href: "/team",
          complete: d.setup.staff > 1,
        },
      ]
    : [];
  const setupDone = setupSteps.filter((step) => step.complete).length;
  const setupComplete = setupSteps.length > 0 && setupDone === setupSteps.length;

  return (
    <main className="min-h-screen bg-[#faf7f2] pb-16">
      <Nav />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 space-y-6">
        {/* Header bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-6 rounded-2xl border border-[#ede5d8] shadow-xs">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold text-[#1c1917] tracking-tight">
                Tổng Quan Kinh Doanh
              </h1>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[#faf4ea] text-[#8c2d19] border border-[#ede5d8]">
                <Sparkles className="w-3 h-3" />
                Real-time
              </span>
            </div>
            <p className="text-xs text-[#574431] mt-1">
              Báo cáo hiệu suất bán hàng, biến động tồn kho và xu hướng sản phẩm
            </p>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={loadData}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl bg-[#faf4ea] hover:bg-[#ede5d8] text-[#574431] transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              Làm mới
            </button>
            <button
              onClick={explain}
              disabled={!d || explaining}
              aria-label="Nhờ AI giải thích biến động kinh doanh"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl bg-[#8c2d19]/10 hover:bg-[#8c2d19]/15 text-[#8c2d19] transition-colors disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {explaining ? "Đang phân tích…" : "AI giải thích"}
            </button>
            <Link
              href="/pos"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl bg-[#8c2d19] hover:bg-[#7a2816] text-white shadow-sm"
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              Mở POS
            </Link>
          </div>
        </div>

        {d?.setup && !setupComplete && (
          <section aria-labelledby="setup-progress-title" className="bg-white rounded-2xl border border-[#8c2d19]/20 p-6 shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-5">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#8c2d19]">Kích hoạt cửa hàng</p>
                <h2 id="setup-progress-title" className="text-lg font-bold text-[#1c1917] mt-1">
                  Hoàn tất {setupDone}/{setupSteps.length} bước để bắt đầu bán hàng
                </h2>
                <p className="text-xs text-[#574431] mt-1">
                  Tenant mới đã có chi nhánh, kho và terminal POS mặc định — bốn bước còn lại là dữ liệu vận hành thật.
                </p>
              </div>
              <div className="min-w-36">
                <div className="h-2 rounded-full bg-[#faf4ea] overflow-hidden" aria-hidden="true">
                  <div className="h-full bg-[#8c2d19] transition-all" style={{ width: `${(setupDone / setupSteps.length) * 100}%` }} />
                </div>
                <p className="text-[11px] text-[#574431] mt-1 text-right">{Math.round((setupDone / setupSteps.length) * 100)}%</p>
              </div>
            </div>
            <ol className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
              {setupSteps.map((step, index) => (
                <li key={step.key}>
                  <Link
                    href={step.href}
                    className={`block h-full rounded-xl border p-4 transition-colors ${
                      step.complete
                        ? "border-[#14532d]/20 bg-[#14532d]/5"
                        : "border-[#ede5d8] bg-[#faf4ea]/50 hover:border-[#8c2d19]/40 hover:bg-[#faf4ea]"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      {step.complete ? (
                        <CheckCircle2 className="w-4 h-4 text-[#14532d]" aria-hidden="true" />
                      ) : (
                        <Circle className="w-4 h-4 text-[#8c2d19]" aria-hidden="true" />
                      )}
                      <span className="text-[11px] font-bold text-[#574431]">Bước {index + 1}</span>
                    </div>
                    <h3 className="text-sm font-bold text-[#1c1917] mt-2">{step.title}</h3>
                    <p className="text-xs text-[#574431] mt-1 leading-relaxed">{step.detail}</p>
                  </Link>
                </li>
              ))}
            </ol>
          </section>
        )}

        {err && (
          <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-sm flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-red-500" />
            <span>{err}</span>
          </div>
        )}

        {explanation && (
          <div className="bg-white rounded-2xl border border-[#8c2d19]/20 p-5 shadow-xs" role="status">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#8c2d19] mb-2">
              Phân tích AI — diễn giải từ số liệu trên, nguyên nhân chỉ là giả thuyết
            </p>
            <p className="text-sm text-[#1c1917] leading-relaxed whitespace-pre-line">{explanation}</p>
          </div>
        )}

        {!d && loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-32 bg-white rounded-2xl border border-[#ede5d8] animate-pulse" />
            ))}
          </div>
        ) : !d ? null : (
          <>
            {/* 4 Metric KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* Today Revenue */}
              <div className="bg-white rounded-2xl p-5 border border-[#ede5d8] shadow-xs flex flex-col justify-between">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-semibold text-[#574431]">Doanh thu hôm nay</span>
                  <div className="w-9 h-9 rounded-xl bg-[#14532d]/10 text-[#14532d] flex items-center justify-center">
                    <DollarSign className="w-5 h-5" />
                  </div>
                </div>
                <div>
                  <p className="text-2xl font-black text-[#1c1917] tracking-tight">
                    {vnd(d.today.revenue)}
                  </p>
                  <p className="text-[11px] text-[#14532d] font-medium mt-1 flex items-center gap-1">
                    <ArrowUpRight className="w-3 h-3" />
                    Cập nhật theo hóa đơn POS &amp; Web
                  </p>
                </div>
              </div>

              {/* Today Transactions */}
              <div className="bg-white rounded-2xl p-5 border border-[#ede5d8] shadow-xs flex flex-col justify-between">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-semibold text-[#574431]">Giao dịch hôm nay</span>
                  <div className="w-9 h-9 rounded-xl bg-[#8c2d19]/10 text-[#8c2d19] flex items-center justify-center">
                    <ShoppingBag className="w-5 h-5" />
                  </div>
                </div>
                <div>
                  <p className="text-2xl font-black text-[#1c1917] tracking-tight">
                    {d.today.transactions} <span className="text-sm font-normal text-[#574431]/60">đơn</span>
                  </p>
                  <p className="text-[11px] text-[#574431] mt-1">
                    Bao gồm bán tại quầy và online
                  </p>
                </div>
              </div>

              {/* Month Revenue */}
              <div className="bg-white rounded-2xl p-5 border border-[#ede5d8] shadow-xs flex flex-col justify-between">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-semibold text-[#574431]">Doanh thu tháng này</span>
                  <div className="w-9 h-9 rounded-xl bg-[#d97706]/10 text-[#d97706] flex items-center justify-center">
                    <TrendingUp className="w-5 h-5" />
                  </div>
                </div>
                <div>
                  <p className="text-2xl font-black text-[#1c1917] tracking-tight">
                    {vnd(d.month.revenue)}
                  </p>
                  <p className="text-[11px] text-[#d97706] font-medium mt-1">
                    {d.month.transactions} giao dịch luỹ kế
                  </p>
                </div>
              </div>

              {/* Total Customers */}
              <div className="bg-white rounded-2xl p-5 border border-[#ede5d8] shadow-xs flex flex-col justify-between">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-semibold text-[#574431]">Khách hàng thành viên</span>
                  <div className="w-9 h-9 rounded-xl bg-[#8c2d19]/10 text-[#8c2d19] flex items-center justify-center">
                    <Users className="w-5 h-5" />
                  </div>
                </div>
                <div>
                  <p className="text-2xl font-black text-[#1c1917] tracking-tight">
                    {d.customers.toLocaleString("vi-VN")} <span className="text-sm font-normal text-[#574431]/60">thành viên</span>
                  </p>
                  <p className="text-[11px] text-[#574431] mt-1">
                    Có tích điểm và phân hạng loyalty
                  </p>
                </div>
              </div>
            </div>

            {/* Split Section: Top Products & Low Stock Warning */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Top Products (7 cols) */}
              <div className="lg:col-span-7 bg-white rounded-2xl p-6 border border-[#ede5d8] shadow-xs space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="p-2 rounded-xl bg-[#d97706]/10 text-[#d97706]">
                      <Award className="w-5 h-5" />
                    </div>
                    <div>
                      <h2 className="font-bold text-[#1c1917] text-base">Top Sản Phẩm Bán Chạy</h2>
                      <p className="text-xs text-[#574431]">Xếp hạng theo số lượng và doanh thu trong tháng</p>
                    </div>
                  </div>
                  <Link
                    href="/products"
                    className="text-xs font-semibold text-[#8c2d19] hover:text-[#7a2816] flex items-center gap-1"
                  >
                    Xem tất cả <ArrowUpRight className="w-3.5 h-3.5" />
                  </Link>
                </div>

                {d.topProducts.length === 0 ? (
                  <div className="py-12 text-center text-[#574431]/60 text-xs">
                    <Boxes className="w-8 h-8 mx-auto mb-2 opacity-40" />
                    Chưa có dữ liệu bán hàng trong tháng này.
                  </div>
                ) : (
                  <div className="space-y-3 pt-2">
                    {d.topProducts.map((p, idx) => {
                      const units = Number(p.units) || 0;
                      const pct = Math.min(100, Math.round((units / maxUnits) * 100));
                      const isTop3 = idx < 3;
                      const medalColors = [
                        "bg-[#d97706] text-white",
                        "bg-[#574431] text-white",
                        "bg-[#8c2d19] text-white",
                      ];

                      return (
                        <div
                          key={p.name}
                          className="p-3.5 rounded-xl border border-[#ede5d8] bg-[#faf4ea]/50 hover:bg-[#faf4ea] transition-colors"
                        >
                          <div className="flex items-center justify-between gap-3 mb-2">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                className={`w-6 h-6 rounded-lg text-xs font-bold flex items-center justify-center shrink-0 ${
                                  isTop3 ? medalColors[idx] : "bg-[#ede5d8] text-[#574431]"
                                }`}
                              >
                                {idx + 1}
                              </span>
                              <span className="font-semibold text-[#1c1917] text-sm truncate">
                                {p.name}
                              </span>
                            </div>
                            <div className="text-right shrink-0">
                              <span className="font-bold text-[#1c1917] text-sm">
                                {Number(BigInt(p.revenue)).toLocaleString("vi-VN")} ₫
                              </span>
                              <span className="block text-[11px] text-[#574431]">
                                {units} sản phẩm
                              </span>
                            </div>
                          </div>
                          {/* Progress bar */}
                          <div className="w-full bg-[#ede5d8] rounded-full h-1.5 overflow-hidden">
                            <div
                              className="bg-[#8c2d19] h-1.5 rounded-full transition-all duration-500"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Low Stock Warning (5 cols) */}
              <div className="lg:col-span-5 bg-white rounded-2xl p-6 border border-[#ede5d8] shadow-xs space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="p-2 rounded-xl bg-[#c83f49]/10 text-[#c83f49]">
                      <AlertTriangle className="w-5 h-5" />
                    </div>
                    <div>
                      <h2 className="font-bold text-[#1c1917] text-base">Cảnh Báo Tồn Thấp</h2>
                      <p className="text-xs text-[#574431]">Sản phẩm cần bổ sung nhập kho</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                  <Link
                    href="/purchase-orders"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#8c2d19] hover:underline"
                  >
                    <Truck className="w-3.5 h-3.5" />
                    Tạo PO
                  </Link>
                  <Link
                    href="/inventory/suggestions"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#8c2d19] hover:underline"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Gợi ý AI
                  </Link>
                  </div>
                </div>

                {d.lowStock.length === 0 ? (
                  <div className="py-12 text-center text-[#574431]/60 text-xs">
                    <Boxes className="w-8 h-8 mx-auto mb-2 opacity-40 text-[#14532d]" />
                    Tồn kho dồi dào! Không có sản phẩm nào chạm ngưỡng cảnh báo.
                  </div>
                ) : (
                  <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
                    {d.lowStock.map((r) => {
                      const isOut = r.available <= 0;
                      return (
                        <div
                          key={r.sku + r.loc}
                          className={`p-3 rounded-xl border flex items-center justify-between gap-3 ${
                            isOut
                              ? "bg-[#c83f49]/5 border-[#c83f49]/20"
                              : "bg-[#d97706]/5 border-[#d97706]/20"
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-[#1c1917] truncate">
                              {r.name}
                            </p>
                            <div className="flex items-center gap-2 mt-1">
                              <span className="font-mono text-[11px] bg-white px-1.5 py-0.5 rounded border border-[#ede5d8] text-[#574431]">
                                {r.sku}
                              </span>
                              <span className="text-[11px] text-[#574431]">
                                Kho: {r.loc}
                              </span>
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <span
                              className={`inline-block px-2 py-1 rounded-lg text-xs font-black ${
                                isOut
                                  ? "bg-[#c83f49] text-white"
                                  : "bg-[#d97706] text-white"
                              }`}
                            >
                              {r.available}
                            </span>
                            <span className="block text-[11px] text-[#574431] mt-0.5">
                              {isOut ? "Hết hàng" : "Sắp hết"}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </main>
  );
}
