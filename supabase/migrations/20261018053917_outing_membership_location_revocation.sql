drop policy "Outing members read fresh opted-in locations" on public.outing_locations;
create policy "Outing members read fresh opted-in locations" on public.outing_locations for select to authenticated using (
 (select private.is_event_member(outing_locations.event_id)) and expires_at>now()
 and exists(select 1 from public.events e where e.id=outing_locations.event_id and e.event_type='outings' and e.status in ('live','upcoming'))
 and exists(select 1 from public.outing_rsvps r where r.event_id=outing_locations.event_id and r.user_id=outing_locations.user_id and r.response='yes')
 and exists(select 1 from public.event_people p where p.event_id=outing_locations.event_id and p.user_id=outing_locations.user_id)
);
create trigger outing_member_replaced after update of user_id,event_id on public.event_people for each row when (old.user_id is distinct from new.user_id or old.event_id is distinct from new.event_id) execute function private.cleanup_outing_location();

