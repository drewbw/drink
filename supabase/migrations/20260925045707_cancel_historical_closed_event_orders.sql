-- Existing closed events predate close_event_orders. Freeze their unserved tickets too.
update public.drink_requests as request
set status = 'cancelled', cancelled_at = coalesce(request.cancelled_at, event.ended_at, now())
from public.events as event
where event.id = request.event_id
  and event.status in ('completed', 'cancelled')
  and request.status = 'assigned';
