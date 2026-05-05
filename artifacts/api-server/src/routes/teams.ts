import { Router } from "express";
import { eq, and, inArray } from "drizzle-orm";
import { db, teams, teamMembers, teamInvitations } from "@workspace/db";
import { randomUUID } from "crypto";
import { getUserEmail, normalizeEmail } from "../lib/team";

const router = Router();

function serializeTeam(t: typeof teams.$inferSelect) {
  return { ...t, createdAt: t.createdAt.toISOString() };
}

function serializeMember(m: typeof teamMembers.$inferSelect) {
  return { ...m, joinedAt: m.joinedAt.toISOString() };
}

function serializeInvitation(i: typeof teamInvitations.$inferSelect) {
  return { ...i, createdAt: i.createdAt.toISOString() };
}

// List teams I'm a member of, plus pending invitations addressed to me
router.get("/teams", async (req, res) => {
  try {
    const userId = req.userId!;
    const myEmail = await getUserEmail(userId);

    const memberships = await db
      .select()
      .from(teamMembers)
      .where(eq(teamMembers.userId, userId));

    const teamIds = memberships.map((m) => m.teamId);
    const myTeams = teamIds.length
      ? await db.select().from(teams).where(inArray(teams.id, teamIds))
      : [];

    const allMembers = teamIds.length
      ? await db
          .select()
          .from(teamMembers)
          .where(inArray(teamMembers.teamId, teamIds))
      : [];

    const pendingInvitations = myEmail
      ? await db
          .select()
          .from(teamInvitations)
          .where(
            and(
              eq(teamInvitations.email, myEmail),
              eq(teamInvitations.status, "pending"),
            ),
          )
      : [];

    // Hydrate invitations with team name
    const invitedTeamIds = pendingInvitations.map((i) => i.teamId);
    const invitedTeams = invitedTeamIds.length
      ? await db.select().from(teams).where(inArray(teams.id, invitedTeamIds))
      : [];
    const teamNameById = new Map(invitedTeams.map((t) => [t.id, t.name]));

    res.json({
      myEmail,
      teams: myTeams.map(serializeTeam),
      members: allMembers.map(serializeMember),
      invitations: pendingInvitations.map((i) => ({
        ...serializeInvitation(i),
        teamName: teamNameById.get(i.teamId) ?? "",
      })),
    });
  } catch (err) {
    req.log.error({ err }, "Failed to list teams");
    res.status(500).json({ error: "Failed to list teams" });
  }
});

// Create a new team (requester becomes owner)
router.post("/teams", async (req, res) => {
  try {
    const userId = req.userId!;
    const name = String(req.body?.name ?? "").trim();
    if (!name) {
      res.status(400).json({ error: "Team name is required" });
      return;
    }

    const myEmail = await getUserEmail(userId);
    const id = randomUUID();
    const [team] = await db
      .insert(teams)
      .values({ id, name, ownerId: userId })
      .returning();

    await db.insert(teamMembers).values({
      teamId: id,
      userId,
      email: myEmail,
      role: "owner",
    });

    res.status(201).json(serializeTeam(team));
  } catch (err) {
    req.log.error({ err }, "Failed to create team");
    res.status(500).json({ error: "Failed to create team" });
  }
});

// Invite by email (only owner)
router.post("/teams/:teamId/invite", async (req, res) => {
  try {
    const userId = req.userId!;
    const teamId = req.params.teamId;
    const email = normalizeEmail(String(req.body?.email ?? ""));
    if (!email || !email.includes("@")) {
      res.status(400).json({ error: "Valid email is required" });
      return;
    }

    const [team] = await db.select().from(teams).where(eq(teams.id, teamId));
    if (!team || team.ownerId !== userId) {
      res.status(403).json({ error: "Only the team owner can invite members" });
      return;
    }

    // Reject if already a member
    const [existingMember] = await db
      .select()
      .from(teamMembers)
      .where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.email, email)));
    if (existingMember) {
      res.status(400).json({ error: "That person is already a team member" });
      return;
    }

    // Reject duplicate pending invite
    const [existingInvite] = await db
      .select()
      .from(teamInvitations)
      .where(
        and(
          eq(teamInvitations.teamId, teamId),
          eq(teamInvitations.email, email),
          eq(teamInvitations.status, "pending"),
        ),
      );
    if (existingInvite) {
      res.status(400).json({ error: "An invitation is already pending for that email" });
      return;
    }

    const [invite] = await db
      .insert(teamInvitations)
      .values({ teamId, email, invitedBy: userId, status: "pending" })
      .returning();

    res.status(201).json(serializeInvitation(invite));
  } catch (err) {
    req.log.error({ err }, "Failed to send invitation");
    res.status(500).json({ error: "Failed to send invitation" });
  }
});

