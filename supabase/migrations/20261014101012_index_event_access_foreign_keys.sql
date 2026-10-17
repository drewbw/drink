create index guest_account_links_guest on private.guest_account_links(guest_id);
create index event_access_notices_event on public.event_access_notices(event_id);
create index event_access_notices_recipient on public.event_access_notices(user_id);
create index event_access_requests_reviewer on public.event_access_requests(reviewed_by);
create index event_access_requests_recipient on public.event_access_requests(user_id);
create index event_member_restrictions_actor on public.event_member_restrictions(removed_by);
create index event_member_restrictions_recipient on public.event_member_restrictions(user_id);
