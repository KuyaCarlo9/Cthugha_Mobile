import { expect, test } from "@playwright/test";

test.describe("E2E-15: Tier 3 2.5D Canvas Navigation, 3D Length & Vertical Riser Badges", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.clear();
    });
    await page.goto("/");
  });

  test("preserves cold-load anti-cockpit cap, switches to 2.5D Canvas, updates Z elevation and 3D riser badge", async ({
    page,
  }) => {
    // Preserve cold-load anti-cockpit cap (E2E-01)
    await expect(page.getByTestId("input-level-1").locator('[data-testid^="l1-control-"]')).toHaveCount(7);
    await expect(page.getByTestId("l1-conditional-field")).toHaveCount(0);
    await expect(page.getByTestId("input-level-2-drawer")).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator("table td")).toHaveCount(0);

    await page.getByTestId("workspace-mode-canvas").click();
    await expect(page.getByTestId("canvas-25d-workspace")).toBeVisible();
    await expect(page.getByTestId("canvas-25d-svg")).toBeVisible();
    await expect(page.getByTestId("canvas-toolbar")).toBeVisible();
    await expect(page.getByTestId("canvas-inspector")).toBeVisible();

    // Seeded OH1 graph exposes nominal label, flow arrow, and vertical riser badge
    await expect(page.getByTestId("canvas-edge-label-E_RISER_1")).toBeVisible();
    await expect(page.getByTestId("canvas-flow-arrow-E_FM_1")).toBeVisible();
    await expect(page.getByTestId("canvas-vertical-badge-E_RISER_1")).toBeVisible();

    const initialPressure = await page.evaluate(() => {
      const w = window as unknown as {
        __AFSS_STORE__: {
          getState: () => {
            lastResult: { payload: { demand: { systemDemandPressurePsi: number } } | null };
          };
        };
      };
      return w.__AFSS_STORE__.getState().lastResult.payload?.demand.systemDemandPressurePsi ?? 0;
    });

    // R_TOP is selected by default when opening 2.5D Canvas from seeded tree
    const zInput = page.getByTestId("inspector-node-z");
    await expect(zInput).toBeVisible();
    await zInput.fill("18");
    await zInput.blur();

    await expect(page.getByTestId("canvas-vertical-badge-E_RISER_1")).toContainText("18.00 m");

    const updatedPressure = await page.evaluate(() => {
      const w = window as unknown as {
        __AFSS_STORE__: {
          getState: () => {
            lastResult: { payload: { demand: { systemDemandPressurePsi: number } } | null };
          };
        };
      };
      return w.__AFSS_STORE__.getState().lastResult.payload?.demand.systemDemandPressurePsi ?? 0;
    });
    expect(updatedPressure).toBeGreaterThan(initialPressure);

    // Zoom/fit button keeps canvas healthy and interactive
    await page.getByTestId("btn-canvas-zoom-fit").click();
    await expect(page.getByTestId("canvas-25d-svg")).toBeVisible();
  });
});
