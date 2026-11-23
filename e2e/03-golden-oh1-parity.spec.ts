import { expect, test } from "@playwright/test";

test.describe("E2E-03: Golden OH1 KPI Parity Across SI and Imperial (GLD-01)", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.clear();
    });
    await page.goto("/");
  });

  test("verifies exact GLD-01 KPI card strings in SI (Metric) and Imperial (US) modes", async ({ page }) => {
    // Enter GLD-01 inputs in SI mode: OH1, Wet, elevation 13.716 m (45 ft), main run 54.864 m (180 ft)
    await page.getByTestId("unit-btn-SI").click();
    await page.getByTestId("select-hazard-class").selectOption("OH1");
    await page.getByTestId("system-type-wet").click();

    const elevInput = page.getByTestId("input-elevation");
    await elevInput.fill("13.716");
    await elevInput.blur();

    const runInput = page.getByTestId("input-main-run");
    await runInput.fill("54.864");
    await runInput.blur();

    const isMobile = await page.getByTestId("split-workspace-mobile").isVisible();
    if (isMobile) {
      await page.getByTestId("mobile-tab-verdict").click();
    }

    const firePumpCard = page.getByTestId("kpi-card-fire-pump");
    const jockeyPumpCard = page.getByTestId("kpi-card-jockey-pump");
    const cisternCard = page.getByTestId("kpi-card-cistern-tank");
    const riserCard = page.getByTestId("kpi-card-main-riser");

    // Verify SI primary & Imperial secondary strings on the 4 KPI cards
    await expect(firePumpCard).toContainText("2,839 L/min @ 4.83 bar");
    await expect(firePumpCard).toContainText("750 GPM @ 70 PSI");

    await expect(jockeyPumpCard).toContainText("3.8 L/min");
    await expect(jockeyPumpCard).toContainText("1.0 GPM");
    await expect(jockeyPumpCard).toContainText("84 PSI Stop / 74 PSI Start");

    await expect(cisternCard).toContainText("175 m³");
    await expect(cisternCard).toContainText("46,250 US Gal");

    await expect(riserCard).toContainText("100 mm (4 in.)");

    // Toggle to Imperial (US) and verify exact Imperial strings remain rendered
    await page.getByTestId("unit-btn-US").click();

    await expect(firePumpCard).toContainText("750 GPM @ 70 PSI");
    await expect(firePumpCard).toContainText("2,839 L/min @ 4.83 bar");
    await expect(jockeyPumpCard).toContainText("1.0 GPM @ 84 PSI Stop / 74 PSI Start");
    await expect(cisternCard).toContainText("46,250 US Gal");
    await expect(cisternCard).toContainText("175 m³");
    await expect(riserCard).toContainText("100 mm (4 in.)");
  });
});
