import fs from "node:fs";
import { expect, test } from "@playwright/test";

test.describe("E2E-14: Tier 2 Legacy v1->v2 Migration & Multi-Test Municipal Lower Envelope", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.clear();
    });
    await page.goto("/");
  });

  test("imports schemaVersion 1 project losslessly to v2, exports schemaVersion 2 JSON, and applies lower-envelope multi-test municipal supply", async ({
    page,
  }) => {
    const isMobile = await page.getByTestId("split-workspace-mobile").isVisible();

    // 1. Construct a legacy v1 GLD-01 OH1 project JSON payload
    const legacyV1Payload = {
      schemaVersion: 1,
      standardsEdition: "NFPA13_2022_NFPA20_2022_NFPA22_2023_RA9514_2019",
      projectMeta: {
        title: "Legacy V1 Migration Test",
        preparedByPme: "Engr. Maria Santos, PME",
        prcLicenseNo: "0098765",
      },
      hazardClass: "OH1",
      systemType: "wet",
      isQuickResponse: false,
      isSlopedCeilingOver2In12: false,
      network: {
        kind: "idealized-tree",
        highestSprinklerElevFt: 45.0,
        mainRunFt: 180.0,
        pipeGroupOverrides: {},
      },
      supply: {
        mode: "PUMP_AND_TANK",
        minSuctionPressurePsi: 0,
        allowableLeakageGalPer10Min: 10,
      },
    };

    // Import legacy v1 .afss.json
    await page.getByTestId("input-import-json").setInputFiles({
      name: "legacy-v1-project.afss.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(legacyV1Payload, null, 2), "utf8"),
    });

    await expect(page.getByTestId("input-project-title")).toHaveValue("Legacy V1 Migration Test");

    // Verify lossless v1 -> v2 upgrade in store and exact GLD-01 hydraulic demand preservation
    const migratedState = await page.evaluate(() => {
      const w = window as unknown as {
        __AFSS_STORE__: {
          getState: () => {
            projectInput: { schemaVersion: number };
            lastResult: {
              schemaVersion: number;
              payload: { demand: { systemDemandPressurePsi: number; sprinklerFlowGpm: number } } | null;
            };
          };
        };
      };
      const st = w.__AFSS_STORE__.getState();
      return {
        inputVersion: st.projectInput.schemaVersion,
        resultVersion: st.lastResult.schemaVersion,
        sprinklerFlowGpm: st.lastResult.payload?.demand.sprinklerFlowGpm ?? 0,
        demandPsi: st.lastResult.payload?.demand.systemDemandPressurePsi ?? 0,
      };
    });

    expect(migratedState.inputVersion).toBe(2);
    expect(migratedState.resultVersion).toBe(2);
    expect(Math.abs(migratedState.sprinklerFlowGpm - 261.8365)).toBeLessThan(0.1);
    expect(Math.abs(migratedState.demandPsi - 55.4414)).toBeLessThan(0.1);

    if (isMobile) {
      await page.getByTestId("mobile-tab-verdict").click();
    }
    await expect(page.getByTestId("kpi-card-fire-pump")).toContainText("750 GPM @ 70 PSI");

    // 2. Export .afss.json and verify exported schemaVersion === 2
    const downloadPromise = page.waitForEvent("download");
    await page.getByTestId("btn-export-json").click();
    const download = await downloadPromise;
    const exportedPath = await download.path();
    expect(exportedPath).toBeTruthy();
    const exportedJson = JSON.parse(fs.readFileSync(exportedPath!, "utf8")) as {
      schemaVersion: number;
      projectMeta: { title: string };
    };
    expect(exportedJson.schemaVersion).toBe(2);
    expect(exportedJson.projectMeta.title).toBe("Legacy V1 Migration Test");

    // 3. Switch to Municipal Supply in US mode with strong primary flow test -> Passes
    if (isMobile) {
      await page.getByTestId("mobile-tab-inputs").click();
    }
    await page.getByTestId("unit-btn-US").click();
    await page.getByTestId("supply-mode-municipal").click();
    await page.getByTestId("input-municipal-static").fill("90");
    await page.getByTestId("input-municipal-static").blur();
    await page.getByTestId("input-municipal-residual").fill("70");
    await page.getByTestId("input-municipal-residual").blur();
    await page.getByTestId("input-municipal-flow").fill("1000");
    await page.getByTestId("input-municipal-flow").blur();

    if (isMobile) {
      await page.getByTestId("mobile-tab-verdict").click();
    }
    await expect(page.getByTestId("kpi-card-fire-pump")).toContainText("MUNICIPAL SUPPLY ADEQUATE");

    // 4. Add a weaker second municipal flow test -> lower-envelope governs and triggers booster pump
    if (isMobile) {
      await page.getByTestId("mobile-tab-inputs").click();
    }
    await page.getByTestId("toggle-l2-drawer").click();
    await page.getByTestId("toggle-tier2-drawer").click();
    await page.getByTestId("tier2-tab-curves").click();

    await page.getByTestId("btn-add-municipal-test").click();
    await page.getByTestId("input-extra-mun-static-0").fill("65");
    await page.getByTestId("input-extra-mun-static-0").blur();
    await page.getByTestId("input-extra-mun-residual-0").fill("45");
    await page.getByTestId("input-extra-mun-residual-0").blur();
    await page.getByTestId("input-extra-mun-flow-0").fill("800");
    await page.getByTestId("input-extra-mun-flow-0").blur();

    if (isMobile) {
      await page.getByTestId("mobile-tab-verdict").click();
    }
    await expect(page.getByTestId("kpi-card-fire-pump")).toContainText(
      "MUNICIPAL INSUFFICIENT — BOOSTER PUMP",
    );
    await expect(page.getByTestId("guardrail-banner-warn")).toContainText("WARN_MUN_BOOSTER_FALLBACK");

    const munEval = await page.evaluate(() => {
      const w = window as unknown as {
        __AFSS_STORE__: {
          getState: () => {
            lastResult: {
              payload: {
                equipment: {
                  municipalEvaluation: {
                    testCount?: number;
                    governingTestIndex?: number;
                    passesWithMargin: boolean;
                  } | null;
                };
              } | null;
            };
          };
        };
      };
      return w.__AFSS_STORE__.getState().lastResult.payload?.equipment.municipalEvaluation;
    });
    expect(munEval?.testCount).toBe(2);
    expect(munEval?.governingTestIndex).toBe(1);
    expect(munEval?.passesWithMargin).toBe(false);
  });
});
