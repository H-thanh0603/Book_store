"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  BookOpen,
  Mail,
  Lock,
  Eye,
  EyeOff,
  Sparkles,
  ShieldCheck,
  Store,
  Boxes,
  ArrowRight,
  AlertCircle,
  Loader2,
} from "lucide-react";
import { csrfHeaders } from "@/lib/csrf-client";

type Mode = "login" | "forgot" | "reset";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("login");
  const [resetToken, setResetToken] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [fromPath, setFromPath] = useState<string | null>(null);
  const router = useRouter();

  // Deep links: /login?reset=<token> opens the set-new-password form directly.
  // ?from=<path> (set by proxy) remembers where the user was headed.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const t = params.get("reset");
    if (t) {
      setResetToken(t);
      setMode("reset");
    }
    const from = params.get("from");
    if (from && from.startsWith("/") && !from.startsWith("//")) setFromPath(from);
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await csrfHeaders()) },
        body: JSON.stringify({ action: "login", email, password }),
      });
      if (res.ok) {
        router.push(fromPath ?? "/");
      } else {
        const d = await res.json();
        setError(d.message ?? "Đăng nhập thất bại. Vui lòng kiểm tra lại thông tin.");
      }
    } catch {
      setError("Không thể kết nối đến máy chủ.");
    } finally {
      setLoading(false);
    }
  }

  const demoAccounts = [
    { label: "Chủ hệ thống (Owner)", email: "owner@melio.vn", role: "Toàn quyền quản trị" },
    { label: "Quản lý chi nhánh (Store NH)", email: "manager.nh@melio.vn", role: "Quản lý kho & POS" },
    { label: "Thu ngân (Store NH)", email: "cashier.nh@melio.vn", role: "POS Bán hàng" },
  ];

  return (
    <main className="min-h-screen bg-gradient-to-br from-rose-50/70 via-slate-50 to-amber-50/60 flex flex-col justify-center relative overflow-hidden selection:bg-rose-500 selection:text-white">
      {/* Background glow accents */}
      <div className="absolute -top-40 -left-40 size-96 bg-rose-400/15 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-40 -right-40 size-96 bg-amber-400/15 rounded-full blur-3xl pointer-events-none" />

      <div className="max-w-6xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 relative z-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          {/* Left Hero Section */}
          <div className="lg:col-span-7 space-y-6 text-slate-900 pr-0 lg:pr-8">
            <div className="flex items-center gap-3">
              <div className="size-12 rounded-2xl bg-gradient-to-tr from-rose-600 via-orange-500 to-amber-500 flex items-center justify-center text-white shadow-lg shadow-rose-500/25">
                <BookOpen className="w-6 h-6" />
              </div>
              <div>
                <h1 className="text-2xl font-black tracking-tight flex items-center gap-2 text-slate-900">
                  Melio Books
                  <span className="text-xs px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-700 border border-rose-200 font-mono font-bold">
                    Retail OS
                  </span>
                </h1>
                <p className="text-xs text-slate-500 font-medium">Hệ thống quản trị bán lẻ sách &amp; phong cách sống</p>
              </div>
            </div>

            <div className="space-y-3 pt-2">
              <h2 className="text-3xl sm:text-4xl font-black tracking-tight text-slate-900 leading-tight">
                Vận hành tinh gọn, <br />
                <span className="text-[#8c2d19]">
                  Bán hàng đa kênh liền mạch
                </span>
              </h2>
              <p className="text-slate-600 text-sm leading-relaxed max-w-lg font-medium">
                Giải pháp toàn diện đồng bộ hóa điểm bán POS, tồn kho liên kho tức thời, điều chuyển hàng hóa và chăm sóc khách hàng thân thiết.
              </p>
              <Link href="/shop" className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-rose-600 to-orange-500 hover:from-rose-500 hover:to-orange-400 px-5 py-3 text-sm font-bold text-white shadow-md shadow-rose-500/20 hover:scale-105 active:scale-95 transition-all">
                Mở website mua hàng <ArrowRight className="w-4 h-4" />
              </Link>
            </div>

            {/* Feature highlights */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4">
              <div className="p-4 rounded-2xl bg-white/80 border border-slate-200/80 backdrop-blur-xs shadow-xs">
                <Store className="w-5 h-5 text-rose-600 mb-1.5" />
                <p className="text-xs font-bold text-slate-900">POS Siêu Tốc</p>
                <p className="text-[11px] text-slate-500 mt-0.5 font-medium">Thanh toán QR, giữ giỏ, tích điểm tức thì</p>
              </div>
              <div className="p-4 rounded-2xl bg-white/80 border border-slate-200/80 backdrop-blur-xs shadow-xs">
                <Boxes className="w-5 h-5 text-amber-600 mb-1.5" />
                <p className="text-xs font-bold text-slate-900">Kho Đa Điểm</p>
                <p className="text-[11px] text-slate-500 mt-0.5 font-medium">Kiểm soát tồn khả dụng, luân chuyển</p>
              </div>
              <div className="p-4 rounded-2xl bg-white/80 border border-slate-200/80 backdrop-blur-xs shadow-xs">
                <ShieldCheck className="w-5 h-5 text-emerald-600 mb-1.5" />
                <p className="text-xs font-bold text-slate-900">Bảo Mật &amp; Audit</p>
                <p className="text-[11px] text-slate-500 mt-0.5 font-medium">Phân quyền chi tiết, lưu vết giao dịch</p>
              </div>
            </div>
          </div>

          {/* Right Auth Card */}
          <div className="lg:col-span-5">
            <div className="bg-white rounded-3xl p-6 sm:p-8 shadow-xl border border-slate-200/80">
              <div className="mb-6">
                <h2 className="text-xl font-bold text-slate-900 tracking-tight">
                  {mode === "login" ? "Đăng nhập tài khoản" : mode === "forgot" ? "Quên mật khẩu" : "Đặt lại mật khẩu"}
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  {mode === "login"
                    ? "Truy cập cổng làm việc Melio Bookstore"
                    : mode === "forgot"
                      ? "Nhập email để nhận link đặt lại mật khẩu"
                      : "Nhập mật khẩu mới cho tài khoản của bạn"}
                </p>
              </div>

              {fromPath && mode === "login" && (
                <div className="mb-4 p-3 rounded-xl bg-[#faf4ea] border border-[#e8dac5] flex items-center gap-2.5 text-xs text-[#574431]">
                  <ShieldCheck className="w-4 h-4 text-[#8c2d19] shrink-0" />
                  <span>Vui lòng đăng nhập để mở <span className="font-mono font-bold">{fromPath}</span>.</span>
                </div>
              )}

              {notice && (
                <div className="mb-4 p-3 rounded-xl bg-emerald-50 border border-emerald-200/80 flex items-center gap-2.5 text-xs text-emerald-700">
                  <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                  <span>{notice}</span>
                </div>
              )}

              {error && (
                <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200/80 flex items-center gap-2.5 text-xs text-red-700">
                  <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {mode !== "login" && (
                <button
                  type="button"
                  onClick={() => { setMode("login"); setError(null); setNotice(null); }}
                  className="text-xs font-semibold text-[#8c2d19] hover:text-[#7a2816] mb-3"
                >
                  ← Quay lại đăng nhập
                </button>
              )}

              {mode === "login" && (
              <form onSubmit={submit} className="space-y-4">
                <div>
                <label htmlFor="staff-login-email" className="block text-xs font-semibold text-[#1c1917] mb-1.5">Email làm việc</label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[#574431] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="staff-login-email"
                    className="w-full bg-[#faf4ea] border border-[#ede5d8] rounded-xl pl-10 pr-3 py-2.5 text-sm text-[#1c1917] placeholder:text-[#574431]/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#8c2d19]/20 focus:border-[#8c2d19]"
                      placeholder="ten@melio.vn"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </div>
                </div>

                <div>
                <label htmlFor="staff-login-password" className="block text-xs font-semibold text-[#1c1917] mb-1.5">Mật khẩu</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#574431] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="staff-login-password"
                    className="w-full bg-[#faf4ea] border border-[#ede5d8] rounded-xl pl-10 pr-10 py-2.5 text-sm text-[#1c1917] placeholder:text-[#574431]/50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#8c2d19]/20 focus:border-[#8c2d19]"
                      placeholder="••••••••"
                      type={showPassword ? "text" : "password"}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => { setMode("forgot"); setError(null); setNotice(null); }}
                  className="text-xs font-medium text-[#574431] hover:text-[#8c2d19]"
                >
                    Quên mật khẩu?
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full bg-gradient-to-r from-rose-600 to-orange-500 hover:from-rose-500 hover:to-orange-400 disabled:bg-slate-300 disabled:text-slate-500 text-white font-bold py-3 rounded-2xl shadow-md shadow-rose-500/25 flex items-center justify-center gap-2 text-sm transition-all hover:scale-[1.02] active:scale-95 cursor-pointer"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Đang xác thực...
                    </>
                  ) : (
                    <>
                      Đăng nhập hệ thống
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>
              )}

              {mode !== "login" && <ForgotResetForms mode={mode} token={resetToken} setError={setError} setNotice={setNotice} onDone={() => { setMode("login"); }} />}

              {/* Demo Account Quick Selectors — never rendered in production builds */}
              {process.env.NODE_ENV !== "production" && (
              <div className="mt-6 pt-5 border-t border-slate-200">
                <p className="text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-2 flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5 text-rose-600" />
                  Chọn nhanh tài khoản Demo:
                </p>
                <div className="space-y-1.5">
                  {demoAccounts.map((acc, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => {
                        setEmail(acc.email);
                        setPassword("");
                      }}
                      className={`w-full text-left p-2.5 rounded-2xl text-xs flex items-center justify-between border transition-all cursor-pointer ${
                        email === acc.email
                          ? "bg-rose-50 border-rose-300 text-rose-950 font-bold shadow-xs scale-[1.01]"
                          : "bg-slate-50 hover:bg-rose-50/50 border-slate-200 text-slate-700"
                      }`}
                    >
                      <div>
                        <p className="font-bold">{acc.label}</p>
                        <p className="text-[11px] text-slate-500">{acc.role}</p>
                      </div>
                      <span className="text-[11px] font-mono text-slate-600">{acc.email}</span>
                    </button>
                  ))}
                </div>
              </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}

function ForgotResetForms({
  mode, token, setError, setNotice, onDone,
}: {
  mode: "forgot" | "reset";
  token: string;
  setError: (msg: string | null) => void;
  setNotice: (msg: string | null) => void;
  onDone: () => void;
}) {
  const [email, setEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const body = mode === "forgot"
        ? { action: "request_reset", email }
        : { action: "reset_password", token, newPassword };
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await csrfHeaders()) },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setError(d.message ?? "Yêu cầu thất bại. Vui lòng thử lại.");
        return;
      }
      if (mode === "forgot") {
        // Generic by design — do not reveal whether the account exists.
        setNotice("Nếu email tồn tại trong hệ thống, link đặt lại mật khẩu đã được gửi. Vui lòng kiểm tra hộp thư.");
        onDone();
      } else {
        setNotice("Đặt lại mật khẩu thành công. Bạn có thể đăng nhập bằng mật khẩu mới.");
        onDone();
      }
    } catch {
      setError("Không thể kết nối đến máy chủ.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {mode === "forgot" && (
        <div>
          <label htmlFor="reset-email" className="block text-xs font-semibold text-slate-700 mb-1.5">Email làm việc</label>
          <div className="relative">
            <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              id="reset-email"
              className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
              placeholder="ten@melio.vn"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
        </div>
      )}
      {mode === "reset" && (
        <div>
          <label htmlFor="new-password" className="block text-xs font-semibold text-slate-700 mb-1.5">Mật khẩu mới</label>
          <div className="relative">
            <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              id="new-password"
              className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
              placeholder="Tối thiểu 10 ký tự"
              type="password"
              required
              minLength={10}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </div>
        </div>
      )}
      <button
        type="submit"
        disabled={loading}
        className="w-full bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white font-semibold py-2.5 rounded-xl shadow-md shadow-indigo-500/20 flex items-center justify-center gap-2 text-sm transition-all hover:scale-[1.01]"
      >
        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : mode === "forgot" ? "Gửi link đặt lại" : "Đặt lại mật khẩu"}
      </button>
    </form>
  );
}