// Accept invitation (must match my email)
router.post("/teams/invitations/:id/accept", async (req, res) => {
  try {
    const userId = req.userId!;
    const inviteId = Number(req.params.id);
    if (!Number.isFinite(inviteId)) {
      res.status(400).json({ error: "Invalid invitation id" });
      return;
    }

    const myEmail = await getUserEmail(userId);
    if (!myEmail) {
      res.status(400).json({ error: "Could not determine your email" });
      return;
    }

    const [invite] = await db
      .select()
      .from(teamInvitations)
      .where(eq(teamInvitations.id, inviteId));
    if (!invite) {
      res.status(404).json({ error: "Invitation not found" });
      return;
    }
    if (invite.email !== myEmail) {
      res.status(403).json({ error: "This invitation is for a different email address" });
      return;
    }
    // Idempotent: if already a member, just mark invite accepted and succeed
    const [existingMember] = await db
      .select({ id: teamMembers.id })
      .from(teamMembers)
      .where(
        and(
          eq(teamMembers.teamId, invite.teamId),
          eq(teamMembers.userId, userId),
        ),
      );
    if (!existingMember) {
      await db.insert(teamMembers).values({
        teamId: invite.teamId,
        userId,
        email: myEmail,
        role: "member",
      }).onConflictDoNothing();
    }
    if (invite.status !== "accepted") {
      await db
        .update(teamInvitations)
        .set({ status: "accepted" })
        .where(eq(teamInvitations.id, inviteId));
    }

    res.json({ success: true, teamId: invite.teamId });
  } catch (err) {
    req.log.error({ err }, "Failed to accept invitation");
    res.status(500).json({ error: "Failed to accept invitation" });
  }
});

// Decline invitation
router.post("/teams/invitations/:id/decline", async (req, res) => {
  try {
    const userId = req.userId!;
    const inviteId = Number(req.params.id);
    if (!Number.isFinite(inviteId)) {
      res.status(400).json({ error: "Invalid invitation id" });
      return;
    }
    const myEmail = await getUserEmail(userId);
    const [invite] = await db
      .select()
      .from(teamInvitations)
      .where(eq(teamInvitations.id, inviteId));
    if (!invite || invite.email !== myEmail) {
      res.status(404).json({ error: "Invitation not found" });
      return;
    }
    await db
      .update(teamInvitations)
      .set({ status: "declined" })
      .where(eq(teamInvitations.id, inviteId));
    res.json({ success: true });
  } catch (err) {
    req.log.error({ err }, "Failed to decline invitation");
    res.status(500).json({ error: "Failed to decline invitation" });
  }
});

// Remove a member (owner removes anyone, member removes only self)
router.delete("/teams/:teamId/members/:memberUserId", async (req, res) => {
  try {
    const userId = req.userId!;
    const { teamId, memberUserId } = req.params;

    const [team] = await db.select().from(teams).where(eq(teams.id, teamId));
    if (!team) {
      res.status(404).json({ error: "Team not found" });
      return;
    }

    const isOwner = team.ownerId === userId;
    const isSelfLeave = memberUserId === userId;
    if (!isOwner && !isSelfLeave) {
      res.status(403).json({ error: "Only the owner can remove other members" });
      return;
    }
    if (memberUserId === team.ownerId) {
      res.status(400).json({ error: "The team owner cannot be removed" });
      return;
    }

    await db
      .delete(teamMembers)
      .where(
        and(
          eq(teamMembers.teamId, teamId),
          eq(teamMembers.userId, memberUserId),
        ),
      );
    res.json({ success: true });
  } catch (err) {
    req.log.error({ err }, "Failed to remove member");
    res.status(500).json({ error: "Failed to remove member" });
  }
});

// Update team settings (owner only). Currently the editable fields
// are the team `name` and the `overridePercent` — the % of every
// member's sale that the owner earns as override income. New
// override % only affects future sales (existing lead_overrides
// rows snapshot the % at sale time).
router.patch("/teams/:teamId", async (req, res) => {
  try {
    const userId = req.userId!;
    const { teamId } = req.params;
    const [team] = await db.select().from(teams).where(eq(teams.id, teamId));
    if (!team) { res.status(404).json({ error: "Team not found" }); return; }
    if (team.ownerId !== userId) {
      res.status(403).json({ error: "Only the owner can edit the team" }); return;
    }

    const update: Partial<typeof teams.$inferInsert> = {};
    if (typeof req.body?.name === "string") {
      const name = req.body.name.trim();
      if (!name) { res.status(400).json({ error: "Team name cannot be empty" }); return; }
      update.name = name;
    }
    if (req.body?.overridePercent !== undefined) {
      const pct = Number(req.body.overridePercent);
      if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
        res.status(400).json({ error: "overridePercent must be between 0 and 100" });
        return;
      }
      update.overridePercent = pct;
    }
    if (Object.keys(update).length === 0) {
      res.json(serializeTeam(team));
      return;
    }
    const [updated] = await db
      .update(teams)
      .set(update)
      .where(eq(teams.id, teamId))
      .returning();
    res.json(serializeTeam(updated));
  } catch (err) {
    req.log.error({ err }, "Failed to update team");
    res.status(500).json({ error: "Failed to update team" });
  }
});

// Delete team (owner only) — also removes members and invitations
router.delete("/teams/:teamId", async (req, res) => {
  try {
    const userId = req.userId!;
    const { teamId } = req.params;
    const [team] = await db.select().from(teams).where(eq(teams.id, teamId));
    if (!team) {
      res.status(404).json({ error: "Team not found" });
      return;
    }
    if (team.ownerId !== userId) {
      res.status(403).json({ error: "Only the owner can delete the team" });
      return;
    }
    await db.delete(teamMembers).where(eq(teamMembers.teamId, teamId));
    await db.delete(teamInvitations).where(eq(teamInvitations.teamId, teamId));
    await db.delete(teams).where(eq(teams.id, teamId));
    res.json({ success: true });
  } catch (err) {
    req.log.error({ err }, "Failed to delete team");
    res.status(500).json({ error: "Failed to delete team" });
  }
});

export default router;
