import { useEffect, useRef, useState } from "react";
import { Search, X, Loader2, ArrowLeft } from "lucide-react";
import { useListLeads, getListLeadsQueryKey } from "@workspace/api-client-react";
import { cn } from "@/lib/utils";
import { useLeadOverlay } from "@/lib/lead-overlay";

/**
 * Global lead lookup — lives in the dashboard header. The agent often
 * gets a callback knowing only one detail (a phone number, a policy
 * number, the client's name, or the last 4 of their SSN). This bar
 * lets them jump straight to the lead from anywhere on the dashboard
 * without having to open the full pipeline page first.
 *
 * UX:
 * - 250ms debounce so we don't fire a query on every keystroke.
 * - Results render in a floating dropdown directly below the input.
 * - Clicking a result navigates to /leads/:id and closes the panel.
 * - Escape clears, Enter on the first result navigates.
 * - Input only fires the query when there are 2+ characters so we
 *   don't hammer the API on a single accidental keystroke.
 */
export default function GlobalLeadSearch() {
  const { openLead } = useLeadOverlay();
  const [open, setOpen] = useState(false);
  const [mobileExpanded, setMobileExpanded] = useState(false);
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const mobileInputRef = useRef<HTMLInputElement>(null);

  // Debounce so we don't fire the API on every keystroke.
  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 250);
    return () => clearTimeout(t);
  }, [query]);

  // Close the dropdown on outside click — keeps the rest of the
  // dashboard interactive without a click-trap.
  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  const enabled = debounced.length >= 2;
  const { data: leads = [], isFetching } = useListLeads(
    enabled ? { search: debounced } : undefined,
    {
      query: {
        enabled,
        // Keep results around briefly so reopening the dropdown after a
        // quick mouse-out feels instant.
        staleTime: 15_000,
        queryKey: getListLeadsQueryKey(enabled ? { search: debounced } : undefined),
      },
    },
  );

  const results = leads.slice(0, 8);

  const go = (id: string) => {
    setQuery("");
    setDebounced("");
    setOpen(false);
    setMobileExpanded(false);
    inputRef.current?.blur();
    mobileInputRef.current?.blur();
    // Open the lead profile as an overlay on top of the current
    // page rather than navigating away. The agent can dismiss it
    // and continue exactly where they were.
    openLead(id);
  };

  const handleKeyDown = (e: React.KeyboardEvent, ref: React.RefObject<HTMLInputElement | null>) => {
    if (e.key === "Escape") {
      setQuery("");
      setOpen(false);
      ref.current?.blur();
    } else if (e.key === "Enter" && results[0]) {
      go(results[0].id);
    }
  };

  const clearSearch = (ref: React.RefObject<HTMLInputElement | null>) => {
    setQuery("");
    setDebounced("");
    ref.current?.focus();
  };

  return (
    <>
      <button
        type="button"
        className="md:hidden p-1.5 text-white/80 hover:text-white"
        onClick={() => setMobileExpanded(true)}
        aria-label="Open search"
      >
        <Search className="w-5 h-5" />
      </button>

      <div ref={wrapRef} className="relative w-full sm:w-72 hidden md:block">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => handleKeyDown(e, inputRef)}
          placeholder="Search name, phone, policy #, last 4 SSN…"
          className={cn(
            "w-full h-9 pl-9 pr-9 text-sm rounded-md border bg-card transition-colors",
            "placeholder:text-muted-foreground/70",
            "hover:border-violet-500 dark:hover:border-violet-400",
            "focus:outline-none focus:ring-2 focus:ring-ring focus:border-transparent",
          )}
          data-testid="global-lead-search"
          data-tour="global-search"
          autoComplete="off"
        />
        {query && (
          <button
            type="button"
            onClick={() => clearSearch(inputRef)}
            className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground"
            aria-label="Clear search"
          >
            {isFetching ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <X className="w-3.5 h-3.5" />
            )}
          </button>
        )}

        {open && enabled && (
          <div
            className="absolute z-50 mt-1 w-full sm:w-[28rem] right-0 sm:left-0 sm:right-auto rounded-md border bg-popover shadow-lg overflow-hidden"
            data-testid="global-lead-search-results"
          >
            {results.length === 0 ? (
              <div className="px-3 py-4 text-xs text-muted-foreground text-center">
                {isFetching ? "Searching…" : "No leads match that search."}
              </div>
            ) : (
              <ul className="max-h-80 overflow-y-auto divide-y">
                {results.map((l) => (
                  <li key={l.id}>
                    <button
                      type="button"
                      onClick={() => go(l.id)}
                      className="w-full text-left px-3 py-2.5 hover:bg-accent transition-colors flex items-center justify-between gap-3"
                      data-testid={`global-lead-search-result-${l.id}`}
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium truncate">{l.name}</p>
                        <p className="text-[11px] text-muted-foreground truncate">
                          {[l.phone, l.policyNumber, l.ssnLast4 ? `SSN •${l.ssnLast4}` : null]
                            .filter(Boolean)
                            .join(" · ") || l.address || "No contact info"}
                        </p>
                      </div>
                      <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-muted text-muted-foreground flex-shrink-0">
                        {l.stage}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {mobileExpanded && (
        <div className="fixed inset-0 z-[60] bg-background md:hidden flex flex-col animate-in fade-in zoom-in-95 duration-200">
          <div className="flex items-center gap-2 p-3 border-b">
            <button type="button" onClick={() => setMobileExpanded(false)} className="p-2 text-muted-foreground hover:text-foreground">
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="relative flex-1">
              <input
                ref={mobileInputRef}
                autoFocus
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setOpen(true);
                }}
                onKeyDown={(e) => handleKeyDown(e, mobileInputRef)}
                data-testid="global-lead-search-mobile"
                placeholder="Search leads..."
                className="w-full h-10 px-3 text-base rounded-md border bg-card focus:outline-none focus:ring-2 focus:ring-ring focus:border-transparent"
                autoComplete="off"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => clearSearch(mobileInputRef)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-muted-foreground hover:text-foreground"
                >
                  {isFetching ? <Loader2 className="w-4 h-4 animate-spin" /> : <X className="w-4 h-4" />}
                </button>
              )}
            </div>
          </div>
          
          <div className="flex-1 overflow-y-auto">
            {enabled ? (
              results.length === 0 ? (
                <div className="px-4 py-8 text-sm text-muted-foreground text-center">
                  {isFetching ? "Searching…" : "No leads match that search."}
                </div>
              ) : (
                <ul className="divide-y border-b">
                  {results.map((l) => (
                    <li key={l.id}>
                      <button
                        type="button"
                        onClick={() => go(l.id)}
                        data-testid={`global-lead-search-result-${l.id}`}
                        className="w-full text-left px-4 py-3 hover:bg-accent transition-colors flex flex-col gap-1"
                      >
                        <div className="flex justify-between items-start gap-2">
                          <p className="text-base font-medium truncate text-foreground">{l.name}</p>
                          <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-muted text-muted-foreground flex-shrink-0 mt-0.5">
                            {l.stage}
                          </span>
                        </div>
                        <p className="text-xs text-muted-foreground truncate">
                          {[l.phone, l.policyNumber, l.ssnLast4 ? `SSN •${l.ssnLast4}` : null]
                            .filter(Boolean)
                            .join(" · ") || l.address || "No contact info"}
                        </p>
                      </button>
                    </li>
                  ))}
                </ul>
              )
            ) : (
              <div className="px-4 py-8 text-sm text-muted-foreground text-center">
                Type at least 2 characters to search.
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
