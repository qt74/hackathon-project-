// Original repeat brand logo — do not redesign, recolour, crop, or alter.
// This is the ONLY place the logo asset is referenced (header, footer, favicon, OG image).
// The asset is a fixed-colour circular badge: the lowercase wordmark "rep" stacked over
// "eat" in black on an off-white (#FDFCFA) disc. It therefore takes no colour variant —
// never recolour, invert, filter, or place it inside another shape.
import logoUrl from "@/assets/brand/repeat-logo.png?url";
import { cn } from "@/lib/utils";

/** URL of the logo asset, for favicon / link / og:image tags. */
export const brandLogoUrl = logoUrl;

// The badge is square (849x850 source), so one dimension drives both.
const SIZES = { sm: 40, md: 48, lg: 64, xl: 96 } as const;

interface BrandLogoProps {
  size?: keyof typeof SIZES;
  className?: string;
}

/**
 * Rendered at a strict 1:1 aspect ratio with explicit width and height so the mark is
 * never distorted and contributes no layout shift.
 */
export function BrandLogo({ size = "md", className }: BrandLogoProps) {
  const px = SIZES[size];
  return (
    <img
      src={logoUrl}
      alt="repeat"
      width={px}
      height={px}
      // Decorative sizing only — no filters, borders, rings or background changes.
      className={cn("inline-block shrink-0 object-contain", className)}
      style={{ width: px, height: px }}
    />
  );
}
