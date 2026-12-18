import * as React from "react";
import { Label as LabelPrimitive, Checkbox as CheckboxPrimitive } from "radix-ui";
import { Check } from "lucide-react";
import { cn } from "../lib/cn.js";

export function Label({ className, ...props }: React.ComponentProps<typeof LabelPrimitive.Root>) {
  return <LabelPrimitive.Root className={cn("text-sm font-bold leading-snug text-foreground", className)} {...props} />;
}

const fieldBase = [
  "w-full rounded-md border-2 border-input bg-surface px-3.5 text-base text-foreground",
  "placeholder:text-muted-foreground transition-[border-color,box-shadow] duration-[120ms] ease-lnp",
  "focus-visible:border-ring focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-ring",
  "disabled:cursor-not-allowed disabled:bg-sunken disabled:text-muted-foreground",
  "aria-invalid:border-destructive aria-invalid:bg-danger-soft/40",
].join(" ");

export function Input({ className, ...props }: React.ComponentProps<"input">) {
  return <input className={cn(fieldBase, "min-h-12 py-2", className)} {...props} />;
}

/** Native select styled like Input; keeps platform accessibility and mobile pickers. */
export function Select({ className, ...props }: React.ComponentProps<"select">) {
  return <select className={cn(fieldBase, "min-h-12 cursor-pointer py-2 pr-9", className)} {...props} />;
}

export function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return <textarea className={cn(fieldBase, "min-h-24 resize-y py-3", className)} {...props} />;
}

export function Checkbox({ className, ...props }: React.ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      className={cn(
        "peer size-6 shrink-0 rounded-[8px] border-2 border-input bg-surface transition-colors duration-[120ms]",
        "focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-ring",
        "disabled:cursor-not-allowed disabled:opacity-50",
        "data-[state=checked]:border-primary-deep data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground",
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator className="flex items-center justify-center">
        <Check className="size-4" strokeWidth={3} aria-hidden="true" />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}

export interface FieldProps {
  id: string;
  label: string;
  error?: string | undefined;
  hint?: string | undefined;
  children: (aria: { id: string; "aria-invalid"?: true; "aria-describedby"?: string }) => React.ReactNode;
  className?: string;
}

/** Label + control + hint/error with correct ARIA wiring. */
export function Field({ id, label, error, hint, children, className }: FieldProps) {
  const describedBy = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(" ") || undefined;
  return (
    <div className={cn("grid gap-1.5", className)}>
      <Label htmlFor={id}>{label}</Label>
      {children({ id, ...(error ? { "aria-invalid": true as const } : {}), ...(describedBy ? { "aria-describedby": describedBy } : {}) })}
      {hint && !error ? (
        <p id={`${id}-hint`} className="text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="text-sm font-bold text-danger-text" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
