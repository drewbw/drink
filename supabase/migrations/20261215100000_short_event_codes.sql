-- Event codes short enough to read out: 5 characters from an alphabet with no look-alikes (no 0/O, 1/I/L), e.g.
-- K7QM4. 31^5 is about 28.6 million codes. Existing events keep their 8-character codes, so codes and posters
-- already shared keep working; joining matches whatever code an event has.
create or replace function private.new_join_code() returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  noise bytea;
  code text;
begin
  loop
    noise := uuid_send(gen_random_uuid());
    code := '';
    -- Bytes 0-5 of a v4 UUID are fully random (the version and variant bits sit in bytes 6 and 8).
    for i in 0..4 loop
      code := code || substr(alphabet, 1 + get_byte(noise, i) % 31, 1);
    end loop;
    exit when not exists (select 1 from public.events where join_code = code);
  end loop;
  return code;
end $$;

-- A column default runs as whoever inserts the row, so the roles that create events must be able to call it. It only
-- hands out an unused random code.
revoke all on function private.new_join_code() from public, anon;
grant execute on function private.new_join_code() to authenticated, service_role;

alter table public.events alter column join_code set default private.new_join_code();
