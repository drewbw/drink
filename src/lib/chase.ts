/** Cops & Robbers chase: shared types and the pure maths behind the radar and the clocks. */
export type ChaseRole = 'cop' | 'robber' | 'caught';
/** `out` marks a robber who was caught by the boundary, not by a cop. */
export type ChasePlayer = { id: string; name: string; avatar?: string | null; role: 'cop' | 'robber' | null; caught_at: string | null; caught_by: string | null; out?: boolean };
/**
 * The play area. A circle, or a drawn shape when `points` is there (lat/lng/radius are then its centre and reach, so
 * anything that only frames a circle still works). A radius of 0 is the host choosing to play without one.
 */
export type ChaseBoundary = { lat: number; lng: number; radius: number; points?: Fix[] };
export const MIN_CORNERS = 3, MAX_CORNERS = 40;
/** Where a free robber was when the last ping fired. No coordinates means their phone has not reported in. */
export type ChasePing = { id: string; lat: number | null; lng: number | null; accuracy: number | null; seen_at: string | null };
export type ChaseRoom = {
  id: string; host: string; phase: 'lobby' | 'live' | 'finished';
  head_start: number; ping_every: number; duration: number; cops: number; recruit: boolean;
  players: ChasePlayer[]; started_at: string | null; hunt_at: string | null; ends_at: string | null; ended_at: string | null;
  outcome: 'cops' | 'robbers' | 'ended' | null; version: number; can_takeover?: boolean;
  role: ChaseRole | null; ping_no: number | null; ping_at: string | null; next_ping_at: string | null; pings: ChasePing[]; reported_at: string | null;
  /** null until the host has set one. */
  boundary?: ChaseBoundary | null;
  /** Whether free robbers are shown where the cops are, and how often. Each cop as they were at the last cop ping. */
  cop_pings?: boolean; cop_ping_every?: number; cop_fixes?: ChasePing[]; next_cop_ping_at?: string | null;
  /** Your own side as they are now, not held back to a ping: the other cops for a cop, the other free robbers for a robber when the host allows it. */
  mates?: ChasePing[]; robber_mates?: boolean;
  /** How fast the zone closes, and whether it does so in stages or without a pause. */
  zone_speed?: ZoneSpeed; zone_style?: ZoneStyle;
  /** The boundary closes in on its centre in stages through the hunt. */
  zone?: boolean;
  /** Where the zone ends up at each stage, picked by the server when the chase starts. */
  zone_path?: Fix[] | null;
  /** The one player, besides the host, who may draw the boundary in the lobby. */
  drawer?: string | null;
  /** When the server first saw this robber outside the boundary; null once they are back inside. */
  out_since?: string | null;
};
export type ChaseSnapshot = { user_id: string; title: string; event_open: boolean; can_manage?: boolean; server_now?: string; room: ChaseRoom | null };
export type ChaseSettings = Pick<ChaseRoom, 'head_start' | 'ping_every' | 'duration' | 'cops' | 'recruit'> & { cop_pings: boolean; cop_ping_every: number; zone: boolean; robber_mates: boolean; zone_speed: ZoneSpeed; zone_style: ZoneStyle };
export type Fix = { lat: number; lng: number };

export const CHASE_DEFAULTS: ChaseSettings = { head_start: 300, ping_every: 300, duration: 1800, cops: 1, recruit: true, cop_pings: false, cop_ping_every: 300, zone: true, robber_mates: true, zone_speed: 'normal', zone_style: 'stages' };
/** The rules of a room, with the defaults standing in for anything an older server does not send. */
export const settingsOf = (room: ChaseRoom): ChaseSettings => ({ head_start: room.head_start, ping_every: room.ping_every, duration: room.duration, cops: room.cops, recruit: room.recruit, cop_pings: room.cop_pings ?? false, cop_ping_every: room.cop_ping_every ?? 300, zone: room.zone ?? false, robber_mates: room.robber_mates ?? false, zone_speed: room.zone_speed ?? 'normal', zone_style: room.zone_style ?? 'stages' });
export const HEAD_STARTS = [60, 120, 300, 600], PING_INTERVALS = [60, 120, 300, 600], DURATIONS = [900, 1800, 2700, 3600];
export const CHASE_TINT = { cop: '#A9BCDD', robber: '#E9B8A6' } as const;
export const CHASE_RULES = 'Badges are dealt at random. Robbers get a head start to run and hide. Once the cops are released, every cop sees on the map where each free robber was at the last ping, and a fresh ping lands on a timer. Tag a robber to catch them: either of you can mark it. A robber who stays outside the boundary for 20 seconds is caught. With the zone on, the boundary closes in on its centre in stages through the hunt, so everyone ends up in the middle. Cops win by catching everyone; robbers win if anyone is still free when the clock runs out. Play on foot, stay off roads and private property. Your location keeps updating with the phone locked, and stops when the chase ends.';
export const BOUNDARY_RADII = [0, 100, 250, 500, 1000], DEFAULT_BOUNDARY_RADIUS = 250;
/** How long a robber may stay outside the boundary before they are caught. The server enforces the same number. */
export const OUT_GRACE_SECONDS = 20;
/** A position older than this is drawn grey: it says where someone was, not where they are. */
export const STALE_AFTER_MS = 45000;

