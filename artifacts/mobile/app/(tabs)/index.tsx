import { ComingSoonScreen } from "@/components/ComingSoonScreen";

/**
 * Dashboard tab. Stub for now — the real KPI tiles, activity progress
 * cards, and recently-viewed lead list ship in the dashboard parity
 * task. Wired here so the navigation foundation is complete and the
 * Dashboard route owns `/` as the post-auth landing screen.
 */
export default function DashboardScreen() {
  return (
    <ComingSoonScreen
      title="Dashboard"
      description="Sales tiles, activity progress, and recently-viewed leads land here next. For now, jump into Pipeline to manage your leads."
      iconName="speedometer-outline"
      showPeriod
    />
  );
}
