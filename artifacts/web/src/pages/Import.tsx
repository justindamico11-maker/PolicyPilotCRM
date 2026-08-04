import { useState, useRef } from "react";
import { Upload, Wand2, Check, AlertCircle, Sheet, Link as LinkIcon, ExternalLink, Sparkles, Clock } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";
import {
  useImportLeads,
  getListLeadsQueryKey,
  getGetPipelineStatsQueryKey,
  customFetch,
} from "@workspace/api-client-react";

const FIELDS = [
  "name",
  "firstName",
  "lastName",
  "phone",
  "address",
  "state",
  "age",
  "mortgageCompany",
  "loanAmount",
  "carrier",
  "productType",
  "annualPremium",
  "applicationDate",
  "notes",
  "skip",
] as const;
type FieldName = (typeof FIELDS)[number];

const FIELD_LABELS: Record<FieldName, string> = {
  name: "Full Name",
  firstName: "First Name",
  lastName: "Last Name",
  phone: "Phone",
  address: "Street Address",
  state: "State",
  age: "Age",
  mortgageCompany: "Mortgage Company",
  loanAmount: "Loan Amount",
  carrier: "Insurance Carrier",
  productType: "Product / Plan Type",
  annualPremium: "Annual Premium",
  applicationDate: "Application Date",
  notes: "Notes",
  skip: "Skip this column",
};

type Source = "file" | "sheets";

/**
 * Turn one raw spreadsheet row into the lead payload we'll POST to the
 * import endpoint, applying the user's column mapping.
 *
 * Special handling beyond a flat copy:
 *  - firstName + lastName are combined into `name` when no full-name
 *    column was mapped (so sheets with separate columns Just Work).
 *  - state is appended to address (", MI") so the lead's single
 *    address field shows the full thing.
 *  - Multiple columns mapped to the same field (e.g. two `notes`
 *    columns) are joined with " — " so nothing is silently dropped.
 */
function buildLead(
  row: string[],
  headers: string[],
  mapping: Record<string, FieldName>,
  batchFreshness: "fresh" | "aged",
): Record<string, string> {
  // Collect by target field so we can join duplicates.
  const buckets: Partial<Record<FieldName, string[]>> = {};
  headers.forEach((h, i) => {
    const field = mapping[h];
    const value = row[i];
    if (!field || field === "skip" || !value) return;
    (buckets[field] ??= []).push(value);
  });

  const join = (parts: string[] | undefined, sep: string) =>
    parts && parts.length ? parts.join(sep) : "";

  const lead: Record<string, string> = {};

  // ── Name: prefer explicit full name, else combine first + last ─────
  const fullName = join(buckets.name, " ");
  const firstName = join(buckets.firstName, " ");
  const lastName = join(buckets.lastName, " ");
  const combinedName = fullName || [firstName, lastName].filter(Boolean).join(" ");
  if (combinedName) lead.name = combinedName.trim();

  // ── Address: street + state ─────────────────────────────────────────
  const street = join(buckets.address, ", ");
  const state = join(buckets.state, " ");
  const fullAddress = [street, state].filter(Boolean).join(", ");
  if (fullAddress) lead.address = fullAddress.trim();

  // ── Notes: join every notes column with a divider ───────────────────
  const notes = join(buckets.notes, " — ");
  if (notes) lead.notes = notes;

  // ── Pass-through fields (last value wins if duplicated) ─────────────
  for (const f of [
    "phone",
    "age",
    "mortgageCompany",
    "loanAmount",
    "carrier",
    "productType",
    "annualPremium",
    "applicationDate",
  ] as const) {
    const v = buckets[f]?.[buckets[f]!.length - 1];
    if (v) lead[f] = v;
  }

  // Tag every row with the chosen freshness for this batch.
  lead.freshness = batchFreshness;
  return lead;
}

type ImportPageProps = {
  /** When true, render without the outer page wrapper/heading so it can
   *  live inside a dialog (e.g. the Pipeline "Import" modal). */
  embedded?: boolean;
  /** Called from the "View Pipeline" button on the success step. When
   *  embedded inside the Pipeline dialog this just closes the dialog
   *  instead of navigating away. */
  onDone?: () => void;
};

