const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const exports_ = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/chase.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports: exports_, Date, Math, Number, String });
const c = exports_;
let checks = 0;
const t0ms = () => Date.parse('2026-12-15T10:00:00Z');
const check = (condition, message) => { assert.ok(condition, message); checks++; };
const near = (a, b, tolerance) => Math.abs(a - b) <= tolerance;

// Distances and bearings against known geography.
const auckland = { lat: -36.8485, lng: 174.7633 }, wellington = { lat: -41.2866, lng: 174.7756 };
check(near(c.distanceMetres(auckland, wellington), 493500, 2500), 'Auckland to Wellington is about 493 km');
check(c.distanceMetres(auckland, auckland) === 0, 'no distance to yourself');
check(near(c.distanceMetres({ lat: 0, lng: 0 }, { lat: 0.001, lng: 0 }), 111.2, .5), 'a thousandth of a degree of latitude is about 111 m');
check(near(c.distanceMetres({ lat: 60, lng: 0 }, { lat: 60, lng: 0.001 }), 55.6, .5), 'longitude shrinks with latitude');
check(near(c.distanceMetres({ lat: 0, lng: 179.9995 }, { lat: 0, lng: -179.9995 }), 111.2, .5), 'the date line is not a wall');
for (const [to, bearing, point] of [[{ lat: 1, lng: 0 }, 0, 'north'], [{ lat: 0, lng: 1 }, 90, 'east'], [{ lat: -1, lng: 0 }, 180, 'south'], [{ lat: 0, lng: -1 }, 270, 'west'], [{ lat: 1, lng: 1 }, 45, 'north-east'], [{ lat: -1, lng: -1 }, 225, 'south-west']]) {
  check(near(c.bearingDegrees({ lat: 0, lng: 0 }, to), bearing, .1), `bearing ${bearing}`);
  check(c.compassPoint(c.bearingDegrees({ lat: 0, lng: 0 }, to)) === point, point);
}
check(c.compassPoint(359) === 'north' && c.compassPoint(-10) === 'north' && c.compassPoint(22) === 'north' && c.compassPoint(23) === 'north-east', 'compass points wrap and round');
check(c.formatDistance(4) === 'Right here' && c.formatDistance(111.2) === '110 m' && c.formatDistance(996) === '1000 m' && c.formatDistance(1249) === '1.2 km' && c.formatDistance(12400) === '12 km', 'distances read naturally');

// Radar: tidy ranges, blips inside the dial, heading-up rotation.
check(c.radarRange(40) === 50 && c.radarRange(93) === 200 && c.radarRange(92) === 100 && c.radarRange(480) === 750 && c.radarRange(60000) === 100000, 'ranges step up with headroom');
for (let metres = 1; metres < 60000; metres = Math.ceil(metres * 1.37)) check(c.radarRange(metres) >= metres, 'the farthest blip always fits');
const me = { lat: 0, lng: 0 }, northOf = { lat: 0.001, lng: 0 };
let at = c.radarPoint(me, northOf, 200, 100, 0);
check(near(at.x, 0, .01) && near(at.y, -55.6, .5), 'north is up when facing north');
at = c.radarPoint(me, northOf, 200, 100, 90);
check(near(at.x, -55.6, .5) && near(at.y, 0, .01), 'facing east, north is to the left');
at = c.radarPoint(me, { lat: 1, lng: 0 }, 200, 100, 0);
check(near(Math.hypot(at.x, at.y), 100, .01), 'far pings clamp to the rim');

// Clocks.
const t0 = Date.parse('2026-12-15T10:00:00Z'), iso = ms => new Date(ms).toISOString();
const room = { phase: 'live', head_start: 300, ping_every: 300, duration: 1800, cops: 1, recruit: true, hunt_at: iso(t0 + 300000), ends_at: iso(t0 + 2100000), started_at: iso(t0), ended_at: null, players: [] };
check(c.chaseStage({ ...room, phase: 'lobby' }, t0) === 'lobby' && c.chaseStage(room, t0 + 299999) === 'headstart' && c.chaseStage(room, t0 + 300000) === 'hunt' && c.chaseStage(room, t0 + 2100000) === 'finished' && c.chaseStage({ ...room, phase: 'finished' }, t0) === 'finished', 'stages follow the server clock');
check(c.nextPingAt(room, t0) === t0 + 300000, 'the first ping lands as the cops are released');
check(c.nextPingAt(room, t0 + 300000) === t0 + 600000 && c.nextPingAt(room, t0 + 599999) === t0 + 600000 && c.nextPingAt(room, t0 + 600000) === t0 + 900000, 'pings land on the interval');
check(c.nextPingAt(room, t0 + 2099000) === t0 + 2100000, 'no ping is promised past the end');
check(c.secondsUntil(iso(t0 + 1500), t0) === 2 && c.secondsUntil(iso(t0 - 5), t0) === 0 && c.secondsUntil(null, t0) === 0, 'countdowns never go negative');
check(c.clock(0) === '0:00' && c.clock(65) === '1:05' && c.clock(3600) === '1:00:00' && c.clock(-4) === '0:00' && c.minutesLabel(300) === '5 min', 'clock faces');
check(c.copCount({ cops: 8 }, 3) === 2 && c.copCount({ cops: 1 }, 10) === 1 && c.copCount({ cops: 3 }, 2) === 1, 'there is always a robber');

