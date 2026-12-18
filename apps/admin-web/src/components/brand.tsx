import { cn } from "@learnapy/ui";
import logoUrl from "../assets/mascot/logo.webp";
import wavingUrl from "../assets/mascot/waving.webp";
import peekUrl from "../assets/mascot/peek-1.webp";
import worriedUrl from "../assets/mascot/worried.webp";
import encouragingUrl from "../assets/mascot/encouraging.webp";

const MASCOTS = {
  waving: { src: wavingUrl, ratio: 0.8 },
  peek: { src: peekUrl, ratio: 1.36 },
  worried: { src: worriedUrl, ratio: 0.8 },
  encouraging: { src: encouragingUrl, ratio: 0.8 },
} as const;

export type MascotPose = keyof typeof MASCOTS;

/** The Learnapy dog. Decorative: the surrounding text always carries the meaning. */
export function Mascot({ pose, size = 120, className }: { pose: MascotPose; size?: number; className?: string }) {
  const { src, ratio } = MASCOTS[pose];
  return (
    <img
      src={src}
      alt=""
      aria-hidden="true"
      draggable={false}
      height={size}
      width={Math.round(size * ratio)}
      className={cn("pointer-events-none select-none object-contain", className)}
    />
  );
}

export function BrandMark({ className }: { className?: string }) {
  return <img src={logoUrl} alt="" aria-hidden="true" draggable={false} width={40} height={40} className={cn("size-10 object-contain", className)} />;
}

export function BrandLockup({ className, product = true }: { className?: string; product?: boolean }) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <BrandMark />
      <div className="grid leading-none">
        <span className="text-[1.2rem] font-extrabold tracking-[-0.01em] text-foreground">Learnapy</span>
        {product ? <span className="mt-1 text-xs font-bold text-muted-foreground">Content Studio</span> : null}
      </div>
    </div>
  );
}
