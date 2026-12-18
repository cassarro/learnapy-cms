import * as React from "react";
import { Slot } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";
import { LoaderCircle } from "lucide-react";
import { cn } from "../lib/cn.js";

/**
 * Learnapy "pressable 3D" button: solid offset bottom shadow, 2px border, and a 3px drop on press.
 * Disabled buttons go flat (sunken fill, no shadow).
 */
export const buttonVariants = cva(
  [
    "relative inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md border-2 border-transparent font-extrabold leading-tight tracking-[0.01em]",
    "select-none transition-[transform,box-shadow,background-color,filter] duration-[120ms] ease-lnp",
    "focus-visible:outline-[3px] focus-visible:outline-offset-[3px] focus-visible:outline-ring",
    "enabled:active:translate-y-[3px] enabled:active:shadow-pressed [a&]:active:translate-y-[3px] [a&]:active:shadow-pressed",
    "disabled:cursor-not-allowed disabled:border-transparent disabled:bg-sunken disabled:text-[#6b7280] disabled:shadow-none",
    "[&_svg]:size-[1.15em] [&_svg]:shrink-0 [&_svg]:stroke-[2.2]",
  ],
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground shadow-pop [--pressed-shadow:var(--color-primary-deep)] hover:brightness-105",
        secondary:
          "border-border-strong bg-secondary text-secondary-foreground shadow-pop-secondary [--pressed-shadow:var(--color-border-strong)] hover:bg-canvas",
        outline:
          "border-border-strong bg-secondary text-secondary-foreground shadow-pop-secondary [--pressed-shadow:var(--color-border-strong)] hover:bg-canvas",
        ghost: "text-muted-foreground hover:bg-sunken hover:text-foreground enabled:active:shadow-none",
        destructive:
          "bg-destructive text-destructive-foreground shadow-pop-destructive [--pressed-shadow:var(--color-danger-text)] hover:brightness-110",
        sky: "bg-sky-deep text-white shadow-[0_4px_0_0_var(--color-sky-text)] [--pressed-shadow:var(--color-sky-text)] hover:brightness-110",
        link: "h-auto border-0 px-0 text-link underline-offset-4 hover:underline enabled:active:translate-y-0 enabled:active:shadow-none",
      },
      size: {
        sm: "min-h-10 px-3.5 py-1.5 text-sm",
        default: "min-h-12 px-[1.15rem] py-2.5 text-base",
        lg: "min-h-14 px-[1.35rem] py-3 text-[1.05rem]",
        icon: "size-12 p-0",
        "icon-sm": "size-10 p-0",
      },
    },
    compoundVariants: [{ variant: "link", class: "min-h-0 p-0" }],
    defaultVariants: { variant: "default", size: "default" },
  },
);

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  loading?: boolean;
}

export function Button({ className, variant, size, asChild = false, loading = false, disabled, children, ...props }: ButtonProps) {
  if (asChild) {
    return <Slot.Root className={cn(buttonVariants({ variant, size }), className)} {...props}>{children}</Slot.Root>;
  }
  return (
    <button
      className={cn(buttonVariants({ variant, size }), className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? <LoaderCircle className="animate-spin" aria-hidden="true" /> : null}
      {children}
    </button>
  );
}
