import { test, expect } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";

// WCAG regression gate for the highest-traffic public/staff entry points.
// Automation cannot prove conformance, but critical/serious axe findings are
// objective defects we should never ship. Full manual keyboard/screen-reader
// review remains a release checklist item (docs/RESEARCH_EXTERNAL_TOOLS.md §7).
const PUBLIC_PAGES = [
  { path: "/", name: "home" },
  { path: "/shop", name: "storefront catalog" },
  { path: "/login", name: "staff login" },
  { path: "/signup", name: "tenant signup" },
] as const;

for (const target of PUBLIC_PAGES) {
  test(`axe serious/critical scan: ${target.name}`, async ({ page }) => {
    await page.goto(target.path);
    if (target.path === "/") await page.waitForURL(/\/shop/, { timeout: 5_000 }).catch(() => {});
    await page.locator("main").first().waitFor();
    await page.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => {});
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    const blocking = results.violations.filter((v) => v.impact === "critical" || v.impact === "serious");
    expect(
      blocking.map((v) => ({
        id: v.id,
        impact: v.impact,
        help: v.help,
        nodes: v.nodes.slice(0, 5).map((n) => n.target),
      })),
    ).toEqual([]);
  });
}
