import { Router } from "express";
import { and, desc, eq, gte, inArray, isNotNull, lt, or, sql } from "drizzle-orm";
import { db, leads, leadActivity, leadSpend, timeEntries, users } from "@workspace/db";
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

/**
 * GET /api/export/dashboard?format=csv|xlsx&start=ISO&end=ISO&windowLabel=...
 *
 * Snapshot of every metric the home dashboard shows for the given
 * window: sales (sold/cancelled/net premium/your cut/retention/close
 * rate), outreach activity (calls by outcome, texts, contact rate,
 * appt set rate), and lead spend (cost, leads added, cost-per-lead,
 * ROI).
 *
 * Window resolution mirrors /api/dashboard/sales:
 *   - If both `start` and `end` ISO query params are provided, that
 *     [start, end) window is used verbatim.
 *   - Otherwise we default to the current calendar month.
 *
 * Output is a two-column "Metric / Value" sheet so the snapshot reads
 * top-to-bottom like the dashboard itself, rather than per-row data.
 */
router.get("/export/dashboard", async (req, res) => {
  try {
    const format = getFormat(req.query.format);
    const userId = req.userId!;
    const visibleIds = await getVisibleUserIds(userId);

    // Resolve [start, end). Default to the current calendar month so a
    // bare GET still returns something meaningful.
    const startRaw = typeof req.query.start === "string" ? req.query.start : null;
    const endRaw = typeof req.query.end === "string" ? req.query.end : null;
    let start: Date;
    let end: Date;
    if (startRaw && endRaw) {
      const s = new Date(startRaw);
      const e = new Date(endRaw);
      if (isNaN(s.getTime()) || isNaN(e.getTime()) || e <= s) {
        res.status(400).json({ error: "Invalid start/end window" });
        return;
      }
      start = s;
      end = e;
    } else {
      const now = new Date();
      start = new Date(now.getFullYear(), now.getMonth(), 1);
      end = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    }
    const windowLabel =
      typeof req.query.windowLabel === "string" && req.query.windowLabel.length > 0
        ? req.query.windowLabel
        : `${fmtDate(start)} – ${fmtDate(new Date(end.getTime() - 1))}`;

    // The agent's commission rate, used for "Your cut" — same field
    // the home dashboard reads.
    const [me] = await db
      .select({ commissionPercent: users.commissionPercent })
      .from(users)
      .where(eq(users.clerkUserId, userId));
    const commissionPercent = me?.commissionPercent ?? 0;

    // Sold/cancelled rows in the window — single scan, bucket in JS.
    const dealRows = await db
      .select({
        annualPremiumCents: leads.annualPremiumCents,
        soldAt: leads.soldAt,
        cancelledAt: leads.cancelledAt,
      })
      .from(leads)
      .where(
        and(
          isNotNull(leads.userId),
          inArray(leads.userId, visibleIds),
          or(
            and(gte(leads.soldAt, start), lt(leads.soldAt, end)),
            and(gte(leads.cancelledAt, start), lt(leads.cancelledAt, end)),
          ),
        ),
      );
    let soldCount = 0;
    let cancelledCount = 0;
    let soldPremiumCents = 0;
    let cancelledPremiumCents = 0;
    for (const r of dealRows) {
      const cents = r.annualPremiumCents ?? 0;
      if (r.soldAt && r.soldAt >= start && r.soldAt < end) {
        soldCount += 1;
        soldPremiumCents += cents;
      }
      if (r.cancelledAt && r.cancelledAt >= start && r.cancelledAt < end) {
        cancelledCount += 1;
        cancelledPremiumCents += cents;
      }
    }
    const netPremium = (soldPremiumCents - cancelledPremiumCents) / 100;
    const yourCut = (netPremium * commissionPercent) / 100;
    const avgPolicy = soldCount > 0 ? soldPremiumCents / 100 / soldCount : 0;
    const retentionRate =
      soldCount + cancelledCount > 0
        ? (soldCount / (soldCount + cancelledCount)) * 100
        : 0;

    // Outbound calls + texts in the window. Same shape as
    // /api/dashboard/activity so the export mirrors what's on screen.
    const callRows = await db
      .select({ outcome: leadActivity.outcome })
      .from(leadActivity)
      .innerJoin(leads, eq(leads.id, leadActivity.leadId))
      .where(
        and(
          isNotNull(leads.userId),
          inArray(leads.userId, visibleIds),
          eq(leadActivity.type, "call_out"),
          gte(leadActivity.createdAt, start),
          lt(leadActivity.createdAt, end),
        ),
      );
    let callsContacted = 0;
    let callsVoicemail = 0;
    let callsNoAnswer = 0;
    let callsApptSet = 0;
    let callsWrongNumber = 0;
    let callsUntagged = 0;
    for (const r of callRows) {
      switch (r.outcome) {
        case "contacted": callsContacted += 1; break;
        case "voicemail": callsVoicemail += 1; break;
        case "no_answer": callsNoAnswer += 1; break;
        case "appointment_set": callsApptSet += 1; break;
        case "wrong_number": callsWrongNumber += 1; break;
        default: callsUntagged += 1;
      }
    }
    const callsTotal = callRows.length;

    const [textsSentRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(leadActivity)
      .innerJoin(leads, eq(leads.id, leadActivity.leadId))
      .where(
        and(
          isNotNull(leads.userId),
          inArray(leads.userId, visibleIds),
          eq(leadActivity.type, "sms_out"),
          gte(leadActivity.createdAt, start),
          lt(leadActivity.createdAt, end),
        ),
      );
    const textsSent = Number(textsSentRow?.count ?? 0);

    const contactedLeadsRows = await db
      .selectDistinct({ leadId: leadActivity.leadId })
      .from(leadActivity)
      .innerJoin(leads, eq(leads.id, leadActivity.leadId))
      .where(
        and(
          isNotNull(leads.userId),
          inArray(leads.userId, visibleIds),
          inArray(leadActivity.type, ["call_out", "sms_out"]),
          gte(leadActivity.createdAt, start),
          lt(leadActivity.createdAt, end),
        ),
      );
    const leadsContacted = contactedLeadsRows.length;
    const contactRate = callsTotal > 0 ? (callsContacted / callsTotal) * 100 : 0;
    const apptSetRate = callsTotal > 0 ? (callsApptSet / callsTotal) * 100 : 0;
    const closeRate = leadsContacted > 0 ? (soldCount / leadsContacted) * 100 : 0;

    // Lead spend — sum of weekly rows whose week overlaps the window,
    // prorated by overlap. Mirrors /api/dashboard/activity exactly.
    const [leadsAddedRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(leads)
      .where(
        and(
          isNotNull(leads.userId),
          inArray(leads.userId, visibleIds),
          gte(leads.createdAt, start),
          lt(leads.createdAt, end),
        ),
      );
    const autoLeadsAdded = Number(leadsAddedRow?.count ?? 0);

    const spendRows = await db
      .select({
        weekStart: leadSpend.weekStart,
        amountCents: leadSpend.amountCents,
        leadsCount: leadSpend.leadsCount,
      })
      .from(leadSpend)
      .where(
        and(
          eq(leadSpend.userId, userId),
          lt(leadSpend.weekStart, end),
          sql`${leadSpend.weekStart} + interval '7 days' > ${start}`,
        ),
      );
    const MS_PER_DAY = 24 * 60 * 60 * 1000;
    let spendCents = 0;
    let manualLeadsProrated = 0;
    let anyManual = false;
    for (const r of spendRows) {
      const weekEnd = new Date(r.weekStart.getTime() + 7 * MS_PER_DAY);
      const overlapStart = r.weekStart < start ? start : r.weekStart;
      const overlapEnd = weekEnd > end ? end : weekEnd;
      const overlapMs = overlapEnd.getTime() - overlapStart.getTime();
      if (overlapMs <= 0) continue;
      const f = overlapMs / (7 * MS_PER_DAY);
      spendCents += (r.amountCents ?? 0) * f;
      if (typeof r.leadsCount === "number") {
        anyManual = true;
        manualLeadsProrated += r.leadsCount * f;
      }
    }
    const leadSpendDollars = spendCents / 100;
    const leadsAdded = anyManual
      ? Math.round(manualLeadsProrated)
      : autoLeadsAdded;
    const costPerLead = leadsAdded > 0 ? leadSpendDollars / leadsAdded : 0;
    // ROI = profit ÷ spend, expressed as a percentage. Profit = your cut
    // minus what you paid for leads. Same definition the dashboard uses.
    const leadSpendRoi =
      leadSpendDollars > 0 ? ((yourCut - leadSpendDollars) / leadSpendDollars) * 100 : 0;

    // Rows are intentionally laid out section-by-section (sales, then
    // outreach, then lead spend) so the spreadsheet reads like the
    // dashboard top-to-bottom. Blank rows act as section separators.
    const r2 = (n: number) => parseFloat(n.toFixed(2));
    const r1 = (n: number) => parseFloat(n.toFixed(1));
    const rows: Array<{ Metric: string; Value: string | number }> = [
      { Metric: "Window", Value: windowLabel },
      { Metric: "", Value: "" },

      { Metric: "— Sales —", Value: "" },
      { Metric: "Sold deals", Value: soldCount },
      { Metric: "Sold premium ($)", Value: r2(soldPremiumCents / 100) },
      { Metric: "Cancellations", Value: cancelledCount },
      { Metric: "Cancelled premium ($)", Value: r2(cancelledPremiumCents / 100) },
      { Metric: "Net annual premium ($)", Value: r2(netPremium) },
      { Metric: "Avg policy ($)", Value: r2(avgPolicy) },
      { Metric: "Retention rate (%)", Value: r1(retentionRate) },
      { Metric: "Close rate (%)", Value: r1(closeRate) },
      { Metric: "Commission rate (%)", Value: commissionPercent },
      { Metric: "Your cut ($)", Value: r2(yourCut) },
      { Metric: "", Value: "" },

      { Metric: "— Outreach —", Value: "" },
      { Metric: "Calls (total)", Value: callsTotal },
      { Metric: "  Contacted", Value: callsContacted },
      { Metric: "  Voicemail", Value: callsVoicemail },
      { Metric: "  No answer", Value: callsNoAnswer },
      { Metric: "  Appointment set", Value: callsApptSet },
      { Metric: "  Wrong number", Value: callsWrongNumber },
      { Metric: "  Untagged", Value: callsUntagged },
      { Metric: "Texts sent", Value: textsSent },
      { Metric: "Leads contacted (distinct)", Value: leadsContacted },
      { Metric: "Contact rate (%)", Value: r1(contactRate) },
      { Metric: "Appt set rate (%)", Value: r1(apptSetRate) },
      { Metric: "", Value: "" },

      { Metric: "— Lead spend —", Value: "" },
      { Metric: "Lead spend ($)", Value: r2(leadSpendDollars) },
      { Metric: "Leads added", Value: leadsAdded },
      { Metric: "Cost per lead ($)", Value: r2(costPerLead) },
      { Metric: "Lead spend ROI (%)", Value: r1(leadSpendRoi) },
    ];

    const ws = XLSX.utils.json_to_sheet(rows);
    ws["!cols"] = [{ wch: 32 }, { wch: 22 }];
    sendWorkbook(res as any, ws, "Dashboard", format, `dashboard_snapshot_${Date.now()}`);
  } catch (err) {
    req.log.error({ err }, "Export dashboard failed");
    res.status(500).json({ error: "Export failed" });
  }
});

export default router;
