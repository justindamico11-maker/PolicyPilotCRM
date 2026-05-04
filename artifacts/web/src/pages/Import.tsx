import { useState, useRef } from "react";
import { Upload, Wand2, Check, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";
import {
  useMapColumns,
  useImportLeads,
  getListLeadsQueryKey,
  getGetPipelineStatsQueryKey,
} from "@workspace/api-client-react";

const FIELDS = ["name", "phone", "address", "mortgageCompany", "loanAmount", "skip"] as const;
type FieldName = (typeof FIELDS)[number];

const FIELD_LABELS: Record<FieldName, string> = {
  name: "Full Name",
  phone: "Phone",
  address: "Address",
  mortgageCompany: "Mortgage Company",
  loanAmount: "Loan Amount",
  skip: "Skip this column",
};

export default function ImportPage() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<"upload" | "mapping" | "preview" | "done">("upload");
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<string[][]>([]);
  const [mapping, setMapping] = useState<Record<string, FieldName>>({});
  const [imported, setImported] = useState(0);

  const mapMut = useMapColumns();
  const importMut = useImportLeads();

  const parseFile = async (file: File) => {
    if (file.name.endsWith(".csv")) {
      const text = await file.text();
      const lines = text.trim().split("\n");
      const hdrs = lines[0].split(",").map(h => h.trim().replace(/^"|"$/g, ""));
      const dataRows = lines.slice(1).map(l => l.split(",").map(c => c.trim().replace(/^"|"$/g, "")));
      setHeaders(hdrs);
      setRows(dataRows.slice(0, 100));
      return hdrs;
    } else {
      const XLSX = await import("xlsx");
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf);
      const ws = wb.Sheets[wb.SheetNames[0]];
      const data = XLSX.utils.sheet_to_json<string[]>(ws, { header: 1 }) as string[][];
      const hdrs = data[0].map(String);
      setHeaders(hdrs);
      setRows(data.slice(1, 101) as string[][]);
      return hdrs;
    }
  };

  const handleFile = async (file: File) => {
    const hdrs = await parseFile(file);
    // AI map columns
    mapMut.mutate(
      { data: { headers: hdrs } },
      {
        onSuccess: (res) => {
          const m: Record<string, FieldName> = {};
          for (const col of res.mappings) {
            m[col.header] = (FIELDS.includes(col.field as any) ? col.field : "skip") as FieldName;
          }
          setMapping(m);
          setStep("mapping");
        },
        onError: () => {
          const m: Record<string, FieldName> = {};
          hdrs.forEach(h => { m[h] = "skip"; });
          setMapping(m);
          setStep("mapping");
        },
      }
    );
  };

  const doImport = () => {
    const leads = rows
      .filter(row => row.some(c => c))
      .map(row => {
        const lead: Record<string, string> = {};
        headers.forEach((h, i) => {
          const field = mapping[h];
          if (field && field !== "skip" && row[i]) lead[field] = row[i];
        });
        return lead;
      })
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

  const previewLeads = rows.slice(0, 5).map(row => {
    const lead: Record<string, string> = {};
    headers.forEach((h, i) => {
      const field = mapping[h];
      if (field && field !== "skip" && row[i]) lead[field] = row[i];
    });
    return lead;
  });

  return (
    <div className="max-w-3xl mx-auto px-6 py-6">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-foreground">Import Leads</h1>
        <p className="text-sm text-muted-foreground">Upload an Excel or CSV file — AI will map your columns automatically</p>
      </div>

      {/* Steps */}
      <div className="flex items-center gap-2 mb-8">
        {(["upload", "mapping", "preview", "done"] as const).map((s, i) => (
          <div key={s} className="flex items-center gap-2">
            <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${
              step === s ? "bg-primary text-white" : s < step ? "bg-green-500 text-white" : "bg-muted text-muted-foreground"
            }`}>
              {["upload", "mapping", "preview"].indexOf(s) < ["upload", "mapping", "preview", "done"].indexOf(step) ? "✓" : i + 1}
            </div>
            <span className="text-sm capitalize text-muted-foreground hidden sm:block">{s}</span>
            {i < 3 && <div className="w-8 h-px bg-border" />}
          </div>
        ))}
      </div>

      {/* Step: Upload */}
      {step === "upload" && (
        <div
          className="border-2 border-dashed border-border rounded-xl p-12 flex flex-col items-center gap-4 cursor-pointer hover:border-primary/50 transition-colors"
          onClick={() => fileRef.current?.click()}
          onDragOver={e => e.preventDefault()}
          onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) handleFile(f); }}
        >
          {mapMut.isPending ? (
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

      {/* Step: Column Mapping */}
      {step === "mapping" && (
        <div>
          <div className="bg-blue-50 border border-blue-200 rounded-lg px-4 py-3 mb-4 flex items-start gap-2">
            <Wand2 className="w-4 h-4 text-blue-600 flex-shrink-0 mt-0.5" />
            <p className="text-sm text-blue-700">AI has mapped your columns. Review and adjust if needed.</p>
          </div>
          <div className="bg-white border rounded-xl divide-y mb-4">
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
            <Button variant="outline" onClick={() => setStep("upload")}>Back</Button>
            <Button onClick={() => setStep("preview")} className="flex-1">Preview Import</Button>
          </div>
        </div>
      )}

      {/* Step: Preview */}
      {step === "preview" && (
        <div>
          <p className="text-sm text-muted-foreground mb-4">
            Showing first 5 of {rows.length} rows · {rows.filter(r => r.some(c => c)).length} total leads will be imported
          </p>
          <div className="bg-white border rounded-xl overflow-hidden mb-4">
            <table className="w-full text-sm">
              <thead className="bg-muted/50">
                <tr>
                  {["Name", "Phone", "Address", "Company", "Loan"].map(h => (
                    <th key={h} className="text-left px-3 py-2 text-xs text-muted-foreground font-medium">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {previewLeads.map((l, i) => (
                  <tr key={i} className={!l.name || !l.phone ? "bg-red-50" : ""}>
                    <td className="px-3 py-2 text-foreground">{l.name || <span className="text-red-500 text-xs">Missing</span>}</td>
                    <td className="px-3 py-2 text-muted-foreground">{l.phone || <span className="text-red-500 text-xs">Missing</span>}</td>
                    <td className="px-3 py-2 text-muted-foreground">{l.address ?? "—"}</td>
                    <td className="px-3 py-2 text-muted-foreground">{l.mortgageCompany ?? "—"}</td>
                    <td className="px-3 py-2 text-muted-foreground">{l.loanAmount ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {previewLeads.some(l => !l.name || !l.phone) && (
            <div className="flex items-center gap-2 text-sm text-red-600 mb-4">
              <AlertCircle className="w-4 h-4" />
              Rows missing name or phone will be skipped
            </div>
          )}
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setStep("mapping")}>Back</Button>
            <Button onClick={doImport} disabled={importMut.isPending} className="flex-1">
              {importMut.isPending ? "Importing..." : `Import ${rows.filter(r => r.some(c => c)).length} Leads`}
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
            <Button variant="outline" onClick={() => { setStep("upload"); setHeaders([]); setRows([]); setMapping({}); }}>
              Import Another File
            </Button>
            <Button onClick={() => window.location.href = "/"}>View Pipeline</Button>
          </div>
        </div>
      )}
    </div>
  );
}
