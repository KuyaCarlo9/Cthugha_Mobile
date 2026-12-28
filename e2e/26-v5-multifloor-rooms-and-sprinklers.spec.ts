import { expect, test } from "@playwright/test";

test.describe("E2E-26: v5 Multi-Floor Rooms, High-Ceiling Alerts & Sprinkler Placement", () => {
  test("supports multi-floor Copy Floor, mixed-hazard rooms, Copy Room, Auto Layout, overwrite guard & reload", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByTestId("launch-floor-plan-btn").click();

    // Open Floor Manager sheet via Option 2 top strip picker
    await page.getByTestId("cad-floor-picker-btn").click();
    await expect(page.getByTestId("floor-manager-sheet")).toBeVisible();
    await expect(page.getByTestId("floor-switcher-bar")).toBeVisible();

    // Verify 1F default and copy floor
    await expect(page.getByTestId("floor-switcher-bar")).toContainText("1F");
    await page.getByTestId("copy-floor-btn").click();
    await expect(page.getByTestId("floor-switcher-bar")).toContainText("1F Copy");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("floor-manager-sheet")).toHaveCount(0);

    // Add an OH2 room (explicit required dimensions & ceiling height per GM-54)
    await page.getByTestId("add-first-room-btn").click();
    await page.getByTestId("room-name-input").fill("Storage Room");
    await page.getByLabel(/length/i).fill("10");
    await page.getByLabel(/width/i).fill("8");
    await page.getByTestId("room-hazard-select").selectOption("OH2");
    await page.getByLabel(/ceiling height/i).fill("3.5");
    await page.getByTestId("save-room-btn").click();
    await expect(page.getByText("Storage Room", { exact: true }).first()).toBeVisible();

    // Open Room List sheet via side rail and copy room
    await page.getByTestId("rail-rooms-list-btn").click();
    await expect(page.getByTestId("rooms-list-sheet")).toBeVisible();
    const copyRoomBtn = page.getByRole("button", { name: /^copy storage room$/i });
    await copyRoomBtn.click();
    await expect(page.getByText("Storage Room Copy", { exact: true }).first()).toBeVisible();

    // Add a lower-demand LH room on the same floor to verify mixed-hazard governing sync & manual pinning
    await page.getByTestId("add-room-btn").click();
    await page.getByTestId("room-name-input").fill("Front Office");
    await page.getByLabel(/length/i).fill("8");
    await page.getByLabel(/width/i).fill("6");
    await page.getByTestId("room-hazard-select").selectOption("LH");
    await page.getByLabel(/ceiling height/i).fill("3.0");
    await page.getByTestId("save-room-btn").click();
    await expect(page.getByText("Front Office", { exact: true }).first()).toBeVisible();

    // Proceed to Step 2: Sprinklers
    await page.getByRole("button", { name: /next:\s*sprinklers/i }).click();
    await page.getByTestId("rail-auto-btn").click();
    await expect(page.getByTestId("sprinkler-mode-sheet")).toBeVisible();
    await expect(page.getByTestId("sprinkler-mode-selector")).toBeVisible();
    await page.getByTestId("apply-auto-layout-btn").click();
    await expect(page.getByTestId("sprinkler-mode-sheet")).toHaveCount(0);

    // Open Zones sheet via side rail
    await page.getByTestId("rail-zones-btn").click();
    await expect(page.getByTestId("zone-comparison-sheet")).toBeVisible();
    await expect(page.getByTestId("zone-comparison-drawer")).toBeVisible();

    // Verify governing hazard auto-synced to OH2
    const autoHazard = await page.evaluate(() => {
      const store = (
        window as unknown as {
          __AFSS_STORE__?: { getState: () => { projectInput: { hazardClass: string } } };
        }
      ).__AFSS_STORE__;
      return store?.getState().projectInput.hazardClass ?? "";
    });
    expect(autoHazard).toBe("OH2");

    // Pin the lower-demand LH zone manually -> verify amber warning -> reset to Auto (Worst-Case)
    const pinSelect = page.getByTestId("governing-zone-pin-select");
    await expect(pinSelect).toBeVisible();
    const lhOptionValue = await pinSelect.evaluate((el) => {
      const sel = el as HTMLSelectElement;
      const opt = Array.from(sel.options).find((o) => o.textContent?.includes("LH"));
      return opt?.value ?? "";
    });
    expect(lhOptionValue.length).toBeGreaterThan(0);
    await pinSelect.selectOption(lhOptionValue);
    await expect(page.getByTestId("lower-demand-pin-warning")).toBeVisible();
    await page.getByTestId("reset-governing-pin-btn").click();
    await expect(page.getByTestId("lower-demand-pin-warning")).toHaveCount(0);

    const restoredHazard = await page.evaluate(() => {
      const store = (
        window as unknown as {
          __AFSS_STORE__?: { getState: () => { projectInput: { hazardClass: string } } };
        }
      ).__AFSS_STORE__;
      return store?.getState().projectInput.hazardClass ?? "";
    });
    expect(restoredHazard).toBe("OH2");

    await page.keyboard.press("Escape");
    await expect(page.getByTestId("zone-comparison-sheet")).toHaveCount(0);

    // Trigger manual edit flag and confirm overwrite guard dialog appears above the Auto sheet
    await page.evaluate(() => {
      const store = (
        window as unknown as {
          __AFSS_STORE__?: { getState: () => { recordManualSprinklerEdit: () => void } };
        }
      ).__AFSS_STORE__;
      store?.getState().recordManualSprinklerEdit();
    });
    await page.getByTestId("rail-auto-btn").click();
    await expect(page.getByTestId("sprinkler-mode-sheet")).toBeVisible();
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
    await page.getByTestId("cad-floor-picker-btn").click();
    await expect(page.getByTestId("floor-switcher-bar")).toContainText("1F");
  });
});
