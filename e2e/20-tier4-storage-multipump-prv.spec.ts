import { expect, test } from "@playwright/test";

test.describe("E2E-20: Tier 4 High-Piled Storage, Parallel Multi-Pump & High-Rise PRV Zones", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.clear();
    });
    await page.goto("/");
  });

  test("unlocks ESFR high-piled storage demand and calculates parallel multi-pump diesel + PRV zones", async ({
    page,
  }) => {
    await expect(page.getByTestId("input-level-1")).toBeVisible();
    const isMobile = await page.getByTestId("split-workspace-mobile").isVisible();

    await page.getByTestId("input-level-2-drawer").click();
    await page.getByTestId("toggle-tier4-drawer").click();

    // 1. Storage Protection
    await page.getByTestId("tier4-tab-storage").click();
    await page.getByTestId("checkbox-storage-enabled").check();
    await page.getByTestId("select-storage-mode").selectOption("ESFR");
    await page.getByTestId("select-storage-commodity").selectOption("GROUP_A_PLASTIC");
    await expect(page.getByTestId("storage-demand-summary")).toContainText("ESFR");

    // 2. Multi-Pump & High-Rise PRV
    await page.getByTestId("tier4-tab-multipump").click();
    await page.getByTestId("checkbox-multipump-enabled").check();
    await page.getByTestId("select-duty-pump-count").selectOption("2");
    await page.getByTestId("select-driver-type").selectOption("DIESEL");
    await page.getByTestId("checkbox-prv-enabled").check();

    const mpSummary = page.getByTestId("multipump-prv-summary");
    await expect(mpSummary).toContainText("2 duty");
    await expect(mpSummary).toContainText("DIESEL");
    await expect(mpSummary).toContainText("UL-142 Tank");

    if (isMobile) {
      await page.getByTestId("mobile-tab-verdict").click();
    }
    await expect(page.getByTestId("verdict-chip-storage")).toContainText("Storage (ESFR)");
    await expect(page.getByTestId("verdict-chip-multipump")).toContainText("2 duty");
    await expect(page.getByTestId("verdict-chip-driver")).toContainText("DIESEL");
    await expect(page.getByTestId("verdict-chip-prv")).toBeVisible();
  });
});
