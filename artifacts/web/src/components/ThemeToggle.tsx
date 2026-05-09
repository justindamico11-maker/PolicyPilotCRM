import { Sun, Moon } from "lucide-react";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

type Variant = "sidebar" | "header";

export default function ThemeToggle({
  variant = "header",
  className,
}: {
  variant?: Variant;
  className?: string;
}) {
  const { theme, toggle } = useTheme();
  const isDark = theme === "dark";

  if (variant === "sidebar") {
    return (
      <button
        onClick={toggle}
        aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
        aria-pressed={isDark}
        className={cn(
          "group flex items-center justify-between w-full px-3 py-2 rounded-lg text-xs font-medium text-sidebar-foreground/75 hover:text-sidebar-foreground hover:bg-sidebar-accent/50 transition-colors",
          className,
        )}
      >
        <span className="flex items-center gap-2">
          {isDark ? (
            <Moon className="w-4 h-4 text-violet-400 fill-violet-500/20" />
          ) : (
            <Moon className="w-4 h-4 text-violet-700" />
          )}
          <span>Dark mode</span>
        </span>
        <span
          className={cn(
            "relative w-10 h-5 rounded-full flex-shrink-0 shadow-inner overflow-hidden",
            "transition-colors duration-300 ease-out",
            isDark ? "bg-violet-600" : "bg-sidebar-foreground/25",
          )}
        >
          {/* Purple fill that grows from the left as the switch turns on,
              so the gap behind the thumb is filled instead of looking empty. */}
          <span
            aria-hidden
            className={cn(
              "absolute inset-0 bg-gradient-to-r from-violet-700 to-violet-500",
              "transition-opacity duration-300 ease-out",
              isDark ? "opacity-100" : "opacity-0",
            )}
          />
          {/* Thumb — slides left for light mode, right for dark mode. */}
          <span
            className={cn(
              "absolute top-0.5 left-0 w-4 h-4 rounded-full bg-white shadow-md ring-1 ring-black/5",
              "transition-transform duration-300 ease-[cubic-bezier(0.34,1.4,0.64,1)]",
              isDark ? "translate-x-[1.375rem]" : "translate-x-0.5",
            )}
          />
        </span>
      </button>
    );
  }

  return (
    <button
      onClick={toggle}
      aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
      className={cn(
        "inline-flex items-center justify-center w-9 h-9 rounded-md border border-border text-foreground/70 hover:text-foreground hover:bg-secondary transition-colors",
        className,
      )}
    >
      {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
    </button>
  );
}
