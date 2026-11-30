# Knip backlog

`npm run knip` chạy `knip --max-issues 30` — cơ chế ratchet: tổng số finding hiện tại là
30, mọi **finding mới** (export/file/dependency chết mới) sẽ làm script fail. Khi xử lý
xong một mục, giảm con số này trong `package.json` tương ứng. Đích đến cuối cùng là 0.

Trạng thái: 2026-11-30 (0 file + 16 exports + 14 types = 30). Hai hint cấu hình
(`.prisma`, `.css`) là thông báo của Knip, không tính vào ngưỡng issue.

## Đã xử lý trong đợt 2026-11-30

- `src/lib/support.ts` không còn là file chết: bot rule-based đã được wire vào
  `POST /api/storefront/support` và UI account storefront.
- `streamLlm` đã xóa: concierge hiện dùng giao thức non-streaming có tool-use;
  giữ implementation SSE không có caller tạo feature surface ảo.
- `invalidateOrgReports` đã xóa: report cache TTL 5 phút là freshness contract
  hiện tại; không có mutation path nào hứa invalidate tức thì.
- `CART_KEY` / `WISHLIST_KEY` đã gom về `src/app/shop/_components/storage-keys.ts`
  và được dùng chung bởi shop/toys/back-to-school.
- `LlmUsage` không còn export ra ngoài vì chỉ dùng trong `src/lib/llm.ts`.

## Unused exports (16)

| Symbol | Vị trí | Ghi chú |
|---|---|---|
| `RatingStars` | `src/app/shop/_components/CatalogSection.tsx` | Có thể un-export nếu chỉ dùng nội bộ |
| `default` | `src/components/BarcodeLabel.tsx` | Chỉ named export `printLabels` được dùng |
| `formatShortcut` | `src/hooks/useKeyboardShortcuts.ts` | |
| `newAgentKeyPlaintext`, `touchAgentKey`, `GENESIS_HASH`, `hashEventLink` | `src/lib/agent-auth.ts` | |
| `buildBillingVnpayUrl` | `src/lib/billing.ts` | |
| `refusedWrite` | `src/lib/commerce/merchant-backend.ts` | |
| `detectListingIssues`, `filterSlowMovers` (re-export) | `src/lib/commerce/merchant-backend.ts` | Test import từ `merchant-agent`, re-export này thừa |
| `stubReason` | `src/lib/commerce/storefront-backend.ts` | |
| `isBackendUnavailable` | `src/lib/commerce/types.ts` | |
| `embedTexts` | `src/lib/embeddings.ts` | |
| `buildOrgZip` | `src/lib/exports/misa-job.ts` | |
| `toSuggestionRow` | `src/lib/merchant-agent.ts` | |

## Unused exported types (14)

`Variant`, `StoreOption`, `UseStorefront`, `PlanStepStatus`, `AgentTool`,
`RefusedWrite`, `ExportColumn`, `ConciergeIntent`, `ChatMessage`,
`ReceiptLine`, `ReportType`, `ShippingZone`, `StagedStatus`, `TrackStage`.

Loại nhiều khả năng là API surface chủ ý cho client/consumer nội bộ — cân nhắc
un-export thay vì xóa nếu type vẫn dùng trong file.
