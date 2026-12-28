import { expect, test } from "@playwright/test";

test.describe("E2E-29: v5.1.0 Transparent Trace Floor & Corner/Wall Magnetic Snapping", () => {
  test("hides Trace Floor on 1F, defaults to 1F from 2F, shows click-through ghost layers in Steps 1 & 2, toggles Snap & auto-falls back", async ({
    page,
  }) => {
    await page.goto("/");
    await page.evaluate(() => window.localStorage.clear());
    await page.reload();

    await page.getByTestId("launch-floor-plan-btn").click();
    // Single floor -> Trace Floor chip & bar hidden
    await expect(page.getByTestId("trace-floor-bar")).toHaveCount(0);
    await expect(page.getByTestId("cad-trace-chip-btn")).toHaveCount(0);
    await expect(page.getByTestId("rail-trace-btn")).toHaveCount(0);

    // Add a room on 1F
    await page.getByTestId("add-first-room-btn").click();
    await page.getByTestId("room-name-input").fill("Lobby 1F");
    await page.getByLabel(/length/i).fill("10");
    await page.getByLabel(/width/i).fill("8");
    await page.getByTestId("room-hazard-select").selectOption("OH1");
    await page.getByLabel(/ceiling height/i).fill("3.5");
    await page.getByTestId("save-room-btn").click();

    // Add 2F via Copy Floor inside Floor Manager sheet
    await page.getByTestId("cad-floor-picker-btn").click();
    await expect(page.getByTestId("floor-manager-sheet")).toBeVisible();
    await page.getByTestId("copy-floor-btn").click();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("floor-manager-sheet")).toHaveCount(0);

    // Open Trace Floor sheet via Option 2 top strip chip
    await expect(page.getByTestId("cad-trace-chip-btn")).toBeVisible();
    await page.getByTestId("cad-trace-chip-btn").click();
    await expect(page.getByTestId("trace-floor-sheet")).toBeVisible();
    await expect(page.getByTestId("trace-floor-bar")).toBeVisible();

    // Toggle Trace Floor ON -> auto-defaults to 1F and renders click-through ghost layer
    await page.getByTestId("trace-floor-toggle-btn").click();
    await expect(page.getByTestId("trace-floor-toggle-btn")).toHaveAttribute("aria-pressed", "true");

    // Toggle Snap pill OFF then back ON
    const snapBtn = page.getByTestId("trace-snap-toggle-btn");
    await expect(snapBtn).toHaveAttribute("aria-pressed", "true");
    await snapBtn.click();
    await expect(snapBtn).toHaveAttribute("aria-pressed", "false");
    await snapBtn.click();
    await expect(snapBtn).toHaveAttribute("aria-pressed", "true");

    await page.keyboard.press("Escape");
    await expect(page.getByTestId("trace-floor-sheet")).toHaveCount(0);

    await expect(page.getByTestId("trace-floor-ghost-layer")).toBeVisible();
    await expect(page.getByTestId("trace-floor-ghost-layer")).toHaveCSS("pointer-events", "none");

    // Verify ghost overlay persists into Step 2 (Sprinklers)
    await page.getByRole("button", { name: /next:\s*sprinklers/i }).click();
    await page.getByTestId("rail-auto-btn").click();
    await page.getByTestId("apply-auto-layout-btn").click();
    await expect(page.getByTestId("sprinkler-trace-ghost-layer")).toBeVisible();
    await expect(page.getByTestId("sprinkler-trace-ghost-layer")).toHaveCSS("pointer-events", "none");

    // Switching active floor to 1F (the traced floor) auto-reassigns Trace Floor to the other floor
    await page.getByTestId("cad-floor-picker-btn").click();
    await expect(page.getByTestId("floor-manager-sheet")).toBeVisible();
    await page.getByRole("tab", { name: /1F\s*\+0\.0/i }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("floor-manager-sheet")).toHaveCount(0);

    await page.getByTestId("cad-trace-chip-btn").click();
    await expect(page.getByTestId("trace-floor-sheet")).toBeVisible();
    const selectedTrace = await page.getByTestId("trace-floor-select").inputValue();
    expect(selectedTrace).not.toBe("floor-1f");
    await page.keyboard.press("Escape");

    // Zero forbidden button labels (GM-51) & zero horizontal overflow
    const badButtons = await page.evaluate(() => {
      const re = /\b(calculate|submit|run)\b/i;
      return Array.from(document.querySelectorAll("button"))
        .map((b) => `${b.textContent ?? ""} ${b.getAttribute("aria-label") ?? ""}`)
        .filter((txt) => re.test(txt));
    });
    expect(badButtons).toEqual([]);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(overflow).toBe(false);
  });
});