// The boundary.
const circle = { lat: 0, lng: 0, radius: 100 };
check(c.activeBoundary({ boundary: circle }) === circle && c.activeBoundary({ boundary: { ...circle, radius: 0 } }) === null && c.activeBoundary({ boundary: null }) === null && c.activeBoundary({}) === null, 'a radius of zero is no boundary');
check(c.metresOutside(circle, { lat: 0, lng: 0 }) === -100 && near(c.metresOutside(circle, { lat: 0, lng: 0.002 }), 122.4, .5), 'distance past the line');
check(c.metresOutside(circle, { lat: 0, lng: 0.00095, accuracy: 6 }) < 0 && c.metresOutside(circle, { lat: 0, lng: 0.00095, accuracy: 40 }) < 0 && c.metresOutside(circle, { lat: 0, lng: 0.0012, accuracy: 400 }) > 0, 'a vague fix gets at most 25 m of doubt');
check(c.graceLeft(1000, 1000) === 20 && c.graceLeft(1000, 1999) === 20 && c.graceLeft(1000, 2000) === 19 && c.graceLeft(1000, 21000) === 0 && c.graceLeft(1000, 90000) === 0 && c.graceLeft(5000, 1000) === 20, 'twenty seconds of grace, counted down');
check(c.radiusLabel(0) === 'Off' && c.radiusLabel(250) === '250 m' && c.radiusLabel(1000) === '1 km' && c.BOUNDARY_RADII.includes(c.DEFAULT_BOUNDARY_RADIUS), 'boundary sizes read naturally');
const square = { lat: 0, lng: 0, radius: 157, points: [{ lat: .001, lng: .001 }, { lat: .001, lng: -.001 }, { lat: -.001, lng: -.001 }, { lat: -.001, lng: .001 }] };
check(c.metresOutside(square, { lat: 0, lng: 0 }) < -100 && c.metresOutside(square, { lat: .0009, lng: -.0009 }) < 0, 'inside a drawn shape');
check(near(c.metresOutside(square, { lat: 0, lng: .002 }), 111.3, .5) && c.metresOutside(square, { lat: .003, lng: .003 }) > 300, 'outside a drawn shape, measured to its nearest edge or corner');
check(c.metresOutside(square, { lat: 0, lng: .0011, accuracy: 40 }) < 0 && c.metresOutside(square, { lat: 0, lng: .0011, accuracy: 3 }) > 0, 'the same 25 m of doubt on a drawn line');
const notch = { lat: 0, lng: 0, radius: 300, points: [{ lat: 0, lng: 0 }, { lat: .002, lng: 0 }, { lat: .002, lng: .002 }, { lat: .001, lng: .001 }, { lat: 0, lng: .002 }] };
check(c.metresOutside(notch, { lat: .001, lng: .0005 }) < 0 && c.metresOutside(notch, { lat: .001, lng: .0018 }) > 0, 'a shape with a notch keeps its notch');
check(c.circleCorners(square) === square.points && c.boundaryLabel(square) === 'Drawn' && c.boundaryLabel(circle) === '100 m' && c.activeBoundary({ boundary: square }) === square, 'a drawn boundary frames and reads as itself');
const corners = c.circleCorners({ lat: 60, lng: 10, radius: 500 });
check(corners.length === 4 && corners.every(corner => near(c.distanceMetres({ lat: 60, lng: 10 }, corner), 500, 3)), 'a map fitted to the corners shows the whole circle, at any latitude');
check(c.pingStale({ seen_at: null }, t0ms()) && c.pingStale({ seen_at: new Date(t0ms() - 46000).toISOString() }, t0ms()) && !c.pingStale({ seen_at: new Date(t0ms() - 44000).toISOString() }, t0ms()), 'a position goes grey after 45 seconds');

