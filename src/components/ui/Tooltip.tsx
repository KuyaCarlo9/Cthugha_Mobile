import {
  cloneElement,
  isValidElement,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  useId,
  useState,
} from "react";

export type TooltipPlacement = "top" | "bottom" | "left" | "right";

export interface TooltipProps {
  content: ReactNode;
  children?: ReactNode;
  label?: string;
  placement?: TooltipPlacement;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  id?: string;
  className?: string;
  testId?: string;
}

export function Tooltip({
  content,
  children,
  label = "Engineering reference",
  placement = "top",
  open: controlledOpen,
  onOpenChange,
  id,
  className = "",
  testId,
}: TooltipProps) {
  const generatedId = useId();
  const tooltipId = id ?? `afss-tooltip-${generatedId}`;
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);

  const isControlled = controlledOpen !== undefined;
  const isOpen = isControlled ? controlledOpen : uncontrolledOpen;

  const setOpen = (next: boolean) => {
    if (!isControlled) {
      setUncontrolledOpen(next);
    }
    onOpenChange?.(next);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLSpanElement>) => {
    if (event.key === "Escape" && isOpen) {
      event.stopPropagation();
      setOpen(false);
    }
  };

  let triggerNode: ReactNode;
  if (isValidElement(children)) {
    const childElement = children as ReactElement<{ "aria-describedby"?: string }>;
    const existingDescribedBy = childElement.props["aria-describedby"];
    const mergedDescribedBy = isOpen
      ? [existingDescribedBy, tooltipId].filter(Boolean).join(" ")
      : existingDescribedBy;

    triggerNode = cloneElement(childElement, {
      "aria-describedby": mergedDescribedBy || undefined,
    });
  } else {
    triggerNode = (
      <button
        type="button"
        className="afss-tooltip__trigger"
        aria-label={label}
        aria-describedby={isOpen ? tooltipId : undefined}
      >
        {children ?? <span aria-hidden="true">?</span>}
      </button>
    );
  }

  const wrapperClasses = ["afss-tooltip", className].filter(Boolean).join(" ");

  return (
    <span
      className={wrapperClasses}
      data-testid={testId}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      onKeyDown={handleKeyDown}
    >
      {triggerNode}
      {isOpen ? (
        <span
          id={tooltipId}
          role="tooltip"
          className={`afss-tooltip__bubble afss-tooltip__bubble--${placement}`}
        >
          {content}
        </span>
      ) : null}
    </span>
  );
}
