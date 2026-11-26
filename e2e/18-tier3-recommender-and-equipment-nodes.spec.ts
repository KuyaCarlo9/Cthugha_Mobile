import fs from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("E2E-18: Tier 3 Sprinkler Recommender Matrix, Equipment Nodes, A11y & PDF Export", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.clear();
    });
    await page.goto("/");
  });

  test("evaluates Sprinkler Recommender Matrix, places equipment nodes, passes WCAG axe-core in 2.5D canvas, and exports Tier 3 PDF sections", async ({
    page,
  }) => {
    await expect(page.getByTestId("input-level-1")).toBeVisible();
    const isMobile = await page.getByTestId("split-workspace-mobile").isVisible();

    if (isMobile) {
      await page.getByTestId("mobile-tab-verdict").click();
    }

    const recommender = page.getByTestId("sprinkler-recommender-card");
    await expect(recommender).toBeVisible();
    await expect(recommender.locator("table, td")).toHaveCount(0);

    // Ambient temperature preset 190°F -> 286°F HIGH, EXPOSED_UNOBSTRUCTED -> UPRIGHT
    await page.getByTestId("select-ambient-temp-preset").selectOption("190");
    await expect(recommender).toContainText("286°F");
    await expect(recommender).toContainText("HIGH");

    await page.getByTestId("select-ceiling-construction").selectOption("EXPOSED_UNOBSTRUCTED");
    await expect(recommender).toContainText("UPRIGHT");

    // High-piled > 12 ft triggers BLOCK + ESFR [Tier 4 Advisory]
    if (isMobile) {
      await page.getByTestId("mobile-tab-inputs").click();
    }
    await page.getByTestId("select-hazard-class").selectOption("STORAGE_OVER_12FT");

    if (isMobile) {
      await page.getByTestId("mobile-tab-verdict").click();
    }
    await expect(page.getByTestId("sprinkler-tier4-advisory-pill")).toContainText("[Tier 4 Advisory]");
    await expect(recommender).toContainText("ESFR");
    await expect(page.getByTestId("kpi-card-fire-pump")).toContainText("—");

    // Restore OH1 so hydraulic solve resumes cleanly
    if (isMobile) {
      await page.getByTestId("mobile-tab-inputs").click();
    }
    await page.getByTestId("select-hazard-class").selectOption("OH1");

    // Switch to 2.5D Canvas and place STANDPIPE_OUTLET, PUMP_ROOM, and CISTERN nodes
    await page.getByTestId("workspace-mode-canvas").click();
    const svg = page.getByTestId("canvas-25d-svg");
    await expect(svg).toBeVisible();
    await page.getByTestId("canvas-tool-add-standpipe").click();
    await svg.scrollIntoViewIfNeeded();
    const box1 = await svg.boundingBox();
    expect(box1).toBeTruthy();
    await svg.click({ position: { x: box1!.width * 0.15, y: box1!.height * 0.18 } });

    await page.getByTestId("canvas-tool-add-pump-room").click();
    await svg.scrollIntoViewIfNeeded();
    const box2 = await svg.boundingBox();
    expect(box2).toBeTruthy();
    await svg.click({ position: { x: box2!.width * 0.15, y: box2!.height * 0.82 } });

    await page.getByTestId("canvas-tool-add-cistern").click();
    await svg.scrollIntoViewIfNeeded();
    const box3 = await svg.boundingBox();
    expect(box3).toBeTruthy();
    await svg.click({ position: { x: box3!.width * 0.85, y: box3!.height * 0.82 } });

    await expect(page.locator('[data-testid^="canvas-node-standpipe-"]').first()).toBeVisible();
    await expect(page.locator('[data-testid^="canvas-node-pump-room-"]').first()).toBeVisible();
    await expect(page.locator('[data-testid^="canvas-node-cistern-"]').first()).toBeVisible();

    const eqSummary = await page.evaluate(() => {
      const w = window as unknown as {
        __AFSS_STORE__: {
          getState: () => {
            lastResult: {
              payload: {
                canvasEquipmentSummary?: {
                  standpipeOutletIds: string[];
                  pumpRoomNodeIds: string[];
                  cisternNodeIds: string[];
                };
              } | null;
            };
          };
        };
      };
      return w.__AFSS_STORE__.getState().lastResult.payload?.canvasEquipmentSummary;
    });
    expect(eqSummary?.standpipeOutletIds.length).toBeGreaterThan(0);
    expect(eqSummary?.pumpRoomNodeIds.length).toBeGreaterThan(0);
    expect(eqSummary?.cisternNodeIds.length).toBeGreaterThan(0);

    // WCAG 2.1 AA axe-core check on active 2.5D Canvas workspace
    const axeResults = await new AxeBuilder({ page }).analyze();
    const severe = axeResults.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(
      severe,
      `Axe violations in CANVAS_25D: ${JSON.stringify(severe.map((v) => ({ id: v.id, nodes: v.nodes.length })))}`,
    ).toHaveLength(0);

    // Back to Form & Verdict -> verify tier3-equipment-sync and export Tier 3 PDF
    await page.getByTestId("btn-back-to-form").click();
    if (isMobile) {
      await page.getByTestId("mobile-tab-verdict").click();
    }
    await expect(page.getByTestId("tier3-equipment-sync")).toBeVisible();
    await expect(page.getByTestId("tier3-equipment-sync")).toContainText("SP_LV_1");
    await expect(page.getByTestId("tier3-equipment-sync")).toContainText("PUMP_RM_1");
    await expect(page.getByTestId("tier3-equipment-sync")).toContainText("CISTERN_1");

    const downloadPromise = page.waitForEvent("download");
    await page.getByTestId("btn-export-pdf").click();
    const download = await downloadPromise;
    const filePath = await download.path();
    expect(filePath).toBeTruthy();

    const pdfText = new TextDecoder("windows-1252").decode(fs.readFileSync(filePath!));
    expect(pdfText.startsWith("%PDF-1.4")).toBe(true);
    expect(pdfText).toContain("6E. SPRINKLER RECOMMENDER MATRIX");
    expect(pdfText).toContain("6F. 2.5D SPATIAL LAYOUT");
    expect(pdfText).toContain("SP_LV_1");
    expect(pdfText).toContain("PUMP_RM_1");
    expect(pdfText).toContain("CISTERN_1");
  });
});