// Results.
const p = (id, role, caught_at = null, caught_by = null) => ({ id, name: id, role, caught_at, caught_by });
const done = { ...room, phase: 'finished', outcome: 'robbers', ended_at: room.ends_at, players: [p('cop', 'cop'), p('early', 'robber', iso(t0 + 360000), 'cop'), p('late', 'robber', iso(t0 + 1500000), 'early'), p('free', 'robber'), p('watcher', null)] };
let result = c.chaseResults(done);
check(result.robbers.map(l => l.player.id).join() === 'free,late,early', 'robbers rank by how long they lasted');
check(result.robbers[0].escaped && result.robbers[0].survived === 1800 && result.robbers[2].survived === 60, 'survival is timed from the release');
check(result.cops.length === 1 && result.cops[0].catches === 1 && result.robbers.find(l => l.player.id === 'early').catches === 1, 'catches are credited, recruits included');
check(c.isHunter(done, done.players[1]) && !c.isHunter({ ...done, recruit: false }, done.players[1]) && !c.isHunter(done, done.players[3]) && c.freeRobbers(done).length === 1, 'recruits hunt only when the rule is on');
result = c.chaseResults({ ...done, outcome: 'cops', ended_at: iso(t0 + 900000), players: [p('cop', 'cop'), p('a', 'robber', iso(t0 + 900000), 'cop')] });
check(result.robbers[0].survived === 600 && !result.robbers[0].escaped && result.cops[0].catches === 1, 'a clean sweep');

