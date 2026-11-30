// GDPR-style data portability for storefront members. The response is JSON
// rather than a prepared file so the browser can save exactly what the API
// returned; sensitive credentials, session tokens, and internal hashes are
// never part of the export surface.
import { requireCustomerAuth } from "@/lib/customer-auth";
import { apiError, ok } from "@/lib/api";
import { exportCustomerData } from "@/lib/customer-privacy";

export async function GET() {
  try {
    const auth = await requireCustomerAuth();
    const data = await exportCustomerData(auth.customerId);
    return ok(data, 200, {
      "content-disposition": `attachment; filename="melio-customer-export-${new Date().toISOString().slice(0, 10)}.json"`,
    });
  } catch (error) {
    return apiError(error);
  }
}
