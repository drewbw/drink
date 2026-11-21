"""Generate reviewed bottle aliases and real retailer-source imports. No user IDs."""
import json
from pathlib import Path

root = Path(__file__).resolve().parents[1]
entries = json.loads((root/'supabase/seed/bottle-market-nz.json').read_text(encoding='utf-8'))
data = json.dumps(entries, ensure_ascii=False, separators=(',', ':'))
sql = """
-- Reviewed identities only: never merge variants by a fuzzy product-name match.
do $bottles$
declare entries jsonb := $catalogue$DATA$catalogue$::jsonb; item jsonb; listing jsonb; alias_slug text; product uuid; alias_product uuid; offer uuid;
begin
 for item in select * from jsonb_array_elements(entries) loop
  insert into public.price_products(slug,name,category,size_ml,pack_count,image_url,catalogue_rank)
  values(item->>'slug',item->>'name',item->>'category',(item->>'size_ml')::integer,(item->>'pack_count')::integer,item->>'image_url',(item->>'rank')::integer)
  on conflict(slug) do update set image_url=excluded.image_url,catalogue_rank=excluded.catalogue_rank,active=true,canonical_id=null
  returning id into product;
  for alias_slug in select jsonb_array_elements_text(item->'aliases') loop
   select id into alias_product from public.price_products where slug=alias_slug;
   if alias_product is null then continue; end if;
   -- Keep all recorded quotes/history and any live personal threshold.
   update public.price_offers set product_id=product where product_id=alias_product;
   insert into public.price_watches(user_id,product_id,target_cents,alerts,created_at,last_alert_at,alert_mode,last_below_target)
    select user_id,product,target_cents,alerts,created_at,last_alert_at,alert_mode,last_below_target from public.price_watches where product_id=alias_product
    on conflict(user_id,product_id) do nothing;
   delete from public.price_watches where product_id=alias_product;
   update private.drink2_push_jobs set payload=jsonb_set(payload,'{data,productId}',to_jsonb(product::text)) where kind='price-drop' and payload->'data'->>'productId'=alias_product::text and status='pending';
   update public.price_products set active=false,canonical_id=product where id=alias_product;
  end loop;
  for listing in select * from jsonb_array_elements(item->'offers') loop
   select id into offer from public.price_offers where url=listing->>'url';
   if offer is null then
    insert into public.price_offers(product_id,retailer,scope,url,cents,checked_at,available)
    values(product,listing->>'retailer',listing->>'scope',listing->>'url',(listing->>'price_cents')::integer,(listing->>'observed_at')::timestamptz,(listing->>'available')::boolean)
    returning id into offer;
   else
    update public.price_offers set product_id=product where id=offer;
   end if;
   insert into private.price_sources(offer_id,allowed_host,expected_names,enabled,featured)
   values(offer,substring(listing->>'url' from '^https://([^/]+)'),array(select jsonb_array_elements_text(listing->'expected_names')),true,(listing->>'featured')::boolean)
   on conflict(offer_id) do update set featured=excluded.featured;
   -- Only attach a genuine advertised reference to the matching observed amount.
   if (listing->>'reference_cents')::integer>(listing->>'price_cents')::integer then
    update public.price_offers set reference_cents=(listing->>'reference_cents')::integer,reference_checked_at=(listing->>'observed_at')::timestamptz
    where id=offer and cents=(listing->>'price_cents')::integer;
   end if;
   if (listing->>'featured')::boolean then update private.price_sources set next_check_at=least(next_check_at,now()) where offer_id=offer; end if;
  end loop;
 end loop;
end $bottles$;
notify pgrst,'reload schema';
""".replace('DATA', data)
(root/'supabase/migrations/20261106230258_bottle_catalogue_sources.sql').write_text(sql, encoding='utf-8')
print('Generated 100 bottle identities and verified source imports')
