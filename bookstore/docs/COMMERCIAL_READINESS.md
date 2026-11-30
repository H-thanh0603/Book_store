# Commercial Readiness Evidence — Melio Bookstore

Cập nhật: 2026-11-30. Tài liệu này ghi lại các thay đổi đã triển khai trong worktree hiện tại, bằng chứng kiểm chứng và các giới hạn còn lại. Nó không thay thế tư vấn pháp lý/kiểm toán bảo mật độc lập.

## 1. Thay đổi commercial-critical đã triển khai

### Tenant signup/provisioning thật

- `src/lib/signup.ts` provisioning tenant trong một transaction: Organization `TRIAL` có `trialEndsAt`, Region, Store, hai stock location mặc định, POS terminal, FREE plan + subscription `TRIAL`, đầy đủ permission/role và owner org-wide (`storeId=null`, `scopeKey="*"`).
- `/api/auth/signup` validate input, rate-limit theo IP, trả 201 và map duplicate sang 409.
- Legacy `/api/auth` action `signup` dùng chung đường provisioning để tránh drift.
- Slug tiếng Việt được chuẩn hóa; va chạm slug có suffix.

### RBAC/authorization

- `src/lib/permissions.ts` là nguồn canonical cho 30 permission và role mặc định; seed và signup dùng chung matrix.
- `prisma/seed.ts` upsert plan FREE/PRO/ENTERPRISE, sửa demo org ACTIVE và chặn seed production trừ khi có cờ cho phép.
- Merchant staged-change queue/review có permission/org gates trước khi đọc hoặc ghi.
- Store creation không còn chọn region cross-tenant khi thiếu `regionId`.
- Nav permission keys được chỉnh theo permission thật cho invoices/stores/gift-cards/audit/payment settings.

### Privacy và customer data rights

- `src/lib/customer-privacy.ts` cung cấp export JSON và xóa/ẩn danh customer, bao gồm cả transcript AI đã liên kết với customer sau migration `20261130000000_agent_chat_customer`.
- `DELETE /api/storefront/account` yêu cầu mật khẩu hiện tại, chặn xóa khi còn đơn/đổi trả đang xử lý, thu hồi session, xóa dữ liệu behavioral/free-text và pseudonymize định danh trên shipment/customer.
- `GET /api/storefront/account/export` trả attachment JSON chỉ cho customer đang đăng nhập.
- UI tài khoản có export và confirm dialog accessible, yêu cầu nhập mật khẩu trước khi xóa.
- `/privacy` và `/terms` public, có link ở footer storefront. Nội dung là mẫu vận hành kỹ thuật và vẫn cần luật sư rà soát trước vận hành thương mại.

### Accessibility và platform correctness

- Thêm `e2e/accessibility.spec.ts` dùng `@axe-core/playwright` quét serious/critical trên home redirect, `/shop`, `/login`, `/signup`.
- Đã sửa label form signup/login, tên nút hiện/ẩn mật khẩu, landmark `main` cho login, tương phản màu storefront và mismatch accessible-name trên logo/nút product cover.
- eslint có ratchet jsx-a11y cho auth surfaces; backlog admin lớn được ghi nhận, chưa ép toàn repo.
- `themeColor`/`viewport` chuyển sang export `viewport` đúng Next 16.
- `instrumentation.ts` tách Node-only implementation theo đúng hướng dẫn runtime-conditional require; Edge compile không còn lỗi `process.on`.


### Optimization evidence — 2026-11-30

- Async export worker đã chuyển sang cursor pagination + streaming file writer cho CSV/XLSX. `MAX_ROWS_ASYNC=200_000` giờ là contract thật; file lỗi được xóa và worker re-resolve live permission/store scope khi build.
- Worker export cũng fail closed nếu requester không còn thuộc org của job. Store-scoped product export chỉ cộng balances trong store scope, không lộ tồn các chi nhánh khác.
- Microbenchmark synthetic 50k rows trên cùng máy: XLSX streaming khoảng **701ms / 116-119MB RSS** so với buffered **2444ms / peak khoảng 596MB RSS** (~3.5x nhanh hơn, ~5x ít memory hơn). CSV streaming không hứa latency tốt hơn nhưng giảm memory đáng kể.
- Support chat customer-side đã được wire vào `/api/storefront/support` + UI account, với canned bot acknowledgement, escalation “gặp người thật”, rate limit và privacy export/delete coverage sẵn có.
- `streamLlm` và `invalidateOrgReports` đã xóa vì không có caller/contract hiện tại; Knip ratchet giảm còn 30 findings.
- Lighthouse `/shop` local: accessibility cải thiện **89 -> 95** sau accessible names/heading fixes. Sau khi giảm lô render catalog đầu 48 -> 24 sản phẩm, hai lần đo liên tiếp cho performance **82-84/100**, TBT **600-630ms** so với baseline đầu phiên **75/100, 1310ms**; đây là tín hiệu tốt trên local nhưng vẫn cần xác nhận trên staging vì Lighthouse local biến động mạnh.
- k6 verification local sau thay đổi: catalog p95 **31.1ms**, checkout p95 **54.55ms**, **0/467** checkout 5xx, **0/5.688** HTTP failures. Đây là pass/no-regression check, không phải bằng chứng tăng tốc vì số request và machine load khác baseline cũ.

### CI/security hygiene

