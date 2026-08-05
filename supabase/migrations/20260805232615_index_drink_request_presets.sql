create index if not exists drink_requests_preset_idx
  on public.drink_requests (preset_id)
  where preset_id is not null;
