/**
 * PROGRAM FAVORITES (2026-12-27).
 *
 * Scott: "add a favorites tab to it, a little heart that athletes and coaches can toggle, and a
 * way to search and filter for them."
 *
 * A favorite is one person's own mark on a program they can already see in their library. It is
 * never shared: a staff-mate, a coach or an athlete does not see somebody else's hearts, and it
 * changes nothing about the program. A person may only mark a program their own library lists,
 * so a guessed id marks nothing and reveals nothing. The row goes when the person or the program
 * is deleted.
 */
import type { Express, Request } from "express";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { programFavorites, skillProgramFavorites } from "@shared/schema";
import { db } from "./db";
import { requireRole } from "./auth";
import { storage } from "./storage";

function currentUser(req: Request) {
  return req.user as { id: number; role: string };
}

export async function favoriteProgramIdsFor(userId: number): Promise<number[]> {
  const rows = await db
    .select({ programId: programFavorites.programId })
    .from(programFavorites)
    .where(eq(programFavorites.userId, userId));
  return rows.map((r) => r.programId);
}

/** Marks or unmarks a program. `library` is the set of program ids the person's own library
 * lists (the route reads it with the person's own id): only those may be marked, so a guessed id
 * marks nothing and learns nothing. Taking a heart off needs no such check. */
export async function setProgramFavorite(
  userId: number,
  programId: number,
  favorite: boolean,
  library: ReadonlySet<number>,
): Promise<"ok" | "not_in_library"> {
  if (!favorite) {
    await db
      .delete(programFavorites)
      .where(and(eq(programFavorites.userId, userId), eq(programFavorites.programId, programId)));
    return "ok";
  }
  if (!library.has(programId)) return "not_in_library";
  await db.insert(programFavorites).values({ userId, programId }).onConflictDoNothing();
  return "ok";
}

const bodySchema = z.object({ favorite: z.boolean() });
const ROLES_WITH_A_PROGRAM_LIBRARY = ["athlete", "coach", "admin"] as const;

export function registerProgramFavoriteRoutes(app: Express): void {
  app.get("/api/program-favorites", requireRole([...ROLES_WITH_A_PROGRAM_LIBRARY]), async (req, res) => {
    res.json({ programIds: await favoriteProgramIdsFor(currentUser(req).id) });
  });

  app.put("/api/program-favorites/:programId", requireRole([...ROLES_WITH_A_PROGRAM_LIBRARY]), async (req, res) => {
    const user = currentUser(req);
    const programId = Number(req.params.programId);
    const parsed = bodySchema.safeParse(req.body);
    if (!Number.isInteger(programId) || programId <= 0 || !parsed.success) {
      return res.status(400).json({ message: "Say which program, and whether it is a favorite." });
    }
    // The person's own library, read with their own id: an admin's is every admin's programs,
    // anybody else's is their own plus the posted Forge ones.
    const listed =
      user.role === "admin"
        ? await storage.getProgramsByCoach(user.id, { includeAllAdmins: true })
        : await storage.getVisibleProgramsForCoach(user.id);
    const library = new Set(listed.map((p) => p.id));
    const outcome = await setProgramFavorite(user.id, programId, parsed.data.favorite, library);
    if (outcome === "not_in_library") return res.status(404).json({ message: "Program not found" });
    res.json({ programIds: await favoriteProgramIdsFor(user.id) });
  });

  // SKILL PROGRAMS (2026-12-28, Scott: "Add the same thing to the skill programs"). The same
  // rule on the separate skill_programs table: a person's own heart, only on a skill program
  // their own library lists.
  app.get("/api/skill-program-favorites", requireRole([...ROLES_WITH_A_PROGRAM_LIBRARY]), async (req, res) => {
    res.json({ programIds: await favoriteSkillProgramIdsFor(currentUser(req).id) });
  });

  app.put(
    "/api/skill-program-favorites/:skillProgramId",
    requireRole([...ROLES_WITH_A_PROGRAM_LIBRARY]),
    async (req, res) => {
      const user = currentUser(req);
      const skillProgramId = Number(req.params.skillProgramId);
      const parsed = bodySchema.safeParse(req.body);
      if (!Number.isInteger(skillProgramId) || skillProgramId <= 0 || !parsed.success) {
        return res.status(400).json({ message: "Say which skill program, and whether it is a favorite." });
      }
      const listed = await storage.getVisibleSkillProgramsForCoach(user.id);
      const library = new Set(listed.map((p) => p.id));
      const outcome = await setSkillProgramFavorite(user.id, skillProgramId, parsed.data.favorite, library);
      if (outcome === "not_in_library") return res.status(404).json({ message: "Skill program not found" });
      res.json({ programIds: await favoriteSkillProgramIdsFor(user.id) });
    },
  );
}

export async function favoriteSkillProgramIdsFor(userId: number): Promise<number[]> {
  const rows = await db
    .select({ skillProgramId: skillProgramFavorites.skillProgramId })
    .from(skillProgramFavorites)
    .where(eq(skillProgramFavorites.userId, userId));
  return rows.map((r) => r.skillProgramId);
}

/** The skill twin of setProgramFavorite: `library` is the person's own skill program list. */
export async function setSkillProgramFavorite(
  userId: number,
  skillProgramId: number,
  favorite: boolean,
  library: ReadonlySet<number>,
): Promise<"ok" | "not_in_library"> {
  if (!favorite) {
    await db
      .delete(skillProgramFavorites)
      .where(
        and(eq(skillProgramFavorites.userId, userId), eq(skillProgramFavorites.skillProgramId, skillProgramId)),
      );
    return "ok";
  }
  if (!library.has(skillProgramId)) return "not_in_library";
  await db.insert(skillProgramFavorites).values({ userId, skillProgramId }).onConflictDoNothing();
  return "ok";
}
