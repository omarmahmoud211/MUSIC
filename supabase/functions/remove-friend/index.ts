// Step 1.3: removes a friend for good. Only the admin may call it.
//
// Deleting a login needs the secret key, which exists only inside server
// functions. Deleting the login also deletes the friend's profile and
// everything that hangs off it (the database does that), and without a profile
// every access rule refuses them at once, even on a device still logged in.
//
// Request (POST, JSON, sent by a logged-in admin):
//   { "user_id": "<the friend's id>" }
//
// Answers:
//   200 { "removed": true, "username": "..." }
//   4xx { "error": "<short reason>" }  see the fail() calls below

import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function fail(status: number, error: string): Response {
  return Response.json({ error }, { status });
}

export default {
  // "user" means: only callers with a valid login token get past this line.
  fetch: withSupabase({ auth: "user" }, async (req, ctx) => {
    if (req.method !== "POST") return fail(405, "method_not_allowed");

    const callerId = ctx.userClaims?.id;
    if (!callerId) return fail(401, "not_logged_in");

    let targetId = "";
    try {
      const body: unknown = await req.json();
      if (body && typeof body === "object" && !Array.isArray(body)) {
        const value = (body as Record<string, unknown>).user_id;
        if (typeof value === "string") targetId = value.trim().toLowerCase();
      }
    } catch {
      return fail(400, "bad_request");
    }
    if (!UUID_PATTERN.test(targetId)) return fail(400, "bad_request");

    // Full access to the database, so every step below checks by hand.
    const db = ctx.supabaseAdmin;

    // 1. The caller must be the admin right now. The role is read from the
    //    database on every call and never taken from the login token.
    const caller = await db.from("profiles").select("role").eq("id", callerId).maybeSingle();
    if (caller.error) {
      console.error("caller lookup failed:", caller.error.message);
      return fail(500, "server_error");
    }
    if ((caller.data as { role: string } | null)?.role !== "admin") return fail(403, "not_admin");

    // 2. The person to remove must be a friend, not the admin.
    if (targetId === callerId) return fail(400, "cannot_remove_yourself");
    const target = await db.from("profiles").select("username, role").eq("id", targetId).maybeSingle();
    if (target.error) {
      console.error("friend lookup failed:", target.error.message);
      return fail(500, "server_error");
    }
    const friend = target.data as { username: string; role: string } | null;
    if (!friend) return fail(404, "friend_not_found");
    if (friend.role === "admin") return fail(400, "cannot_remove_admin");

    // 3. Delete the login. The profile and its rows go with it.
    const removed = await db.auth.admin.deleteUser(targetId);
    if (removed.error) {
      console.error("delete user failed:", removed.error.code, removed.error.message);
      return fail(500, "server_error");
    }

    console.log(`friend ${targetId} removed by ${callerId}`);
    return Response.json({ removed: true, username: friend.username });
  }),
};
