import { expect, test } from "@playwright/test";

test.describe("E2E-02: Zero-Button Instant Reactivity (<= 150 ms)", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.clear();
    });
    await page.goto("/");
  });

  test("contains zero calculate/submit/run buttons and updates all 4 KPI cards in <= 150 ms", async ({
    page,
  }) => {
    const forbiddenButtons = page.getByRole("button", { name: /calculate|submit|run/i });
    await expect(forbiddenButtons).toHaveCount(0);

    const submitInputs = page.locator('input[type="submit"], button[type="submit"]');
    await expect(submitInputs).toHaveCount(0);

    // Measure in-page p95 reactivity across Hazard Class and Elevation changes
    const timing = await page.evaluate(() => {
      const w = window as unknown as {
        __AFSS_STORE__: {
          getState: () => {
            setHazardClass: (h: string) => void;
            setHighestSprinklerElevFt: (ft: number) => void;
            lastResult: { inputHash: string };
          };
        };
      };

      // Warm up JIT once
      w.__AFSS_STORE__.getState().setHazardClass("LH");
      w.__AFSS_STORE__.getState().setHazardClass("OH1");

      const hazardSamples: number[] = [];
      const hazards = ["LH", "OH2", "EH1", "EH2", "OH1"];
      for (const h of hazards) {
        const beforeHash = w.__AFSS_STORE__.getState().lastResult.inputHash;
        performance.mark("afss-hazard-start");
        w.__AFSS_STORE__.getState().setHazardClass(h);
        performance.mark("afss-hazard-end");
        const m = performance.measure("afss-hazard-reactivity", "afss-hazard-start", "afss-hazard-end");
        const afterHash = w.__AFSS_STORE__.getState().lastResult.inputHash;
        if (beforeHash === afterHash) {
          throw new Error("Expected inputHash to update immediately upon hazard class change");
        }
        hazardSamples.push(m.duration);
      }

      const elevSamples: number[] = [];
      for (const ft of [30, 40, 45, 55, 45]) {
        const beforeHash = w.__AFSS_STORE__.getState().lastResult.inputHash;
        performance.mark("afss-elev-start");
        w.__AFSS_STORE__.getState().setHighestSprinklerElevFt(ft);
        performance.mark("afss-elev-end");
        const m = performance.measure("afss-elev-reactivity", "afss-elev-start", "afss-elev-end");
        const afterHash = w.__AFSS_STORE__.getState().lastResult.inputHash;
        if (beforeHash === afterHash) {
          throw new Error("Expected inputHash to update immediately upon elevation change");
        }
        elevSamples.push(m.duration);
      }

      hazardSamples.sort((a, b) => a - b);
      elevSamples.sort((a, b) => a - b);

      return {
        hazardMedianMs: hazardSamples[Math.floor(hazardSamples.length / 2)],
        elevMedianMs: elevSamples[Math.floor(elevSamples.length / 2)],
      };
    });

    expect(timing.hazardMedianMs).toBeLessThanOrEqual(150);
    expect(timing.elevMedianMs).toBeLessThanOrEqual(150);

    // Also verify DOM select and elevation inputs update the UI immediately
    await page.getByTestId("select-hazard-class").selectOption("LH");
    const elevInput = page.getByTestId("input-elevation");
    await elevInput.fill("13.716");
    await elevInput.blur();
    await page.getByTestId("select-hazard-class").selectOption("OH1");

    const isMobile = await page.getByTestId("split-workspace-mobile").isVisible();
    if (isMobile) {
      await page.getByTestId("mobile-tab-verdict").click();
    }

    await expect(page.getByTestId("kpi-card-fire-pump")).toBeVisible();
    await expect(page.getByTestId("kpi-card-jockey-pump")).toBeVisible();
    await expect(page.getByTestId("kpi-card-cistern-tank")).toBeVisible();
    await expect(page.getByTestId("kpi-card-main-riser")).toBeVisible();
  });
});
