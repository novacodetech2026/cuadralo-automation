import { createClient } from "npm:@supabase/supabase-js@2.95.0";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers });

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : typeof error === "object" && error !== null && "message" in error ? String(error.message) : String(error ?? "");
}

function isExistingUserError(error: unknown): boolean {
  const message = errorMessage(error).toLowerCase();
  return message.includes("already registered") ||
    message.includes("already been registered") ||
    message.includes("user already exists") ||
    message.includes("already exists");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return reply(405, { error: "METHOD_NOT_ALLOWED" });

  const authorization = req.headers.get("Authorization");
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return reply(401, { error: "AUTH_REQUIRED" });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ??
    Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    console.error("Invitation function is missing required Supabase environment variables");
    return reply(500, { error: "INVITATION_SERVICE_UNAVAILABLE" });
  }

  const caller = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const publicAuth = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  const { data: userData, error: userError } = await caller.auth.getUser(token);
  if (userError || !userData.user) return reply(401, { error: "AUTH_REQUIRED" });

  let payload: {
    action?: "create" | "resend";
    businessId?: string;
    email?: string;
    role?: "admin" | "employee";
    invitationId?: string;
  };
  try {
    payload = await req.json();
  } catch {
    return reply(400, { error: "INVALID_REQUEST" });
  }

  let invitation: Record<string, unknown> | null = null;
  let createdNew = false;
  if (payload.action === "create") {
    const email = payload.email?.trim().toLowerCase() ?? "";
    if (!payload.businessId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(payload.businessId)) {
      return reply(400, { error: "INVALID_BUSINESS" });
    }
    if (email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      return reply(400, { error: "INVALID_INVITATION_EMAIL" });
    }
    if (payload.role !== "admin" && payload.role !== "employee") {
      return reply(400, { error: "INVALID_INVITATION_ROLE" });
    }

    const { data, error } = await caller.rpc("invite_business_member", {
      p_business_id: payload.businessId,
      p_email: email,
      p_role: payload.role,
    });
    if (error?.message === "INVITATION_ALREADY_PENDING") {
      // Recover an existing pending invitation through the caller's RLS and
      // the resend RPC, which independently enforces manager and role checks.
      const { data: pending, error: lookupError } = await caller
        .from("business_invitations")
        .select("id, role")
        .eq("business_id", payload.businessId)
        .eq("email", email)
        .eq("status", "pending")
        .maybeSingle();
      if (lookupError || !pending || pending.role !== payload.role) {
        return reply(409, { error: "INVITATION_ALREADY_PENDING" });
      }
      const { data: renewed, error: renewError } = await caller.rpc("resend_business_invitation", {
        p_invitation_id: pending.id,
      });
      if (renewError || !renewed) {
        return reply(400, { error: renewError?.message || "INVITATION_RESEND_FAILED" });
      }
      invitation = renewed as Record<string, unknown>;
    } else {
      if (error || !data) {
        return reply(400, { error: error?.message || "INVITATION_CREATE_FAILED" });
      }
      invitation = data as Record<string, unknown>;
      createdNew = true;
    }
  } else if (payload.action === "resend") {
    if (!payload.invitationId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(payload.invitationId)) {
      return reply(400, { error: "INVALID_INVITATION" });
    }
    const { data, error } = await caller.rpc("resend_business_invitation", {
      p_invitation_id: payload.invitationId,
    });
    if (error || !data) {
      return reply(400, { error: errorMessage(error) || "INVITATION_RESEND_FAILED" });
    }
    invitation = data as Record<string, unknown>;
  } else {
    return reply(400, { error: "INVALID_ACTION" });
  }

  const email = String(invitation.email ?? "").trim().toLowerCase();
  const inviteOptions = {
    data: {
      cuadralo_invitation_id: invitation.id,
      cuadralo_business_id: invitation.businessId,
      cuadralo_business_role: invitation.role,
    },
  };

  let delivery: "invite" | "sign_in" = "invite";
  const { error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, inviteOptions);
  if (inviteError) {
    if (!isExistingUserError(inviteError)) {
      console.error("Supabase Auth could not send the team invitation", inviteError);
      if (createdNew && invitation.id) {
        await caller.rpc("cancel_business_invitation", {
          p_invitation_id: invitation.id,
        }).catch(() => undefined);
      }
      return reply(502, { error: "INVITATION_EMAIL_SEND_FAILED" });
    }

    // Existing Cuadralo users receive a sign-in link; the app automatically
    // accepts matching pending invitations after authentication.
    delivery = "sign_in";
    const { error: otpError } = await publicAuth.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false },
    });
    if (otpError) {
      console.error("Supabase Auth could not send the invitation sign-in link", otpError);
      return reply(502, { error: "INVITATION_EMAIL_SEND_FAILED" });
    }
  }

  const normalizedInvitation = {
    id: invitation.id,
    business_id: invitation.businessId,
    email: invitation.email,
    role: invitation.role,
    status: invitation.status,
    invited_by: invitation.invitedBy ?? null,
    created_at: invitation.createdAt,
    expires_at: invitation.expiresAt,
    accepted_at: invitation.acceptedAt ?? null,
  };
  return reply(200, { invitation: normalizedInvitation, delivery });
});
