import { expect, test } from "@playwright/test";

test.describe("E2E-13: Tier 2 Darcy-Weisbach Antifreeze, Velocity Pressure Pv, Extended Coverage & Residential", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.clear();
    });
    await page.goto("/");
  });

  test("enforces Darcy-Weisbach for >40 gal antifreeze, computes Pn < Pt with Pv, and handles EC (5 heads) & Residential (4 heads)", async ({
    page,
  }) => {
    const isMobile = await page.getByTestId("split-workspace-mobile").isVisible();

    // Open L2 -> Tier 2 -> Fluid & Darcy / Pv tab
    await page.getByTestId("toggle-l2-drawer").click();
    await page.getByTestId("toggle-tier2-drawer").click();
    await page.getByTestId("tier2-tab-fluid").click();

    // 1. Select Propylene Glycol & enter 250 L (> 40 gal) under Hazen-Williams -> triggers BLOCK
    await page.getByTestId("select-fluid-preset").selectOption("PROPYLENE_GLYCOL_38PCT_20F");
    const volInput = page.getByTestId("input-antifreeze-volume");
    await volInput.fill("250");
    await volInput.blur();

    if (isMobile) {
      await expect(page.getByTestId("guardrail-banner-block")).toContainText(
        "BLOCK_ANTIFREEZE_REQUIRES_DARCY",
      );
      await page.getByTestId("mobile-tab-verdict").click();
    }
    await expect(page.getByTestId("guardrail-banner-block")).toContainText("BLOCK_ANTIFREEZE_REQUIRES_DARCY");

    if (isMobile) {
      await page.getByTestId("mobile-tab-inputs").click();
    }

    // 2. Switch to Darcy-Weisbach -> BLOCK clears
    await page.getByTestId("select-friction-model").selectOption("darcy-weisbach");
    await expect(page.getByTestId("guardrail-banner-block")).toHaveCount(0);

    // 3. Enable Velocity Pressure Pv -> verify Pn < Pt in Layer 3 hydraulic table
    await page.getByTestId("checkbox-velocity-pressure").check();

    if (isMobile) {
      await page.getByTestId("mobile-tab-verdict").click();
    }
    await page.getByTestId("tab-btn-hydraulic-table").click();
    await expect(page.getByTestId("pv-active-indicator")).toBeVisible();
    await expect(page.getByTestId("tab-hydraulic-table")).toContainText("Pn < Pt");

    // 4. Switch to Extended Coverage (20x20 ft, K=11.2 on OH1) -> verify 5 operating heads
    if (isMobile) {
      await page.getByTestId("mobile-tab-inputs").click();
    }
    // Reset antifreeze volume & Darcy back to clean water so curves test independently
    await page.getByTestId("select-friction-model").selectOption("hazen-williams");
    await page.getByTestId("select-fluid-preset").selectOption("WATER_68F");
    await volInput.fill("0");
    await volInput.blur();

    await page.getByTestId("select-k-factor").selectOption("11.2");
    await page.getByTestId("input-spacing-s").fill("6.096");
    await page.getByTestId("input-spacing-s").blur();
    await page.getByTestId("input-spacing-l").fill("6.096");
    await page.getByTestId("input-spacing-l").blur();

    await page.getByTestId("tier2-tab-curves").click();
    await page.getByTestId("select-sprinkler-curve-mode").selectOption("EXTENDED_COVERAGE");

    if (isMobile) {
      await page.getByTestId("mobile-tab-verdict").click();
    }
    await expect(page.getByTestId("guardrail-banner-block")).toHaveCount(0);
    await expect(page.getByTestId("remote-area-strip")).toContainText("5 heads");

    // 5. Switch to Residential on wet Light Hazard -> verify 4 operating heads
    if (isMobile) {
      await page.getByTestId("mobile-tab-inputs").click();
    }
    await page.getByTestId("select-hazard-class").selectOption("LH");
    await page.getByTestId("select-sprinkler-curve-mode").selectOption("RESIDENTIAL");

    if (isMobile) {
      await page.getByTestId("mobile-tab-verdict").click();
    }
    await expect(page.getByTestId("guardrail-banner-block")).toHaveCount(0);
    await expect(page.getByTestId("remote-area-strip")).toContainText("4 heads");
  });
});
