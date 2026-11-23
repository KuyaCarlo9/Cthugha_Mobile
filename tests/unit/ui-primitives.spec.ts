// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React, { useRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Badge } from "../../src/components/ui/Badge";
import { Modal } from "../../src/components/ui/Modal";
import { Tooltip } from "../../src/components/ui/Tooltip";

afterEach(() => {
  cleanup();
});

describe("L3-OPEN Accessible UI Primitives (Badge, Tooltip, Modal)", () => {
  describe("Badge", () => {
    it("renders semantic variant and size classes without mutating attributes", () => {
      render(
        React.createElement(
          "div",
          null,
          React.createElement(
            Badge,
            { variant: "heuristic", size: "sm", "data-testid": "b-heur" },
            "[HEURISTIC]",
          ),
          React.createElement(Badge, { variant: "block", size: "md", "data-testid": "b-block" }, "BLOCK"),
        ),
      );

      const heur = screen.getByTestId("b-heur");
      expect(heur).toHaveTextContent("[HEURISTIC]");
      expect(heur).toHaveClass("afss-badge", "afss-badge--heuristic", "afss-badge--sm");

      const blk = screen.getByTestId("b-block");
      expect(blk).toHaveTextContent("BLOCK");
      expect(blk).toHaveClass("afss-badge", "afss-badge--block", "afss-badge--md");
    });
  });

  describe("Tooltip", () => {
    it("shows role=tooltip on focus/hover, links aria-describedby, and dismisses on Escape", () => {
      render(
        React.createElement(
          Tooltip,
          { content: "NFPA 13 §19.2.3.2.3.1 prohibits QR reduction on dry systems." },
          React.createElement("button", { type: "button", "data-testid": "tt-btn" }, "QR Info"),
        ),
      );

      const trigger = screen.getByTestId("tt-btn");
      expect(screen.queryByRole("tooltip")).toBeNull();
      expect(trigger).not.toHaveAttribute("aria-describedby");

      fireEvent.focus(trigger);
      const tooltip = screen.getByRole("tooltip");
      expect(tooltip).toHaveTextContent("NFPA 13 §19.2.3.2.3.1");
      expect(trigger).toHaveAttribute("aria-describedby", tooltip.id);

      fireEvent.keyDown(trigger, { key: "Escape" });
      expect(screen.queryByRole("tooltip")).toBeNull();

      fireEvent.mouseEnter(trigger);
      expect(screen.getByRole("tooltip")).toBeInTheDocument();
      fireEvent.mouseLeave(trigger);
      expect(screen.queryByRole("tooltip")).toBeNull();
    });

    it("renders a built-in accessible trigger button when no children are passed", () => {
      render(
        React.createElement(Tooltip, {
          label: "Fitting factor help",
          content: "Default ×1.20 equivalent length multiplier",
        }),
      );

      const trigger = screen.getByRole("button", { name: "Fitting factor help" });
      fireEvent.focus(trigger);
      expect(screen.getByRole("tooltip")).toHaveTextContent("Default ×1.20");
    });
  });

  describe("Modal", () => {
    it("enforces WAI-ARIA dialog semantics, Escape/backdrop close, focus trap, and focus restoration", () => {
      function Harness() {
        const [open, setOpen] = useState(false);
        const inputRef = useRef<HTMLInputElement>(null);
        return React.createElement(
          "div",
          null,
          React.createElement(
            "button",
            { type: "button", "data-testid": "open-modal-btn", onClick: () => setOpen(true) },
            "Open Modal",
          ),
          React.createElement(
            Modal,
            {
              isOpen: open,
              onClose: () => setOpen(false),
              title: "Engineering Boundary Details",
              description: "Review NFPA 13 Tier 1 scope limits.",
              initialFocusRef: inputRef,
              testId: "test-modal",
              footer: React.createElement(
                "button",
                { type: "button", "data-testid": "modal-confirm-btn", onClick: () => setOpen(false) },
                "Acknowledge",
              ),
            },
            React.createElement("input", {
              ref: inputRef,
              type: "text",
              "data-testid": "modal-input",
              "aria-label": "Notes",
            }),
          ),
        );
      }

      render(React.createElement(Harness));
      const openBtn = screen.getByTestId("open-modal-btn");
      openBtn.focus();
      fireEvent.click(openBtn);

      const dialog = screen.getByRole("dialog");
      expect(dialog).toHaveAttribute("aria-modal", "true");
      expect(dialog).toHaveAttribute("aria-labelledby");
      expect(dialog).toHaveAttribute("aria-describedby");
      expect(screen.getByTestId("modal-input")).toHaveFocus();

      // Trap Tab from last focusable element back to first (Close button)
      const confirmBtn = screen.getByTestId("modal-confirm-btn");
      confirmBtn.focus();
      fireEvent.keyDown(dialog, { key: "Tab" });
      expect(screen.getByRole("button", { name: "Close dialog" })).toHaveFocus();

      // Trap Shift+Tab from first focusable element back to last (Acknowledge button)
      fireEvent.keyDown(dialog, { key: "Tab", shiftKey: true });
      expect(confirmBtn).toHaveFocus();

      // Escape closes and restores focus to opener
      fireEvent.keyDown(window, { key: "Escape" });
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(openBtn).toHaveFocus();
    });

    it("supports backdrop click dismissal when closeOnBackdropClick is true", () => {
      const onClose = vi.fn();
      const { container } = render(
        React.createElement(
          Modal,
          { isOpen: true, onClose, title: "Confirm", testId: "backdrop-modal" },
          React.createElement("p", null, "Modal body"),
        ),
      );

      const backdrop = container.querySelector(".afss-modal-backdrop") as HTMLElement;
      fireEvent.click(backdrop);
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });
});
