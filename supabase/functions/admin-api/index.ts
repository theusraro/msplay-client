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
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return json({ error: "Server configuration missing" }, 500);
  }

  const authClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: authData, error: authError } = await authClient.auth.getUser(token);
  if (authError || !authData.user) {
    return json({ error: "Unauthorized: invalid or expired token" }, 401);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: profile, error: profileError } = await adminClient
    .from("profiles")
    .select("role")
    .eq("id", authData.user.id)
    .maybeSingle();

  if (profileError) {
    return json({ error: "Could not verify permissions" }, 500);
  }

  if (profile?.role !== "admin") {
    return json({ error: "Forbidden" }, 403);
  }

  let body: { action?: string; email?: string; display_name?: string };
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

    const { data, error } = await adminClient.auth.admin.inviteUserByEmail(email, {
      data: displayName ? { display_name: displayName } : {},
    });

    if (error) {
      return json({ error: error.message }, 400);
    }

    const { error: auditError } = await adminClient.from("audit_logs").insert({
      actor_user_id: authData.user.id,
      action: "user_invited",
      target_type: "user",
      target_id: data.user.id,
      metadata: { email },
    });

    if (auditError) {
      return json({ error: "User invited but audit logging failed" }, 500);
    }

    return json({ user_id: data.user.id, status: "invited" }, 201);
  }

  return json({ error: "Unsupported action" }, 400);
});
