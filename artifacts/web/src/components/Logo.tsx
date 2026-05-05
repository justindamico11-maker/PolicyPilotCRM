import { cn } from "@/lib/utils";

/**
 * PolicyPilot logo — a clean paper-airplane mark in the brand indigo.
 * Uses `currentColor` so it adapts to light / dark mode and parent text color.
 */
export default function Logo({
  className,
  size = 28,
}: {
  className?: string;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("text-primary", className)}
      aria-label="PolicyPilot"
    >
      {/* Soft tinted background tile */}
      <rect width="32" height="32" rx="8" fill="currentColor" fillOpacity="0.1" />
      {/* Underside wing (folded panel — slightly darker to suggest paper fold) */}
      <path
        d="M26.5 5.5L14 18l4 8.5z"
        fill="currentColor"
        fillOpacity="0.55"
      />
      {/* Top wing (full color) */}
      <path
        d="M26.5 5.5L5.5 13.5 14 18z"
        fill="currentColor"
      />
    </svg>
  );
}
