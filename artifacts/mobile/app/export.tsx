import { ComingSoonScreen } from "@/components/ComingSoonScreen";

export default function ExportScreen() {
  return (
    <ComingSoonScreen
      title="Export Data"
      description="Download your leads, calls, and message history as CSV files."
      iconName="download-outline"
      withBack
    />
  );
}
