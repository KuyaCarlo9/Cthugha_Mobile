import fs from "node:fs";
import { expect, test } from "@playwright/test";

test.describe("E2E-21: Tier 4 BOQ/Hanger Exports & Local-First Project Library", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.clear();
    });
    await page.goto("/");
  });

  test("downloads non-empty BOQ CSV, Excel XML, and Hangers JSON and manages projects in local library", async ({
    page,
  }) => {
    await expect(page.getByTestId("input-level-1")).toBeVisible();
    const isMobile = await page.getByTestId("split-workspace-mobile").isVisible();

    await page.getByTestId("input-level-2-drawer").click();
    await page.getByTestId("toggle-tier4-drawer").click();
    await page.getByTestId("btn-seed-gridded-network").click();

    // Verify BOQ CSV, Excel XML, Hangers JSON downloads
    if (isMobile) {
      await page.getByTestId("mobile-tab-verdict").click();
    }
    await page.getByTestId("tab-btn-boq-hangers").click();
    await expect(page.getByTestId("tab-boq-hangers")).toBeVisible();

    const csvDownloadPromise = page.waitForEvent("download");
    await page.getByTestId("btn-export-boq-csv").click();
    const csvPath = await (await csvDownloadPromise).path();
    expect(csvPath).toBeTruthy();
    expect(fs.readFileSync(csvPath!, "utf8")).toContain("SPRINKLER_HEAD");

    const xlsDownloadPromise = page.waitForEvent("download");
    await page.getByTestId("btn-export-boq-xls").click();
    const xlsPath = await (await xlsDownloadPromise).path();
    expect(xlsPath).toBeTruthy();
    expect(fs.readFileSync(xlsPath!, "utf8")).toContain('ss:Name="Hanger_Seismic_NFPA13"');

    const jsonDownloadPromise = page.waitForEvent("download");
    await page.getByTestId("btn-export-hangers-json").click();
    const jsonPath = await (await jsonDownloadPromise).path();
    expect(jsonPath).toBeTruthy();
    expect(fs.readFileSync(jsonPath!, "utf8")).toContain("hangerSeismicSchedule");

    // Local Project Library Save -> Rename -> Duplicate -> Delete
    if (isMobile) {
      await page.getByTestId("mobile-tab-inputs").click();
    }
    await page.getByTestId("tier4-tab-library").click();
    await expect(page.getByTestId("library-sync-badge")).toContainText("local-only");

    await page.getByTestId("input-library-save-title").fill("Makati Tower Grid");
    await page.getByTestId("btn-library-save").click();
    await expect(page.getByTestId("library-project-list")).toContainText("Makati Tower Grid");

    const firstRenameBtn = page.locator('[data-testid^="library-rename-"]').first();
    await firstRenameBtn.click();
    await page.locator('[data-testid^="input-library-rename-"]').first().fill("Makati Tower Rev B");
    await page.locator('[data-testid^="btn-library-confirm-rename-"]').first().click();
    await expect(page.getByTestId("library-project-list")).toContainText("Makati Tower Rev B");

    await page.locator('[data-testid^="library-duplicate-"]').first().click();
    await expect(page.getByTestId("library-project-list")).toContainText("Makati Tower Rev B (Copy)");

    // Delete duplicated copy cleanly
    await page.locator('[data-testid^="library-delete-"]').first().click();
  });
});
