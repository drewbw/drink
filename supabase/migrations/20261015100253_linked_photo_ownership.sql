-- Linked guests retain deletion rights to their uploads without modifying Storage ownership.
alter policy "Uploaders and hosts can remove event photo objects" on storage.objects using (
  bucket_id='event-photos' and (
    owner_id=(select auth.uid())::text
    or (select private.can_manage_event(private.event_id_from_storage_path(name)))
    or exists(select 1 from public.event_photos p where p.storage_path=objects.name and p.uploader_id=(select auth.uid()))
  )
);
