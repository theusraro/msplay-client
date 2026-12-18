
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

function classifyProfileLookupError(err: {
  code?: string;
  message?: string;
}): string {
  const code = err.code || "";
  const msg = (err.message || "").toLowerCase();

  if (code === "42703" || (msg.includes("column") && msg.includes("role"))) {
    return "PROFILE_ROLE_COLUMN_MISSING";
  }

  if (
    code === "42P01" ||
    code === "PGRST205" ||
    msg.includes("could not find the table")
  ) {
    return "PROFILES_TABLE_MISSING";
  }

  if (code === "42501" || msg.includes("permission denied")) {
    return "SERVICE_ROLE_PERMISSION_DENIED";
  }

  if (
    msg.includes("invalid api key") ||
    msg.includes("jwt") ||
    msg.includes("unauthorized")
  ) {
    return "SERVICE_OR_SECRET_KEY_INVALID";
  }

  return "PROFILE_QUERY_ERROR";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  const authorization = req.headers.get("Authorization");
  const bearerMatch = authorization?.match(/^Bearer\s+(.+)$/i);
  const token = bearerMatch?.[1]?.trim();

  if (!token) {
    return json({ error: "Unauthorized: bearer token required" }, 401);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const publicKey =
    Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ||
    Deno.env.get("SUPABASE_ANON_KEY");

  const adminKey =
    Deno.env.get("SUPABASE_SECRET_KEY") ||
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!supabaseUrl || !publicKey || !adminKey) {
    console.error(
      "[admin-api] Required Supabase environment configuration is missing",
      {
        hasUrl: Boolean(supabaseUrl),
        hasPublicKey: Boolean(publicKey),
        hasAdminKey: Boolean(adminKey),
      },
    );

    return json({
      error: "Server configuration missing",
      diagnostic_code: "SUPABASE_CONFIGURATION_MISSING",
    }, 500);
  }

  const authClient = createClient(supabaseUrl, publicKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  const { data: authData, error: authError } =
    await authClient.auth.getUser(token);

  if (authError || !authData.user) {
    return json({ error: "Unauthorized: invalid or expired token" }, 401);
  }

  const adminClient = createClient(supabaseUrl, adminKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  const { data: profile, error: profileError } = await adminClient
    .from("profiles")
    .select("role")
    .eq("id", authData.user.id)
    .maybeSingle();

  if (profileError) {
    const diagnosticCode = classifyProfileLookupError(profileError);

    if (
      diagnosticCode === "SERVICE_OR_SECRET_KEY_INVALID" ||
      diagnosticCode === "SERVICE_ROLE_PERMISSION_DENIED"
    ) {
      const userClient = createClient(supabaseUrl, publicKey, {
        global: {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      });

      const { data: selfProfile, error: selfProfileError } = await userClient
        .from("profiles")
        .select("role")
        .eq("id", authData.user.id)
        .maybeSingle();

      if (selfProfileError) {
        const selfDiagnosticCode =
          classifyProfileLookupError(selfProfileError);

        console.error("[admin-api] Self profile verification failed", {
          diagnosticCode: selfDiagnosticCode,
          pgCode: selfProfileError.code ?? null,
        });

        return json({
          error: "Could not verify permissions",
          diagnostic_code: selfDiagnosticCode,
        }, 500);
      }

      if (selfProfile?.role !== "admin") {
        return json({ error: "Forbidden" }, 403);
      }
    }

    console.error("[admin-api] Admin profile verification failed", {
      diagnosticCode,
      pgCode: profileError.code ?? null,
    });

    return json({
      error: "Could not verify permissions",
      diagnostic_code: diagnosticCode,
    }, 500);
  }

  if (profile?.role !== "admin") {
    return json({ error: "Forbidden" }, 403);
  }

  let body: {
    action?: string;
    email?: string;
    display_name?: string;
  };

  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  if (body.action === "invite_user") {
    const email = body.email?.trim().toLowerCase();
    const displayName = body.display_name?.trim() || null;

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return json({ error: "A valid email is required" }, 400);
    }

    const { data, error } = await adminClient.auth.admin.inviteUserByEmail(
      email,
      {
        data: displayName ? { display_name: displayName } : {},
      },
    );

    if (error) {
      return json({ error: error.message }, 400);
    }

    const { error: auditError } = await adminClient
      .from("audit_logs")
      .insert({
        actor_user_id: authData.user.id,
        action: "user_invited",
        target_type: "user",
        target_id: data.user.id,
        metadata: { email },
      });

    if (auditError) {
      console.error("[admin-api] Audit logging failed", {
        code: auditError.code ?? null,
      });

      return json({
        error: "User invited but audit logging failed",
      }, 500);
    }

    return json({
      user_id: data.user.id,
      status: "invited",
    }, 201);
  }

  return json({ error: "Unsupported action" }, 400);
});