export default function ImportPage({ embedded = false, onDone }: ImportPageProps = {}) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);

  const [source, setSource] = useState<Source>("file");
  const [step, setStep] = useState<"upload" | "mapping" | "preview" | "done">("upload");
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<Record<string, FieldName>>({});
  const [imported, setImported] = useState(0);
  const [sheetsUrl, setSheetsUrl] = useState("");
  const [sheetsFetching, setSheetsFetching] = useState(false);
  const [totalRows, setTotalRows] = useState(0);
  // Applied to every lead in this batch. Defaults to "fresh".
  const [batchFreshness, setBatchFreshness] = useState<"fresh" | "aged">("fresh");

  const importMut = useImportLeads();
  // Tracks the in-flight AI column-mapping call so we can show a spinner
  // on both the file drop zone and the Google Sheets fetch button.
  const [aiMapping, setAiMapping] = useState(false);

  /**
   * Pull up to 5 non-empty sample values per column from the just-loaded
   * rows. We send these to /api/ai/map-columns alongside the headers so
   * the mapper can recognise opaque headers (e.g. a column literally
   * titled "s" containing "MOO IULE" / "AMERICO IULE") by their values
   * instead of just their text.
   */
  const collectSamples = (hdrs: string[], dataRows: string[][]): string[][] => {
    return hdrs.map((_, colIdx) => {
      const out: string[] = [];
      for (const row of dataRows) {
        const v = (row[colIdx] ?? "").toString().trim();
        if (v) out.push(v);
        if (out.length >= 5) break;
      }
      return out;
    });
  };

  const runAiMapping = async (hdrs: string[], dataRows: string[][]) => {
    setAiMapping(true);
    const samples = collectSamples(hdrs, dataRows);
    try {
      const res = await customFetch<{ mappings: { header: string; field: string }[] }>(
        "/api/ai/map-columns",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ headers: hdrs, samples }),
        }
      );
      const m: Record<string, FieldName> = {};
      for (const col of res.mappings ?? []) {
        m[col.header] = (FIELDS.includes(col.field as any) ? col.field : "skip") as FieldName;
      }
      // Make sure every header has an entry, even if the API skipped it.
      hdrs.forEach(h => { if (!(h in m)) m[h] = "skip"; });
      setMapping(m);
      setStep("mapping");
    } catch {
      const m: Record<string, FieldName> = {};
      hdrs.forEach(h => { m[h] = "skip"; });
      setMapping(m);
      setStep("mapping");
    } finally {
      setAiMapping(false);
    }
  };

  const parseFile = async (file: File) => {
    if (file.name.endsWith(".csv")) {
      const text = await file.text();
      const lines = text.trim().split("\n");
      const hdrs = lines[0].split(",").map(h => h.trim().replace(/^"|"$/g, ""));
      const dataRows = lines.slice(1).map(l => l.split(",").map(c => c.trim().replace(/^"|"$/g, "")));
      setHeaders(hdrs);
      const sliced = dataRows.slice(0, 500);
      setRows(sliced);
      setTotalRows(dataRows.length);
      return hdrs;
    } else {
      const XLSX = await import("xlsx");
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf);
      const ws = wb.Sheets[wb.SheetNames[0]];
      const data = XLSX.utils.sheet_to_json<string[]>(ws, { header: 1 }) as string[][];
      const hdrs = data[0].map(String);
      setHeaders(hdrs);
      const sliced = data.slice(1, 501) as string[][];
      setRows(sliced);
      setTotalRows(data.length - 1);
      return hdrs;
    }
  };

  const handleFile = async (file: File) => {
    const hdrs = await parseFile(file);
    // parseFile has already populated `rows` via setRows, but React state
    // updates are async — re-derive the rows synchronously from the file
    // so we can pass them into runAiMapping for sample-value detection.
    const samplesSource = await sniffRowsForSamples(file);
    runAiMapping(hdrs, samplesSource);
  };

  /** Re-read the file just to grab the first ~10 data rows for sampling. */
  const sniffRowsForSamples = async (file: File): Promise<string[][]> => {
    if (file.name.endsWith(".csv")) {
      const text = await file.text();
      const lines = text.trim().split("\n").slice(1, 11);
      return lines.map(l => l.split(",").map(c => c.trim().replace(/^"|"$/g, "")));
    }
    const XLSX = await import("xlsx");
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf);
    const ws = wb.Sheets[wb.SheetNames[0]];
    const data = XLSX.utils.sheet_to_json<string[]>(ws, { header: 1 }) as string[][];
    return data.slice(1, 11) as string[][];
  };

  const handleSheetsImport = async () => {
    if (!sheetsUrl.trim()) return;
    setSheetsFetching(true);
    try {
      const data = await customFetch<{ headers: string[]; rows: string[][]; total: number }>(
        "/api/import/sheets",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: sheetsUrl.trim() }),
        }
      );
      setHeaders(data.headers);
      setRows(data.rows);
      setTotalRows(data.total);
      runAiMapping(data.headers, data.rows);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to fetch sheet";
      toast({ title: msg, variant: "destructive" });
    } finally {
      setSheetsFetching(false);
    }
  };

  const doImport = () => {
    const leads = rows
      .filter(row => row.some(c => c))
      .map(row => buildLead(row, headers, mapping, batchFreshness))
      .filter(l => l.name && l.phone) as any[];

    importMut.mutate(
      { data: { leads } },
      {
        onSuccess: (r) => {
          setImported(r.imported);
          qc.invalidateQueries({ queryKey: getListLeadsQueryKey() });
          qc.invalidateQueries({ queryKey: getGetPipelineStatsQueryKey() });
          setStep("done");
          toast({ title: `Imported ${r.imported} leads` });
        },
        onError: () => toast({ title: "Import failed", variant: "destructive" }),
      }
    );
  };

  const resetUpload = () => {
    setStep("upload");
    setHeaders([]);
    setRows([]);
    setMapping({});
    setSheetsUrl("");
    setTotalRows(0);
    setBatchFreshness("fresh");
  };

  const previewLeads = rows.slice(0, 5).map(row =>
    buildLead(row, headers, mapping, batchFreshness)
  );

  const validCount = rows.filter(row => {
    const l = buildLead(row, headers, mapping, batchFreshness);
    return l.name && l.phone;
  }).length;

  const body = (
    <>
      {!embedded && (
        <div className="mb-6">
          <h1 className="text-xl font-bold text-foreground">Import Leads</h1>
          <p className="text-sm text-muted-foreground">Upload a file or paste a Google Sheets link — AI maps your columns automatically</p>
        </div>
      )}

      {/* Steps */}
      <div className="flex items-center gap-2 mb-8">
        {(["upload", "mapping", "preview", "done"] as const).map((s, i) => (
          <div key={s} className="flex items-center gap-2">
            <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold transition-colors ${
              step === s
                ? "bg-primary text-white"
                : ["upload","mapping","preview","done"].indexOf(s) < ["upload","mapping","preview","done"].indexOf(step)
                  ? "bg-green-500 text-white"
                  : "bg-muted text-muted-foreground"
            }`}>
              {["upload","mapping","preview","done"].indexOf(s) < ["upload","mapping","preview","done"].indexOf(step) ? "✓" : i + 1}
            </div>
            <span className="text-sm capitalize text-muted-foreground hidden sm:block">{s}</span>
            {i < 3 && <div className="w-8 h-px bg-border" />}
          </div>
        ))}
      </div>

      {/* Step: Upload */}
      {step === "upload" && (
        <div className="space-y-4">
          {/* Source toggle */}
          <div className="flex rounded-lg border bg-muted/30 p-1 gap-1">
            <button
              onClick={() => setSource("file")}
              className={`flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-md text-sm font-medium transition-colors ${
                source === "file" ? "bg-card shadow-sm text-foreground" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Upload className="w-4 h-4" />
              Upload File
            </button>
            <button
              onClick={() => setSource("sheets")}
              className={`flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-md text-sm font-medium transition-colors ${
                source === "sheets" ? "bg-card shadow-sm text-foreground" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Sheet className="w-4 h-4" />
              Google Sheets
            </button>
          </div>

          {/* File upload */}
          {source === "file" && (
            <div
              className="border-2 border-dashed border-border rounded-xl p-12 flex flex-col items-center gap-4 cursor-pointer hover:border-primary/50 transition-colors"
              onClick={() => fileRef.current?.click()}
              onDragOver={e => e.preventDefault()}
              onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) handleFile(f); }}
            >
              {aiMapping ? (
                <>
                  <Wand2 className="w-10 h-10 text-primary animate-pulse" />
                  <p className="text-sm text-muted-foreground">AI is mapping your columns...</p>
                </>
              ) : (
                <>
                  <Upload className="w-10 h-10 text-muted-foreground" />
                  <div className="text-center">
                    <p className="font-medium text-foreground">Drop your file here or click to browse</p>
                    <p className="text-sm text-muted-foreground mt-1">Supports Excel (.xlsx) and CSV files</p>
                  </div>
                </>
              )}
              <input ref={fileRef} type="file" className="hidden" accept=".xlsx,.xls,.csv" onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(f); }} />
            </div>
          )}

          {/* Google Sheets */}
          {source === "sheets" && (
            <div className="space-y-4">
              <div className="bg-green-50 border border-green-200 rounded-lg px-4 py-3 text-sm text-green-800">
                <p className="font-medium mb-1">How to share your Google Sheet:</p>
                <ol className="list-decimal list-inside space-y-1 text-green-700">
                  <li>Open your Google Sheet</li>
                  <li>Click <strong>Share</strong> → <strong>Change to anyone with the link</strong></li>
                  <li>Set permission to <strong>Viewer</strong>, then copy the link</li>
                  <li>Paste it below</li>
                </ol>
              </div>

              <div className="bg-card border rounded-xl p-5 space-y-4">
                <div>
                  <label className="text-sm font-medium text-foreground block mb-1.5">Google Sheets URL</label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <div className="relative flex-1">
                      <LinkIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                      <Input
                        className="pl-9 w-full"
                        placeholder="https://docs.google.com/spreadsheets/d/..."
                        value={sheetsUrl}
                        onChange={e => setSheetsUrl(e.target.value)}
                        onKeyDown={e => e.key === "Enter" && handleSheetsImport()}
                      />
                    </div>
                    <Button
                      onClick={handleSheetsImport}
                      disabled={sheetsFetching || aiMapping || !sheetsUrl.trim()}
                      className="w-full sm:w-auto"
                    >
                      {sheetsFetching || aiMapping ? (
                        <><Wand2 className="w-4 h-4 mr-2 animate-pulse" />{sheetsFetching ? "Fetching..." : "Mapping..."}</>
                      ) : (
                        "Fetch Sheet"
                      )}
                    </Button>
                  </div>
                </div>

                <div className="border-t pt-3">
                  <p className="text-xs text-muted-foreground">
                    Your sheet should have columns for name, phone number, address, mortgage company, and loan amount (in any order — AI will figure it out).
                  </p>
                </div>
              </div>

              <a
                href="https://docs.google.com/spreadsheets/create"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
              >
                <ExternalLink className="w-3 h-3" />
                Create a new Google Sheet
              </a>
            </div>
          )}
        </div>
      )}

      {/* Step: Column Mapping */}
      {step === "mapping" && (
        <div>
          <div className="bg-blue-50 border border-border rounded-lg px-4 py-3 mb-4 flex items-start gap-2">
            <Wand2 className="w-4 h-4 text-blue-600 flex-shrink-0 mt-0.5" />
            <p className="text-sm text-blue-700">
              AI has mapped your columns from{" "}
              {source === "sheets" ? "Google Sheets" : "your file"}.
              Review and adjust if needed.
            </p>
          </div>
          <div className="bg-card border rounded-xl divide-y mb-4">
            {headers.map(h => (
              <div key={h} className="flex items-center justify-between px-4 py-3">
                <span className="text-sm font-medium text-foreground">{h}</span>
                <Select value={mapping[h]} onValueChange={v => setMapping(p => ({ ...p, [h]: v as FieldName }))}>
                  <SelectTrigger className="w-44">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {FIELDS.map(f => <SelectItem key={f} value={f}>{FIELD_LABELS[f]}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            ))}
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={resetUpload}>Back</Button>
            <Button onClick={() => setStep("preview")} className="flex-1">Preview Import</Button>
          </div>
        </div>
      )}

      {/* Step: Preview */}
      {step === "preview" && (
        <div>
          <p className="text-sm text-muted-foreground mb-4">
            Showing first 5 rows · <strong>{validCount}</strong> of {totalRows} leads will be imported
            {totalRows > 500 && <span className="text-amber-600"> (capped at 500 rows)</span>}
          </p>
          {(() => {
            // Show every mapped field that has at least one value in the
            // preview rows. Name + Phone are always shown so the user can
            // spot missing-required-field rows.
            const optionalCols: { field: keyof typeof FIELD_LABELS; label: string }[] = [
              { field: "address", label: "Address" },
              { field: "carrier", label: "Carrier" },
              { field: "productType", label: "Product" },
              { field: "annualPremium", label: "Annual Premium" },
              { field: "applicationDate", label: "App Date" },
              { field: "mortgageCompany", label: "Mortgage Co." },
              { field: "loanAmount", label: "Loan" },
              { field: "notes", label: "Notes" },
            ];
            const visibleCols = optionalCols.filter(c =>
              previewLeads.some(l => (l as Record<string, string>)[c.field])
            );
            return (
              <div className="bg-card border rounded-xl overflow-hidden mb-4 overflow-x-auto">
                <table className="w-full text-sm whitespace-nowrap min-w-full">
                  <thead className="bg-muted/50">
                    <tr>
                      <th className="text-left px-3 py-2 text-xs text-muted-foreground font-medium">Name</th>
                      <th className="text-left px-3 py-2 text-xs text-muted-foreground font-medium">Phone</th>
                      {visibleCols.map(c => (
                        <th key={c.field} className="text-left px-3 py-2 text-xs text-muted-foreground font-medium whitespace-nowrap">{c.label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {previewLeads.map((l, i) => {
                      const row = l as Record<string, string>;
                      return (
                        <tr key={i} className={!l.name || !l.phone ? "bg-red-50" : ""}>
                          <td className="px-3 py-2 text-foreground">{l.name || <span className="text-red-500 text-xs">Missing</span>}</td>
                          <td className="px-3 py-2 text-muted-foreground">{l.phone || <span className="text-red-500 text-xs">Missing</span>}</td>
                          {visibleCols.map(c => (
                            <td key={c.field} className="px-3 py-2 text-muted-foreground max-w-[18rem] truncate" title={row[c.field] || ""}>
                              {row[c.field] || "—"}
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            );
          })()}
          {previewLeads.some(l => !l.name || !l.phone) && (
            <div className="flex items-center gap-2 text-sm text-red-600 mb-4">
              <AlertCircle className="w-4 h-4" />
              Rows missing name or phone will be skipped
            </div>
          )}

          {/* Freshness label — applied to every lead in this batch */}
          <div className="bg-card border rounded-xl p-4 mb-4">
            <div className="flex items-start justify-between gap-3 mb-3">
              <div>
                <p className="text-sm font-medium text-foreground">Label these leads as</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Tag the whole batch so you can filter fresh vs aged leads later. You can change individual leads any time.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setBatchFreshness("fresh")}
                className={`flex items-center gap-2 rounded-lg border px-3 py-2.5 text-left transition-colors ${
                  batchFreshness === "fresh"
                    ? "border-emerald-400 bg-emerald-50 ring-1 ring-emerald-200"
                    : "border-border bg-card hover:bg-muted/30"
                }`}
              >
                <Sparkles className={`w-4 h-4 ${batchFreshness === "fresh" ? "text-emerald-600" : "text-muted-foreground"}`} />
                <div className="flex-1 min-w-0">
                  <div className={`text-sm font-medium ${batchFreshness === "fresh" ? "text-emerald-700" : "text-foreground"}`}>
                    Fresh
                  </div>
                  <div className="text-[11px] text-muted-foreground">New leads, never contacted</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setBatchFreshness("aged")}
                className={`flex items-center gap-2 rounded-lg border px-3 py-2.5 text-left transition-colors ${
                  batchFreshness === "aged"
                    ? "border-amber-400 bg-amber-50 ring-1 ring-amber-200"
                    : "border-border bg-card hover:bg-muted/30"
                }`}
              >
                <Clock className={`w-4 h-4 ${batchFreshness === "aged" ? "text-amber-600" : "text-muted-foreground"}`} />
                <div className="flex-1 min-w-0">
                  <div className={`text-sm font-medium ${batchFreshness === "aged" ? "text-amber-700" : "text-foreground"}`}>
                    Aged
                  </div>
                  <div className="text-[11px] text-muted-foreground">Older lists, may have been worked</div>
                </div>
              </button>
            </div>
          </div>

          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setStep("mapping")}>Back</Button>
            <Button onClick={doImport} disabled={importMut.isPending || validCount === 0} className="flex-1">
              {importMut.isPending ? "Importing..." : `Import ${validCount} ${batchFreshness === "fresh" ? "Fresh" : "Aged"} Leads`}
            </Button>
          </div>
        </div>
      )}

      {/* Step: Done */}
      {step === "done" && (
        <div className="text-center py-12">
          <div className="w-16 h-16 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-4">
            <Check className="w-8 h-8 text-green-600" />
          </div>
          <h2 className="text-xl font-bold text-foreground mb-2">Import Complete!</h2>
          <p className="text-muted-foreground mb-6">{imported} leads imported successfully</p>
          <div className="flex gap-2 justify-center">
            <Button variant="outline" onClick={resetUpload}>
              Import Another
            </Button>
            <Button onClick={() => (onDone ? onDone() : (window.location.href = "/pipeline"))}>
              View Pipeline
            </Button>
          </div>
        </div>
      )}
    </>
  );

  if (embedded) return body;
  return <div className="max-w-3xl mx-auto px-6 py-6">{body}</div>;
}
