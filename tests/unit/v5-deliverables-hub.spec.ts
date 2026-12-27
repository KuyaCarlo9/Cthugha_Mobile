// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as packagePdfAssembler from "../../src/export/packagePdfAssembler";
import { DeliverablesHub } from "../../src/features/mobile/deliverables/DeliverablesHub";
import type { DeliverableTabId } from "../../src/store/slices/mobileAppSlice";
import { useAFSSStore } from "../../src/store/useAFSSStore";

const FORBIDDEN_BUTTON_WORDS = /\b(calculate|submit|run)\b/i;

const TAB_EXPECTATIONS: ReadonlyArray<{ id: DeliverableTabId; label: string; testId: string }> = [
  { id: "BLUEPRINT", label: "Blueprint", testId: "blueprint-preview-tab" },
  { id: "GENERAL_NOTES", label: "Notes", testId: "general-notes-tab" },
  { id: "DETAILED_BOQ", label: "BOQ", testId: "detailed-boq-tab" },
  { id: "EQUIPMENT_SCHEDULE", label: "Equipment", testId: "equipment-schedule-tab" },
  { id: "MATERIAL_TAKEOFF", label: "Takeoff", testId: "material-takeoff-tab" },
  { id: "PROGRAM_OF_WORKS", label: "Program", testId: "program-of-works-tab" },
  { id: "HYDRAULIC_CALC", label: "Hydraulics", testId: "hydraulic-calc-sheet-tab" },
];

function assertButtonsCompliant(container: HTMLElement) {
  const buttons = Array.from(container.querySelectorAll("button"));
  expect(buttons.length).toBeGreaterThan(0);
  for (const btn of buttons) {
    const label = `${btn.textContent ?? ""} ${btn.getAttribute("aria-label") ?? ""}`.trim();
    expect(label, `GM-51 violation on button: "${label}"`).not.toMatch(FORBIDDEN_BUTTON_WORDS);
  }
}

