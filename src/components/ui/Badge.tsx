import type { HTMLAttributes, ReactNode } from "react";

export type BadgeVariant =
  | "neutral"
  | "info"
  | "success"
  | "warn"
  | "block"
  | "heuristic"
  | "override"
  | "code-default";

export type BadgeSize = "sm" | "md";

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  size?: BadgeSize;
  "data-testid"?: string;
  children?: ReactNode;
}

export function Badge({ variant = "neutral", size = "md", className = "", children, ...rest }: BadgeProps) {
  const classes = ["afss-badge", `afss-badge--${variant}`, `afss-badge--${size}`, className]
    .filter(Boolean)
    .join(" ");

  return (
    <span {...rest} className={classes}>
      {children}
    </span>
  );
}
