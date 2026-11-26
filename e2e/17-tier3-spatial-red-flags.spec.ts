import { expect, test } from "@playwright/test";

test.describe("E2E-17: Tier 3 Real-Time Spatial Red-Flag Engine & Head Spacing Audit", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.clear();
    });
    await page.goto("/");
  });

  test("flags SPATIAL_HEAD_TOO_CLOSE + WARN_SPATIAL_RED_FLAGS when heads overlap and clears on restoration", async ({
    page,
  }) => {
    await page.getByTestId("workspace-mode-canvas").click();
    await expect(page.getByTestId("canvas-25d-svg")).toBeVisible();
    await expect(page.locator('[data-testid^="canvas-spatial-flag-"]')).toHaveCount(0);

    // Read H_1_1 original X and H_1_2 X in active display unit
    const coords = await page.evaluate(() => {
      const w = window as unknown as {
        __AFSS_STORE__: {
          getState: () => {
            displayUnitSystem: "SI" | "US";
            projectInput: {
              network: {
                kind: string;
                nodes?: Array<{ id: string; xFt: number }>;
              };
            };
          };
        };
      };
      const s = w.__AFSS_STORE__.getState();
      const nodes = s.projectInput.network.kind === "graph" ? (s.projectInput.network.nodes ?? []) : [];
      const h11 = nodes.find((n) => n.id === "H_1_1");
      const h12 = nodes.find((n) => n.id === "H_1_2");
      const factor = s.displayUnitSystem === "SI" ? 0.3048 : 1;
      return {
        origXDisplay: ((h11?.xFt ?? 0) * factor).toFixed(2),
        // Offset by 1.20 m / 4.00 ft (< 6 ft min spacing) so H_1_1 violates SPATIAL_HEAD_TOO_CLOSE without overlapping H_1_2's hitbox
        closeXDisplay: (
          ((h12?.xFt ?? 0) + (s.displayUnitSystem === "SI" ? 1.2 / 0.3048 : 4.0)) *
          factor
        ).toFixed(2),
      };
    });

    // Select H_1_1 on canvas and move its X onto H_1_2 (< 6 ft spacing)
    await page.getByTestId("canvas-node-H_1_1").click();
    const xInput = page.getByTestId("inspector-node-x");
    await expect(xInput).toBeVisible();
    await xInput.fill(coords.closeXDisplay);
    await xInput.blur();

    await expect(page.locator('[data-testid^="canvas-spatial-flag-"]').first()).toBeVisible();
    await expect(page.getByTestId("canvas-red-flag-list")).toContainText("SPATIAL_HEAD_TOO_CLOSE");

    // Verify Form & Verdict GuardrailBanner WARN_SPATIAL_RED_FLAGS surfaces clearly
    await page.getByTestId("btn-back-to-form").click();
    await expect(page.getByTestId("guardrail-banner-warn").first()).toContainText("Spatial Layout Red Flag");

    // Re-open 2.5D Canvas and restore H_1_1 spacing
    await page.getByTestId("workspace-mode-canvas").click();
    await page.getByTestId("canvas-node-H_1_1").click();
    await page.getByTestId("inspector-node-x").fill(coords.origXDisplay);
    await page.getByTestId("inspector-node-x").blur();

    await expect(page.locator('[data-testid^="canvas-spatial-flag-"]')).toHaveCount(0);
    await expect(page.getByTestId("canvas-red-flag-list")).toContainText("Spatial Red-Flags (0)");
  });
});
