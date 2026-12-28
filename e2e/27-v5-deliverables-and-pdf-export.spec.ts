import { expect, test } from "@playwright/test";

test.describe("E2E-27: v5 7-Part BFP/NFPA Deliverables Hub & PDF Package Export", () => {
  test("navigates all 7 tabs, edits notes & BOQ currency, handles Soft Draft Warning & downloads PDF", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByTestId("launch-floor-plan-btn").click();

    // Add a room & auto-layout heads (explicit required dimensions & ceiling height per GM-54)
    await page.getByTestId("add-first-room-btn").click();
    await page.getByTestId("room-name-input").fill("Main Office");
    await page.getByLabel(/length/i).fill("10");
    await page.getByLabel(/width/i).fill("8");
    await page.getByTestId("room-hazard-select").selectOption("LH");
    await page.getByLabel(/ceiling height/i).fill("3.2");
    await page.getByTestId("save-room-btn").click();

    await page.getByRole("button", { name: /next:\s*sprinklers/i }).click();
    await page.getByTestId("rail-auto-btn").click();
    await page.getByTestId("apply-auto-layout-btn").click();

    // Proceed to Step 3: Deliverables Hub
    await page.getByRole("button", { name: /next:\s*package/i }).click();
    await expect(page.getByTestId("deliverables-hub")).toBeVisible();
    const tabBar = page.getByTestId("deliverables-tab-bar");
    await expect(tabBar).toBeVisible();

    // Walk all 7 deliverable tabs
    for (const label of ["Notes", "BOQ", "Equipment", "Takeoff", "Program", "Hydraulics", "Blueprint"]) {
      await tabBar.getByRole("tab", { name: label }).click();
    }

    // Check BOQ PHP <-> USD toggle
    await tabBar.getByRole("tab", { name: "BOQ" }).click();
    await expect(page.getByTestId("boq-currency-toggle-php")).toBeVisible();
    await page.getByTestId("boq-currency-toggle-usd").click();
    await page.getByTestId("boq-currency-toggle-php").click();

    // Check Program of Works start date input
    await tabBar.getByRole("tab", { name: "Program" }).click();
    await expect(page.getByTestId("pow-start-date-input")).toBeVisible();

    // Export Full Package (handles Soft Draft Warning if present)
    const downloadPromise = page.waitForEvent("download", { timeout: 15000 }).catch(() => null);
    await page.getByTestId("export-full-package-btn").click();
    const draftModal = page.getByTestId("soft-draft-warning-modal");
    const hasModal = await draftModal
      .waitFor({ state: "visible", timeout: 2500 })
      .then(() => true)
      .catch(() => false);
    if (hasModal) {
      await draftModal.getByRole("button", { name: /export as draft/i }).click();
    }
    const download = await downloadPromise;
    expect(download).not.toBeNull();
    expect(download?.suggestedFilename().toLowerCase()).toContain(".pdf");

    // Zero forbidden button labels (GM-51)
    const badButtons = await page.evaluate(() => {
      const re = /\b(calculate|submit|run)\b/i;
      return Array.from(document.querySelectorAll("button"))
        .map((b) => `${b.textContent ?? ""} ${b.getAttribute("aria-label") ?? ""}`)
        .filter((txt) => re.test(txt));
    });
    expect(badButtons).toEqual([]);
  });
});
