import { expect, test } from "@playwright/test";

test.describe("E2E-19: Tier 4 Gridded Solver, Branch Peaking & Cost Optimization", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.clear();
    });
    await page.goto("/");
  });

  test("preserves cold-load anti-cockpit discipline and converges closed 2-loop gridded network with peaking verified", async ({
    page,
  }) => {
    await expect(page.getByTestId("input-level-1")).toBeVisible();
    const isMobile = await page.getByTestId("split-workspace-mobile").isVisible();

    // Cold-load: badge is preliminary and zero table td cells visible
    await expect(page.getByTestId("positioning-badge")).toContainText(
      "PRELIMINARY DESIGN & FEASIBILITY — NOT FOR PERMIT SUBMITTAL",
    );
    await expect(page.locator("table td")).toHaveCount(0);

    // Open L2 -> Tier 4 Drawer
    await page.getByTestId("input-level-2-drawer").click();
    const t4Toggle = page.getByTestId("toggle-tier4-drawer");
    await expect(t4Toggle).toHaveAttribute("aria-expanded", "false");
    await t4Toggle.click();

    await page.getByTestId("btn-seed-gridded-network").click();
    const statusBox = page.getByTestId("gridded-solver-status");
    await expect(statusBox).toContainText("CONVERGED");
    await expect(statusBox).toContainText("PEAK VERIFIED");

    await page.getByTestId("checkbox-cost-optimize-grid").check();
    await expect(statusBox).toContainText("(Optimized)");

    if (isMobile) {
      await page.getByTestId("mobile-tab-verdict").click();
    }
    await expect(page.getByTestId("verdict-chip-gridded")).toContainText("CONVERGED");
    await expect(page.getByTestId("verdict-chip-gridded")).toContainText("Peaking Verified");
  });
});
