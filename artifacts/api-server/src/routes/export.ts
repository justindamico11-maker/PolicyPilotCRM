import { Router } from "express";
import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { db, leads, leadActivity, timeEntries, users } from "@workspace/db";
import { getVisibleUserIds } from "../lib/team";
import * as XLSX from "xlsx";

const router = Router();

type ExportFormat = "csv" | "xlsx";

function getFormat(raw: unknown): ExportFormat {
  return raw === "xlsx" ? "xlsx" : "csv";
}

function fmtDate(d: Date | string | null | undefined): string {
  if (!d) return "";
  const dt = typeof d === "string" ? new Date(d) : d;
  if (isNaN(dt.getTime())) return "";
  return dt.toLocaleDateString("en-US", { year: "numeric", month: "2-digit", day: "2-digit" });
}

function fmtDateTime(d: Date | string | null | undefined): string {
  if (!d) return "";
  const dt = typeof d === "string" ? new Date(d) : d;
  if (isNaN(dt.getTime())) return "";
  return dt.toLocaleString("en-US", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

function centsToDollars(cents: number | null | undefined): string {
  if (cents == null) return "";
  return (cents / 100).toFixed(2);
}

function durationHours(start: Date, end: Date | null | undefined): string {
  if (!end) return "";
  const secs = Math.max(0, (end.getTime() - start.getTime()) / 1000);
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  return `${h}h ${m}m`;
}

function sendWorkbook(
  res: Router extends { Response: infer R } ? R : unknown,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  worksheet: XLSX.WorkSheet,
  sheetName: string,
  format: ExportFormat,
  filename: string,
) {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, worksheet, sheetName);

  if (format === "xlsx") {
    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
    (res as any).setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    (res as any).setHeader("Content-Disposition", `attachment; filename="${filename}.xlsx"`);
    (res as any).send(buf);
  } else {
    const csv = XLSX.utils.sheet_to_csv(worksheet);
    (res as any).setHeader("Content-Type", "text/csv; charset=utf-8");
    (res as any).setHeader("Content-Disposition", `attachment; filename="${filename}.csv"`);
    (res as any).send(csv);
  }
}

/**
 * GET /api/export/leads?format=csv|xlsx
 * Exports leads with policy info, financials, and deal outcome.
 */
router.get("/export/leads", async (req, res) => {
  try {
    const format = getFormat(req.query.format);
    const userId = req.userId!;
    const visibleIds = await getVisibleUserIds(userId);

    const rows = await db
      .select()
      .from(leads)
      .where(inArray(leads.userId, visibleIds))
      .orderBy(desc(leads.createdAt));

    // Pull agent names for display
    const agentRows = await db
      .select({ clerkUserId: users.clerkUserId, firstName: users.firstName, lastName: users.lastName })
      .from(users)
      .where(inArray(users.clerkUserId, visibleIds));
    const agentMap = new Map(agentRows.map((a) => [a.clerkUserId, `${a.firstName} ${a.lastName}`.trim()]));

    const data = rows.map((l) => {
      const annualPremium = l.annualPremiumCents != null ? Number(centsToDollars(l.annualPremiumCents)) : "";
      return {
        "Name": l.name,
        "Phone": l.phone,
        "Email": l.email,
        "Address": l.address,
        "Stage": l.stage,
        "Status": l.status ?? "",
        "Policy Status": l.policyStatus ?? "",
        "Agent": l.userId ? (agentMap.get(l.userId) ?? "") : "",
        "Carrier": l.carrier,
        "Product Type": l.productType,
        "Coverage Amount": l.coverageAmount,
        "Premium Amount": l.premiumAmount,
        "Premium Frequency": l.premiumFrequency,
        "Annual Premium ($)": annualPremium,
        "Policy Number": l.policyNumber,
        "Effective Date": l.effectiveDate,
        "Application Date": l.applicationDate,
        "Sold Date": fmtDate(l.soldAt),
        "Cancelled Date": fmtDate(l.cancelledAt),
        "Mortgage Company": l.mortgageCompany,
        "Loan Amount": l.loanAmount,
        "Date of Birth": l.dateOfBirth,
        "Gender": l.gender,
        "Marital Status": l.maritalStatus,
        "Occupation": l.occupation,
        "Tobacco Use": l.tobaccoUse,
        "Beneficiary": l.beneficiaryName,
        "Beneficiary Relationship": l.beneficiaryRelationship,
        "Notes": l.notes,
        "Created": fmtDate(l.createdAt),
      };
    });

    const ws = XLSX.utils.json_to_sheet(data);
    // Auto-width columns
    const colWidths = Object.keys(data[0] ?? {}).map((k) => ({ wch: Math.max(k.length, 14) }));
    ws["!cols"] = colWidths;

    sendWorkbook(res as any, ws, "Leads", format, `leads_export_${Date.now()}`);
  } catch (err) {
    req.log.error({ err }, "Export leads failed");
    res.status(500).json({ error: "Export failed" });
  }
});

/**
 * GET /api/export/activities?format=csv|xlsx
 * Exports all lead activity events joined with lead names.
 */
router.get("/export/activities", async (req, res) => {
  try {
    const format = getFormat(req.query.format);
    const userId = req.userId!;
    const visibleIds = await getVisibleUserIds(userId);

    const visibleLeads = await db
      .select({ id: leads.id, name: leads.name, phone: leads.phone })
      .from(leads)
      .where(inArray(leads.userId, visibleIds));

    const leadIds = visibleLeads.map((l) => l.id);
    const leadNameMap = new Map(visibleLeads.map((l) => [l.id, l.name]));
    const leadPhoneMap = new Map(visibleLeads.map((l) => [l.id, l.phone]));

    if (leadIds.length === 0) {
      res.setHeader("Content-Type", "text/csv");
      res.setHeader("Content-Disposition", `attachment; filename="activities_export.csv"`);
      res.send("No activities found");
      return;
    }

    const activities = await db
      .select()
      .from(leadActivity)
      .where(inArray(leadActivity.leadId, leadIds))
      .orderBy(desc(leadActivity.createdAt));

    const agentRows = await db
      .select({ clerkUserId: users.clerkUserId, firstName: users.firstName, lastName: users.lastName })
      .from(users)
      .where(inArray(users.clerkUserId, visibleIds));
    const agentMap = new Map(agentRows.map((a) => [a.clerkUserId, `${a.firstName} ${a.lastName}`.trim()]));

    const data = activities.map((a) => ({
      "Date/Time": fmtDateTime(a.createdAt),
      "Lead Name": leadNameMap.get(a.leadId) ?? "",
      "Lead Phone": leadPhoneMap.get(a.leadId) ?? "",
      "Activity Type": a.type.replace(/_/g, " "),
      "Content": a.content ?? "",
      "Call Outcome": a.outcome ?? "",
      "Agent": a.userId ? (agentMap.get(a.userId) ?? "") : "",
      "Success": a.success ? "Yes" : "No",
    }));

    const ws = XLSX.utils.json_to_sheet(data);
    ws["!cols"] = Object.keys(data[0] ?? {}).map(() => ({ wch: 22 }));
    sendWorkbook(res as any, ws, "Activities", format, `activities_export_${Date.now()}`);
  } catch (err) {
    req.log.error({ err }, "Export activities failed");
    res.status(500).json({ error: "Export failed" });
  }
});

/**
 * GET /api/export/time?format=csv|xlsx
 * Exports time clock entries with duration calculation.
 */
router.get("/export/time", async (req, res) => {
  try {
    const format = getFormat(req.query.format);
    const userId = req.userId!;
    const visibleIds = await getVisibleUserIds(userId);

    const entries = await db
      .select()
      .from(timeEntries)
      .where(inArray(timeEntries.userId, visibleIds))
      .orderBy(desc(timeEntries.clockedIn));

    const agentRows = await db
      .select({ clerkUserId: users.clerkUserId, firstName: users.firstName, lastName: users.lastName })
      .from(users)
      .where(inArray(users.clerkUserId, visibleIds));
    const agentMap = new Map(agentRows.map((a) => [a.clerkUserId, `${a.firstName} ${a.lastName}`.trim()]));

    const data = entries.map((e) => {
      const duration = durationHours(e.clockedIn, e.clockedOut);
      const durationDecimal = e.clockedOut
        ? parseFloat(((e.clockedOut.getTime() - e.clockedIn.getTime()) / 3_600_000).toFixed(2))
        : "";
      return {
        "Date": fmtDate(e.clockedIn),
        "Clock In": fmtDateTime(e.clockedIn),
        "Clock Out": e.clockedOut ? fmtDateTime(e.clockedOut) : "Still clocked in",
        "Duration": duration,
        "Hours (decimal)": durationDecimal,
        "Agent": agentMap.get(e.userId) ?? "",
        "Note": e.note ?? "",
      };
    });

    const ws = XLSX.utils.json_to_sheet(data);
    ws["!cols"] = [
      { wch: 14 }, { wch: 22 }, { wch: 22 }, { wch: 12 }, { wch: 16 }, { wch: 20 }, { wch: 30 },
    ];
    sendWorkbook(res as any, ws, "Time Entries", format, `time_export_${Date.now()}`);
  } catch (err) {
    req.log.error({ err }, "Export time entries failed");
    res.status(500).json({ error: "Export failed" });
  }
});

/**
 * GET /api/export/summary?format=csv|xlsx
 * Exports a per-agent / overall summary: total leads, sold, cancelled,
 * total annual premium, close rate, total commission.
 */
router.get("/export/summary", async (req, res) => {
  try {
    const format = getFormat(req.query.format);
    const userId = req.userId!;
    const visibleIds = await getVisibleUserIds(userId);

    const allLeads = await db
      .select()
      .from(leads)
      .where(inArray(leads.userId, visibleIds));

    const agentRows = await db
      .select({
        clerkUserId: users.clerkUserId,
        firstName: users.firstName,
        lastName: users.lastName,
        commissionPercent: users.commissionPercent,
      })
      .from(users)
      .where(inArray(users.clerkUserId, visibleIds));

    const commissionMap = new Map(agentRows.map((a) => [a.clerkUserId, a.commissionPercent ?? 0]));
    const agentNameMap = new Map(agentRows.map((a) => [a.clerkUserId, `${a.firstName} ${a.lastName}`.trim()]));

    // Group by agent
    const byAgent = new Map<string, typeof allLeads>();
    for (const lead of allLeads) {
      const aid = lead.userId ?? "unknown";
      if (!byAgent.has(aid)) byAgent.set(aid, []);
      byAgent.get(aid)!.push(lead);
    }

    const rows: Record<string, string | number>[] = [];

    for (const [agentId, agentLeads] of byAgent.entries()) {
      const commission = commissionMap.get(agentId) ?? 0;
      const agentName = agentNameMap.get(agentId) ?? agentId;
      const totalLeads = agentLeads.length;
      const sold = agentLeads.filter((l) => l.status === "sold").length;
      const cancelled = agentLeads.filter((l) => l.status === "cancelled").length;
      const contacted = agentLeads.filter((l) => l.stage !== "New Lead").length;
      const closeRate = contacted > 0 ? parseFloat(((sold / contacted) * 100).toFixed(1)) : 0;
      const totalPremiumCents = agentLeads
        .filter((l) => l.status === "sold" && l.annualPremiumCents != null)
        .reduce((sum, l) => sum + (l.annualPremiumCents ?? 0), 0);
      const cancelledPremiumCents = agentLeads
        .filter((l) => l.status === "cancelled" && l.annualPremiumCents != null)
        .reduce((sum, l) => sum + (l.annualPremiumCents ?? 0), 0);
      const netPremiumCents = totalPremiumCents - cancelledPremiumCents;
      const commissionEarned = parseFloat(((netPremiumCents / 100) * (commission / 100)).toFixed(2));

      rows.push({
        "Agent": agentName,
        "Total Leads": totalLeads,
        "Contacted": contacted,
        "Closed (Sold)": sold,
        "Cancellations": cancelled,
        "Close Rate (%)": closeRate,
        "Gross Annual Premium ($)": parseFloat((totalPremiumCents / 100).toFixed(2)),
        "Cancelled Premium ($)": parseFloat((cancelledPremiumCents / 100).toFixed(2)),
        "Net Annual Premium ($)": parseFloat((netPremiumCents / 100).toFixed(2)),
        "Commission %": commission,
        "Est. Commission Earned ($)": commissionEarned,
      });
    }

    // Totals row
    if (rows.length > 1) {
      const totals: Record<string, string | number> = { "Agent": "TOTAL" };
      for (const key of Object.keys(rows[0]!)) {
        if (key === "Agent" || key === "Commission %" || key === "Close Rate (%)") continue;
        totals[key] = rows.reduce((sum, r) => sum + (Number(r[key]) || 0), 0);
      }
      const contacted = rows.reduce((sum, r) => sum + (Number(r["Contacted"]) || 0), 0);
      const sold = rows.reduce((sum, r) => sum + (Number(r["Closed (Sold)"]) || 0), 0);
      totals["Close Rate (%)"] = contacted > 0 ? parseFloat(((sold / contacted) * 100).toFixed(1)) : 0;
      totals["Commission %"] = "";
      rows.push(totals);
    }

    const ws = XLSX.utils.json_to_sheet(rows);
    ws["!cols"] = Object.keys(rows[0] ?? {}).map(() => ({ wch: 24 }));
    sendWorkbook(res as any, ws, "Summary", format, `summary_export_${Date.now()}`);
  } catch (err) {
    req.log.error({ err }, "Export summary failed");
    res.status(500).json({ error: "Export failed" });
  }
});

export default router;
