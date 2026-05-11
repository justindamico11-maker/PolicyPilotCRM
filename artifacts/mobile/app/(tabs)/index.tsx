import { ComingSoonScreen } from "@/components/ComingSoonScreen";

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
