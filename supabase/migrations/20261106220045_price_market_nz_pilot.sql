insert into public.price_products(slug,name,category,size_ml,pack_count) values
 ('speights-gold-24-330','Speight’s Gold','Beer',330,24),
 ('oyster-bay-sauvignon-750','Oyster Bay Sauvignon Blanc','Wine',750,1),
 ('long-white-lemon-lime-12-240','Long White 7% Lemon & Lime','RTDs',240,12);
insert into public.price_offers(product_id,retailer,scope,url)
 select p.id,'Big Barrel','Online · NZ delivery','https://bigbarrel.co.nz/en/'||v.path from (values
 ('speights-gold-24-330','speights-gold-24pack-bottles-330ml'),
 ('oyster-bay-sauvignon-750','oyster-bay-sauvignon-blanc-750ml'),
 ('long-white-lemon-lime-12-240','long-white-7-lemon-lime-12pk-cans-240ml')) v(slug,path) join public.price_products p on p.slug=v.slug;
insert into private.price_sources(offer_id,allowed_host,expected_names)
 select o.id,'bigbarrel.co.nz',case p.slug
 when 'speights-gold-24-330' then array['Speights Gold 24pack Bottles 330ml','Speights Gold 24pk Bottles 330ml']
 when 'oyster-bay-sauvignon-750' then array['Oyster Bay Sauvignon Blanc 750ml']
 else array['Long White 7% Lemon & Lime 12pk Cans 240ml'] end
 from public.price_offers o join public.price_products p on p.id=o.product_id where p.slug in ('speights-gold-24-330','oyster-bay-sauvignon-750','long-white-lemon-lime-12-240');
insert into public.price_offers(product_id,retailer,scope,url)
 select id,'Wine Central','Online · NZ delivery','https://www.winecentral.co.nz/products/'||case slug when 'smirnoff-red-700' then 'smirnoff-vodka-700ml' else 'absolut-vodka-700ml' end from public.price_products where slug in ('smirnoff-red-700','absolut-original-700');
insert into private.price_sources(offer_id,allowed_host,expected_names)
 select o.id,'www.winecentral.co.nz',case p.slug when 'smirnoff-red-700' then array['Smirnoff Vodka 700ml'] else array['Absolut Vodka 700ml'] end from public.price_offers o join public.price_products p on p.id=o.product_id where o.retailer='Wine Central';
