import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.112.0";

const headers = { "content-type": "application/json; charset=utf-8" };
// Compatibility endpoint for older installed versions. New order notifications are now atomic
// with the database write, so a second client call must not send a duplicate notification.
Deno.serve(async (request) => {
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const authorization = request.headers.get("authorization");
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_ANON_KEY");
  if (!authorization || !url || !key) return new Response(JSON.stringify({ error: "Authentication required" }), { status: 401, headers });
  const client = createClient(url, key, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
  const { data: auth, error: authError } = await client.auth.getUser();
  if (authError || !auth.user) return new Response(JSON.stringify({ error: "Authentication required" }), { status: 401, headers });
  const body = await request.json().catch(() => null) as { request_id?: string; nudge?: boolean } | null;
  if (!body?.request_id || !/^[0-9a-f-]{36}$/i.test(body.request_id)) return new Response(JSON.stringify({ error: "Invalid request" }), { status: 400, headers });
  if (body.nudge) {
    const { error } = await client.rpc("nudge_drink_request", { target_request_id: body.request_id });
    if (error) return new Response(JSON.stringify({ error: error.message }), { status: 400, headers });
  } else {
    const { data, error } = await client.from("drink_requests").select("id").eq("id", body.request_id).maybeSingle();
    if (error || !data) return new Response(JSON.stringify({ error: "Order not found" }), { status: 404, headers });
  }
  return new Response(JSON.stringify({ queued: true }), { headers });
});
