import { useState, useEffect } from "react";
import { Users, Mail, Trash2, UserPlus, Crown, Check, X, Pencil, LogOut as LeaveIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { customFetch } from "@workspace/api-client-react";

type TeamRow = { id: string; name: string; ownerId: string; overridePercent: number; createdAt: string };
type MemberRow = {
  id: number;
  teamId: string;
  userId: string;
  email: string;
  role: "owner" | "member";
  joinedAt: string;
};
type InvitationRow = {
  id: number;
  teamId: string;
  teamName: string;
  email: string;
  invitedBy: string;
  status: "pending" | "accepted" | "declined";
  createdAt: string;
};
type TeamData = {
  myEmail: string;
  teams: TeamRow[];
  members: MemberRow[];
  invitations: InvitationRow[];
};

const TEAMS_KEY = ["teams"] as const;

export default function TeamPage() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [newTeamName, setNewTeamName] = useState("");
  const [inviteEmail, setInviteEmail] = useState<Record<string, string>>({});

  const { data, isLoading } = useQuery<TeamData>({
    queryKey: TEAMS_KEY,
    queryFn: () => customFetch("/api/teams"),
  });

  const invalidate = () => qc.invalidateQueries({ queryKey: TEAMS_KEY });
  const invalidateAll = () => {
    invalidate();
    qc.invalidateQueries({ queryKey: ["leads"] });
    qc.invalidateQueries({ queryKey: ["appointments"] });
    qc.invalidateQueries({ queryKey: ["pipelineStats"] });
  };

  const createTeam = useMutation({
    mutationFn: (name: string) =>
      customFetch("/api/teams", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      }),
    onSuccess: () => {
      toast({ title: "Team created!" });
      setNewTeamName("");
      invalidateAll();
    },
    onError: (e: Error) =>
      toast({ title: "Failed to create team", description: e.message, variant: "destructive" }),
  });

  const inviteMember = useMutation({
    mutationFn: ({ teamId, email }: { teamId: string; email: string }) =>
      customFetch(`/api/teams/${teamId}/invite`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      }),
    onSuccess: (_d, vars) => {
      toast({ title: `Invitation sent to ${vars.email}` });
      setInviteEmail((p) => ({ ...p, [vars.teamId]: "" }));
      invalidate();
    },
    onError: (e: Error) =>
      toast({ title: "Invite failed", description: e.message, variant: "destructive" }),
  });

  const acceptInvite = useMutation({
    mutationFn: (id: number) =>
      customFetch(`/api/teams/invitations/${id}/accept`, { method: "POST" }),
    onSuccess: () => {
      toast({ title: "Joined the team!" });
      invalidateAll();
    },
    onError: (e: Error) =>
      toast({ title: "Failed to join", description: e.message, variant: "destructive" }),
  });

  const declineInvite = useMutation({
    mutationFn: (id: number) =>
      customFetch(`/api/teams/invitations/${id}/decline`, { method: "POST" }),
    onSuccess: () => {
      toast({ title: "Invitation declined" });
      invalidate();
    },
  });

  const removeMember = useMutation({
    mutationFn: ({ teamId, userId }: { teamId: string; userId: string }) =>
      customFetch(`/api/teams/${teamId}/members/${userId}`, { method: "DELETE" }),
    onSuccess: () => {
      toast({ title: "Member removed" });
      invalidateAll();
    },
    onError: (e: Error) =>
      toast({ title: "Failed to remove", description: e.message, variant: "destructive" }),
  });

  // Owner-only: edit the override % for the team. PATCHes
  // /api/teams/:id and refreshes the team list + the home dashboard
  // so the new % shows up immediately. Note: this only affects sales
  // made *after* the edit — past lead_overrides rows snapshot the %
  // at sale time so historical earnings aren't rewritten.
  const updateOverride = useMutation({
    mutationFn: ({ teamId, overridePercent }: { teamId: string; overridePercent: number }) =>
      customFetch(`/api/teams/${teamId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ overridePercent }),
      }),
    onSuccess: () => {
      toast({ title: "Override % updated" });
      invalidate();
      qc.invalidateQueries({ queryKey: ["/api/dashboard/sales"] });
    },
    onError: (e: Error) =>
      toast({ title: "Failed to save override", description: e.message, variant: "destructive" }),
  });

  const deleteTeam = useMutation({
    mutationFn: (teamId: string) =>
      customFetch(`/api/teams/${teamId}`, { method: "DELETE" }),
    onSuccess: () => {
      toast({ title: "Team deleted" });
      invalidateAll();
    },
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64 text-muted-foreground text-sm">
        Loading...
      </div>
    );
  }

  const teams = data?.teams ?? [];
  const members = data?.members ?? [];
  const invitations = data?.invitations ?? [];
  const myUserId =
    members.find((m) => m.email === data?.myEmail)?.userId ?? "";

  return (
    <div className="max-w-2xl mx-auto px-6 py-6">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-foreground flex items-center gap-2">
          <Users className="w-5 h-5" />
          Team
        </h1>
        <p className="text-sm text-muted-foreground">
          Share leads, appointments and notes with your teammates.
        </p>
      </div>

      {/* Pending invitations */}
      {invitations.length > 0 && (
        <div className="bg-blue-50 border border-border rounded-xl p-4 mb-6">
          <h2 className="text-sm font-semibold text-blue-900 mb-3">
            You have {invitations.length} pending invitation{invitations.length === 1 ? "" : "s"}
          </h2>
          {invitations.map((inv) => (
            <div
              key={inv.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between bg-card rounded-lg p-3 border border-border mb-2 last:mb-0 gap-3 sm:gap-0"
            >
              <div>
                <p className="text-sm font-medium">{inv.teamName || "A team"}</p>
                <p className="text-xs text-muted-foreground">
                  Invited {new Date(inv.createdAt).toLocaleDateString()}
                </p>
              </div>
              <div className="flex flex-wrap sm:flex-nowrap gap-2 mt-2 sm:mt-0">
                <Button
                  size="sm"
                  onClick={() => acceptInvite.mutate(inv.id)}
                  disabled={acceptInvite.isPending}
                  className="flex-1 sm:flex-none"
                >
                  <Check className="w-3 h-3 mr-1" />
                  Accept
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => declineInvite.mutate(inv.id)}
                  disabled={declineInvite.isPending}
                  className="flex-1 sm:flex-none"
                >
                  <X className="w-3 h-3 mr-1" />
                  Decline
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Create new team */}
      {teams.length === 0 && (
        <div className="bg-card border rounded-xl p-4 mb-6">
          <h2 className="text-sm font-semibold text-foreground mb-1">Create your team</h2>
          <p className="text-xs text-muted-foreground mb-3">
            Give your team a name. You can invite teammates after.
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <Input
              placeholder="e.g. The A-Team"
              value={newTeamName}
              onChange={(e) => setNewTeamName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && newTeamName.trim()) {
                  createTeam.mutate(newTeamName.trim());
                }
              }}
              className="w-full"
            />
            <Button
              onClick={() => createTeam.mutate(newTeamName.trim())}
              disabled={!newTeamName.trim() || createTeam.isPending}
            >
              {createTeam.isPending ? "Creating..." : "Create"}
            </Button>
          </div>
        </div>
      )}

      {/* Existing teams */}
      {teams.map((team) => {
        const isOwner = team.ownerId === myUserId;
        const teamMembers = members.filter((m) => m.teamId === team.id);
        return (
          <div key={team.id} className="bg-card border rounded-xl p-4 mb-4">
            <div className="flex items-center justify-between mb-1">
              <h2 className="text-base font-semibold text-foreground">{team.name}</h2>
              {isOwner ? (
                <span className="text-xs px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 flex items-center gap-1">
                  <Crown className="w-3 h-3" />
                  Owner
                </span>
              ) : (
                <span className="text-xs px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                  Member
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground mb-4">
              {teamMembers.length} member{teamMembers.length === 1 ? "" : "s"}
            </p>

            {/* Member list */}
            <div className="space-y-2 mb-4">
              {teamMembers.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between bg-muted/40 rounded-lg p-2.5"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-7 h-7 rounded-full bg-primary/10 flex items-center justify-center text-xs font-bold text-primary flex-shrink-0">
                      {m.email[0]?.toUpperCase() ?? "?"}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">{m.email}</p>
                      <p className="text-xs text-muted-foreground">
                        {m.role === "owner" ? "Owner" : "Member"}
                      </p>
                    </div>
                  </div>
                  {/* Owner can remove anyone except themselves; member can leave */}
                  {((isOwner && m.userId !== team.ownerId) ||
                    (!isOwner && m.userId === myUserId)) && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        const isSelf = m.userId === myUserId;
                        const msg = isSelf
                          ? `Leave team "${team.name}"?`
                          : `Remove ${m.email} from the team?`;
                        if (!confirm(msg)) return;
                        removeMember.mutate({ teamId: team.id, userId: m.userId });
                      }}
                    >
                      {m.userId === myUserId ? (
                        <LeaveIcon className="w-4 h-4 text-muted-foreground" />
                      ) : (
                        <Trash2 className="w-4 h-4 text-destructive" />
                      )}
                    </Button>
                  )}
                </div>
              ))}
            </div>

            {/* Override % editor (owner only). When a teammate marks a
                lead Sold, the owner automatically receives this % of the
                annual premium as override income on the home dashboard. */}
            {isOwner && (
              <OverrideEditor
                team={team}
                onSave={(pct) => updateOverride.mutate({ teamId: team.id, overridePercent: pct })}
                saving={updateOverride.isPending}
              />
            )}

            {/* Invite (owner only) */}
            {isOwner && (
              <div>
                <Label className="text-xs text-muted-foreground mb-1 block">
                  Invite a teammate by email
                </Label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1 w-full">
                    <Mail className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                    <Input
                      type="email"
                      placeholder="teammate@example.com"
                      className="pl-9"
                      value={inviteEmail[team.id] ?? ""}
                      onChange={(e) =>
                        setInviteEmail((p) => ({ ...p, [team.id]: e.target.value }))
                      }
                      onKeyDown={(e) => {
                        const email = (inviteEmail[team.id] ?? "").trim();
                        if (e.key === "Enter" && email) {
                          inviteMember.mutate({ teamId: team.id, email });
                        }
                      }}
                    />
                  </div>
                  <Button
                    onClick={() => {
                      const email = (inviteEmail[team.id] ?? "").trim();
                      if (email) inviteMember.mutate({ teamId: team.id, email });
                    }}
                    disabled={inviteMember.isPending || !(inviteEmail[team.id] ?? "").trim()}
                  >
                    <UserPlus className="w-4 h-4 mr-1" />
                    Invite
                  </Button>
                </div>
              </div>
            )}

            {isOwner && (
              <div className="mt-4 pt-4 border-t">
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-destructive hover:text-destructive hover:bg-destructive/10"
                  onClick={() => {
                    if (confirm(`Permanently delete team "${team.name}"? Members will lose shared access.`)) {
                      deleteTeam.mutate(team.id);
                    }
                  }}
                >
                  <Trash2 className="w-3.5 h-3.5 mr-1" />
                  Delete team
                </Button>
              </div>
            )}
          </div>
        );
      })}

      {/* (kept here so the function ends right below) */}
      {/* Empty hint when not in any team */}
      {teams.length === 0 && invitations.length === 0 && (
        <p className="text-center text-xs text-muted-foreground mt-6">
          Create a team above and invite teammates by email. Once they accept,
          you'll all share the same leads, appointments, and notes.
        </p>
      )}
    </div>
  );
}

/**
 * Inline editor for a team's override %. Renders a friendly read-only
 * display (e.g. "10% override on every member sale") with an Edit
 * button that swaps in a number input + Save/Cancel. Validates 0-100
 * client-side; the server re-validates.
 */
function OverrideEditor({
  team,
  onSave,
  saving,
}: {
  team: TeamRow;
  onSave: (pct: number) => void;
  saving: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(String(team.overridePercent ?? 0));

  // Re-sync the draft if the team's override % changes from the
  // server (e.g. another tab edited it) and we're not actively
  // typing.
  useEffect(() => {
    if (!editing) setDraft(String(team.overridePercent ?? 0));
  }, [team.overridePercent, editing]);

  const commit = () => {
    const n = Number(draft);
    if (!Number.isFinite(n) || n < 0 || n > 100) {
      // Defer to the server toast on bad input by short-circuiting
      // here — keep the UI consistent with the existing patterns.
      return;
    }
    onSave(n);
    setEditing(false);
  };

  return (
    <div className="mb-4 bg-violet-50/60 border border-violet-200 rounded-lg p-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-violet-900 uppercase tracking-wide">
            Owner override
          </p>
          <p className="text-xs text-violet-900/80 mt-0.5">
            You earn this % of every annual premium your teammates sell.
            New % only affects future sales.
          </p>
        </div>
        {editing ? (
          <div className="flex items-center gap-1.5 flex-shrink-0">
            <div className="relative">
              <Input
                type="number"
                min={0}
                max={100}
                step={0.5}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                disabled={saving}
                className="w-24 pr-7 h-9"
                data-testid={`override-input-${team.id}`}
              />
              <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground pointer-events-none">
                %
              </span>
            </div>
            <Button size="sm" onClick={commit} disabled={saving} data-testid={`override-save-${team.id}`}>
              <Check className="w-4 h-4" />
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setEditing(false);
                setDraft(String(team.overridePercent ?? 0));
              }}
              disabled={saving}
            >
              <X className="w-4 h-4" />
            </Button>
          </div>
        ) : (
          <div className="flex items-center gap-2 flex-shrink-0">
            <span
              className="text-2xl font-bold text-violet-700 tabular-nums"
              data-testid={`override-value-${team.id}`}
            >
              {team.overridePercent ?? 0}%
            </span>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setEditing(true)}
              data-testid={`override-edit-${team.id}`}
            >
              <Pencil className="w-3.5 h-3.5 mr-1" />
              Edit
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
