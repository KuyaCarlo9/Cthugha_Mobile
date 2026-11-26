import fs from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("E2E-22: Tier 4 Strict Permit-Grade PDF Unlock & WCAG Accessibility Gate", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.clear();
    });
    await page.goto("/");
  });

  test("locks preliminary PDF banner on cold load, unlocks permit banner only when all 6 checks pass, and passes axe-core", async ({
    page,
  }) => {
    await expect(page.getByTestId("input-level-1")).toBeVisible();

    // 1. Cold-load PDF must remain Preliminary
    const prelimDownloadPromise = page.waitForEvent("download");
    await page.getByTestId("btn-export-pdf").click();
    const prelimPdfPath = await (await prelimDownloadPromise).path();
    expect(prelimPdfPath).toBeTruthy();
    const prelimPdfText = new TextDecoder("windows-1252").decode(fs.readFileSync(prelimPdfPath!));
    expect(prelimPdfText).toContain("PRELIMINARY DESIGN & FEASIBILITY");
    expect(prelimPdfText).not.toContain("PERMIT SUBMITTAL CALCULATION");

    // 2. Open Tier 4 -> Permit Submittal Tab, seed gridded benchmark, then enter PME + RA 9514 attestation
    await page.getByTestId("input-level-2-drawer").click();
    await page.getByTestId("toggle-tier4-drawer").click();
    await page.getByTestId("tier4-tab-permit").click();
    await page.getByTestId("btn-apply-permit-preset").click();

    // Benchmark alone keeps permit locked until genuine PME/PRC + attestation
    await expect(page.getByTestId("positioning-badge")).toHaveText(
      "PRELIMINARY DESIGN & FEASIBILITY — NOT FOR PERMIT SUBMITTAL",
    );

    await page.getByTestId("input-permit-pme-name").fill("Engr. Clara Reyes, PME");
    await page.getByTestId("input-permit-prc-no").fill("0044556");
    await page.getByTestId("checkbox-ra9514-verified").check();

    await expect(page.getByTestId("positioning-badge")).toHaveText(
      "PERMIT SUBMITTAL CALCULATION — NFPA 13 / BFP COMPLIANT",
    );
    await expect(page.getByTestId("permit-verdict-banner")).toContainText(
      "PERMIT SUBMITTAL CALCULATION — NFPA 13 / BFP COMPLIANT",
    );
    await expect(page.locator('[data-testid^="permit-check-"]')).toHaveCount(6);
    for (const checkRow of await page.locator('[data-testid^="permit-check-"]').all()) {
      await expect(checkRow).toContainText("PASS");
    }

    // 3. Axe-core accessibility audit on unlocked permit state (0 critical/serious)
    const axeResults = await new AxeBuilder({ page }).analyze();
    const seriousOrCritical = axeResults.violations.filter(
      (v) => v.impact === "serious" || v.impact === "critical",
    );
    expect(seriousOrCritical).toEqual([]);

    // 4. Download Permit PDF -> Banner unlocked & warning watermark suppressed
    const permitDownloadPromise = page.waitForEvent("download");
    await page.getByTestId("btn-export-pdf").click();
    const permitPdfPath = await (await permitDownloadPromise).path();
    expect(permitPdfPath).toBeTruthy();
    const permitPdfText = new TextDecoder("windows-1252").decode(fs.readFileSync(permitPdfPath!));
    expect(permitPdfText).toContain("PERMIT SUBMITTAL CALCULATION — NFPA 13 / BFP COMPLIANT");
    expect(permitPdfText).toContain("6H. GRIDDED NODAL MATRIX");
    expect(permitPdfText).toContain("6J. MATERIAL TAKE-OFF (BOQ)");
    expect(permitPdfText).not.toContain("WARNING: OVERRIDES / HEURISTICS ACTIVE");
  });
});
