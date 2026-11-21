-- A deal changes only when the actual price, reference price or availability changes.
alter table public.price_offers add column deal_version integer not null default 1;
create function private.bump_price_deal_version() returns trigger language plpgsql set search_path='' as $$
begin
 if new.cents is distinct from old.cents or new.reference_cents is distinct from old.reference_cents or new.available is distinct from old.available then
  new.deal_version:=old.deal_version+1;
 end if;
 return new;
end $$;
revoke all on function private.bump_price_deal_version() from public,anon,authenticated;
create trigger price_deal_version before update of cents,reference_cents,available on public.price_offers for each row execute function private.bump_price_deal_version();
do $$ declare definition text; needle text := '''reference_checked_at'',o.reference_checked_at,'; begin
 definition:=pg_get_functiondef('private.price_product_document(public.price_products,boolean)'::regprocedure);
 if position(needle in definition)=0 then raise exception 'Review price document contract'; end if;
 execute replace(definition,needle,needle||'''deal_version'',o.deal_version,');
end $$;
notify pgrst,'reload schema';
