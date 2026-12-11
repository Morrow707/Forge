import { describe, expect, it } from "vitest";
import { getTableColumns } from "drizzle-orm";
import { users } from "./schema";

/* THE USERS TABLE MAY HOLD AT MOST 100 COLUMNS (2026-12-11).
 *
 * Postgres passes at most 100 arguments to one function. A query that loads a user INSIDE
 * another row (a team with its athletes, an exercise with its owner, written `with: { athlete:
 * true }`) is built as one json_build_array(...) call naming every column of `users`. On
 * 2026-12-11 a 101st column (plan_paused_at) went live and every such query answered "cannot
 * pass more than 100 arguments to a function": teams, exercise lists and 36 integration files
 * failed at once, on the live site, with nothing wrong in any of the code that read them.
 *
 * The unit suite cannot see that error (it needs a database), so this counts the columns. If it
 * fails: put the new fact in its own small table, or take a retired column out of the table
 * definition (the database column can stay). Do not raise the number. */
const POSTGRES_MAX_FUNCTION_ARGUMENTS = 100;

describe("the users table fits in one nested query", () => {
  it("has no more columns than Postgres passes to one function", () => {
    expect(Object.keys(getTableColumns(users)).length).toBeLessThanOrEqual(POSTGRES_MAX_FUNCTION_ARGUMENTS);
  });
});
