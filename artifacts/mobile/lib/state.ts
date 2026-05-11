// Shared US state extraction + lead helpers used by Pipeline filters
// and the Lead Detail header. Mirrors artifacts/web/src/pages/Pipeline.tsx
// so mobile and web extract identical results from the same address strings.

export const US_STATES: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California",
  CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia",
  FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois",
  IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana",
  ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan",
  MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana",
  NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey",
  NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota",
  OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island",
  SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas",
  UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia",
  WI: "Wisconsin", WY: "Wyoming",
};

const STATE_NAME_TO_ABBR: Record<string, string> = Object.fromEntries(
  Object.entries(US_STATES).map(([abbr, name]) => [name.toLowerCase(), abbr])
);

/** Walk the address from the tail forward — that's where the importer
 *  appends the state. Match both abbreviation ("MI") and full name. */
export function extractState(address: string | null | undefined): string {
  if (!address) return "";
  const parts = address.split(",").map((p) => p.trim()).filter(Boolean);
  for (let i = parts.length - 1; i >= 0; i--) {
    const tokens = parts[i].split(/\s+/);
    for (const t of tokens) {
      const abbr = t.toUpperCase().replace(/[^A-Z]/g, "");
      if (abbr.length === 2 && US_STATES[abbr]) return abbr;
    }
    const lower = parts[i].toLowerCase();
    if (STATE_NAME_TO_ABBR[lower]) return STATE_NAME_TO_ABBR[lower];
  }
  return "";
}

/** Parse the lead's free-text application date to ms since epoch.
 *  Returns null when unparseable so callers can sort/filter cleanly. */
export function parseAppDate(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/(\d+)(st|nd|rd|th)\b/gi, "$1");
  const t = Date.parse(cleaned);
  return Number.isFinite(t) ? t : null;
}

/** Format an annualPremiumCents value as "$1,234". Empty when null/0. */
export function formatPremium(cents: number | null | undefined): string {
  if (cents == null || !Number.isFinite(cents) || cents <= 0) return "";
  return `$${Math.round(cents / 100).toLocaleString()}`;
}
