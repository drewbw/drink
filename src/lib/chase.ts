/** Cops & Robbers chase: shared types and the pure maths behind the radar and the clocks. */
export type ChaseRole = 'cop' | 'robber' | 'caught';
export type ChasePlayer = { id: string; name: string; avatar?: string | null; role: 'cop' | 'robber' | null; caught_at: string | null; caught_by: string | null };
/** Where a free robber was when the last ping fired. No coordinates means their phone has not reported in. */
export type ChasePing = { id: string; lat: number | null; lng: number | null; accuracy: number | null; seen_at: string | null };
export type ChaseRoom = {
  id: string; host: string; phase: 'lobby' | 'live' | 'finished';
  head_start: number; ping_every: number; duration: number; cops: number; recruit: boolean;
  players: ChasePlayer[]; started_at: string | null; hunt_at: string | null; ends_at: string | null; ended_at: string | null;
  outcome: 'cops' | 'robbers' | 'ended' | null; version: number; can_takeover?: boolean;
  role: ChaseRole | null; ping_no: number | null; ping_at: string | null; next_ping_at: string | null; pings: ChasePing[]; reported_at: string | null;
};
export type ChaseSnapshot = { user_id: string; title: string; event_open: boolean; can_manage?: boolean; server_now?: string; room: ChaseRoom | null };
export type ChaseSettings = Pick<ChaseRoom, 'head_start' | 'ping_every' | 'duration' | 'cops' | 'recruit'>;
export type Fix = { lat: number; lng: number };

export const CHASE_DEFAULTS: ChaseSettings = { head_start: 300, ping_every: 300, duration: 1800, cops: 1, recruit: true };
export const HEAD_STARTS = [60, 120, 300, 600], PING_INTERVALS = [60, 120, 300, 600], DURATIONS = [900, 1800, 2700, 3600];
export const CHASE_TINT = { cop: '#A9BCDD', robber: '#E9B8A6' } as const;
export const CHASE_RULES = 'Badges are dealt at random. Robbers get a head start to run and hide. Once the cops are released, every cop sees where each free robber was at the last ping, and a fresh ping lands on a timer. Tag a robber to catch them: either of you can mark it. Cops win by catching everyone; robbers win if anyone is still free when the clock runs out. Play on foot, stay off roads and private property, and keep drink2 open so your pings go through.';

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