describe("DeliverablesHub (T5-P6-E)", () => {
  beforeEach(() => {
    window.localStorage?.clear();
    const store = useAFSSStore.getState();
    store.resetAllToDefaults();
    store.setDisplayUnitSystem("US");
    store.setActiveDeliverableTab("BLUEPRINT");
    store.setFloorPlanStep("DELIVERABLES");
    store.dismissToast();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders all 7 deliverable tabs, switches cleanly, and satisfies GM-51 button naming", () => {
    const { container } = render(React.createElement(DeliverablesHub));

    expect(screen.getByTestId("deliverables-hub")).toBeInTheDocument();
    expect(screen.getByTestId("deliverables-verdict-header")).toBeInTheDocument();
    const tabBar = screen.getByTestId("deliverables-tab-bar");
    expect(within(tabBar).getAllByRole("tab")).toHaveLength(7);

    for (const tab of TAB_EXPECTATIONS) {
      const btn = screen.getByTestId(`deliverable-tab-${tab.id}`);
      expect(btn).toHaveTextContent(tab.label);
      fireEvent.click(btn);
      expect(btn).toHaveAttribute("aria-selected", "true");
      expect(screen.getByTestId(tab.testId)).toBeInTheDocument();
      assertButtonsCompliant(container);
    }
  });

  it("persists General Notes edits and restores defaults via Reset to BFP/NFPA Standard", () => {
    render(React.createElement(DeliverablesHub));

    fireEvent.click(screen.getByTestId("deliverable-tab-GENERAL_NOTES"));
    const textarea = screen.getByTestId("general-notes-textarea") as HTMLTextAreaElement;
    const defaultText = textarea.value;
    expect(defaultText.length).toBeGreaterThan(0);

    fireEvent.change(textarea, {
      target: { value: "Custom project note 1\nCustom project note 2" },
    });
    expect(useAFSSStore.getState().projectInput.submittalPackage?.generalNotesPage1).toEqual([
      "Custom project note 1",
      "Custom project note 2",
    ]);

    fireEvent.click(screen.getByTestId("notes-reset-btn"));
    expect(textarea.value).toBe(defaultText);
    expect(useAFSSStore.getState().projectInput.submittalPackage?.generalNotesPage1).toEqual(
      defaultText.split("\n"),
    );
  });

  it("toggles Detailed BOQ currency PHP <-> USD and marks unit price overrides as isOverridden", () => {
    render(React.createElement(DeliverablesHub));

    fireEvent.click(screen.getByTestId("deliverable-tab-DETAILED_BOQ"));
    expect(screen.getByTestId("detailed-boq-tab")).toBeInTheDocument();
    expect(useAFSSStore.getState().projectInput.submittalPackage?.currency ?? "PHP").toBe("PHP");

    fireEvent.click(screen.getByTestId("boq-currency-toggle-usd"));
    expect(useAFSSStore.getState().projectInput.submittalPackage?.currency).toBe("USD");
    expect(screen.getByTestId("boq-grand-total")).toHaveTextContent("$");

    fireEvent.click(screen.getByTestId("boq-currency-toggle-php"));
    expect(useAFSSStore.getState().projectInput.submittalPackage?.currency).toBe("PHP");
    expect(screen.getByTestId("boq-grand-total")).toHaveTextContent("₱");

    const boq = useAFSSStore.getState().lastResult.payload?.pricedBoq;
    expect(boq && boq.lines.length > 0).toBe(true);
    const firstLine = boq!.lines[0];
    const priceInput = screen.getByTestId(`boq-unit-price-${firstLine.itemCode}`);
    const newPrice = firstLine.unitPrice + 250;
    fireEvent.change(priceInput, { target: { value: String(newPrice) } });

    const updatedLine = useAFSSStore
      .getState()
      .lastResult.payload?.pricedBoq?.lines.find((l) => l.itemCode === firstLine.itemCode);
    expect(updatedLine?.isOverridden).toBe(true);
    expect(screen.getByTestId(`boq-line-card-${firstLine.itemCode}`)).toHaveTextContent("Custom Rate");
  });

  it("shows Soft Draft Warning modal on WARN/BLOCK status or spatial violation, supports Fix Issues and Draft export progress", async () => {
    const baseResult = useAFSSStore.getState().lastResult;
    useAFSSStore.setState({
      lastResult: {
        ...baseResult,
        status: "WARN",
        payload: baseResult.payload
          ? {
              ...baseResult.payload,
              spatialViolations: [
                {
                  elementId: "head-1",
                  ruleCode: "SPACING_MAX",
                  message: "Spacing exceeds NFPA 13 max limit",
                },
              ],
            }
          : baseResult.payload,
      },
    });

    let resolveExport: (() => void) | undefined;
    const onExportFullPackage = vi.fn(
      ({ onProgress }: { isDraftOverride: boolean; onProgress: (pct: number, label: string) => void }) =>
        new Promise<void>((resolve) => {
          onProgress(45, "Rendering sheets...");
          resolveExport = resolve;
        }),
    );

    const { container } = render(React.createElement(DeliverablesHub, { onExportFullPackage }));

    fireEvent.click(screen.getByTestId("export-full-package-btn"));
    const modal = screen.getByTestId("soft-draft-warning-modal");
    expect(modal).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBe(modal);
    expect(modal).toHaveTextContent("WARN");
    expect(modal).toHaveTextContent("1 spatial issue");
    assertButtonsCompliant(container);

    // Fix Issues routes back to SPRINKLERS step
    fireEvent.click(screen.getByTestId("soft-draft-fix-issues-btn"));
    expect(screen.queryByTestId("soft-draft-warning-modal")).toBeNull();
    expect(useAFSSStore.getState().floorPlanStep).toBe("SPRINKLERS");

    // Re-open and choose Export as Draft Anyway
    fireEvent.click(screen.getByTestId("export-full-package-btn"));
    fireEvent.click(screen.getByTestId("soft-draft-export-anyway-btn"));

    expect(onExportFullPackage).toHaveBeenCalledTimes(1);
    expect(onExportFullPackage.mock.calls[0][0].isDraftOverride).toBe(true);
    expect(screen.getByTestId("export-progress-bar")).toBeInTheDocument();
    expect(screen.getByTestId("export-progress-bar")).toHaveTextContent("Rendering sheets...");
    expect(screen.getByTestId("export-full-package-btn")).toBeDisabled();
    expect(screen.getByTestId("export-single-sheet-btn")).toBeDisabled();

    await act(async () => {
      resolveExport?.();
    });

    expect(screen.queryByTestId("export-progress-bar")).toBeNull();
    expect(screen.getByTestId("export-full-package-btn")).not.toBeDisabled();
  });

  it("invokes the default Phase 7 PDF export handler and shows exported toast when status is OK", async () => {
    const baseResult = useAFSSStore.getState().lastResult;
    useAFSSStore.setState({
      lastResult: {
        ...baseResult,
        status: "OK",
        flags: [],
        payload: baseResult.payload
          ? {
              ...baseResult.payload,
              spatialViolations: [],
            }
          : baseResult.payload,
      },
    });
    const singleSpy = vi
      .spyOn(packagePdfAssembler, "exportSingleDeliverablePdf")
      .mockResolvedValue(undefined);

    render(React.createElement(DeliverablesHub));
    await act(async () => {
      fireEvent.click(screen.getByTestId("export-single-sheet-btn"));
    });
    expect(screen.queryByTestId("soft-draft-warning-modal")).toBeNull();
    expect(singleSpy).toHaveBeenCalledTimes(1);
    expect(useAFSSStore.getState().toastBanner).toMatchObject({
      message: "PDF exported.",
      tone: "success",
    });
  });
});
