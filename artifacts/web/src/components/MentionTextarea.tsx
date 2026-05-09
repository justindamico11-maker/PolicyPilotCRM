import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Textarea } from "@/components/ui/textarea";
import { searchUsers, type UserProfile } from "@/lib/api-users";
import { cn } from "@/lib/utils";

type Props = {
  value: string;
  onChange: (value: string) => void;
  /** Clerk userIds of teammates the author has tagged. */
  mentionedUserIds: string[];
  onMentionedUserIdsChange: (ids: string[]) => void;
  onSubmit?: () => void;
  placeholder?: string;
  rows?: number;
  className?: string;
  disabled?: boolean;
};

/** True when `@displayName` appears in `text` as a complete `@`-led token. */
function textContainsMention(text: string, displayName: string): boolean {
  if (!displayName) return false;
  // Find every `@<displayName>` occurrence and require the char before `@`
  // is start-of-string / whitespace, and the char after the name is not a
  // word/space char extension (so "@Jane" doesn't match "@Janet").
  const escaped = displayName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(?:^|\\s)@${escaped}(?=\\s|$|[^\\w])`, "u");
  return re.test(text);
}

/** Returns the active `@query` token immediately before the cursor, or null. */
function activeMentionQuery(text: string, cursor: number): { start: number; query: string } | null {
  // Walk backwards from the cursor until we hit `@`, whitespace, or BOL.
  let i = cursor - 1;
  while (i >= 0) {
    const ch = text[i]!;
    if (ch === "@") {
      const before = i === 0 ? " " : text[i - 1]!;
      // The `@` only counts as a mention trigger if it's at the start of a
      // word (start of string, after whitespace, or after a newline).
      if (before === " " || before === "\n" || before === "\t" || i === 0) {
        return { start: i, query: text.slice(i + 1, cursor) };
      }
      return null;
    }
    if (ch === " " || ch === "\n" || ch === "\t") return null;
    if (cursor - i > 30) return null; // bail on very long tokens
    i--;
  }
  return null;
}

export default function MentionTextarea({
  value,
  onChange,
  mentionedUserIds,
  onMentionedUserIdsChange,
  onSubmit,
  placeholder,
  rows = 2,
  className,
  disabled,
}: Props) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [mention, setMention] = useState<{ start: number; query: string } | null>(null);
  const [highlight, setHighlight] = useState(0);
  // Remember the display-name we inserted for each tracked mention id so we
  // can drop ids whose @-token has since been deleted from the text.
  const nameByIdRef = useRef<Map<string, string>>(new Map());

  // Search teammates whenever the active mention query changes.
  const { data: suggestions = [] } = useQuery<UserProfile[]>({
    queryKey: ["mention-search", mention?.query ?? ""],
    queryFn: () => searchUsers(mention?.query ?? ""),
    enabled: mention !== null,
    staleTime: 10_000,
  });

  // Reset highlight when the suggestion list changes shape.
  useEffect(() => {
    setHighlight(0);
  }, [suggestions.length, mention?.query]);

  const updateMentionFromCursor = () => {
    const el = ref.current;
    if (!el) return;
    const cursor = el.selectionStart ?? value.length;
    setMention(activeMentionQuery(value, cursor));
  };

  const insertMention = (user: UserProfile) => {
    const el = ref.current;
    if (!el || !mention) return;
    const cursor = el.selectionStart ?? value.length;
    const before = value.slice(0, mention.start);
    const after = value.slice(cursor);
    const inserted = `@${user.displayName} `;
    const next = before + inserted + after;
    nameByIdRef.current.set(user.id, user.displayName);
    onChange(next);
    if (!mentionedUserIds.includes(user.id)) {
      onMentionedUserIdsChange([...mentionedUserIds, user.id]);
    }
    setMention(null);
    // Re-position the caret right after the inserted mention.
    const nextCursor = before.length + inserted.length;
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(nextCursor, nextCursor);
    });
  };

  /**
   * After the text changes, drop any tracked mention id whose `@displayName`
   * token is no longer in the text. This keeps the parent's mention list in
   * sync when the user backspaces over a mention.
   */
  const reconcileMentions = (nextValue: string) => {
    if (mentionedUserIds.length === 0) return;
    const surviving = mentionedUserIds.filter((id) => {
      const name = nameByIdRef.current.get(id);
      if (!name) return true; // unknown name → leave it alone, parent owns it
      return textContainsMention(nextValue, name);
    });
    if (surviving.length !== mentionedUserIds.length) {
      // Forget the names of dropped ids so we don't leak them across edits.
      for (const id of mentionedUserIds) {
        if (!surviving.includes(id)) nameByIdRef.current.delete(id);
      }
      onMentionedUserIdsChange(surviving);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (mention && suggestions.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setHighlight((h) => (h + 1) % suggestions.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setHighlight((h) => (h - 1 + suggestions.length) % suggestions.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        insertMention(suggestions[highlight]!);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setMention(null);
        return;
      }
    }
    // Plain Enter submits the note. Shift+Enter (or Cmd/Ctrl+Enter)
    // inserts a newline so multi-line notes are still possible.
    if (e.key === "Enter" && !e.shiftKey && onSubmit && value.trim()) {
      e.preventDefault();
      onSubmit();
    }
  };

  return (
    <div className="relative flex-1">
      <Textarea
        ref={ref}
        value={value}
        onChange={(e) => {
          const next = e.target.value;
          onChange(next);
          reconcileMentions(next);
          // Re-evaluate the active mention on the next tick so cursor is updated.
          requestAnimationFrame(updateMentionFromCursor);
        }}
        onKeyUp={updateMentionFromCursor}
        onClick={updateMentionFromCursor}
        onBlur={() => {
          // Delay so a mousedown on a suggestion can fire first.
          setTimeout(() => setMention(null), 150);
        }}
        onKeyDown={handleKeyDown}
        rows={rows}
        placeholder={placeholder}
        disabled={disabled}
        className={cn("resize-none text-sm border-2 border-violet-300/60 dark:border-violet-400/30 focus-visible:border-violet-400 dark:focus-visible:border-violet-400/60", className)}
      />
      {mention && suggestions.length > 0 && (
        <div className="absolute z-50 left-0 bottom-full mb-1 w-72 max-h-60 overflow-y-auto bg-popover text-popover-foreground border border-border rounded-lg shadow-md py-1">
          {suggestions.map((u, i) => (
            <button
              type="button"
              key={u.id}
              onMouseDown={(e) => {
                e.preventDefault(); // keep textarea focus
                insertMention(u);
              }}
              onMouseEnter={() => setHighlight(i)}
              className={cn(
                "w-full text-left px-3 py-2 flex items-center gap-2 transition-colors",
                i === highlight ? "bg-accent text-accent-foreground" : "hover:bg-accent/50",
              )}
            >
              <span className="w-6 h-6 rounded-full bg-primary/15 flex items-center justify-center text-[11px] font-bold text-primary flex-shrink-0">
                {(u.firstName[0] ?? u.email[0] ?? "?").toUpperCase()}
              </span>
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-medium truncate">{u.displayName}</span>
                <span className="block text-xs text-muted-foreground truncate">{u.email}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
