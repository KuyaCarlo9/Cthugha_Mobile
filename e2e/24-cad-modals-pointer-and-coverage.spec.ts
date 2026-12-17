import { expect, type Locator, type Page, test } from "@playwright/test";

async function measureCrosshairAlignmentPx(
  page: Page,
  svgLocator: Locator,
  dotLocator: Locator,
  targetX: number,
  targetY: number,
): Promise<number> {
  await page.mouse.move(targetX, targetY);
  await expect(dotLocator).toBeVisible();
  const svgBox = await svgLocator.boundingBox();
  const dotBox = await dotLocator.boundingBox();
  expect(svgBox).toBeTruthy();
  expect(dotBox).toBeTruthy();
  const cx = dotBox!.x + dotBox!.width / 2;
  const cy = dotBox!.y + dotBox!.height / 2;
  return Math.hypot(cx - targetX, cy - targetY);
}

test.describe("E2E-24: Full-Screen CAD Modals, <=3px Sub-Pixel Pointer Tracking & NFPA 13 Coverage Overlay", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.clear();
    });
    await page.goto("/");
    await expect(page.getByTestId("input-level-1")).toBeVisible();
  });

  test("preserves cold-load Form & Verdict, verifies 3 CAD modals, <=3px cursor/rubberband tracking, Revert, Esc & Coverage toggle", async ({
    page,
  }, testInfo) => {
    const isMobile = testInfo.project.name.includes("mobile");

    const consoleErrors: string[] = [];
    page.on("pageerror", (err) => consoleErrors.push(err.message));

    // Preserve cold-load Form & Verdict anti-cockpit cap
    await expect(page.getByTestId("input-level-1").locator('[data-testid^="l1-control-"]')).toHaveCount(7);
    await expect(page.getByTestId("l1-conditional-field")).toHaveCount(0);
    await expect(page.getByTestId("input-level-2-drawer")).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator("table td")).toHaveCount(0);

    // Switch to 2.5D Canvas mode
    await page.getByTestId("workspace-mode-canvas").click();
    await expect(page.getByTestId("cad-preview-cards-strip")).toBeVisible();
    await expect(page.getByTestId("cad-preview-card-room-polyline")).toBeVisible();
    await expect(page.getByTestId("cad-preview-card-zone-assembly")).toBeVisible();
    await expect(page.getByTestId("cad-preview-card-layout-25d")).toBeVisible();

    // Sprinkler Coverage starts OFF by default
    await expect(page.getByTestId("canvas-sprinkler-coverage-layer")).toHaveCount(0);

    if (isMobile) {
      // Responsive mobile verification for preview cards, modal open/close & coverage toggle
      await page.getByTestId("btn-preview-toggle-coverage").click();
      await expect(page.getByTestId("canvas-sprinkler-coverage-layer")).toBeVisible();
      await page.getByTestId("btn-open-layout-25d-modal").click();
      await expect(page.getByTestId("cad-modal-layout-25d")).toBeVisible();
      await page.getByTestId("btn-cad-modal-done").click();
      await expect(page.getByTestId("cad-modal-layout-25d")).toHaveCount(0);
      expect(consoleErrors).toEqual([]);
      return;
    }

    // Desktop 1440x900 horizontal overflow check
    await page.setViewportSize({ width: 1440, height: 900 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);

    // -----------------------------------------------------------------------
    // MODAL 1: Room Polyline auto-open, <=3px pointer tracking, two-stage Esc,
    // L-Shape + Preview Card wall click inspection
    // -----------------------------------------------------------------------
    await page.getByTestId("btn-preview-mode-polyline").click();
    const polyModal = page.getByTestId("cad-modal-room-polyline");
    await expect(polyModal).toBeVisible();

    const polySvg = page.getByTestId("room-polyline-modal-svg");
    const polyDot = page.getByTestId("polyline-raw-crosshair-dot");
    const polyBox = await polySvg.boundingBox();
    expect(polyBox).toBeTruthy();

    const p1x = polyBox!.x + polyBox!.width * 0.34;
    const p1y = polyBox!.y + polyBox!.height * 0.36;
    const p2x = polyBox!.x + polyBox!.width * 0.68;
    const p2y = polyBox!.y + polyBox!.height * 0.64;

    expect(await measureCrosshairAlignmentPx(page, polySvg, polyDot, p1x, p1y)).toBeLessThanOrEqual(3.0);
    expect(await measureCrosshairAlignmentPx(page, polySvg, polyDot, p2x, p2y)).toBeLessThanOrEqual(3.0);

    // Wheel zoom centered at pointer & re-verify <=3px cursor alignment
    await page.mouse.wheel(0, -180);
    await page.waitForTimeout(80);
    expect(await measureCrosshairAlignmentPx(page, polySvg, polyDot, p2x - 45, p2y - 30)).toBeLessThanOrEqual(
      3.0,
    );

    // Place 2 draft vertices, press Esc -> cancels draft ONLY while modal stays open
    await page.mouse.click(p1x, p1y);
    await page.mouse.click(p1x + 120, p1y);
    await expect(page.getByTestId("btn-finish-polyline")).toContainText("(2)");
    await page.keyboard.press("Escape");
    await expect(polyModal).toBeVisible();
    await expect(page.getByTestId("btn-finish-polyline")).toContainText("(0)");

    // Apply L-shape preset, finish modal, then inspect Wall #1 directly on closed preview card
    await page.getByTestId("btn-preset-l-shape").click();
    await page.getByTestId("btn-cad-modal-done").click();
    await expect(polyModal).toHaveCount(0);

    await page.getByTestId("preview-wall-segment-0").click();
    await expect(polyModal).toHaveCount(0);
    await expect(page.getByTestId("preview-wall-inspection-pill")).toContainText("Wall #1:");

    // -----------------------------------------------------------------------
    // MODAL 2: Multi-Zone Assembly <=3px pointer tracking, add/rotate & Revert
    // -----------------------------------------------------------------------
    await page.getByTestId("btn-open-zone-assembly-modal").click();
    const asmModal = page.getByTestId("cad-modal-zone-assembly");
    await expect(asmModal).toBeVisible();

    const asmSvg = page.getByTestId("zone-assembly-modal-svg");
    const asmDot = page.getByTestId("assembly-raw-crosshair-dot");
    const asmBox = await asmSvg.boundingBox();
    expect(asmBox).toBeTruthy();

    expect(
      await measureCrosshairAlignmentPx(
        page,
        asmSvg,
        asmDot,
        asmBox!.x + asmBox!.width * 0.58,
        asmBox!.y + asmBox!.height * 0.44,
      ),
    ).toBeLessThanOrEqual(3.0);

    await page.getByTestId("btn-assembly-add-zone").click();
    await page.getByTestId("btn-zone-rot-90").click();
    await expect(asmModal).toContainText("90°");

    // Non-destructive Revert restores 1 zone and closes modal
    await page.getByTestId("btn-cad-modal-revert").click();
    await expect(asmModal).toHaveCount(0);
    await expect(page.getByTestId("cad-preview-card-zone-assembly")).toContainText("1 Zone");

    // Re-open, add 2nd zone and click Done
    await page.getByTestId("btn-open-zone-assembly-modal").click();
    await expect(asmModal).toBeVisible();
    await page.getByTestId("btn-assembly-add-zone").click();
    await expect(asmModal).toContainText("Zones (2)");
    await page.getByTestId("btn-cad-modal-done").click();
    await expect(asmModal).toHaveCount(0);

    // -----------------------------------------------------------------------
    // MODAL 3: 2.5D Layout modal <=3px crosshair & Alt rubberband alignment,
    // two-stage Esc, Sprinkler Coverage ON & Inspector metrics
    // -----------------------------------------------------------------------
    await page.getByTestId("btn-open-layout-25d-modal").click();
    const layoutModal = page.getByTestId("cad-modal-layout-25d");
    await expect(layoutModal).toBeVisible();

    const layoutSvg = page.getByTestId("canvas-25d-svg");
    const layoutDot = page.getByTestId("canvas-raw-crosshair-dot");
    const layoutBox = await layoutSvg.boundingBox();
    expect(layoutBox).toBeTruthy();

    await page.getByTestId("canvas-tool-draw-pipe").click();
    await page.getByTestId("canvas-node-R_TOP").click();

    const targetX = layoutBox!.x + layoutBox!.width * 0.24;
    const targetY = layoutBox!.y + layoutBox!.height * 0.28;
    await page.keyboard.down("Alt");
    const crosshairErrPx = await measureCrosshairAlignmentPx(page, layoutSvg, layoutDot, targetX, targetY);
    expect(crosshairErrPx).toBeLessThanOrEqual(3.0);

    const rubberBandEndpointPx = await page.evaluate(() => {
      const line = document.querySelector(
        '[data-testid="canvas-pipe-rubberband"] line',
      ) as SVGLineElement | null;
      if (!line) return null;
      const ctm = line.getScreenCTM();
      if (!ctm) return null;
      const x2 = line.x2.baseVal.value;
      const y2 = line.y2.baseVal.value;
      return {
        clientX: ctm.a * x2 + ctm.c * y2 + ctm.e,
        clientY: ctm.b * x2 + ctm.d * y2 + ctm.f,
      };
    });
    await page.keyboard.up("Alt");

    expect(rubberBandEndpointPx).toBeTruthy();
    const rubberBandErrPx = Math.hypot(
      rubberBandEndpointPx!.clientX - targetX,
      rubberBandEndpointPx!.clientY - targetY,
    );
    expect(rubberBandErrPx).toBeLessThanOrEqual(3.0);

    // Press Esc once: cancels pending pipe ONLY while modal stays open
    await page.keyboard.press("Escape");
    await expect(layoutModal).toBeVisible();
    await expect(page.getByTestId("canvas-pipe-rubberband")).toHaveCount(0);

    // Toggle Sprinkler Coverage ON inside modal -> verify overlay + badge + Inspector metrics
    await page.getByTestId("canvas-tool-select").click();
    await page.getByTestId("btn-toggle-sprinkler-coverage").click();
    await expect(page.getByTestId("canvas-sprinkler-coverage-layer")).toBeVisible();
    await expect(page.getByTestId("canvas-zone-coverage-badge-ROOM_1")).toContainText("Protected:");

    const firstSprinklerId = await page.evaluate(() => {
      const s = (
        window as unknown as {
          __AFSS_STORE__: {
            getState: () => {
              projectInput: {
                network: { kind: string; nodes?: Array<{ id: string; kind: string; xFt: number }> };
              };
            };
          };
        }
      ).__AFSS_STORE__.getState();
      if (s.projectInput.network.kind !== "graph") return null;
      return s.projectInput.network.nodes?.find((n) => n.kind === "SPRINKLER")?.id ?? null;
    });
    expect(firstSprinklerId).toBeTruthy();
    await page.getByTestId(`canvas-node-${firstSprinklerId}`).click();
    await expect(page.getByTestId("inspector-sprinkler-coverage-card")).toBeVisible();

    // Move a second sprinkler within < 6 ft of first sprinkler to trigger red cold-soldering interference ring
    await page.evaluate(() => {
      const st = (
        window as unknown as {
          __AFSS_STORE__: {
            getState: () => {
              projectInput: {
                network: {
                  kind: string;
                  nodes?: Array<{ id: string; kind: string; xFt: number; yFt: number }>;
                };
              };
              moveCanvasNode: (id: string, xFt: number, yFt: number) => void;
            };
          };
        }
      ).__AFSS_STORE__.getState();
      if (st.projectInput.network.kind !== "graph") return;
      const heads = (st.projectInput.network.nodes ?? []).filter((n) => n.kind === "SPRINKLER");
      if (heads.length >= 2) {
        st.moveCanvasNode(heads[0].id, heads[1].xFt + 3, heads[1].yFt);
      }
    });
    await expect(
      page.locator('[data-testid^="canvas-coverage-interference-COLD_SOLDERING_"]').first(),
    ).toBeVisible();

    // Press Esc once when idle -> modal closes cleanly
    await page.keyboard.press("Escape");
    await expect(layoutModal).toHaveCount(0);

    expect(consoleErrors).toEqual([]);
  });
});
