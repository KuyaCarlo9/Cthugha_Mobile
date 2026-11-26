import { expect, test } from "@playwright/test";

test.describe("E2E-12: Tier 2 NFPA 14 Combined Standpipe & Pump Suction NPSHa / Cistern LxWxH", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.clear();
    });
    await page.goto("/");
  });

  test("resolves high-rise standpipe WARN via NFPA 14 combined demand, shows cistern LxWxH, and warns on NPSH cavitation risk", async ({
    page,
  }) => {
    const isMobile = await page.getByTestId("split-workspace-mobile").isVisible();

    // 1. Trigger >= 15 m high-rise standpipe exclusion WARN in Tier 1 defaults
    const elevInput = page.getByTestId("input-elevation");
    await elevInput.fill("18");
    await elevInput.blur();

    if (isMobile) {
      await page.getByTestId("mobile-tab-verdict").click();
    }
    await expect(page.getByTestId("guardrail-banner-warn")).toContainText(
      "WARN_STANDPIPE_NOT_INCLUDED_TIER1",
    );

    if (isMobile) {
      await page.getByTestId("mobile-tab-inputs").click();
    }

    // 2. Open Tier 2 -> Standpipe sub-tab and enable 2 Combined Standpipes
    await page.getByTestId("toggle-l2-drawer").click();
    await page.getByTestId("toggle-tier2-drawer").click();
    await page.getByTestId("tier2-tab-standpipe").click();

    await page.getByTestId("checkbox-standpipe-enabled").check();
    await page.getByTestId("input-standpipe-count").fill("2");
    await page.getByTestId("input-standpipe-count").blur();

    if (isMobile) {
      await page.getByTestId("mobile-tab-verdict").click();
    }

    // Standpipe exclusion warning clears and Tier 2 Standpipe Verdict renders
    const warnBanner = page.getByTestId("guardrail-banner-warn");
    if ((await warnBanner.count()) > 0) {
      await expect(warnBanner).not.toContainText("WARN_STANDPIPE_NOT_INCLUDED_TIER1");
    }

    const standpipeVerdict = page.getByTestId("tier2-standpipe-verdict");
    await expect(standpipeVerdict).toBeVisible();
    await expect(standpipeVerdict).toContainText("Standpipe Governs");
    await expect(standpipeVerdict).toContainText("2 standpipe(s)");
    await expect(standpipeVerdict).toContainText("2,839 L/min");

    // 3. Switch to Suction & Cistern sub-tab -> verify NFPA 22 LxWxH cistern dimensions
    if (isMobile) {
      await page.getByTestId("mobile-tab-inputs").click();
    }
    await page.getByTestId("tier2-tab-suction").click();
    await expect(page.getByTestId("tier2-suction-cistern-summary")).toContainText(
      "NFPA 22 Cistern Dimensions",
    );

    if (isMobile) {
      await page.getByTestId("mobile-tab-verdict").click();
    }
    const npshCisternVerdict = page.getByTestId("tier2-npsh-cistern-verdict");
    await expect(npshCisternVerdict).toBeVisible();
    await expect(npshCisternVerdict).toContainText("Cistern L × W × H_total");
    await expect(npshCisternVerdict).toContainText("Freeboard & Vortex Plate");

    // 4. Enter excessive suction lift (-6 m) -> trigger WARN_NPSH_CAVITATION_RISK
    if (isMobile) {
      await page.getByTestId("mobile-tab-inputs").click();
    }
    const staticLiftInput = page.getByTestId("input-suction-static-lift");
    await staticLiftInput.fill("-6");
    await staticLiftInput.blur();

    await expect(page.getByTestId("tier2-suction-cistern-summary")).toContainText("CAVITATION RISK");

    if (isMobile) {
      await page.getByTestId("mobile-tab-verdict").click();
    }
    await expect(page.getByTestId("guardrail-banner-warn")).toContainText("WARN_NPSH_CAVITATION_RISK");
    await expect(npshCisternVerdict).toContainText("Cavitation Risk");
  });
});
