import { expect, test } from "@playwright/test";

test.describe("E2E-01: Anti-Cockpit Progressive-Disclosure Budget", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.clear();
    });
    await page.goto("/");
  });

  test("enforces <= 7 primary control groups, 0 visible conditional fields, collapsed L2 drawer, and no hydraulic table cells on cold load", async ({
    page,
  }) => {
    const l1Section = page.getByTestId("input-level-1");
    await expect(l1Section).toBeVisible();

    const controlGroups = l1Section.locator('[data-testid^="l1-control-"]');
    const controlCount = await controlGroups.count();
    expect(controlCount).toBeGreaterThan(0);
    expect(controlCount).toBeLessThanOrEqual(7);

    const conditionalFields = page.getByTestId("l1-conditional-field");
    await expect(conditionalFields).toHaveCount(0);

    const l2Drawer = page.getByTestId("input-level-2-drawer");
    await expect(l2Drawer).toHaveAttribute("aria-expanded", "false");

    // Verify no hydraulic table cells are visible on cold load
    await expect(page.getByTestId("tab-hydraulic-table")).toHaveCount(0);
    await expect(page.locator("table td")).toHaveCount(0);
  });

  test("checking Quick-Response (QR) reveals 1 required Ceiling Height field and pauses KPIs in AWAITING_REQUIRED_INPUT until entered", async ({
    page,
  }) => {
    const qrCheckbox = page.getByTestId("checkbox-qr-heads");
    await qrCheckbox.check();

    const conditionalFields = page.getByTestId("l1-conditional-field");
    await expect(conditionalFields).toHaveCount(1);

    const ceilingInput = page.getByTestId("input-qr-ceiling-height");
    await expect(ceilingInput).toBeVisible();
    await expect(ceilingInput).toHaveAttribute("aria-invalid", "true");

    // Verify store enters AWAITING_REQUIRED_INPUT and KPIs render '—'
    const readiness = await page.evaluate(() => {
      const store = (window as unknown as { __AFSS_STORE__: { getState: () => { inputReadiness: string } } })
        .__AFSS_STORE__;
      return store.getState().inputReadiness;
    });
    expect(readiness).toBe("AWAITING_REQUIRED_INPUT");

    const isMobile = await page.getByTestId("split-workspace-mobile").isVisible();
    if (isMobile) {
      await expect(page.getByTestId("mobile-sticky-verdict-bar")).toContainText("KPIs: —");
      await page.getByTestId("mobile-tab-verdict").click();
    }

    await expect(page.getByTestId("guardrail-banner-awaiting")).toBeVisible();
    await expect(page.getByTestId("kpi-value-placeholder")).toHaveCount(4);

    if (isMobile) {
      await page.getByTestId("mobile-tab-inputs").click();
    }

    // Enter valid ceiling height (4.5 m in default SI mode)
    await ceilingInput.fill("4.5");
    await ceilingInput.blur();

    const readinessAfter = await page.evaluate(() => {
      const store = (window as unknown as { __AFSS_STORE__: { getState: () => { inputReadiness: string } } })
        .__AFSS_STORE__;
      return store.getState().inputReadiness;
    });
    expect(readinessAfter).toBe("READY");
  });

  test("selecting Municipal Supply reveals exactly 3 required conditional test fields (Ps, Pr, Qf)", async ({
    page,
  }) => {
    await page.getByTestId("supply-mode-municipal").click();

    const conditionalFields = page.getByTestId("l1-conditional-field");
    await expect(conditionalFields).toHaveCount(3);
    await expect(page.getByTestId("input-municipal-static")).toBeVisible();
    await expect(page.getByTestId("input-municipal-residual")).toBeVisible();
    await expect(page.getByTestId("input-municipal-flow")).toBeVisible();
  });
});
