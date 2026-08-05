alter function public.join_event_by_code(text) set schema private;
alter function public.join_event_by_token(text) set schema private;
alter function public.request_bartender(uuid, text) set schema private;
alter function public.pending_bartender_requests() set schema private;
alter function public.respond_bartender_request(uuid, boolean) set schema private;

revoke all on function private.join_event_by_code(text) from public, anon, authenticated;
revoke all on function private.join_event_by_token(text) from public, anon, authenticated;
revoke all on function private.request_bartender(uuid, text) from public, anon, authenticated;
revoke all on function private.pending_bartender_requests() from public, anon, authenticated;
revoke all on function private.respond_bartender_request(uuid, boolean) from public, anon, authenticated;

grant execute on function private.join_event_by_code(text) to authenticated;
grant execute on function private.join_event_by_token(text) to authenticated;
grant execute on function private.request_bartender(uuid, text) to authenticated;
grant execute on function private.pending_bartender_requests() to authenticated;
grant execute on function private.respond_bartender_request(uuid, boolean) to authenticated;

create function public.join_event_by_code(invite_code text)
returns table (event_id uuid, title text, event_type text, starts_at timestamptz, join_code text)
language sql
security invoker
set search_path = ''
as $$ select * from private.join_event_by_code(invite_code) $$;

create function public.join_event_by_token(invite_token text)
returns table (event_id uuid, title text, event_type text, starts_at timestamptz, joined_role text)
language sql
security invoker
set search_path = ''
as $$ select * from private.join_event_by_token(invite_token) $$;

create function public.request_bartender(target_event_id uuid, target_handle text)
returns table (request_id uuid, invitee_name text)
language sql
security invoker
set search_path = ''
as $$ select * from private.request_bartender(target_event_id, target_handle) $$;

create function public.pending_bartender_requests()
returns table (request_id uuid, event_id uuid, event_title text, host_name text, created_at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$ select * from private.pending_bartender_requests() $$;

create function public.respond_bartender_request(target_request_id uuid, accept_request boolean)
returns table (event_id uuid, accepted boolean)
language sql
security invoker
set search_path = ''
as $$ select * from private.respond_bartender_request(target_request_id, accept_request) $$;

revoke all on function public.join_event_by_code(text) from public, anon, authenticated;
revoke all on function public.join_event_by_token(text) from public, anon, authenticated;
revoke all on function public.request_bartender(uuid, text) from public, anon, authenticated;
revoke all on function public.pending_bartender_requests() from public, anon, authenticated;
revoke all on function public.respond_bartender_request(uuid, boolean) from public, anon, authenticated;

grant execute on function public.join_event_by_code(text) to authenticated;
grant execute on function public.join_event_by_token(text) to authenticated;
grant execute on function public.request_bartender(uuid, text) to authenticated;
grant execute on function public.pending_bartender_requests() to authenticated;
grant execute on function public.respond_bartender_request(uuid, boolean) to authenticated;
