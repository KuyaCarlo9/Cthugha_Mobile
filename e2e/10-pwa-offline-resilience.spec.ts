import { expect, test } from "@playwright/test";

test.describe("E2E-10: PWA Offline Calculation & PDF Export Resilience", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.clear();
    });
    await page.goto("/");
  });

  test("calculates across 3 hazard classes and exports PDF while completely offline", async ({
    page,
    context,
  }) => {
    // Best-effort wait for service worker registration
    await page.evaluate(async () => {
      if ("serviceWorker" in navigator) {
        try {
          await Promise.race([
            navigator.serviceWorker.ready,
            new Promise((resolve) => setTimeout(resolve, 1500)),
          ]);
        } catch {
          // Ignore if restricted in browser context
        }
      }
    });

    await context.setOffline(true);

    try {
      const hazardSelect = page.getByTestId("select-hazard-class");

      // 1. Light Hazard (LH)
      await hazardSelect.selectOption("LH");
      const hashLH = await page.evaluate(() => {
        const w = window as unknown as {
          __AFSS_STORE__: { getState: () => { lastResult: { inputHash: string; status: string } } };
        };
        return w.__AFSS_STORE__.getState().lastResult;
      });
      expect(hashLH.status).toBe("OK");

      // 2. Ordinary Hazard Group 2 (OH2)
      await hazardSelect.selectOption("OH2");
      const hashOH2 = await page.evaluate(() => {
        const w = window as unknown as {
          __AFSS_STORE__: { getState: () => { lastResult: { inputHash: string; status: string } } };
        };
        return w.__AFSS_STORE__.getState().lastResult;
      });
      expect(hashOH2.status).toBe("OK");
      expect(hashOH2.inputHash).not.toBe(hashLH.inputHash);

      // 3. Extra Hazard Group 1 (EH1)
      await hazardSelect.selectOption("EH1");
      const hashEH1 = await page.evaluate(() => {
        const w = window as unknown as {
          __AFSS_STORE__: {
            getState: () => {
              lastResult: {
                inputHash: string;
                status: string;
                payload: { equipment: { ratedFlowGpm: number } } | null;
              };
            };
          };
        };
        return w.__AFSS_STORE__.getState().lastResult;
      });
      expect(["OK", "WARN"]).toContain(hashEH1.status);
      expect(hashEH1.payload).not.toBeNull();
      expect(hashEH1.payload!.equipment.ratedFlowGpm).toBeGreaterThan(0);
      expect(hashEH1.inputHash).not.toBe(hashOH2.inputHash);

      // Verify offline client-side PDF export
      const downloadPromise = page.waitForEvent("download");
      await page.getByTestId("btn-export-pdf").click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toMatch(/\.pdf$/i);
    } finally {
      await context.setOffline(false);
    }
  });
});
