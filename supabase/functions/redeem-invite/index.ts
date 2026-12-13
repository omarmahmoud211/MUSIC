// Step 1.2: turns an invite link into an account, or a reset link into a new
// password. The app sends no email, so this is the only way an account is made.
//
// The app calls it with the public key only (nobody is logged in yet). The
// secret key never leaves this function.
//
// Request (POST, JSON):
//   { "action": "check",  "code": "..." }                              is this link still good?
//   { "action": "redeem", "code": "...", "username": "...", "password": "..." }   invite link
//   { "action": "redeem", "code": "...", "password": "..." }                      reset link
//
// Answers:
//   200 { "kind": "invite" | "reset", "username": "..." }   (username is absent when checking an invite)
//   4xx { "error": "<short reason>" }  see the fail() calls below

import "@supabase/functions-js/edge-runtime.d.ts";
import { withSupabase } from "@supabase/server";

// These three must match src/lib/auth.ts in the app and the username rule in
// the database (profiles_username_format).
const EMAIL_DOMAIN = "music.invalid";
const USERNAME_PATTERN = /^[a-z0-9_]{3,20}$/;
const PASSWORD_MIN = 8;
// The password hashing reads at most 72 bytes, so anything longer is refused.
// (Counted in bytes: an Arabic letter takes two.)
const PASSWORD_MAX_BYTES = 72;
const CODE_PATTERN = /^[a-z0-9]{24,64}$/;

interface Invite {
  id: string;
  kind: "invite" | "reset";
  user_id: string | null;
  expires_at: string;
  redeemed_at: string | null;
}

function fail(status: number, error: string): Response {
  return Response.json({ error }, { status });
}

export default {
  fetch: withSupabase({ auth: "publishable" }, async (req, ctx) => {
    if (req.method !== "POST") return fail(405, "method_not_allowed");

    let input: Record<string, unknown>;
    try {
      const body: unknown = await req.json();
      if (!body || typeof body !== "object" || Array.isArray(body)) return fail(400, "bad_request");
      input = body as Record<string, unknown>;
    } catch {
      return fail(400, "bad_request");
    }

    const action = input.action;
    if (action !== "check" && action !== "redeem") return fail(400, "bad_request");

    const code = typeof input.code === "string" ? input.code.trim().toLowerCase() : "";
    if (!CODE_PATTERN.test(code)) return fail(404, "invite_not_found");

    // Full access to the database. Every query below is written by hand, and
    // nothing the caller sends is trusted before it is checked.
    const db = ctx.supabaseAdmin;

    // 1. Find the link and make sure it is still good.
    const found = await db
      .from("invites")
      .select("id, kind, user_id, expires_at, redeemed_at")
      .eq("code", code)
      .maybeSingle();
    if (found.error) {
      console.error("invite lookup failed:", found.error.message);
      return fail(500, "server_error");
    }
    const invite = found.data as Invite | null;
    if (!invite) return fail(404, "invite_not_found");
    if (invite.redeemed_at) return fail(410, "invite_used");
    if (new Date(invite.expires_at).getTime() <= Date.now()) return fail(410, "invite_expired");

    // A reset link belongs to one person. Look up their username to show it.
    let resetUsername = "";
    if (invite.kind === "reset") {
      const owner = await db.from("profiles").select("username").eq("id", invite.user_id).maybeSingle();
      if (owner.error) {
        console.error("profile lookup failed:", owner.error.message);
        return fail(500, "server_error");
      }
      if (!owner.data) return fail(404, "invite_not_found");
      resetUsername = (owner.data as { username: string }).username;
    }

    if (action === "check") {
      return Response.json(invite.kind === "reset" ? { kind: "reset", username: resetUsername } : { kind: "invite" });
    }

    // 2. Check what the person typed.
    const password = typeof input.password === "string" ? input.password : "";
    if (password.length < PASSWORD_MIN || new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES) {
      return fail(400, "password_invalid");
    }

    let username = resetUsername;
    if (invite.kind === "invite") {
      username = typeof input.username === "string" ? input.username.trim().toLowerCase() : "";
      if (!USERNAME_PATTERN.test(username)) return fail(400, "username_invalid");

      const taken = await db.from("profiles").select("id").eq("username", username).maybeSingle();
      if (taken.error) {
        console.error("username lookup failed:", taken.error.message);
        return fail(500, "server_error");
      }
      if (taken.data) return fail(409, "username_taken");
    }

    // 3. Claim the link. Only one request can win this update, so a link can
    //    never be used twice, even if it is opened on two phones at once.
    const claim = await db
      .from("invites")
      .update({ redeemed_at: new Date().toISOString() })
      .eq("id", invite.id)
      .is("redeemed_at", null)
      .select("id")
      .maybeSingle();
    if (claim.error) {
      console.error("invite claim failed:", claim.error.message);
      return fail(500, "server_error");
    }
    if (!claim.data) return fail(410, "invite_used");

    // If a later step fails, the link is handed back so it can be tried again.
    const release = async () => {
      const undo = await db.from("invites").update({ redeemed_at: null }).eq("id", invite.id).is("redeemed_by", null);
      if (undo.error) console.error("could not release invite", invite.id, undo.error.message);
    };

    let userId: string;

    if (invite.kind === "invite") {
      // 4a. Create the login. The email is never used for mail: it only gives
      //     the login system the unique name it needs.
      const created = await db.auth.admin.createUser({
        email: `${username}@${EMAIL_DOMAIN}`,
        password,
        email_confirm: true,
        user_metadata: { username },
      });
      if (created.error || !created.data.user) {
        await release();
        const reason = created.error?.code ?? "";
        console.error("create user failed:", reason, created.error?.message);
        if (reason === "email_exists" || reason === "user_already_exists") return fail(409, "username_taken");
        if (reason === "weak_password") return fail(400, "password_invalid");
        return fail(500, "server_error");
      }
      userId = created.data.user.id;

      // 5a. Create the profile. Having a profile is what makes someone a member.
      const profile = await db.from("profiles").insert({ id: userId, username, display_name: username });
      if (profile.error) {
        console.error("create profile failed:", profile.error.code, profile.error.message);
        const removed = await db.auth.admin.deleteUser(userId);
        if (removed.error) console.error("could not remove half-made user", userId, removed.error.message);
        await release();
        // 23505 = that username was taken a moment ago by someone else.
        return profile.error.code === "23505" ? fail(409, "username_taken") : fail(500, "server_error");
      }
    } else {
      // 4b. Set the new password for the person the reset link belongs to.
      userId = invite.user_id as string;
      const updated = await db.auth.admin.updateUserById(userId, { password });
      if (updated.error) {
        await release();
        const reason = updated.error.code ?? "";
        console.error("password update failed:", reason, updated.error.message);
        if (reason === "weak_password" || reason === "same_password") return fail(400, "password_invalid");
        return fail(500, "server_error");
      }
    }

    // 6. Note who used the link. The account already works at this point, so a
    //    failure here is only logged.
    const marked = await db.from("invites").update({ redeemed_by: userId }).eq("id", invite.id);
    if (marked.error) console.error("could not note who used invite", invite.id, marked.error.message);

    console.log(`${invite.kind} link ${invite.id} used`);
    return Response.json({ kind: invite.kind, username });
  }),
};
