const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const exports_ = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/chase.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports: exports_, Date, Math, Number, String });
const c = exports_;
let checks = 0;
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
console.log(`CHASE_REGRESSIONS_OK ${checks} assertions`);
