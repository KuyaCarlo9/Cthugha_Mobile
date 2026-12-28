import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("E2E-28: v5 Accessibility, OH1 Golden Parity, Guardrails & Offline Persistence", () => {
  test("passes axe serious/critical checks, preserves OH1 SI<->US round-trip parity & persists Floor Plan edits", async ({
    page,
  }) => {
    await page.goto("/");
    await page.evaluate(() => {
      window.localStorage.clear();
    });
    await page.reload();

    // 1. Axe-core on Home Launcher
    await expect(page.getByTestId("home-launcher")).toBeVisible();
    const homeAxe = await new AxeBuilder({ page }).analyze();
    const homeSerious = homeAxe.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(homeSerious).toEqual([]);

    // 2. Quick Compute OH1 parity & SI <-> US toggle round-trip
    await page.getByTestId("launch-quick-compute-btn").click();
    await expect(page.getByTestId("quick-compute-view")).toBeVisible();

    const beforeHash = await page.evaluate(() => {
      const store = (
        window as unknown as {
          __AFSS_STORE__?: { getState: () => { lastResult: { inputHash: string } } };
        }
      ).__AFSS_STORE__;
      return store?.getState().lastResult.inputHash ?? "";
    });
    expect(beforeHash.length).toBeGreaterThan(0);

    await page.getByTestId("mobile-unit-toggle").click();
    await page.getByTestId("mobile-unit-toggle").click();

    const afterHash = await page.evaluate(() => {
      const store = (
        window as unknown as {
          __AFSS_STORE__?: { getState: () => { lastResult: { inputHash: string } } };
        }
      ).__AFSS_STORE__;
      return store?.getState().lastResult.inputHash ?? "";
    });
    expect(afterHash).toBe(beforeHash);

    // 3. Floor Plan offline persistence of room & BOQ currency
    await page.getByTestId("mobile-back-home-btn").click();
    await page.getByTestId("launch-floor-plan-btn").click();
    await page.getByTestId("add-first-room-btn").click();
    await page.getByTestId("room-name-input").fill("Server Office");
    await page.getByLabel(/length/i).fill("9");
    await page.getByLabel(/width/i).fill("6");
    await page.getByTestId("room-hazard-select").selectOption("LH");
    await page.getByLabel(/ceiling height/i).fill("3.0");
    await page.getByTestId("save-room-btn").click();
    await expect(page.getByText("Server Office", { exact: true }).first()).toBeVisible();

    await page.getByRole("button", { name: /next:\s*sprinklers/i }).click();
    await page.getByTestId("rail-auto-btn").click();
    await page.getByTestId("apply-auto-layout-btn").click();
    await page.getByRole("button", { name: /3\.\s*package/i }).click();
    await page.getByTestId("deliverables-tab-bar").getByRole("tab", { name: "BOQ" }).click();
    await page.getByTestId("boq-currency-toggle-usd").click();

    // Reload and confirm room + USD currency survive offline localStorage persistence
    await page.reload();
    await page.getByTestId("launch-floor-plan-btn").click();
    await expect(page.getByText("Server Office", { exact: true }).first()).toBeVisible();
    await page.getByRole("button", { name: /3\.\s*package/i }).click();
    await page.getByTestId("deliverables-tab-bar").getByRole("tab", { name: "BOQ" }).click();
    await expect(page.getByTestId("boq-currency-toggle-usd")).toHaveAttribute("aria-pressed", "true");
    // 4. Draft isolation: change Quick Compute hazard to EH1 and verify Floor Plan room draft stays intact
    await page.getByTestId("mobile-back-home-btn").click();
    await page.getByTestId("launch-quick-compute-btn").click();
    await expect(page.getByTestId("quick-compute-view")).toBeVisible();
    await page.evaluate(() => {
      const store = (
        window as unknown as {
          __AFSS_STORE__?: { getState: () => { setHazardClass: (h: string) => void } };
        }
      ).__AFSS_STORE__;
      store?.getState().setHazardClass("EH1");
    });
    await page.getByTestId("mobile-back-home-btn").click();
    await page.getByTestId("launch-floor-plan-btn").click();
    await expect(page.getByText("Server Office", { exact: true }).first()).toBeVisible();
    const fpHazard = await page.evaluate(() => {
      const store = (
        window as unknown as {
          __AFSS_STORE__?: { getState: () => { projectInput: { hazardClass: string } } };
        }
      ).__AFSS_STORE__;
      return store?.getState().projectInput.hazardClass ?? "";
    });
    expect(fpHazard).not.toBe("EH1");

    await page.getByTestId("mobile-back-home-btn").click();
    await page.getByTestId("launch-quick-compute-btn").click();
    const qcHazard = await page.evaluate(() => {
      const store = (
        window as unknown as {
          __AFSS_STORE__?: { getState: () => { projectInput: { hazardClass: string } } };
        }
      ).__AFSS_STORE__;
      return store?.getState().projectInput.hazardClass ?? "";
    });
    expect(qcHazard).toBe("EH1");
  });
});
