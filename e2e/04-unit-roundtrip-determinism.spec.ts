import { expect, test } from "@playwright/test";

test.describe("E2E-04: Unit Round-Trip Determinism (10x SI <-> Imperial Toggle)", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.clear();
    });
    await page.goto("/");
  });

  test("toggling SI -> Imperial -> SI -> Imperial 10 times preserves byte-identical inputHash and hydraulicSteps node pressures", async ({
    page,
  }) => {
    const elevInput = page.getByTestId("input-elevation");
    await elevInput.fill("14.325");
    await elevInput.blur();

    const runInput = page.getByTestId("input-main-run");
    await runInput.fill("62.484");
    await runInput.blur();

    const baseline = await page.evaluate(() => {
      const store = (
        window as unknown as {
          __AFSS_STORE__: {
            getState: () => {
              lastResult: {
                inputHash: string;
                payload: {
                  hydraulicSteps: Array<{
                    stepIndex: number;
                    upstreamTotalPressurePsi: number;
                    downstreamTotalPressurePsi: number;
                  }>;
                };
              };
            };
          };
        }
      ).__AFSS_STORE__;
      const res = store.getState().lastResult;
      return {
        inputHash: res.inputHash,
        pressuresJson: JSON.stringify(
          res.payload.hydraulicSteps.map((s) => [
            s.stepIndex,
            s.upstreamTotalPressurePsi,
            s.downstreamTotalPressurePsi,
          ]),
        ),
      };
    });

    const btnSI = page.getByTestId("unit-btn-SI");
    const btnUS = page.getByTestId("unit-btn-US");

    for (let i = 0; i < 10; i++) {
      await btnUS.click();
      await btnSI.click();
      await btnUS.click();
      await btnSI.click();
    }

    const afterRoundTrip = await page.evaluate(() => {
      const store = (
        window as unknown as {
          __AFSS_STORE__: {
            getState: () => {
              lastResult: {
                inputHash: string;
                payload: {
                  hydraulicSteps: Array<{
                    stepIndex: number;
                    upstreamTotalPressurePsi: number;
                    downstreamTotalPressurePsi: number;
                  }>;
                };
              };
            };
          };
        }
      ).__AFSS_STORE__;
      const res = store.getState().lastResult;
      return {
        inputHash: res.inputHash,
        pressuresJson: JSON.stringify(
          res.payload.hydraulicSteps.map((s) => [
            s.stepIndex,
            s.upstreamTotalPressurePsi,
            s.downstreamTotalPressurePsi,
          ]),
        ),
      };
    });

    expect(afterRoundTrip.inputHash).toBe(baseline.inputHash);
    expect(afterRoundTrip.pressuresJson).toBe(baseline.pressuresJson);
  });
});
