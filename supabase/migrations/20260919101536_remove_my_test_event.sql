-- This was a manual development fixture, not an application default. Remove the persisted row and
-- let the existing foreign keys cascade its gallery, queue, invitations, people and bar stock.
delete from public.events
where lower(btrim(title)) = 'my test event';
