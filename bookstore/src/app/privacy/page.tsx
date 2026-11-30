import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Chính sách quyền riêng tư",
  description: "Cách Melio thu thập, sử dụng, bảo vệ và cho phép khách hàng kiểm soát dữ liệu cá nhân.",
};

const EFFECTIVE_DATE = "30/11/2026";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="font-serif text-xl font-bold text-[#1c1917]">{title}</h2>
      <div className="text-sm leading-7 text-[#574431] space-y-2">{children}</div>
    </section>
  );
}

export default function PrivacyPage() {
  const contactEmail = process.env.SUPPORT_EMAIL ?? process.env.MAIL_FROM;
  return (
    <main className="min-h-screen bg-[#faf7f2] py-10">
      <div className="max-w-3xl mx-auto px-4 sm:px-6">
        <div className="bg-white rounded-3xl border border-[#ede5d8] shadow-xs p-6 sm:p-10 space-y-8">
          <header className="space-y-3 border-b border-[#ede5d8] pb-6">
            <Link href="/shop" className="text-xs font-bold text-[#8c2d19] hover:underline">← Quay lại cửa hàng</Link>
            <h1 className="font-serif text-3xl font-black text-[#1c1917]">Chính sách quyền riêng tư</h1>
            <p className="text-sm text-[#574431]">Hiệu lực: {EFFECTIVE_DATE}. Tài liệu này mô tả cách nền tảng xử lý dữ liệu cá nhân của khách mua hàng và người dùng tài khoản thành viên.</p>
          </header>

          <Section title="1. Dữ liệu chúng tôi thu thập">
            <ul className="list-disc pl-5 space-y-1">
              <li>Thông tin tài khoản: họ tên, số điện thoại, email, ngày sinh nếu bạn cung cấp, mật khẩu đã băm một chiều.</li>
              <li>Thông tin mua hàng: đơn hàng, sản phẩm, địa chỉ nhận hàng, phương thức thanh toán, trạng thái giao vận và đổi/trả.</li>
              <li>Hoạt động thành viên: điểm loyalty, wishlist, giỏ hàng đồng bộ, đánh giá sản phẩm, thông báo bạn đăng ký.</li>
              <li>Nội dung bạn gửi: tin nhắn hỗ trợ, phản hồi về câu trả lời AI và nội dung bạn chủ động nhập vào trợ lý AI.</li>
              <li>Dữ liệu kỹ thuật tối thiểu: nhật ký bảo mật, mã phiên đã băm, giới hạn tần suất và dấu vết lỗi phục vụ vận hành.</li>
            </ul>
          </Section>

          <Section title="2. Mục đích sử dụng">
            <p>Chúng tôi sử dụng dữ liệu để xử lý đơn hàng, thanh toán, giao nhận, đổi/trả, chăm sóc khách hàng, quản lý tích điểm, bảo mật tài khoản, chống gian lận, cải thiện chất lượng tìm kiếm/trợ lý AI và tuân thủ nghĩa vụ kế toán/thuế.</p>
            <p>Trợ lý AI chỉ dùng dữ liệu trong phạm vi cần thiết để trả lời yêu cầu. Các hành động có thể thay đổi dữ liệu kinh doanh không tự động áp dụng nếu thiếu quyền hoặc thiếu phê duyệt của con người.</p>
          </Section>

          <Section title="3. Bên thứ ba xử lý dữ liệu">
            <p>Tùy cấu hình vận hành, dữ liệu có thể được xử lý bởi nhà cung cấp hosting/database, SMTP/email, cổng thanh toán, đơn vị giao vận, hóa đơn điện tử, giám sát lỗi và nhà cung cấp mô hình AI. Chúng tôi chỉ gửi phần dữ liệu cần thiết cho dịch vụ tương ứng.</p>
            <p>Thanh toán thẻ/ví điện tử được thực hiện qua cổng thanh toán; hệ thống không lưu số thẻ đầy đủ. Webhook/IPN được xác thực chữ ký theo cấu hình của từng nhà cung cấp.</p>
          </Section>

          <Section title="4. Cookie và phiên đăng nhập">
            <p>Cookie phiên là cookie bắt buộc để giữ đăng nhập, chống CSRF và đồng bộ giỏ hàng/tài khoản. Token phiên được lưu dưới dạng băm trên máy chủ; cookie có cờ HttpOnly và SameSite phù hợp. Bạn có thể đăng xuất để thu hồi phiên hiện tại.</p>
          </Section>

          <Section title="5. Thời gian lưu giữ">
            <ul className="list-disc pl-5 space-y-1">
              <li>Dữ liệu tài khoản được giữ cho đến khi bạn yêu cầu xóa/ẩn danh hoặc tài khoản không còn cần cho dịch vụ.</li>
              <li>Đơn hàng, hóa đơn điện tử, chứng từ thanh toán và dữ liệu kế toán được giữ theo thời hạn pháp luật hiện hành.</li>
              <li>Nhật ký bảo mật/kỹ thuật được giữ trong thời gian ngắn cần thiết để điều tra sự cố và lạm dụng.</li>
              <li>Dữ liệu AI/hỗ trợ đã liên kết với tài khoản sẽ bị xóa khi tài khoản được ẩn danh. Hội thoại khách vãng lai chưa liên kết tài khoản hoặc dữ liệu legacy chưa thể gán chủ sở hữu được xóa theo chu kỳ retention kỹ thuật, trừ phần phải giữ theo nghĩa vụ pháp lý.</li>
            </ul>
          </Section>

          <Section title="6. Quyền của bạn">
            <p>Từ trang tài khoản, bạn có thể tải xuống bản sao dữ liệu cá nhân ở định dạng JSON và yêu cầu xóa/ẩn danh tài khoản sau khi xác nhận mật khẩu. Khi còn đơn hàng hoặc yêu cầu đổi/trả đang xử lý, yêu cầu xóa sẽ bị tạm giữ để hoàn tất nghĩa vụ giao dịch.</p>
            <p>Ẩn danh không xóa chứng từ thuế/kế toán bắt buộc; thay vào đó danh tính trực tiếp được gỡ khỏi hồ sơ vận hành còn lại trong phạm vi kỹ thuật và pháp luật cho phép.</p>
          </Section>

          <Section title="7. Bảo mật">
            <p>Hệ thống áp dụng băm mật khẩu một chiều, băm token phiên, phân quyền theo tổ chức/cửa hàng, giới hạn tần suất, xác thực webhook, kiểm soát CSRF theo origin và ghi nhật ký các thao tác nhạy cảm. Không hệ thống nào an toàn tuyệt đối; nếu phát hiện truy cập trái phép, chúng tôi sẽ xử lý theo quy trình ứng phó sự cố và thông báo theo nghĩa vụ áp dụng.</p>
          </Section>

          <Section title="8. Liên hệ và cập nhật">
            {contactEmail ? (
              <p>Yêu cầu về dữ liệu cá nhân có thể gửi tới <b>{contactEmail}</b> hoặc kênh hỗ trợ được công bố bởi cửa hàng.</p>
            ) : (
              <p className="font-semibold text-[#8c2d19]">Kênh email bảo vệ dữ liệu chưa được cấu hình; cần đặt SUPPORT_EMAIL trước khi vận hành thương mại.</p>
            )}
            <p>Khi chính sách thay đổi trọng yếu, chúng tôi sẽ cập nhật ngày hiệu lực và thông báo qua kênh phù hợp. Văn bản này là mẫu vận hành kỹ thuật và cần được tư vấn pháp lý rà soát cho từng mô hình kinh doanh cụ thể.</p>
          </Section>
        </div>
      </div>
    </main>
  );
}
