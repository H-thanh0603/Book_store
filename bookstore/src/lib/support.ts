// In-app support chat. Rule-based bot (no LLM) that:
//   - acks the first message with a "we'll be right with you" canned reply
//   - escalates the moment a customer types "gap nguoi", "nguoi that",
//     "human", or "staff" - sets conversation.status = ESCALATED so the
//     staff queue sees it
// The full conversation is always readable by staff with the right
// permission, so escalation is a UI signal, not a data lock.

const ESCALATE = /(gặp người|gap nguoi|người thật|nguoi that|human|staff|nhân viên|nhan vien)/i;

export function shouldEscalate(text: string): boolean {
  return ESCALATE.test(text);
}

export function botReply(text: string): string {
  if (shouldEscalate(text)) {
    return "Ok, em chuyển cho nhân viên hỗ trợ ngay. Anh/chị chờ em ít phút nhé.";
  }
  return "Cảm ơn anh/chị đã liên hệ. Em đã ghi nhận yêu cầu và sẽ chuyển tới nhân viên phụ trách. Nếu cần gấp, anh/chị có thể nhắn thêm mã đơn hàng hoặc số điện thoại đặt hàng.";
}
