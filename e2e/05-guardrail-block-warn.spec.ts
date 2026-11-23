import { expect, test } from "@playwright/test";

test.describe("E2E-05: Hard-Boundary BLOCK & Advisory WARN Guardrail Matrix", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.clear();
    });
    await page.goto("/");
  });

  test("triggers all 5 BLOCK conditions and verifies guardrail-banner-block and '—' KPI placeholders (including mobile sticky bar)", async ({
    page,
  }) => {
    const isMobile = await page.getByTestId("split-workspace-mobile").isVisible();

    const assertBlockedState = async (expectedCode: string) => {
      if (isMobile) {
        await expect(page.getByTestId("mobile-sticky-verdict-bar")).toContainText("BLOCK:");
        await expect(page.getByTestId("mobile-sticky-verdict-bar")).toContainText("KPIs: —");
        await expect(page.getByTestId("guardrail-banner-block")).toBeVisible();
        await expect(page.getByTestId("guardrail-banner-block")).toContainText(expectedCode);
        await page.getByTestId("mobile-tab-verdict").click();
      }

      await expect(page.getByTestId("guardrail-banner-block")).toBeVisible();
      await expect(page.getByTestId("guardrail-banner-block")).toContainText(expectedCode);
      await expect(page.getByTestId("kpi-value-placeholder")).toHaveCount(4);

      if (isMobile) {
        await page.getByTestId("mobile-tab-inputs").click();
      }
    };

    const resetStore = async () => {
      await page.evaluate(() => {
        const w = window as unknown as {
          __AFSS_STORE__: { getState: () => { resetAllToDefaults: () => void } };
        };
        w.__AFSS_STORE__.getState().resetAllToDefaults();
      });
    };

    // 1. Storage > 12 ft
    await page.getByTestId("select-hazard-class").selectOption("STORAGE_OVER_12FT");
    await assertBlockedState("BLOCK_STORAGE_OVER_12FT");
    await resetStore();

    // 2. Ceiling > 30 ft (10 m in SI)
    await page.getByTestId("toggle-l2-drawer").click();
    const ceilingL2 = page.getByTestId("input-l2-ceiling-height");
    await ceilingL2.fill("10");
    await ceilingL2.blur();
    await assertBlockedState("BLOCK_CEILING_OVER_30FT");
    await resetStore();

    // 3. Unsprinklered Combustible Concealed Space
    await page.getByTestId("toggle-l2-drawer").click();
    await page.getByTestId("checkbox-concealed-space").check();
    await assertBlockedState("BLOCK_CONCEALED_SPACE_3000FT2");
    await resetStore();

    // 4. CPVC + Dry Pipe
    await page.getByTestId("system-type-dry").click();
    await page.getByTestId("toggle-l2-drawer").click();
    await page.getByTestId("select-pipe-material").selectOption("CPVC_SDR13_5");
    await assertBlockedState("BLOCK_CPVC_PROHIBITED_DRY_OR_EH");
    await resetStore();

    // 5. Municipal P_R >= P_S
    await page.getByTestId("unit-btn-US").click();
    await page.getByTestId("supply-mode-municipal").click();
    await page.getByTestId("input-municipal-static").fill("50");
    await page.getByTestId("input-municipal-static").blur();
    await page.getByTestId("input-municipal-residual").fill("55");
    await page.getByTestId("input-municipal-residual").blur();
    await page.getByTestId("input-municipal-flow").fill("500");
    await page.getByTestId("input-municipal-flow").blur();
    await assertBlockedState("BLOCK_MUNICIPAL_PR_GTE_PS");
  });

  test("triggers all 5 WARN conditions and verifies guardrail-banner-warn while KPIs remain rendered", async ({
    page,
  }) => {
    const isMobile = await page.getByTestId("split-workspace-mobile").isVisible();

    const assertWarnState = async (expectedCode: string) => {
      if (isMobile) {
        await expect(page.getByTestId("mobile-sticky-verdict-bar")).toContainText("WARN");
        await expect(page.getByTestId("guardrail-banner-warn")).toBeVisible();
        await expect(page.getByTestId("guardrail-banner-warn")).toContainText(expectedCode);
        await page.getByTestId("mobile-tab-verdict").click();
      }

      await expect(page.getByTestId("guardrail-banner-warn")).toBeVisible();
      await expect(page.getByTestId("guardrail-banner-warn")).toContainText(expectedCode);
      await expect(page.getByTestId("kpi-value-placeholder")).toHaveCount(0);

      if (isMobile) {
        await page.getByTestId("mobile-tab-inputs").click();
      }
    };

    const resetStore = async () => {
      await page.evaluate(() => {
        const w = window as unknown as {
          __AFSS_STORE__: { getState: () => { resetAllToDefaults: () => void } };
        };
        w.__AFSS_STORE__.getState().resetAllToDefaults();
      });
    };

    // 1. Elevation 18 m (>= 15 m high-rise standpipe warning)
    await page.getByTestId("unit-btn-SI").click();
    await page.getByTestId("input-elevation").fill("18");
    await page.getByTestId("input-elevation").blur();
    await assertWarnState("WARN_STANDPIPE_NOT_INCLUDED_TIER1");
    await resetStore();

    // 2. OH duration stepped down to 60 min
    await page.getByTestId("toggle-l2-drawer").click();
    await page.getByTestId("select-duration").selectOption("60");
    await assertWarnState("WARN_DURATION_LOWER_BOUND_SUPERVISION");
    await resetStore();

    // 3. High pipe velocity (> 20 ft/s) via small cross-main override
    await page.getByTestId("toggle-l2-drawer").click();
    await page.getByTestId("toggle-l3-section").click();
    await page.getByTestId("select-override-cross-main").selectOption("1-1/2");
    await assertWarnState("WARN_VELOCITY_");
    await resetStore();

    // 4. Main run L_run < L_cm (e.g. 3 m < 6.1 m)
    await page.getByTestId("unit-btn-SI").click();
    await page.getByTestId("input-main-run").fill("3");
    await page.getByTestId("input-main-run").blur();
    await assertWarnState("WARN_MAIN_RUN_SHORTER_THAN_CROSS_MAIN");
    await resetStore();

    // 5. Churn pressure > 175 psi (e.g. high elevation + positive suction pressure)
    await page.getByTestId("unit-btn-US").click();
    await page.getByTestId("input-elevation").fill("250");
    await page.getByTestId("input-elevation").blur();
    await assertWarnState("WARN_PRESSURE_EXCEEDS_175_PSI");
  });
});
