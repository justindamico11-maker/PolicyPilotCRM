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
        className={cn(
          "flex items-center justify-between w-full px-3 py-2 rounded-md text-xs text-sidebar-foreground/65 hover:text-sidebar-foreground hover:bg-sidebar-accent/60 transition-colors",
          className,
        )}
      >
        <span className="flex items-center gap-2">
          {isDark ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
          {isDark ? "Dark mode" : "Light mode"}
        </span>
        <span
          className={cn(
            "relative w-7 h-4 rounded-full transition-colors flex-shrink-0",
            isDark ? "bg-sidebar-primary" : "bg-sidebar-foreground/20",
          )}
        >
          <span
            className={cn(
              "absolute top-0.5 w-3 h-3 rounded-full bg-white transition-transform",
              isDark ? "translate-x-3.5" : "translate-x-0.5",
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