/** `now` is the server's clock: Date.now() plus the offset from the last snapshot. */
export function chaseStage(room: ChaseRoom, now: number): 'lobby' | 'headstart' | 'hunt' | 'finished' {
  if (room.phase !== 'live') return room.phase;
  if (room.ends_at && now >= Date.parse(room.ends_at)) return 'finished';
  return room.hunt_at && now >= Date.parse(room.hunt_at) ? 'hunt' : 'headstart';
}
export const secondsUntil = (iso: string | null | undefined, now: number) => iso ? Math.max(0, Math.ceil((Date.parse(iso) - now) / 1000)) : 0;
/** The ping due after `now`, worked out locally so the countdown keeps running between snapshots. */
export function nextPingAt(room: ChaseRoom, now: number): number | null {
  if (!room.hunt_at || !room.ends_at) return null;
  const start = Date.parse(room.hunt_at), step = room.ping_every * 1000;
  if (now < start) return start;
  return Math.min(start + (Math.floor((now - start) / step) + 1) * step, Date.parse(room.ends_at));
}
export function clock(seconds: number) {
  const s = Math.max(0, Math.round(seconds)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${m}:${String(s % 60).padStart(2, '0')}`;
}
export const minutesLabel = (seconds: number) => `${Math.round(seconds / 60)} min`;
/** A caught robber hunts with the cops when recruiting is on. */
export const isHunter = (room: ChaseRoom, p: ChasePlayer) => p.role === 'cop' || (room.recruit && p.role === 'robber' && !!p.caught_at);
export const freeRobbers = (room: ChaseRoom) => room.players.filter(p => p.role === 'robber' && !p.caught_at);
export const copCount = (settings: { cops: number }, players: number) => Math.max(1, Math.min(settings.cops, players - 1));

const RAD = Math.PI / 180, EARTH = 6371000;
export function distanceMetres(a: Fix, b: Fix) {
  const dLat = (b.lat - a.lat) * RAD, dLng = (b.lng - a.lng) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH * Math.asin(Math.min(1, Math.sqrt(h)));
}
/** Compass bearing from a to b: 0 is north, 90 is east. */
export function bearingDegrees(a: Fix, b: Fix) {
  const dLng = (b.lng - a.lng) * RAD, y = Math.sin(dLng) * Math.cos(b.lat * RAD);
  const x = Math.cos(a.lat * RAD) * Math.sin(b.lat * RAD) - Math.sin(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.cos(dLng);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}
const POINTS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
export const compassPoint = (bearing: number) => POINTS[Math.round((((bearing % 360) + 360) % 360) / 45) % 8];
export function formatDistance(metres: number) {
  if (metres < 15) return 'Right here';
  if (metres < 1000) return `${Math.round(metres / 10) * 10} m`;
  return `${(metres / 1000).toFixed(metres < 10000 ? 1 : 0)} km`;
}
/** The boundary in force, or null when there is none. */
export const activeBoundary = (room: Pick<ChaseRoom, 'boundary'>) => room.boundary && room.boundary.radius > 0 ? room.boundary : null;
/**
 * The zone: the boundary closing in on its centre through the hunt, in stages. Each stage holds for its first half and
 * closes for its second, each one proportionally tighter, until the last leaves a circle about 25 m across.
 * The same sums as chase_zone in SQL, which is what actually catches a robber.
 */
export const ZONE_STAGES = 4, ZONE_FINAL_RADIUS = 12.5;
export type ChaseZone = { current: ChaseBoundary; /** Where it is closing to; null once it is as small as it gets. */ next: ChaseBoundary | null; closing: boolean; /** When it next starts or stops closing. */ changeAt: number };
/** Where the zone has moved to at each stage's end: offsets from the boundary's centre, in degrees. Chosen by the server. */
export type ZonePath = Fix[];
/** The boundary scaled about its centre by `scale`, then moved by `offset`. */
const placed = (b: ChaseBoundary, scale: number, offset: Fix): ChaseBoundary => ({
  lat: b.lat + offset.lat, lng: b.lng + offset.lng, radius: b.radius * scale,
  ...(b.points?.length ? { points: b.points.map(p => ({ lat: b.lat + offset.lat + (p.lat - b.lat) * scale, lng: b.lng + offset.lng + (p.lng - b.lng) * scale })) } : {}),
});
/** How fast the zone closes: half the stages by the end of the hunt, all of them, or all of them by halfway. */
export type ZoneSpeed = 'slow' | 'normal' | 'fast';
/** In stages it holds, then closes; smooth, it never stops closing. */
export type ZoneStyle = 'stages' | 'smooth';
export const ZONE_SPEEDS: ZoneSpeed[] = ['slow', 'normal', 'fast'], ZONE_STYLES: ZoneStyle[] = ['stages', 'smooth'];
export const ZONE_PACE: Record<ZoneSpeed, number> = { slow: .5, normal: 1, fast: 2 };
/**
 * In stages, each stage holds for its first half, then slides and shrinks in a straight line to the next zone; smooth,
 * it slides the whole time. The path puts each zone somewhere random inside the one before; without one (an older
 * chase) it closes on the centre. The speed sets how many of the stages fit in the hunt.
 */
export function zoneAt(boundary: ChaseBoundary, huntAt: number, endsAt: number, now: number, path?: ZonePath | null, speed: ZoneSpeed = 'normal', style: ZoneStyle = 'stages'): ChaseZone {
  const final = Math.min(1, ZONE_FINAL_RADIUS / boundary.radius), span = endsAt - huntAt;
  const route = path?.length === ZONE_STAGES + 1 ? path : null, none = { lat: 0, lng: 0 };
  const scale = (k: number) => final ** (k / ZONE_STAGES), offset = (k: number) => route?.[k] ?? none;
  const between = (k: number, e: number) => placed(boundary, scale(k) + (scale(k + 1) - scale(k)) * e, {
    lat: offset(k).lat + (offset(k + 1).lat - offset(k).lat) * e, lng: offset(k).lng + (offset(k + 1).lng - offset(k).lng) * e,
  });
  const at = (k: number) => placed(boundary, scale(k), offset(k));
  // The pace is how many of the four stages fit in the hunt: two when slow, all four, or all four in the first half.
  const stages = ZONE_STAGES * (ZONE_PACE[speed] ?? 1), last = Math.min(ZONE_STAGES, stages), smooth = style === 'smooth';
  /** When the zone is `g` stages in. */
  const when = (g: number) => huntAt + span * g / stages;
  if (!(span > 0) || now < huntAt) return { current: boundary, next: at(1), closing: false, changeAt: smooth ? huntAt : when(.5) };
  const g = Math.min(1, (now - huntAt) / span) * stages;
  if (now >= endsAt || g >= last) return { current: at(last), next: null, closing: false, changeAt: endsAt };
  const k = Math.min(ZONE_STAGES - 1, Math.floor(g)), q = g - k, closing = smooth || q >= .5;
  return { current: between(k, smooth ? q : Math.max(0, q - .5) * 2), next: at(k + 1), closing, changeAt: when(closing ? k + 1 : k + .5) };
}
/** The zone for a room, or null when it has none (switched off, no boundary, or the chase has not started). */
export function roomZone(room: Pick<ChaseRoom, 'boundary' | 'zone' | 'zone_path' | 'zone_speed' | 'zone_style' | 'hunt_at' | 'ends_at'>, now: number) {
  const boundary = activeBoundary(room);
  return boundary && room.zone && room.hunt_at && room.ends_at ? zoneAt(boundary, Date.parse(room.hunt_at), Date.parse(room.ends_at), now, room.zone_path, room.zone_speed ?? 'normal', room.zone_style ?? 'stages') : null;
}
/** Metres past the line; zero or less is inside. A fix gets the benefit of its own uncertainty, up to 25 m, as on the server. */
export function metresOutside(boundary: ChaseBoundary, fix: Fix & { accuracy?: number | null }) {
  const slack = Math.min(Math.max(fix.accuracy ?? 0, 0), 25), points = boundary.points;
  if (!points?.length) return distanceMetres(boundary, fix) - slack - boundary.radius;
  // Corners in metres east and north of the fix, so the fix is the origin. The same sums as chase_outside in SQL.
  const kx = 111320 * Math.cos(fix.lat * RAD);
  let inside = false, best = Infinity;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const ax = (points[i].lng - fix.lng) * kx, ay = (points[i].lat - fix.lat) * 111320, bx = (points[j].lng - fix.lng) * kx, by = (points[j].lat - fix.lat) * 111320;
    if ((ay > 0) !== (by > 0) && ax + (bx - ax) * -ay / (by - ay) > 0) inside = !inside;
    const len2 = (bx - ax) ** 2 + (by - ay) ** 2, t = len2 === 0 ? 0 : Math.min(1, Math.max(0, (-ax * (bx - ax) - ay * (by - ay)) / len2));
    best = Math.min(best, Math.hypot(ax + t * (bx - ax), ay + t * (by - ay)));
  }
  return (inside ? -best : best) - slack;
}
/** The spot on the boundary's edge closest to a fix: where someone outside it should head for. */
export function nearestEdge(boundary: ChaseBoundary, fix: Fix): Fix {
  const kx = 111320 * Math.max(.05, Math.cos(fix.lat * RAD)), points = boundary.points;
  if (!points?.length) {
    const dx = (fix.lng - boundary.lng) * kx, dy = (fix.lat - boundary.lat) * 111320, far = Math.hypot(dx, dy) || 1, pull = boundary.radius / far;
    return { lat: boundary.lat + dy * pull / 111320, lng: boundary.lng + dx * pull / kx };
  }
  let best = Infinity, at: Fix = points[0];
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const ax = (points[i].lng - fix.lng) * kx, ay = (points[i].lat - fix.lat) * 111320, bx = (points[j].lng - fix.lng) * kx, by = (points[j].lat - fix.lat) * 111320;
    const len2 = (bx - ax) ** 2 + (by - ay) ** 2, t = len2 === 0 ? 0 : Math.min(1, Math.max(0, (-ax * (bx - ax) - ay * (by - ay)) / len2));
    const x = ax + t * (bx - ax), y = ay + t * (by - ay), d = Math.hypot(x, y);
    if (d < best) { best = d; at = { lat: fix.lat + y / 111320, lng: fix.lng + x / kx }; }
  }
  return at;
}
/** How the boundary reads in a sentence or a stat. */
export const boundaryLabel = (boundary: ChaseBoundary) => boundary.points?.length ? 'Drawn' : radiusLabel(boundary.radius);
export const radiusLabel = (metres: number) => metres <= 0 ? 'Off' : metres < 1000 ? `${metres} m` : `${metres / 1000} km`;
/** Seconds of grace left for a robber who went out of bounds at `since`. */
export const graceLeft = (since: number, now: number) => Math.max(0, OUT_GRACE_SECONDS - Math.max(0, Math.floor((now - since) / 1000)));
export const pingStale = (ping: Pick<ChasePing, 'seen_at'>, now: number) => !ping.seen_at || now - Date.parse(ping.seen_at) > STALE_AFTER_MS;
/** The points a map has to hold to show the whole boundary: the drawn corners, or a circle's four compass points. */
export function circleCorners(circle: ChaseBoundary): Fix[] {
  if (circle.points?.length) return circle.points;
  const dLat = circle.radius / 111320, dLng = dLat / Math.max(.05, Math.cos(circle.lat * RAD));
  return [{ lat: circle.lat + dLat, lng: circle.lng }, { lat: circle.lat - dLat, lng: circle.lng }, { lat: circle.lat, lng: circle.lng + dLng }, { lat: circle.lat, lng: circle.lng - dLng }];
}
const RANGES = [50, 100, 200, 300, 500, 750, 1000, 1500, 2000, 3000, 5000, 7500, 10000, 20000, 50000];
/** The smallest tidy radar range that keeps the farthest blip inside the outer ring. */
export const radarRange = (farthest: number) => RANGES.find(range => range >= farthest * 1.08) ?? Math.ceil(farthest * 1.08 / 50000) * 50000;
/** Where a ping sits on a radar of the given pixel radius. `heading` turns the dial so up is the way the phone points. */
export function radarPoint(me: Fix, ping: Fix, range: number, radius: number, heading = 0) {
  const metres = distanceMetres(me, ping), angle = (bearingDegrees(me, ping) - heading) * RAD, r = Math.min(1, metres / range) * radius;
  return { x: Math.sin(angle) * r, y: -Math.cos(angle) * r, metres };
}

export type ChaseLine = { player: ChasePlayer; hunter: boolean; catches: number; survived: number | null; escaped: boolean };
/** Final standings: robbers by how long they lasted, then cops by catches. */
export function chaseResults(room: ChaseRoom): { robbers: ChaseLine[]; cops: ChaseLine[] } {
  const start = room.hunt_at ? Date.parse(room.hunt_at) : 0, end = Date.parse(room.ended_at ?? room.ends_at ?? '') || start;
  const catches = (id: string) => room.players.filter(p => p.caught_by === id).length;
  const line = (player: ChasePlayer): ChaseLine => ({
    player, hunter: player.role === 'cop', catches: catches(player.id), escaped: player.role === 'robber' && !player.caught_at,
    survived: player.role === 'robber' ? Math.max(0, Math.round(((player.caught_at ? Date.parse(player.caught_at) : Math.max(end, start)) - start) / 1000)) : null,
  });
  const lines = room.players.filter(p => p.role).map(line);
  return {
    robbers: lines.filter(l => !l.hunter).sort((a, b) => Number(b.escaped) - Number(a.escaped) || (b.survived ?? 0) - (a.survived ?? 0)),
    cops: lines.filter(l => l.hunter).sort((a, b) => b.catches - a.catches),
  };
}
