import fs from "node:fs";
import { expect, test } from "@playwright/test";

test.describe("E2E-07: Client-Side PDF Export & Watermark Audit", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.clear();
    });
    await page.goto("/");
  });

  test("exports valid PDF containing preliminary disclaimer, PME/PRC signature block, node table rows, citations, and conditional WARNING watermark", async ({
    page,
  }) => {
    // Trigger a warning (elevation 18 m >= 15 m standpipe warning) so watermark is active
    await page.getByTestId("input-elevation").fill("18");
    await page.getByTestId("input-elevation").blur();

    const downloadPromise = page.waitForEvent("download");
    await page.getByTestId("btn-export-pdf").click();
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toMatch(/\.pdf$/i);

    const filePath = await download.path();
    expect(filePath).toBeTruthy();

    const pdfBytes = fs.readFileSync(filePath!);
    const pdfText = new TextDecoder("windows-1252").decode(pdfBytes);

    expect(pdfText.startsWith("%PDF-1.4")).toBe(true);
    expect(pdfText).toContain("PRELIMINARY DESIGN & FEASIBILITY — NOT FOR PERMIT SUBMITTAL");
    expect(pdfText).toContain("Prepared by / PRC License No.");
    expect(pdfText).toContain("5. NODE-BY-NODE HYDRAULIC CALCULATION TABLE");
    expect(pdfText).toContain("H_1_1 -> H_1_2");
    expect(pdfText).toContain("NFPA 13 (2022)");
    expect(pdfText).toContain("NFPA 20 (2022)");
    expect(pdfText).toContain("NFPA 22 (2023)");
    expect(pdfText).toContain("RA 9514 RIRR (2019)");
    expect(pdfText).toContain("WARNING: OVERRIDES / HEURISTICS ACTIVE");
  });
});
