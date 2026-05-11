import { Redirect } from "expo-router";

// Legacy /appointments path -> Calendar tab.
export default function AppointmentsRedirect() {
  return <Redirect href={"/calendar" as never} />;
}
