import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.112.0";

const jsonHeaders = { "content-type": "application/json; charset=utf-8" };

Deno.serve(async (request) => {
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const publishableKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const authorization = request.headers.get("authorization");
  if (!supabaseUrl || !publishableKey || !serviceRoleKey || !authorization) {
    return new Response(JSON.stringify({ error: "Notification service is not configured" }), { status: 500, headers: jsonHeaders });
  }

  const callerClient = createClient(supabaseUrl, publishableKey, { global: { headers: { Authorization: authorization } } });
  const { data: callerData, error: callerError } = await callerClient.auth.getUser();
  if (callerError || !callerData.user) return new Response(JSON.stringify({ error: "Authentication required" }), { status: 401, headers: jsonHeaders });

  const body = await request.json().catch(() => ({})) as { request_id?: string; nudge?: boolean };
  if (!body.request_id) return new Response(JSON.stringify({ error: "request_id is required" }), { status: 400, headers: jsonHeaders });

  const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
  const { data: drinkRequest, error: requestError } = await admin
    .from("drink_requests")
    .select("id,event_id,requester_id,assigned_bartender_id,drink_name,events(title)")
    .eq("id", body.request_id)
    .single();
  if (requestError || !drinkRequest || drinkRequest.requester_id !== callerData.user.id) {
    return new Response(JSON.stringify({ error: "Drink request not found" }), { status: 404, headers: jsonHeaders });
  }
  // Orders belong to the whole bar, so an unassigned ticket rings everyone working it. Falling back
  // to a single recipient keeps any older, already-assigned ticket behaving the way it used to.
  let recipients: string[] = [];
  if (drinkRequest.assigned_bartender_id) {
    recipients = [drinkRequest.assigned_bartender_id];
  } else {
    const { data: team } = await admin
      .from("event_people")
      .select("user_id")
      .eq("event_id", drinkRequest.event_id)
      .in("role", ["bartender", "host"])
      .not("user_id", "is", null);
    recipients = (team ?? []).map((member) => member.user_id as string);
  }
  // Nobody needs their own order pushed back at them.
  recipients = [...new Set(recipients)].filter((id) => id && id !== drinkRequest.requester_id);
  if (!recipients.length) return new Response(JSON.stringify({ sent: 0 }), { headers: jsonHeaders });

  const [{ data: requester }, { data: tokens }] = await Promise.all([
    admin.from("profiles").select("display_name").eq("id", drinkRequest.requester_id).single(),
    admin.from("device_push_tokens").select("expo_push_token").in("user_id", recipients),
  ]);
  if (!tokens?.length) return new Response(JSON.stringify({ sent: 0 }), { headers: jsonHeaders });

  const eventRelation = drinkRequest.events as unknown as { title?: string } | null;
  const messages = tokens.map(({ expo_push_token }) => ({
    to: expo_push_token,
    sound: "default",
    priority: "high",
    channelId: "drink-orders",
    title: body.nudge ? `Still waiting - ${eventRelation?.title ?? "Event"}` : `New order - ${eventRelation?.title ?? "Event"}`,
    body: body.nudge
      ? `${requester?.display_name ?? "A guest"} is still waiting on their ${drinkRequest.drink_name}`
      : `${requester?.display_name ?? "A guest"} requested ${drinkRequest.drink_name}`,
    data: { eventId: drinkRequest.event_id, requestId: drinkRequest.id, screen: "EventDetails" },
  }));

  const pushResponse = await fetch("https://exp.host/--/api/v2/push/send", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(messages),
  });
  const pushResult = await pushResponse.json().catch(() => null);
  if (!pushResponse.ok) return new Response(JSON.stringify({ error: "Push delivery failed", detail: pushResult }), { status: 502, headers: jsonHeaders });
  return new Response(JSON.stringify({ sent: messages.length, receipts: pushResult }), { headers: jsonHeaders });
});
