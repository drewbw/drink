drop policy if exists "Owners can read event invites" on public.event_invites;

create policy "Event managers can read the invitation"
on public.event_invites for select
to authenticated
using ((select private.can_manage_event(event_id)));