// The zone: four stages, each holding then closing, ending about 25 m across as the hunt ends.
{
  const ring = { lat: 0, lng: 0, radius: 250 }, h = 1e6, e = h + 1600000, near = (x, y) => Math.abs(x - y) < .01;
  let z = c.zoneAt(ring, h, e, h - 5000);
  check(z.current.radius === 250 && !z.closing && z.changeAt === h + 200000, 'the zone is the whole boundary until the hunt, and first closes half a stage in');
  z = c.zoneAt(ring, h, e, h + 100000);
  check(z.current.radius === 250 && !z.closing && near(z.next.radius, 250 * .05 ** .25), 'it holds for the first half of a stage and shows where it is going');
  z = c.zoneAt(ring, h, e, h + 300000);
  check(z.closing && z.current.radius < 250 && z.current.radius > z.next.radius && z.changeAt === h + 400000, 'then closes to the next line by the end of the stage');
  z = c.zoneAt(ring, h, e, h + 400000);
  check(near(z.current.radius, 250 * .05 ** .25) && !z.closing, 'and holds again');
  z = c.zoneAt(ring, h, e, e + 1);
  check(near(z.current.radius, 12.5) && z.next === null, 'it ends 25 m across');
  z = c.zoneAt({ lat: 0, lng: 0, radius: 100, points: [{ lat: .001, lng: 0 }, { lat: -.001, lng: .001 }, { lat: -.001, lng: -.001 }] }, h, e, e);
  check(near(z.current.points[0].lat * 1e6, .001 * .125 * 1e6) && z.current.points.length === 3, 'a drawn boundary closes in on its centre, corner by corner');
  check(c.roomZone({ boundary: ring, zone: false, hunt_at: iso(h), ends_at: iso(e) }, h) === null && c.roomZone({ boundary: { ...ring, radius: 0 }, zone: true, hunt_at: iso(h), ends_at: iso(e) }, h) === null && c.roomZone({ boundary: ring, zone: true, hunt_at: null, ends_at: null }, h) === null, 'no zone when it is off, there is no boundary, or the chase has not started');
  check(c.metresOutside(c.zoneAt(ring, h, e, e).current, { lat: 0, lng: .0005, accuracy: 5 }) > 0 && c.metresOutside(ring, { lat: 0, lng: .0005, accuracy: 5 }) < 0, 'a spot that was inside is outside once the zone has closed');
  // Speed and style. The defaults are the sums above; the pace is how many of the four stages fit in the hunt.
  const same = (x, y) => near(x.current.radius, y.current.radius) && x.closing === y.closing && x.changeAt === y.changeAt;
  check([h - 1, h + 100000, h + 300000, h + 900000, e].every(t => same(c.zoneAt(ring, h, e, t), c.zoneAt(ring, h, e, t, null, 'normal', 'stages'))), 'normal speed in stages is the zone as it always was');
  z = c.zoneAt(ring, h, e, h + 800000, null, 'fast');
  check(near(z.current.radius, 12.5) && z.next === null && !z.closing, 'fast, it is fully closed halfway through the hunt');
  z = c.zoneAt(ring, h, e, h + 150000, null, 'fast');
  check(z.closing && z.changeAt === h + 200000 && near(z.next.radius, 250 * .05 ** .25), 'and each stage takes half as long');
  z = c.zoneAt(ring, h, e, e, null, 'slow');
  check(near(z.current.radius, 250 * .05 ** .5) && z.next === null, 'slow, it gets through two of the four stages by the end');
  z = c.zoneAt(ring, h, e, h + 300000, null, 'slow');
  check(!z.closing && z.current.radius === 250 && z.changeAt === h + 400000, 'and holds twice as long before each move');
  z = c.zoneAt(ring, h, e, h + 100000, null, 'normal', 'smooth');
  check(z.closing && z.current.radius < 250 && z.current.radius > z.next.radius && z.changeAt === h + 400000, 'smooth, it is closing from the first second of the hunt');
  check(near(c.zoneAt(ring, h, e, h + 200000, null, 'normal', 'smooth').current.radius, 250 + (250 * .05 ** .25 - 250) * .5), 'halfway through a stage it is halfway to the next line');
  check(near(c.zoneAt(ring, h, e, e, null, 'normal', 'smooth').current.radius, 12.5) && near(c.zoneAt(ring, h, e, h + 800000, null, 'fast', 'smooth').current.radius, 12.5), 'and it ends on the same circle');
  check(c.zoneAt(ring, h, e, h - 5000, null, 'normal', 'smooth').changeAt === h, 'before the hunt, a smooth zone starts closing as the cops are released');
  z = c.roomZone({ boundary: ring, zone: true, zone_speed: 'fast', zone_style: 'smooth', hunt_at: iso(h), ends_at: iso(e) }, h + 800000);
  check(near(z.current.radius, 12.5), 'a room hands its speed and style to the zone');
}
{
  const edge = c.nearestEdge({ lat: 0, lng: 0, radius: 100 }, { lat: 0, lng: .003 });
  check(Math.abs(c.distanceMetres({ lat: 0, lng: 0 }, edge) - 100) < 1 && edge.lng > 0 && Math.abs(edge.lat) < 1e-9, 'the way back in ends on the near side of a circle');
  const side = c.nearestEdge({ lat: 0, lng: 0, radius: 160, points: [{ lat: .001, lng: .001 }, { lat: .001, lng: -.001 }, { lat: -.001, lng: -.001 }, { lat: -.001, lng: .001 }] }, { lat: 0, lng: .003 });
  check(Math.abs(side.lng - .001) < 1e-7 && Math.abs(side.lat) < 1e-7, 'and on the nearest side of a drawn shape');
}
{
  // A wandering zone: the server's path moves it off-centre, each zone inside the one before.
  const ring = { lat: 0, lng: 0, radius: 250 }, h = 1e6, e = h + 1600000, m = 1 / 111320, f = .05;
  const s = k => f ** (k / 4), path = [{ lat: 0, lng: 0 }];
  [[100, 0], [0, -120], [-80, 60], [30, 30]].forEach(([n, east], i) => path.push({ lat: path[i].lat + (s(i) - s(i + 1)) * n * m, lng: path[i].lng + (s(i) - s(i + 1)) * east * m }));
  const zones = [0, 1, 2, 3, 4].map(k => c.zoneAt(ring, h, e, h + k * 400000 + (k === 4 ? 1 : 0), path).current);
  check(zones[4].lat !== 0 && Math.abs(zones[4].radius - 12.5) < .01, 'the last zone is off-centre and 25 m across');
  check(zones.every((z, k) => k === 0 || c.distanceMetres(z, zones[k - 1]) + z.radius <= zones[k - 1].radius + .5), 'every zone sits inside the one before');
  const mid = c.zoneAt(ring, h, e, h + 300000, path);
  check(mid.closing && c.distanceMetres(mid.current, zones[0]) + mid.current.radius <= 250.5 && mid.current.lat > 0 && mid.current.lat < mid.next.lat, 'while closing it slides towards the next zone and stays inside the last');
  check(c.roomZone({ boundary: ring, zone: true, zone_path: path, hunt_at: iso(h), ends_at: iso(e) }, e + 1).current.lat === zones[4].lat, 'the room carries the path');
  check(c.zoneAt(ring, h, e, e + 1, null).current.lat === 0, 'no path closes on the centre');
}
console.log(`CHASE_REGRESSIONS_OK ${checks} assertions`);
