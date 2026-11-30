import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Điều khoản sử dụng",
  description: "Điều khoản sử dụng storefront, tài khoản thành viên, đặt hàng, thanh toán và trợ lý AI của Melio.",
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

export default function TermsPage() {
  return (
    <main className="min-h-screen bg-[#faf7f2] py-10">
      <div className="max-w-3xl mx-auto px-4 sm:px-6">
        <div className="bg-white rounded-3xl border border-[#ede5d8] shadow-xs p-6 sm:p-10 space-y-8">
          <header className="space-y-3 border-b border-[#ede5d8] pb-6">
            <Link href="/shop" className="text-xs font-bold text-[#8c2d19] hover:underline">← Quay lại cửa hàng</Link>
            <h1 className="font-serif text-3xl font-black text-[#1c1917]">Điều khoản sử dụng</h1>
            <p className="text-sm text-[#574431]">Hiệu lực: {EFFECTIVE_DATE}. Khi sử dụng storefront, tài khoản thành viên hoặc các công cụ AI/agent của nền tảng, bạn đồng ý với các điều khoản dưới đây.</p>
          </header>

          <Section title="1. Phạm vi dịch vụ">
            <p>Nền tảng cung cấp mua sắm trực tuyến, tra cứu tồn kho chi nhánh, đặt nhận tại cửa hàng hoặc giao hàng, tài khoản thành viên, chương trình tích điểm và các công cụ hỗ trợ bằng AI. Tồn kho hiển thị là dữ liệu tại thời điểm truy vấn và có thể thay đổi cho đến khi đơn được xác nhận/phân bổ.</p>
          </Section>

          <Section title="2. Tài khoản và bảo mật">
            <p>Bạn chịu trách nhiệm giữ bí mật thông tin đăng nhập, sử dụng thông tin chính xác và thông báo khi phát hiện truy cập trái phép. Chúng tôi có thể từ chối, tạm khóa hoặc thu hồi tài khoản khi phát hiện gian lận, lạm dụng khuyến mãi, tấn công hệ thống hoặc vi phạm pháp luật.</p>
          </Section>

          <Section title="3. Đơn hàng, giá và thanh toán">
            <ul className="list-disc pl-5 space-y-1">
              <li>Giá, khuyến mãi và tồn kho được xác nhận tại thời điểm đặt hàng/quote thành công; lỗi hiển thị hiếm gặp có thể được điều chỉnh theo chứng cứ giao dịch.</li>
              <li>Đơn có thể bị hủy nếu hết hàng, thanh toán không thành công, phát hiện gian lận hoặc thông tin nhận hàng không hợp lệ.</li>
              <li>Thanh toán trực tuyến do cổng thanh toán xử lý. Hệ thống không lưu số thẻ đầy đủ.</li>
              <li>Hoàn tiền/đổi trả tuân theo chính sách của cửa hàng, tình trạng sản phẩm và quy định pháp luật về chứng từ.</li>
            </ul>
          </Section>

          <Section title="4. Giao nhận và nhận tại cửa hàng">
            <p>Thời gian giao hàng là ước tính và phụ thuộc địa chỉ, đơn vị vận chuyển, điều kiện thời tiết/vận hành. Với đơn nhận tại cửa hàng, bạn cần cung cấp mã đơn hoặc thông tin xác thực khi nhận. Đơn quá hạn giữ hàng có thể bị hủy theo chính sách hiển thị.</p>
          </Section>

          <Section title="5. Trợ lý AI và giới hạn trách nhiệm">
            <p>Câu trả lời AI là nội dung hỗ trợ tham khảo, có thể sai hoặc chưa cập nhật. Bạn nên kiểm tra giá, tồn kho, điều kiện khuyến mãi và thông tin sản phẩm trước khi quyết định mua. Với công cụ dành cho merchant, các thay đổi nhạy cảm phải qua phê duyệt của người dùng có quyền; AI không tự ý thay đổi dữ liệu kinh doanh.</p>
            <p>Không gửi bí mật kinh doanh, thông tin người khác hoặc dữ liệu nhạy cảm không cần thiết vào hộp thoại AI. Nội dung vi phạm pháp luật, xâm phạm quyền sở hữu trí tuệ hoặc nhằm phá hoại hệ thống bị cấm.</p>
          </Section>

          <Section title="6. Nội dung người dùng">
            <p>Đánh giá, bình luận, phản hồi và tin nhắn do bạn gửi phải là nội dung hợp pháp, không xúc phạm, không giả mạo và không chứa dữ liệu cá nhân của người khác khi chưa được phép. Chúng tôi có thể duyệt, ẩn hoặc xóa nội dung vi phạm.</p>
          </Section>

          <Section title="7. Quyền sở hữu trí tuệ và sử dụng hợp lệ">
            <p>Phần mềm, giao diện, dữ liệu catalog và nội dung nền tảng thuộc quyền sở hữu/được cấp phép của bên vận hành. Bạn không được crawl gây quá tải, phá vỡ biện pháp bảo vệ, trích xuất dữ liệu trái phép, giả mạo webhook hoặc sử dụng API/agent ngoài mục đích được công bố.</p>
          </Section>

          <Section title="8. Giới hạn trách nhiệm và thay đổi">
            <p>Trong phạm vi pháp luật cho phép, chúng tôi không chịu trách nhiệm cho thiệt hại gián tiếp phát sinh từ sự cố ngoài khả năng kiểm soát hợp lý, lỗi bên thứ ba hoặc việc bạn cung cấp thông tin sai. Nghĩa vụ hoàn tiền/đổi trả theo pháp luật và chính sách công bố không bị loại trừ.</p>
            <p>Điều khoản có thể được cập nhật khi dịch vụ hoặc quy định pháp luật thay đổi. Phiên bản mới có hiệu lực từ ngày công bố; tiếp tục sử dụng dịch vụ đồng nghĩa chấp nhận phiên bản cập nhật. Văn bản này cần được tư vấn pháp lý rà soát trước khi vận hành thương mại chính thức.</p>
          </Section>
        </div>
      </div>
    </main>
  );
}
