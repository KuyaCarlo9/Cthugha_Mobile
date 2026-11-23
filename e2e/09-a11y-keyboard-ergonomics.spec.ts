import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("E2E-09: WCAG Accessibility (@axe-core/playwright) & Keyboard-Only Ergonomics", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.clear();
    });
    await page.goto("/");
  });

  test("passes axe-core with 0 serious or critical violations across Default, L2-expanded, WARN, and BLOCK states", async ({
    page,
  }) => {
    const assertZeroSeriousOrCritical = async (stateLabel: string) => {
      const results = await new AxeBuilder({ page }).analyze();
      const severe = results.violations.filter(
        (v) => v.impact === "serious" || v.impact === "critical",
      );
      expect(
        severe,
        `Axe violations in ${stateLabel}: ${JSON.stringify(
          severe.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length })),
        )}`,
      ).toHaveLength(0);
    };

    // 1. Default state
    await assertZeroSeriousOrCritical("default");

    // 2. L2-expanded state (and L3-expanded inside L2)
    await page.getByTestId("input-level-2-drawer").click();
    await page.getByTestId("input-level-3-section").click();
    await assertZeroSeriousOrCritical("L2-expanded");

    // 3. WARN state (step down OH duration to 60 min)
    await page.getByTestId("select-duration").selectOption("60");
    await assertZeroSeriousOrCritical("WARN");

    // 4. BLOCK state (Storage > 12 ft)
    await page.getByTestId("select-hazard-class").selectOption("STORAGE_OVER_12FT");
    await assertZeroSeriousOrCritical("BLOCK");
  });

  test("supports keyboard-only navigation and mobile two-tab switcher + sticky verdict summary bar", async ({
    page,
  }) => {
    // Keyboard navigation through primary controls
    const systemTypeWet = page.getByTestId("system-type-wet");
    await systemTypeWet.focus();
    await page.keyboard.press("ArrowRight");

    const sysTypeAfterRight = await page.evaluate(() => {
      const w = window as unknown as {
        __AFSS_STORE__: { getState: () => { projectInput: { systemType: string } } };
      };
      return w.__AFSS_STORE__.getState().projectInput.systemType;
    });
    expect(sysTypeAfterRight).toBe("dry");

    await page.keyboard.press("ArrowLeft");
    const sysTypeAfterLeft = await page.evaluate(() => {
      const w = window as unknown as {
        __AFSS_STORE__: { getState: () => { projectInput: { systemType: string } } };
      };
      return w.__AFSS_STORE__.getState().projectInput.systemType;
    });
    expect(sysTypeAfterLeft).toBe("wet");

    // Keyboard toggle of L2 drawer using Space/Enter
    const l2Toggle = page.getByTestId("input-level-2-drawer");
    await l2Toggle.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("input-level-2-drawer")).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Space");
    await expect(page.getByTestId("input-level-2-drawer")).toHaveAttribute("aria-expanded", "false");

    // Verify mobile two-tab switcher and sticky summary bar when on mobile viewport
    const isMobile = await page.getByTestId("split-workspace-mobile").isVisible();
    if (isMobile) {
      await expect(page.getByTestId("mobile-sticky-verdict-bar")).toBeVisible();
      await expect(page.getByTestId("mobile-pane-inputs")).toBeVisible();

      await page.getByTestId("mobile-tab-verdict").click();
      await expect(page.getByTestId("mobile-pane-verdict")).toBeVisible();
      await expect(page.getByTestId("kpi-card-fire-pump")).toBeVisible();

      await page.getByTestId("mobile-tab-inputs").click();
      await expect(page.getByTestId("mobile-pane-inputs")).toBeVisible();
    }
  });
});
