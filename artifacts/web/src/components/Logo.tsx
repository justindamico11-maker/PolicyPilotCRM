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
      {/* Paper-airplane mark */}
      <path
        d="M23.5 8.5L8.5 14.2c-.8.3-.8 1.4 0 1.7l5.6 2.1 2.1 5.6c.3.8 1.4.8 1.7 0L23.5 8.5z"
        fill="currentColor"
      />
      {/* Inner fold highlight */}
      <path
        d="M23.5 8.5L14.1 18l4.2 1.6L23.5 8.5z"
        fill="currentColor"
        fillOpacity="0.55"
      />
    </svg>
  );
}
