import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Separator as SeparatorPrimitive } from "radix-ui";
import { CircleAlert, CircleCheck, Inbox, Info, LoaderCircle, TriangleAlert } from "lucide-react";
import { cn } from "../lib/cn.js";

export const cardVariants = cva("rounded-card border-2 text-card-foreground", {
  variants: {
    tone: {
      default: "border-border bg-card shadow-card",
      sunken: "border-border bg-sunken",
      grow: "border-border bg-[linear-gradient(180deg,#f7ffe9_0%,var(--color-card)_70%)] shadow-card",
      play: "border-border bg-[linear-gradient(180deg,#e8f8ff_0%,var(--color-card)_70%)] shadow-card",
      reward: "border-border bg-[linear-gradient(180deg,#fff1de_0%,var(--color-card)_70%)] shadow-card",
      read: "border-border bg-[linear-gradient(180deg,#f3f0ff_0%,var(--color-card)_70%)] shadow-card",
    },
  },
  defaultVariants: { tone: "default" },
});

export function Card({ className, tone, ...props }: React.ComponentProps<"section"> & VariantProps<typeof cardVariants>) {
  return <section className={cn(cardVariants({ tone }), className)} {...props} />;
}
export function CardHeader({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("flex flex-col gap-1 p-5 pb-3", className)} {...props} />;
}
export function CardTitle({ className, ...props }: React.ComponentProps<"h2">) {
  return <h2 className={cn("text-lg font-extrabold leading-tight tracking-[-0.01em]", className)} {...props} />;
}
export function CardDescription({ className, ...props }: React.ComponentProps<"p">) {
  return <p className={cn("text-sm text-muted-foreground", className)} {...props} />;
}
export function CardContent({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("p-5 pt-0", className)} {...props} />;
}
export function CardFooter({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("flex items-center gap-2 border-t-2 px-5 py-3", className)} {...props} />;
}

/** Brand chip: soft tint, 1.5px tone border, dark tone text (all pairs at least 6:1). */
export const badgeVariants = cva(
  "inline-flex min-h-6 items-center gap-1 whitespace-nowrap rounded-full border-[1.5px] px-2.5 py-0.5 text-xs font-extrabold leading-none tracking-[0.01em] [&_svg]:size-3.5",
  {
    variants: {
      variant: {
        default: "border-grow-border bg-grow-soft text-grow-text",
        success: "border-grow-border bg-grow-soft text-grow-text",
        accent: "border-lilac bg-lilac-soft text-lilac-text",
        sky: "border-sky bg-sky-soft text-sky-text",
        gold: "border-gold bg-gold-soft text-gold-text",
        ember: "border-ember bg-ember-soft text-ember-text",
        neutral: "border-border bg-sunken text-muted-foreground",
        warning: "border-warning bg-warning-soft text-warning-text",
        danger: "border-danger-border bg-danger-soft text-danger-text",
        outline: "border-border-strong bg-surface text-muted-foreground",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

export function Badge({ className, variant, ...props }: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

const alertVariants = cva("flex gap-3 rounded-lg border-2 p-4 text-sm [&>svg]:mt-0.5 [&>svg]:size-5 [&>svg]:shrink-0", {
  variants: {
    variant: {
      info: "border-sky bg-sky-soft text-sky-text",
      success: "border-grow-border bg-grow-soft text-grow-text",
      warning: "border-warning bg-warning-soft text-warning-text",
      danger: "border-danger-border bg-danger-soft text-danger-text",
    },
  },
  defaultVariants: { variant: "info" },
});

const ALERT_ICONS = { info: Info, success: CircleCheck, warning: TriangleAlert, danger: CircleAlert } as const;

export function Alert({
  className,
  variant,
  title,
  children,
  ...props
}: Omit<React.ComponentProps<"div">, "title"> & VariantProps<typeof alertVariants> & { title?: React.ReactNode }) {
  const Icon = ALERT_ICONS[variant ?? "info"];
  return (
    <div role={variant === "danger" ? "alert" : "status"} className={cn(alertVariants({ variant }), className)} {...props}>
      <Icon aria-hidden="true" strokeWidth={2.2} />
      <div className="grid min-w-0 gap-1">
        {title ? <p className="font-extrabold">{title}</p> : null}
        {children ? <div className="leading-relaxed">{children}</div> : null}
      </div>
    </div>
  );
}

export function Separator({ className, orientation = "horizontal", ...props }: React.ComponentProps<typeof SeparatorPrimitive.Root>) {
  return (
    <SeparatorPrimitive.Root
      orientation={orientation}
      className={cn("shrink-0 bg-border", orientation === "horizontal" ? "h-0.5 w-full" : "h-full w-0.5", className)}
      {...props}
    />
  );
}

export function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return <div aria-hidden="true" className={cn("animate-pulse rounded-md bg-sunken", className)} {...props} />;
}

export function Spinner({ label = "Loading", className }: { label?: string; className?: string }) {
  return (
    <span role="status" className={cn("inline-flex items-center gap-2 text-sm font-bold text-muted-foreground", className)}>
      <LoaderCircle className="size-5 animate-spin text-primary-deep" strokeWidth={2.5} aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

export function EmptyState({
  icon: Icon = Inbox,
  illustration,
  title,
  description,
  action,
  className,
}: {
  icon?: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  /** Decorative artwork (for example the mascot) shown instead of the icon. */
  illustration?: React.ReactNode;
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-4 rounded-card border-2 border-dashed border-border-strong bg-card/70 px-6 py-12 text-center",
        className,
      )}
    >
      {illustration ?? (
        <div className="flex size-14 items-center justify-center rounded-full border-2 border-border bg-sunken">
          <Icon className="size-6 text-muted-foreground" aria-hidden />
        </div>
      )}
      <div className="grid max-w-md gap-1.5">
        <p className="text-lg font-extrabold leading-tight">{title}</p>
        {description ? <div className="text-sm leading-relaxed text-muted-foreground">{description}</div> : null}
      </div>
      {action}
    </div>
  );
}

const AVATAR_TONES = [
  "border-grow-border bg-grow-soft text-grow-text",
  "border-sky bg-sky-soft text-sky-text",
  "border-gold bg-gold-soft text-gold-text",
  "border-lilac bg-lilac-soft text-lilac-text",
  "border-ember bg-ember-soft text-ember-text",
];

export function Avatar({ name, className }: { name: string; className?: string }) {
  const initials =
    name
      .split(/[\s@._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase())
      .join("") || "?";
  const tone = AVATAR_TONES[[...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 0) % AVATAR_TONES.length];
  return (
    <span
      aria-hidden="true"
      className={cn("inline-flex size-9 shrink-0 items-center justify-center rounded-full border-2 text-xs font-extrabold", tone, className)}
    >
      {initials}
    </span>
  );
}
