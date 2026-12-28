import { expect, test } from "@playwright/test";

test.describe("E2E-30: v6.0.0 Full-Screen Mobile CAD, Equipment Sync & White CAD Blueprint", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("validates Option 2 CAD rail, room lock/undo, complete auto-layout equipment, palette sync, white blueprint, riser diagram & PDF export", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto("/");
    await page.evaluate(() => window.localStorage.clear());
    await page.reload();

    // Launch Floor Plan (Step 1: 1. Rooms)
    await page.getByTestId("launch-floor-plan-btn").click();
    await expect(page.getByTestId("floorplan-step-rooms-panel")).toBeVisible();
    await expect(page.getByTestId("mobile-floor-grid-svg")).toBeVisible();
    await expect(page.getByTestId("rooms-side-rail")).toBeVisible();

    for (const id of [
      "rail-add-room-btn",
      "rail-rooms-list-btn",
      "rail-undo-btn",
      "rail-lock-btn",
      "rail-fit-btn",
    ]) {
      await expect(page.getByTestId(id)).toBeVisible();
    }

    const checkNoOverflowAndGm51 = async () => {
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1,
      );
      expect(overflow).toBe(false);
      const badButtons = await page.evaluate(() => {
        const re = /\b(calculate|submit|run)\b/i;
        return Array.from(document.querySelectorAll("button"))
          .map((b) => `${b.textContent ?? ""} ${b.getAttribute("aria-label") ?? ""}`)
          .filter((txt) => re.test(txt));
      });
      expect(badButtons).toEqual([]);
    };

    await checkNoOverflowAndGm51();

    // Add a room via the floating right side rail
    await page.getByTestId("rail-add-room-btn").click();
    await page.getByTestId("room-name-input").fill("Main Hall");
    await page.getByLabel(/length/i).fill("12");
    await page.getByLabel(/width/i).fill("10");
    await page.getByTestId("room-hazard-select").selectOption("OH1");
    await page.getByLabel(/ceiling height/i).fill("3.5");
    await page.getByTestId("save-room-btn").click();

    // Select the room on canvas and verify selected-room-pill appears
    const roomGroup = page.locator('[data-testid^="floor-room-"]').first();
    await expect(roomGroup).toBeVisible();
    await roomGroup.click();
    await expect(page.getByTestId("selected-room-pill")).toBeVisible();
    await expect(page.getByTestId("selected-room-pill")).toContainText("Main Hall");

    // Toggle rail-lock-btn ON -> locked badge visible -> toggle OFF -> unlocked
    const lockBtn = page.getByTestId("rail-lock-btn");
    await expect(lockBtn).toHaveAttribute("aria-pressed", "false");
    await lockBtn.click();
    await expect(lockBtn).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("rooms-lock-badge")).toBeVisible();
    await lockBtn.click();
    await expect(lockBtn).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByTestId("rooms-lock-badge")).toHaveCount(0);

    // Verify undo button state accurately mirrors the graph undo stack
    const undoBtn = page.getByTestId("rail-undo-btn");
    const undoLenStep1 = await page.evaluate(() => {
      const store = (
        window as unknown as {
          __AFSS_STORE__?: { getState: () => { graphUndoStack: unknown[] } };
        }
      ).__AFSS_STORE__;
      return store?.getState().graphUndoStack.length ?? 0;
    });
    expect(await undoBtn.isDisabled()).toBe(undoLenStep1 === 0);

    // Step 2: 2. Sprinklers
    await page.getByTestId("next-to-sprinklers-btn").click();
    await expect(page.getByTestId("floorplan-step-sprinklers-panel")).toBeVisible();
    await expect(page.getByTestId("mobile-sprinkler-canvas-svg")).toBeVisible();

    await page.getByTestId("rail-auto-btn").click();
    await expect(page.getByTestId("sprinkler-mode-sheet")).toBeVisible();
    await page.getByTestId("apply-auto-layout-btn").click();
    await expect(page.getByTestId("sprinkler-mode-sheet")).toHaveCount(0);

    // Complete fire protection system placed on canvas
    const headCount = await page
      .locator(
        '[data-testid^="canvas-node-"][data-status="ok"], [data-testid^="canvas-node-"][data-status="violation"]',
      )
      .count();
    expect(headCount).toBeGreaterThan(0);

    await expect(page.getByTestId("canvas-node-EQ_PUMP_ROOM")).toBeVisible();
    await expect(page.getByTestId("canvas-node-EQ_CISTERN")).toBeVisible();
    await expect(
      page.locator('[data-testid^="canvas-node-"][data-status="STANDPIPE_OUTLET"]').first(),
    ).toBeVisible();
    await expect(
      page.locator('[data-testid^="canvas-marker-"][data-kind="FDC_SIAMESE"]').first(),
    ).toBeVisible();
    await expect(
      page.locator('[data-testid^="canvas-marker-"][data-kind="FCV_ASSEMBLY"]').first(),
    ).toBeVisible();
    await expect(
      page.locator('[data-testid^="canvas-marker-"][data-kind="TEST_DRAIN"]').first(),
    ).toBeVisible();

    // Verify valid hydraulic solution
    const hydraulics = await page.evaluate(() => {
      const store = (
        window as unknown as {
          __AFSS_STORE__?: {
            getState: () => {
              lastResult: {
                status: string;
                payload?: {
                  demand?: { pumpDemandFlowGpm: number; systemDemandPressurePsi: number };
                };
              };
            };
          };
        }
      ).__AFSS_STORE__;
      const res = store?.getState().lastResult;
      return {
        status: res?.status ?? "",
        flow: res?.payload?.demand?.pumpDemandFlowGpm ?? 0,
        pressure: res?.payload?.demand?.systemDemandPressurePsi ?? 0,
      };
    });
    expect(hydraulics.status).not.toBe("BLOCK");
    expect(hydraulics.flow).toBeGreaterThan(0);
    expect(hydraulics.pressure).toBeGreaterThan(0);

    // Open Equipment Palette Sheet and drop an extra FDC_SIAMESE marker
    await page.getByTestId("rail-equipment-btn").click();
    await expect(page.getByTestId("equipment-palette-sheet")).toBeVisible();
    await page.getByTestId("palette-add-FDC_SIAMESE").click();
    await expect(page.getByTestId("equipment-palette-sheet")).toHaveCount(0);

    const fdcMarkerCount = await page
      .locator('[data-testid^="canvas-marker-"][data-kind="FDC_SIAMESE"]')
      .count();
    expect(fdcMarkerCount).toBe(2);

    // Undo button should now be enabled after manual equipment placement
    await expect(page.getByTestId("rail-undo-btn")).toBeEnabled();

    // Confirm Auto Layout overwrite guard triggers after manual edit, then cancel to preserve count
    await page.getByTestId("rail-auto-btn").click();
    await expect(page.getByTestId("sprinkler-mode-sheet")).toBeVisible();
    await page.getByTestId("apply-auto-layout-btn").click();
    await expect(page.getByTestId("mobile-confirm-dialog")).toBeVisible();
    await expect(page.getByTestId("mobile-confirm-dialog")).toContainText("manual sprinkler");
    await page.getByRole("button", { name: /^cancel$/i }).click();
    await expect(page.getByTestId("mobile-confirm-dialog")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("sprinkler-mode-sheet")).toHaveCount(0);

    await checkNoOverflowAndGm51();

    // Step 3: 3. Package
    await page.getByTestId("next-to-deliverables-btn").click();
    await expect(page.getByTestId("deliverables-hub")).toBeVisible();

    // Confirm Equipment Schedule & Detailed BOQ reflect the updated FDC count (2)
    await page.getByTestId("deliverable-tab-EQUIPMENT_SCHEDULE").click();
    await expect(page.getByTestId("equipment-qty-EQ-FDC-01")).toContainText("2");

    await page.getByTestId("deliverable-tab-DETAILED_BOQ").click();
    await expect(page.getByTestId("boq-line-card-EQ_FDC")).toContainText(/2\s*set/i);

    // Blueprint tab checks (White CAD paper, North arrow, layer toggles, Riser diagram)
    await page.getByTestId("deliverable-tab-BLUEPRINT").click();
    const bpSvg = page.getByTestId("blueprint-preview-svg");
    await expect(bpSvg).toBeVisible();
    await expect(bpSvg).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await expect(page.getByTestId("blueprint-north-arrow")).toBeVisible();

    for (const toggleId of [
      "bp-layer-dimensions",
      "bp-layer-pipes",
      "bp-layer-hangers",
      "bp-layer-coverage",
    ]) {
      const btn = page.getByTestId(toggleId);
      await expect(btn).toBeVisible();
      const before = await btn.getAttribute("aria-pressed");
      await btn.click();
      await expect(btn).toHaveAttribute("aria-pressed", before === "true" ? "false" : "true");
      await btn.click();
      await expect(btn).toHaveAttribute("aria-pressed", before ?? "false");
    }

    // Switch to Riser Diagram sheet
    await page.getByTestId("blueprint-sheet-riser").click();
    await expect(page.getByTestId("riser-diagram-svg")).toBeVisible();

    // PDF export triggers cleanly with zero errors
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

    await checkNoOverflowAndGm51();
    expect(pageErrors).toEqual([]);
  });
});
