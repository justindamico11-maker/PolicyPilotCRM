import { Redirect } from "expo-router";

/**
 * Compatibility alias: legacy deep links and older test fixtures
 * targeted `/appointments`; the screen now lives on the Calendar
 * tab. Redirect transparently so nothing breaks.
 */
export default function AppointmentsRedirect() {
  return <Redirect href={"/calendar" as never} />;
}
