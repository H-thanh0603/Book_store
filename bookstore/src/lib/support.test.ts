import { describe, expect, it } from "vitest";
import { botReply, shouldEscalate } from "./support";

describe("support bot rules", () => {
  it("detects explicit human escalation in Vietnamese and English", () => {
    expect(shouldEscalate("Cho em gặp người thật")).toBe(true);
    expect(shouldEscalate("gap nguoi giup em")).toBe(true);
    expect(shouldEscalate("human please")).toBe(true);
    expect(shouldEscalate("Sach cua em bi loi")).toBe(false);
  });

  it("returns a bounded canned reply without requiring conversation state", () => {
    expect(botReply("human please")).toContain("chuyển cho nhân viên");
    expect(botReply("Em muốn hỏi đơn hàng")).toContain("đã ghi nhận");
  });
});
