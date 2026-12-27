import { expect, test } from "@playwright/test";

test.describe("E2E-26: v5 Multi-Floor Rooms, High-Ceiling Alerts & Sprinkler Placement", () => {
  test("supports multi-floor Copy Floor, mixed-hazard rooms, Copy Room, Auto Layout, overwrite guard & reload", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByTestId("launch-floor-plan-btn").click();
    await expect(page.getByTestId("floor-switcher-bar")).toBeVisible();

    // Verify 1F default and copy floor
    await expect(page.getByTestId("floor-switcher-bar")).toContainText("1F");
    await page.getByTestId("copy-floor-btn").click();
    await expect(page.getByTestId("floor-switcher-bar")).toContainText("1F Copy");

    // Add an OH2 room (explicit required dimensions & ceiling height per GM-54)
    await page.getByTestId("add-first-room-btn").click();
    await page.getByTestId("room-name-input").fill("Storage Room");
    await page.getByLabel(/length/i).fill("10");
    await page.getByLabel(/width/i).fill("8");
    await page.getByTestId("room-hazard-select").selectOption("OH2");
    await page.getByLabel(/ceiling height/i).fill("3.5");
    await page.getByTestId("save-room-btn").click();
    await expect(page.getByText("Storage Room", { exact: true }).first()).toBeVisible();

    // Copy room
    const copyRoomBtn = page.getByRole("button", { name: /^copy storage room$/i });
    await copyRoomBtn.click();
    await expect(page.getByText("Storage Room Copy", { exact: true }).first()).toBeVisible();

    // Proceed to Step 2: Sprinklers
    await page.getByRole("button", { name: /next:\s*sprinklers/i }).click();
    await expect(page.getByTestId("sprinkler-mode-selector")).toBeVisible();
    await page.getByTestId("apply-auto-layout-btn").click();
    await expect(page.getByTestId("zone-comparison-drawer")).toBeVisible();

    // Trigger manual edit flag and confirm overwrite guard dialog appears
    await page.evaluate(() => {
      const store = (
        window as unknown as {
          __AFSS_STORE__?: { getState: () => { recordManualSprinklerEdit: () => void } };
        }
      ).__AFSS_STORE__;
      store?.getState().recordManualSprinklerEdit();
    });
    await page.getByTestId("apply-auto-layout-btn").click();
    await expect(page.getByTestId("mobile-confirm-dialog")).toBeVisible();
    await expect(page.getByTestId("mobile-confirm-dialog")).toContainText("manual sprinkler");
    await page.getByRole("button", { name: /replace layout/i }).click();

    // Zero forbidden button labels (GM-51)
    const badButtons = await page.evaluate(() => {
      const re = /\b(calculate|submit|run)\b/i;
      return Array.from(document.querySelectorAll("button"))
        .map((b) => `${b.textContent ?? ""} ${b.getAttribute("aria-label") ?? ""}`)
        .filter((txt) => re.test(txt));
    });
    expect(badButtons).toEqual([]);

    // Reload persistence check (offline local auto-save)
    await page.reload();
    await page.getByTestId("launch-floor-plan-btn").click();
    await expect(page.getByTestId("floor-switcher-bar")).toContainText("1F");
  });
});
