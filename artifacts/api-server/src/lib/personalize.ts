import type { Lead } from "@workspace/db";

/** Replace {{placeholder}} tokens in a script body with values from a lead. */
export function personalize(template: string, lead: Lead): string {
  const firstName = (lead.name ?? "").split(/\s+/)[0] ?? "";
  const tokens: Record<string, string> = {
    firstName,
    name: lead.name ?? "",
    phone: lead.phone ?? "",
    address: lead.address ?? "",
    mortgageCompany: lead.mortgageCompany ?? "",
    loanAmount: lead.loanAmount ?? "",
    email: lead.email ?? "",
  };
  // Support {{token}}, {token}, and [Token Name] (case-insensitive single-bracket
  // is harder to disambiguate so we only support the named tokens above).
  let out = template;
  for (const [k, v] of Object.entries(tokens)) {
    const re = new RegExp(`\\{\\{\\s*${k}\\s*\\}\\}|\\{\\s*${k}\\s*\\}`, "gi");
    out = out.replace(re, v);
  }
  return out;
}
