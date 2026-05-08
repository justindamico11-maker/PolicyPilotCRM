import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Bell, AtSign, MessageSquare, Check, BellRing } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  fetchNotifications,
  fetchUnreadCount,
  markAllRead,
  markRead,
  type Notification,
} from "@/lib/api-notifications";

const POLL_MS = 25_000;

function formatRelative(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
}

export default function NotificationBell() {
  const [, navigate] = useLocation();
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const qc = useQueryClient();

  // Lightweight unread count poll runs even when the dropdown is closed.
  const { data: unread } = useQuery({
    queryKey: ["notifications", "unread-count"],
    queryFn: fetchUnreadCount,
    refetchInterval: POLL_MS,
    refetchIntervalInBackground: false,
  });

  // Full list only loads when the user opens the dropdown.
  const { data: notifications = [], isFetching } = useQuery<Notification[]>({
    queryKey: ["notifications", "list"],
    queryFn: fetchNotifications,
    enabled: open,
    refetchInterval: open ? POLL_MS : false,
  });

  const markOne = useMutation({
    mutationFn: (id: number) => markRead(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["notifications"] });
    },
  });

  const markAll = useMutation({
    mutationFn: () => markAllRead(),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }),
  });

  // Close on outside click.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrapperRef.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [open]);

  const unreadCount = unread?.count ?? 0;
  const hasUnread = unreadCount > 0;

  const handleClick = (n: Notification) => {
    if (!n.readAt) markOne.mutate(n.id);
    if (n.leadId) navigate(`/leads/${n.leadId}`);
    setOpen(false);
  };

  return (
    <div className="relative" ref={wrapperRef} data-tour="notifications">
      <button
        type="button"
        aria-label={hasUnread ? `${unreadCount} unread notifications` : "Notifications"}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "relative w-9 h-9 rounded-lg flex items-center justify-center transition-colors border",
          "bg-violet-500/10 border-violet-500/40 text-violet-600 dark:text-violet-300",
          "hover:bg-violet-500/20 hover:border-violet-500/60",
          open && "bg-violet-500/20 border-violet-500/60",
        )}
      >
        <Bell className="w-4 h-4" />
        {hasUnread && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-500 text-[10px] font-bold text-white flex items-center justify-center leading-none">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute z-50 left-0 top-full mt-2 w-80 max-h-96 overflow-hidden bg-popover text-popover-foreground border border-border rounded-lg shadow-xl flex flex-col">
          <div className="flex items-center justify-between px-3 py-2 border-b border-border">
            <span className="text-sm font-semibold">Notifications</span>
            {hasUnread && (
              <button
                type="button"
                onClick={() => markAll.mutate()}
                disabled={markAll.isPending}
                className="text-[11px] text-primary hover:underline flex items-center gap-1"
              >
                <Check className="w-3 h-3" />
                Mark all read
              </button>
            )}
          </div>
          <div className="overflow-y-auto flex-1">
            {isFetching && notifications.length === 0 ? (
              <p className="text-xs text-muted-foreground text-center py-6">Loading...</p>
            ) : notifications.length === 0 ? (
              <p className="text-xs text-muted-foreground text-center py-6">
                You're all caught up.
              </p>
            ) : (
              <ul>
                {notifications.map((n) => {
                  const Icon =
                    n.type === "mention" ? AtSign :
                    n.type === "task_due" ? BellRing :
                    MessageSquare;
                  const iconBg =
                    n.type === "mention" ? "bg-primary/15 text-primary" :
                    n.type === "task_due" ? "bg-amber-500/15 text-amber-600" :
                    "bg-emerald-500/15 text-emerald-600";
                  const isUnread = !n.readAt;
                  return (
                    <li key={n.id}>
                      <button
                        type="button"
                        onClick={() => handleClick(n)}
                        className={cn(
                          "w-full text-left px-3 py-2.5 flex gap-2.5 border-b border-border/50 last:border-b-0 transition-colors",
                          isUnread ? "bg-primary/5 hover:bg-primary/10" : "hover:bg-accent/50",
                        )}
                      >
                        <span
                          className={cn(
                            "w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0",
                            iconBg,
                          )}
                        >
                          <Icon className="w-3.5 h-3.5" />
                        </span>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <p
                              className={cn(
                                "text-xs truncate",
                                isUnread ? "font-semibold text-foreground" : "text-foreground",
                              )}
                            >
                              {n.title}
                            </p>
                            {isUnread && (
                              <span className="w-1.5 h-1.5 rounded-full bg-primary flex-shrink-0" />
                            )}
                          </div>
                          {n.body && (
                            <p className="text-xs text-muted-foreground truncate mt-0.5">
                              {n.body}
                            </p>
                          )}
                          <p className="text-[10px] text-muted-foreground/70 mt-0.5">
                            {formatRelative(n.createdAt)}
                          </p>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
