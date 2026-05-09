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
            "relative w-9 h-5 rounded-full transition-colors flex-shrink-0 shadow-inner",
            isDark ? "bg-violet-600" : "bg-sidebar-foreground/20",
          )}
        >
          <span
            className={cn(
              "absolute top-0.5 w-4 h-4 rounded-full bg-white shadow-sm transition-transform",
              isDark ? "translate-x-[1.125rem]" : "translate-x-0.5",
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
