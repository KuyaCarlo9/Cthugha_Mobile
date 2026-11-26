import { expect, test } from "@playwright/test";

test.describe("E2E-16: Tier 3 Auto-Detected Fittings (EXACT_TABLE) & Reducer Callouts", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.clear();
    });
    await page.goto("/");
  });

  test("auto-detects node angles and displays reducer callout when pipe diameter changes", async ({
    page,
  }) => {
    await page.getByTestId("workspace-mode-canvas").click();
    await expect(page.getByTestId("canvas-25d-workspace")).toBeVisible();

    const initialStepSources = await page.evaluate(() => {
      const w = window as unknown as {
        __AFSS_STORE__: {
          getState: () => {
            lastResult: {
              payload: {
                hydraulicSteps: Array<{ edgeId: string; fittingLengthSource: string }>;
              } | null;
            };
          };
        };
      };
      return w.__AFSS_STORE__.getState().lastResult.payload?.hydraulicSteps ?? [];
    });
    expect(initialStepSources.some((s) => s.fittingLengthSource === "EXACT_TABLE")).toBe(true);

    // Default selected edge on 2.5D open is E_RISER_1; step diameter from 4" -> 6" to trigger reducer callout at R_TOP
    const edgeNominal = page.getByTestId("inspector-edge-nominal");
    await expect(edgeNominal).toBeVisible();
    await edgeNominal.selectOption("6");

    const reducerCallout = page.locator('[data-testid^="canvas-reducer-callout-"]').first();
    await expect(reducerCallout).toBeVisible();

    const reducerCount = await page.evaluate(() => {
      const w = window as unknown as {
        __AFSS_STORE__: {
          getState: () => {
            lastResult: {
              payload: {
                reducerCallouts?: Array<{ nodeId: string; kind: string }>;
              } | null;
            };
          };
        };
      };
      return w.__AFSS_STORE__.getState().lastResult.payload?.reducerCallouts?.length ?? 0;
    });
    expect(reducerCount).toBeGreaterThan(0);

    // Return cleanly to Form & Verdict and confirm EXACT_TABLE fitting provenance in Layer 3 table
    await page.getByTestId("btn-back-to-form").click();
    await expect(page.getByTestId("canvas-25d-workspace")).toHaveCount(0);

    const isMobile = await page.getByTestId("split-workspace-mobile").isVisible();
    if (isMobile) {
      await page.getByTestId("mobile-tab-verdict").click();
    }

    await page.getByTestId("tab-btn-hydraulic-table").click();
    await expect(page.getByTestId("tab-hydraulic-table")).toContainText("EXACT_TABLE");
  });
});