- Sửa logic npm audit trong `.github/workflows/ci.yml`: production high+ và mọi critical đều chặn; không còn bị shell `||` che high-only production vulnerabilities.
- `npm audit --omit=dev --audit-level=high`: 0 vulnerabilities.
- `npm audit --audit-level=critical`: 0 vulnerabilities.

## 2. Bằng chứng kiểm chứng hiện tại

| Kiểm chứng | Kết quả |
|---|---|
| `npx tsc --noEmit` | PASS |
| `npm run lint` | PASS |
| `npm test` | PASS — 82 files / 519 tests |
| `npm run test:unit` | PASS — 72 files / 484 tests (subset lib) |
| `npm run test:integration` | PASS — 4 DB-backed integration checks, including async export tenant-scope negative test |
| `npm run knip` | PASS |
| `npx playwright test e2e/accessibility.spec.ts` | PASS — 4/4 scans |
| `npm run build` | PASS |
| npm audit production high+ | PASS — 0 vulnerabilities |
| npm audit critical | PASS — 0 vulnerabilities |

### Live signup smoke trên dev server local

`POST /api/auth/signup` trả **201** với slug `nha-sach-kiem-chung`. Kiểm tra trực tiếp DB cho tenant vừa tạo:

```json
{
  "orgStatus": "TRIAL",
  "trialEndsAt": true,
  "slug": "nha-sach-kiem-chung",
  "stores": 1,
  "regions": 1,
  "stockLocations": 2,
  "terminals": 1,
  "subscriptions": ["FREE:TRIAL"],
  "ownerRole": [{ "role": "owner", "storeId": null, "scopeKey": "*", "permissions": 30 }]
}
```

Lưu ý: tenant smoke `signup-verify-20261130@example.com` còn nằm trong database local; không tự ý xóa dữ liệu.

## 3. Tự đánh giá hiện tại theo evidence

| Tiêu chí | Điểm | Bằng chứng/giới hạn |
|---|---:|---|
| Giá trị thực tế | 16/20 | Nền omnichannel rất rộng; signup tenant thật và POS/inventory integration có bằng chứng. Chưa chứng minh với merchant thật. |
| Tính năng và khác biệt | 16/20 | POS, OMS, inventory, promotion, loyalty, AI/approval, webhooks, billing, multi-tenant. Một số khác biệt AI chưa được benchmark chất lượng. |
| UI/UX | 11/15 | Storefront/auth có axe pass; admin chưa scan axe đầy đủ và còn backlog jsx-a11y. |
| Hiệu năng | 7/10 | Export batch có bằng chứng streaming rõ; k6 no-regression pass; storefront local cải thiện TBT sau progressive reveal nhỏ hơn. Vẫn cần staging Lighthouse/POS measurement. |
| Kiến trúc/code | 8/10 | Typecheck/lint/test/build sạch; modular monolith và RBAC canonical tốt hơn. Knip vẫn có backlog. |
| Bảo mật/quyền riêng tư | 8/10 | Audit sạch, gates quan trọng được sửa, privacy rights có test. Chưa pentest, chưa verify provider sandbox đầy đủ. |
| Ổn định | 8/10 | 519 unit + integration POS/inventory/export pass. E2E browser còn giới hạn accessibility smoke; chưa full critical journey. |
| Triển khai/thương mại hóa | 3/5 | Build/deploy docs tốt, nhưng secrets/domain/payment/e-invoice/SMTP production chưa cấu hình và legal chưa review. |
| **Tổng** | **77/100** | Chưa đạt mục tiêu 90; đây là điểm evidence-based, không phải điểm marketing. |

## 4. Công việc còn lại theo thứ tự giá trị

1. Full critical-journey Playwright: signup → login staff → POS sale → storefront checkout → return/refund → export/delete customer.
2. axe scan cho admin/POS/workspace và remediation backlog jsx-a11y toàn repo.
3. Benchmark staging ổn định cho catalog/search/checkout/POS và Lighthouse nhiều lần; local hiện đủ để phát hiện regression nhưng quá nhiễu để claim frontend speedup.
4. OpenAPI contract scoped cho public agent/storefront/webhook APIs; MCP Inspector smoke; promptfoo eval cho concierge/merchant agent.
5. Mailpit E2E cho reset/verify email; sandbox VNPay/e-invoice/shipping; restore drill trên môi trường staging.
6. Đánh giá migration/backfill riêng cho AI transcript legacy chưa thể gán customer; hiện các row anonymous/legacy chỉ xóa theo retention job.
7. Hoàn thiện `docs/HANDOVER.md` với secrets ownership, domain, backup/SMTP/payment/e-invoice thật.
8. Luật sư/chuyên gia compliance rà soát privacy/terms, thời hạn retention và mẫu hóa đơn/thuế.
9. Dọn tenant smoke trong DB local nếu chủ dự án xác nhận xóa.

## 5. Nghiên cứu công cụ bên ngoài

`docs/RESEARCH_EXTERNAL_TOOLS.md` ghi nhận đánh giá 70+ nguồn chính thức. Kết luận ngắn: ưu tiên axe, audit/secret/container scanning, scoped OpenAPI, MCP Inspector, Mailpit, Lighthouse CI; defer Meilisearch/Typesense/Gorse, PostHog/Langfuse/full feature-flag platform cho đến khi có measurement hoặc traffic biện minh.
