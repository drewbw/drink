import { Component, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { Ionicons } from '@expo/vector-icons';
import { getAvatarTemplate } from '../lib/avatarTemplates';
import { CHASE_TINT, circleCorners, metresOutside, nearestEdge, pingStale, type ChaseBoundary, type ChasePing, type ChasePlayer, type Fix } from '../lib/chase';
import { LEAFLET_CSS, LEAFLET_JS } from '../lib/leafletSource';
import { colors, fonts } from '../theme';

/**
 * The chase map. It is a satellite map drawn in a web view (Leaflet, shipped inside the app, over satellite imagery),
 * not the phone's native map SDK: it draws the same in Expo Go, in a development build and in a release, and needs
 * no map key to do it. Everything on it is sent in as plain shapes; the page only draws what it is given.
 */
type WebViewModule = typeof import('react-native-webview');
let web: WebViewModule | null | undefined;
function loadWeb() {
  if (web === undefined) { try { web = require('react-native-webview') as WebViewModule; } catch { web = null; } }
  return web;
}
export function chaseMapAvailable() { return !!loadWeb(); }
// The Maps key from app.config.js. It needs "Maps JavaScript API" switched on in Google Cloud; until it is, Google
// turns the key away and the map draws itself with the backup imagery instead.
// A dev server that was started before the key existed serves an app config without it, so the key is also read
// straight from eas.json, which is bundled with the app.
function mapsKey() {
  const configured = (Constants.expoConfig?.extra as { googleMapsKey?: string } | undefined)?.googleMapsKey;
  if (configured) return configured;
  try { return String((require('../../eas.json') as { build?: { production?: { env?: { GOOGLE_MAPS_API_KEY?: string } } } }).build?.production?.env?.GOOGLE_MAPS_API_KEY ?? ''); } catch { return ''; }
}
const GOOGLE_KEY = mapsKey();

class MapBoundary extends Component<{ children: ReactNode; height: number }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? <View style={[styles.frame, styles.failed, { height: this.props.height }]}><Text style={styles.failedText}>The map couldn’t be shown on this phone.</Text></View> : this.props.children; }
}

type Props = {
  height: number; me: (Fix & { accuracy?: number | null }) | null; boundary: ChaseBoundary | null;
  /** The closing zone: where the line is now, and where it is heading. Everything outside it is storm. */
  zone?: ChaseBoundary | null; nextZone?: ChaseBoundary | null;
  /** The other side at their last ping. Each is their picture on a barb whose tip is the spot, grey once the position is out of date. */
  pings?: ChasePing[]; players?: ChasePlayer[]; now?: number;
  /** Your own side as they are now: the other cops for a cop, the other robbers for a robber. Drawn in your side's colour. */
  mates?: ChasePing[];
  /** The bubbles are cops (seen by a robber) rather than robbers (seen by a cop). */
  cops?: boolean;
  /** A tap on the map: moving the boundary, or dropping the next corner of a drawing. */
  onPick?: (at: Fix) => void;
  /** A boundary being drawn: the corners dropped so far. While it is there the saved boundary steps back. */
  draft?: Fix[] | null;
  /** Lets a parent ScrollView stand still while a finger is on the map. */
  onTouching?: (touching: boolean) => void;
};

type LatLng = [number, number];
type Paint = { stroke: string; strokeOpacity: number; width: number; fill?: string; fillOpacity?: number };
type Shape = ({ kind: 'polygon' | 'line'; at: LatLng[] | LatLng[][] } | { kind: 'circle'; at: LatLng; radius: number }) & Paint;
type Bubble = { id: string; at: LatLng; ring: string; stale: boolean; photo: string | null; colour: string | null; initial: string };
type Scene = { shapes: Shape[]; corners: LatLng[]; bubbles: Bubble[]; me: { at: LatLng; accuracy: number } | null; fit: { key: string; bounds: [LatLng, LatLng]; slow: boolean } | null };

const STORM = '#7E30E1', STORM_EDGE = '#C9A2FF', STALE = '#B9BAB4';
const ll = (fix: Fix): LatLng => [fix.lat, fix.lng];
/** The safe area's outline as corners: the drawn shape, or a circle traced in 72 steps. */
function ring(zone: ChaseBoundary): LatLng[] {
  if (zone.points?.length) {
    // Clockwise, opposite to the storm's box: Google only cuts a hole that winds the other way.
    let area = 0;
    zone.points.forEach((p, i) => { const q = zone.points![(i + 1) % zone.points!.length]; area += p.lng * q.lat - q.lng * p.lat; });
    return (area > 0 ? [...zone.points].reverse() : zone.points).map(ll);
  }
  const dLat = zone.radius / 111320, dLng = dLat / Math.max(.05, Math.cos(zone.lat * Math.PI / 180));
  return Array.from({ length: 72 }, (_, i) => { const a = i / 72 * 2 * Math.PI; return [zone.lat + Math.cos(a) * dLat, zone.lng + Math.sin(a) * dLng] as LatLng; });
}
/** A box far wider than any chase, for the storm to fill. */
function stormAround(zone: ChaseBoundary): LatLng[] {
  const dLat = .4, dLng = Math.min(60, dLat / Math.max(.05, Math.cos(zone.lat * Math.PI / 180)));
  const south = Math.max(-85, zone.lat - dLat), north = Math.min(85, zone.lat + dLat);
  return [[south, zone.lng - dLng], [south, zone.lng + dLng], [north, zone.lng + dLng], [north, zone.lng - dLng]];
}
/**
 * Bounds that hold every point with room to spare, and never tighter than `least` degrees of latitude. Two phones in
 * the same room must not zoom the map past the point where there is anything to draw.
 */
function boundsAround(points: Fix[], least: number): [LatLng, LatLng] | null {
  if (!points.length) return null;
  const lats = points.map(p => p.lat), lngs = points.map(p => p.lng);
  const south = Math.min(...lats), north = Math.max(...lats), west = Math.min(...lngs), east = Math.max(...lngs);
  const lat = (south + north) / 2, lng = (west + east) / 2, shrink = Math.max(.05, Math.cos(lat * Math.PI / 180));
  const dLat = Math.max((north - south) * 1.5, least) / 2, dLng = Math.max((east - west) * 1.5, least / shrink) / 2;
  return [[lat - dLat, lng - dLng], [lat + dLat, lng + dLng]];
}
const outline = (b: ChaseBoundary, paint: Paint): Shape => b.points?.length ? { kind: 'polygon', at: b.points.map(ll), ...paint } : { kind: 'circle', at: ll(b), radius: b.radius, ...paint };

// The page. It knows nothing about the game: `update(scene)` redraws, and it reports taps, touches and tiles back.
// It draws with Google Maps (satellite, no labels) when the key is accepted, and with Leaflet over Esri imagery when
// Google refuses the key, cannot be reached or takes too long, so there is always a map.
const page = (key: string) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>${LEAFLET_CSS}
html,body,#map{height:100%;margin:0;padding:0;background:#20261f;overflow:hidden}
.leaflet-container{background:#20261f;outline:0;-webkit-tap-highlight-color:transparent}
.av{width:44px;height:44px;border-radius:50%;box-sizing:border-box;border:2px solid #fff;background:#fff;overflow:hidden;display:flex;align-items:center;justify-content:center;font:600 16px -apple-system,Roboto,Helvetica,sans-serif;color:#11110F}
.av img{width:100%;height:100%;object-fit:cover;display:block}
.av.stale img,.av.stale span{opacity:.38;filter:grayscale(1)}
.pin{position:relative;width:44px;height:55px}
.pin:after{content:'';position:absolute;left:50%;bottom:0;margin-left:-7px;border-left:7px solid transparent;border-right:7px solid transparent;border-top:13px solid currentColor}
.me{width:20px;height:20px;border-radius:50%;background:#1673E6;border:3px solid #fff;box-sizing:border-box}
.corner{width:16px;height:16px;border-radius:50%;background:#fff;border:3px solid #11110F;box-sizing:border-box}
</style></head><body><div id="map"></div><script>${LEAFLET_JS}</script><script>
(function(){
  var KEY=${JSON.stringify(key)};
  var post=function(m){try{window.ReactNativeWebView.postMessage(JSON.stringify(m))}catch(e){}};
  window.onerror=function(m){post({type:'error',message:String(m)})};
  var engine=null,pending=null,finger=false;
  document.addEventListener('touchstart',function(){finger=true;post({type:'touch',on:true})},{passive:true,capture:true});
  var lift=function(e){if(e.touches&&e.touches.length)return;finger=false;post({type:'touch',on:false})};
  document.addEventListener('touchend',lift,{passive:true,capture:true});document.addEventListener('touchcancel',lift,{passive:true,capture:true});
  var got=false,safe=function(f){try{f()}catch(e){post({type:'error',message:String(e)})}};
  var sized=function(){var m=document.getElementById('map');return !!m&&m.clientWidth>0&&m.clientHeight>0};
  window.update=function(s){got=true;pending=s;if(engine)engine.update(s)};
  window.fitNow=function(){if(engine)engine.fitNow()};
  var avatar=function(b){
    var inner=b.photo?'<img src="'+b.photo.replace(/"/g,'')+'">':'<span>'+b.initial.replace(/[<>&]/g,'')+'</span>';
    return '<div class="pin" style="color:'+b.ring+'"><div class="av'+(b.stale?' stale':'')+'" style="border-color:'+b.ring+';'+(b.colour?'background:'+b.colour:'')+'">'+inner+'</div></div>';
  };
  var lookOf=function(b){return [b.ring,b.stale,b.photo,b.colour,b.initial].join('|')};
  var start=function(make,name){engine=make();post({type:'engine',name:name});if(pending)engine.update(pending)};

  function leafletEngine(){
    var map=L.map('map',{zoomControl:false,attributionControl:false,zoomSnap:.25,maxZoom:21,minZoom:2,worldCopyJump:true,bounceAtZoomLimits:false});
    map.setView([0,0],2,{animate:false});
    var seen=false,tiles=L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{maxNativeZoom:19,maxZoom:21,keepBuffer:3});
    tiles.on('tileload',function(){if(!seen){seen=true;post({type:'tiles'})}});
    tiles.addTo(map);
    var drawn=L.layerGroup().addTo(map),bubbles={},me=null,follow=true,frame=null,last=null,fitted=false;
    // A finger moving the map takes the framing over; fitNow() hands it back.
    map.on('dragstart',function(){follow=false});
    map.on('zoomstart',function(){if(finger)follow=false});
    map.on('click',function(e){post({type:'pick',lat:e.latlng.lat,lng:e.latlng.lng})});
    var wait=null,fit=function(){
      if(!last)return;
      if(!sized()){clearTimeout(wait);wait=setTimeout(fit,200);return}
      map.invalidateSize();map.fitBounds(last.bounds,{animate:fitted,duration:last.slow?.9:.4,padding:[0,0]});fitted=true;
    };
    var style=function(s){return{color:s.stroke,opacity:s.strokeOpacity,weight:s.width,stroke:s.width>0,fill:!!s.fill,fillColor:s.fill||'#000',fillOpacity:s.fillOpacity||0,interactive:false,lineJoin:'round'}};
    var icon=function(html,size,tall){return L.divIcon({className:'',iconSize:[size,tall||size],iconAnchor:[size/2,tall||size/2],html:html})};
    return {fitNow:function(){follow=true;fit()},refit:function(){map.invalidateSize();if(follow)fit()},update:function(s){
      // The framing comes first and every piece is drawn on its own: one shape or pin that will not draw must not
      // cost the rest of the map.
      if(s.fit){last=s.fit;if(s.fit.key!==frame){frame=s.fit.key;if(follow)safe(fit)}}
      drawn.clearLayers();
      s.shapes.forEach(function(x){safe(function(){
        (x.kind==='circle'?L.circle(x.at,Object.assign({radius:x.radius},style(x))):x.kind==='line'?L.polyline(x.at,style(x)):L.polygon(x.at,style(x))).addTo(drawn);
      })});
      s.corners.forEach(function(c){safe(function(){L.marker(c,{interactive:false,keyboard:false,icon:icon('<div class="corner"></div>',16)}).addTo(drawn)})});
      safe(function(){
        if(s.me){
          if(s.me.accuracy>12)L.circle(s.me.at,{radius:s.me.accuracy,color:'#1673E6',weight:1,opacity:.5,fillColor:'#1673E6',fillOpacity:.12,interactive:false}).addTo(drawn);
          if(!me)me=L.marker(s.me.at,{interactive:false,keyboard:false,zIndexOffset:500,icon:icon('<div class="me"></div>',20)}).addTo(map);else me.setLatLng(s.me.at);
        }else if(me){map.removeLayer(me);me=null}
      });
      var keep={};
      s.bubbles.forEach(function(b){safe(function(){
        keep[b.id]=1;var look=lookOf(b),m=bubbles[b.id];
        if(!m){m=bubbles[b.id]=L.marker(b.at,{interactive:false,keyboard:false,zIndexOffset:1000,icon:icon(avatar(b),44,55)}).addTo(map);m._look=look}
        else{m.setLatLng(b.at);if(m._look!==look){m.setIcon(icon(avatar(b),44,55));m._look=look}}
      })});
      Object.keys(bubbles).forEach(function(id){if(!keep[id]){map.removeLayer(bubbles[id]);delete bubbles[id]}});
    }};
  }

  function googleEngine(){
    var g=google.maps,pt=function(a){return{lat:a[0],lng:a[1]}};
    var map=new g.Map(document.getElementById('map'),{center:{lat:0,lng:0},zoom:2,mapTypeId:'satellite',disableDefaultUI:true,gestureHandling:'greedy',tilt:0,clickableIcons:false,keyboardShortcuts:false,maxZoom:21,minZoom:2,backgroundColor:'#20261f',isFractionalZoomEnabled:true});
    var seen=false;map.addListener('tilesloaded',function(){if(!seen){seen=true;post({type:'tiles'})}});
    var drawn=[],bubbles={},me=null,follow=true,frame=null,last=null;
    map.addListener('dragstart',function(){follow=false});
    map.addListener('zoom_changed',function(){if(finger)follow=false});
    map.addListener('click',function(e){if(e.latLng)post({type:'pick',lat:e.latLng.lat(),lng:e.latLng.lng()})});
    // A piece of HTML pinned to a spot on the map: the bubbles, your dot and the drawing's corners.
    function Pin(at,html,size,z,tall){this.at=new g.LatLng(at[0],at[1]);this.html=html;this.size=size;this.tall=tall||0;this.z=z;this.div=null;this.setMap(map)}
    Pin.prototype=new g.OverlayView();
    Pin.prototype.onAdd=function(){var d=this.div=document.createElement('div');d.style.cssText='position:absolute;pointer-events:none;width:'+this.size+'px;height:'+(this.tall||this.size)+'px;z-index:'+this.z;d.innerHTML=this.html;this.getPanes().markerLayer.appendChild(d)};
    Pin.prototype.draw=function(){var pr=this.getProjection();if(!pr||!this.div)return;var p=pr.fromLatLngToDivPixel(this.at);if(p){this.div.style.left=(p.x-this.size/2)+'px';this.div.style.top=(p.y-(this.tall||this.size/2))+'px'}};
    Pin.prototype.onRemove=function(){if(this.div&&this.div.parentNode)this.div.parentNode.removeChild(this.div);this.div=null};
    Pin.prototype.move=function(at){this.at=new g.LatLng(at[0],at[1]);this.draw()};
    Pin.prototype.paint=function(html){this.html=html;if(this.div)this.div.innerHTML=html};
    var style=function(s){return{strokeColor:s.stroke,strokeOpacity:s.width>0?s.strokeOpacity:0,strokeWeight:s.width,fillColor:s.fill||'#000000',fillOpacity:s.fill?s.fillOpacity||0:0,clickable:false,map:map}};
    var wait=null,fit=function(){
      if(!last)return;
      if(!sized()){clearTimeout(wait);wait=setTimeout(fit,200);return}
      var b=last.bounds;map.fitBounds({south:b[0][0],west:b[0][1],north:b[1][0],east:b[1][1]},0);
    };
    return {fitNow:function(){follow=true;fit()},refit:function(){if(follow)fit()},update:function(s){
      // The framing comes first and every piece is drawn on its own: one shape or pin that will not draw must not
      // cost the rest of the map.
      if(s.fit){last=s.fit;if(s.fit.key!==frame){frame=s.fit.key;if(follow)safe(fit)}}
      drawn.forEach(function(x){x.setMap(null)});drawn=[];
      s.shapes.forEach(function(x){safe(function(){
        var o=style(x);
        if(x.kind==='circle'){o.center=pt(x.at);o.radius=x.radius;drawn.push(new g.Circle(o))}
        else if(x.kind==='line'){o.path=x.at.map(pt);drawn.push(new g.Polyline(o))}
        else{o.paths=typeof x.at[0][0]==='number'?x.at.map(pt):x.at.map(function(r){return r.map(pt)});drawn.push(new g.Polygon(o))}
      })});
      s.corners.forEach(function(c){safe(function(){drawn.push(new Pin(c,'<div class="corner"></div>',16,3))})});
      safe(function(){
        if(s.me){
          if(s.me.accuracy>12)drawn.push(new g.Circle({center:pt(s.me.at),radius:s.me.accuracy,strokeColor:'#1673E6',strokeOpacity:.5,strokeWeight:1,fillColor:'#1673E6',fillOpacity:.12,clickable:false,map:map}));
          if(!me)me=new Pin(s.me.at,'<div class="me"></div>',20,5);else me.move(s.me.at);
        }else if(me){me.setMap(null);me=null}
      });
      var keep={};
      s.bubbles.forEach(function(b){safe(function(){
        keep[b.id]=1;var look=lookOf(b),m=bubbles[b.id];
        if(!m){m=bubbles[b.id]=new Pin(b.at,avatar(b),44,10,55);m._look=look}
        else{m.move(b.at);if(m._look!==look){m.paint(avatar(b));m._look=look}}
      })});
      Object.keys(bubbles).forEach(function(id){if(!keep[id]){bubbles[id].setMap(null);delete bubbles[id]}});
    }};
  }

  // Google first. If it turns the key away, cannot be reached or is not up in time, the map is redrawn with Leaflet.
  var fell=false,fallback=function(why){
    if(fell)return;fell=true;engine=null;post({type:'fallback',why:why});
    var old=document.getElementById('map'),fresh=document.createElement('div');fresh.id='map';old.parentNode.replaceChild(fresh,old);
    start(leafletEngine,'esri');
  };
  if(!KEY){fell=true;start(leafletEngine,'esri')}
  else{
    window.gm_authFailure=function(){fallback('key')};
    window.__google=function(){if(!fell)try{start(googleEngine,'google')}catch(e){fallback('error')}};
    var tag=document.createElement('script');tag.async=true;tag.src='https://maps.googleapis.com/maps/api/js?key='+encodeURIComponent(KEY)+'&v=weekly&callback=__google';
    tag.onerror=function(){fallback('network')};document.head.appendChild(tag);
    setTimeout(function(){if(!engine)fallback('slow')},9000);
  }
  post({type:'ready'});
  // Ask until a scene lands: a 'ready' that was missed or dropped must not leave the map on the whole world.
  var ask=setInterval(function(){if(got)clearInterval(ask);else post({type:'ready'})},700);
  // Frame again when the map gets its size or changes it; a fit made into an empty box frames nothing.
  window.addEventListener('resize',function(){if(engine&&engine.refit)engine.refit()});
})();
</script></body></html>`;

const PAGE = page(GOOGLE_KEY);

export function ChaseMap(props: Props) { return <MapBoundary height={props.height}><Inner {...props} /></MapBoundary>; }

function Inner({ height, me, boundary, zone = null, nextZone = null, pings = [], mates = [], players = [], now = Date.now(), cops = false, onPick, draft = null, onTouching }: Props) {
  const WebView = loadWeb()!.WebView;
  const view = useRef<InstanceType<WebViewModule['WebView']> | null>(null);
  const [ready, setReady] = useState(false);
  // Until the first satellite tile arrives the frame is dark; if none ever does, it says why.
  const [imagery, setImagery] = useState<'loading' | 'shown' | 'failed'>('loading');
  const [engine, setEngine] = useState<'google' | 'esri' | null>(null);

  const scene = useMemo<Scene>(() => {
    const located = pings.filter((p): p is ChasePing & Fix => p.lat !== null && p.lng !== null);
    const shapes: Shape[] = [];
    if (zone) {
      // The storm: everything outside the zone, with the safe area cut out of it.
      shapes.push({ kind: 'polygon', at: [stormAround(zone), ring(zone)], stroke: STORM, strokeOpacity: 0, width: 0, fill: STORM, fillOpacity: .42 });
      shapes.push(outline(zone, { stroke: STORM_EDGE, strokeOpacity: 1, width: 3 }));
      if (nextZone) shapes.push(outline(nextZone, { stroke: '#FFFFFF', strokeOpacity: 1, width: 2 }));
    } else if (boundary) shapes.push(outline(boundary, draft ? { stroke: '#FFFFFF', strokeOpacity: .45, width: 1.5 } : { stroke: '#FFFFFF', strokeOpacity: 1, width: 3, fill: '#FFFFFF', fillOpacity: .12 }));
    // Outside the safe area, a white line points the shortest way back in: to the next zone while there is one.
    const safe = zone ? nextZone ?? zone : null;
    if (safe && me && metresOutside(safe, { lat: me.lat, lng: me.lng, accuracy: 0 }) > 0) shapes.push({ kind: 'line', at: [ll(me), ll(nearestEdge(safe, me))], stroke: '#FFFFFF', strokeOpacity: 1, width: 3 });
    if (draft && draft.length >= 3) shapes.push({ kind: 'polygon', at: draft.map(ll), stroke: '#FFFFFF', strokeOpacity: 1, width: 3, fill: '#FFFFFF', fillOpacity: .16 });
    if (draft && draft.length === 2) shapes.push({ kind: 'line', at: draft.map(ll), stroke: '#FFFFFF', strokeOpacity: 1, width: 3 });
    const placed = (list: ChasePing[]) => list.filter((p): p is ChasePing & Fix => p.lat !== null && p.lng !== null);
    const bubbles = [...placed(mates).map(ping => ({ ping, mate: true })), ...located.map(ping => ({ ping, mate: false }))].map<Bubble>(({ ping, mate }) => {
      const player = players.find(p => p.id === ping.id), stale = pingStale(ping, now), template = getAvatarTemplate(player?.avatar);
      return {
        id: ping.id, at: ll(ping), stale, ring: stale ? STALE : cops !== mate ? CHASE_TINT.cop : CHASE_TINT.robber,
        photo: !template && player?.avatar && /^https?:\/\//.test(player.avatar) ? player.avatar : null,
        colour: template?.color ?? null, initial: Array.from(player?.name?.trim() || '?')[0].toLocaleUpperCase(),
      };
    });
    // With a zone, the frame is the zone and you: it tightens as the zone closes, with the storm showing round the edge.
    const area = zone ?? boundary;
    // A position far outside the play area (a rough or plain wrong fix) is left out of the frame: one bad reading
    // must never zoom the map out until the boundary is a speck.
    const near = (at: Fix) => !area || metresOutside(boundary ?? area, { ...at, accuracy: 0 }) <= 0 || metresOutside(area, { ...at, accuracy: 0 }) <= Math.max(150, area.radius * 1.5);
    const meNear = !!me && near(me);
    const bounds = boundsAround([...(area ? circleCorners(area) : []), ...(zone ? [] : located.filter(near)), ...(me && meNear ? [me] : [])], zone ? .0009 : .003);
    // Reframe when what is drawn changes (a new ping, a moved boundary, the first fix), never on every step you take.
    // A closing zone reframes in steps of about a tenth of its size, not on every tick.
    const key = `${boundary?.lat},${boundary?.lng},${boundary?.radius}|${zone ? Math.round(Math.log(Math.max(1, zone.radius)) / Math.log(1.1)) : ''}|${zone ? '' : located.map(p => `${p.id}:${p.lat},${p.lng}`).join(';')}|${meNear ? 1 : 0}`;
    return { shapes, corners: (draft ?? []).map(ll), bubbles, me: me ? { at: ll(me), accuracy: me.accuracy ?? 0 } : null, fit: bounds ? { key, bounds, slow: !!zone } : null };
  }, [boundary, zone, nextZone, pings, mates, players, now, cops, draft, me]);

  // The same scene is not sent twice: the clock ticks every second, the map only hears when something moved.
  const json = useMemo(() => JSON.stringify(scene), [scene]);
  const latest = useRef(json); latest.current = json;
  const send = useCallback(() => view.current?.injectJavaScript(`window.update&&window.update(${latest.current});true;`), []);
  useEffect(() => { if (ready) send(); }, [ready, json, send]);
  // No imagery after a while means no connection to it: say so instead of leaving a dark box.
  useEffect(() => { if (!ready || imagery !== 'loading') return; const timer = setTimeout(() => setImagery(current => current === 'loading' ? 'failed' : current), 12000); return () => clearTimeout(timer); }, [ready, imagery]);

  const pick = useRef(onPick); pick.current = onPick;
  const touching = useRef(onTouching); touching.current = onTouching;
  const onMessage = useCallback((event: { nativeEvent: { data: string } }) => {
    let message: { type?: string; lat?: number; lng?: number; on?: boolean; name?: string };
    try { message = JSON.parse(event.nativeEvent.data); } catch { return; }
    // The page asks again until a scene lands, and again after any reload, so it is answered here and now rather
    // than through state that a late load event could have reset.
    if (message.type === 'ready') { setReady(true); send(); }
    else if (message.type === 'tiles') setImagery('shown');
    else if (message.type === 'engine') setEngine(message.name === 'google' ? 'google' : 'esri');
    else if (message.type === 'touch') touching.current?.(!!message.on);
    else if (message.type === 'pick' && typeof message.lat === 'number' && typeof message.lng === 'number') pick.current?.({ lat: message.lat, lng: message.lng });
  }, [send]);

  return <View style={[styles.frame, { height }]} onTouchStart={() => onTouching?.(true)} onTouchEnd={() => onTouching?.(false)} onTouchCancel={() => onTouching?.(false)}>
    <WebView ref={view} source={{ html: PAGE, baseUrl: 'https://localhost/' }} originWhitelist={['*']} style={styles.web} containerStyle={styles.web}
      javaScriptEnabled domStorageEnabled scrollEnabled={false} bounces={false} overScrollMode="never" nestedScrollEnabled setSupportMultipleWindows={false}
      showsHorizontalScrollIndicator={false} showsVerticalScrollIndicator={false} textZoom={100} cacheEnabled
      onMessage={onMessage} />
    <Pressable accessibilityRole="button" accessibilityLabel="Fit the map to the chase" hitSlop={8} onPress={() => view.current?.injectJavaScript('window.fitNow&&window.fitNow();true;')} style={styles.fit}><Ionicons name="scan-outline" size={18} color={colors.ink} /></Pressable>
    {engine === 'esri' ? <View pointerEvents="none" style={styles.credit}><Text style={styles.creditText}>Imagery © Esri</Text></View> : null}
    {imagery === 'failed' ? <View pointerEvents="none" style={styles.notice}><Text style={styles.tipText}>Satellite imagery isn’t loading. Check your connection.</Text></View> : null}
    {onPick ? <View pointerEvents="none" style={styles.tip}><Text style={styles.tipText}>{draft ? 'Tap to drop each corner' : 'Tap the map to move the boundary'}</Text></View> : null}
  </View>;
}

const styles = StyleSheet.create({
  frame: { borderRadius: 20, overflow: 'hidden', backgroundColor: '#20261F' },
  web: { flex: 1, backgroundColor: '#20261F' },
  failed: { alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: colors.surface },
  failedText: { fontFamily: fonts.medium, fontSize: 12, color: colors.muted, textAlign: 'center' },
  credit: { position: 'absolute', right: 8, bottom: 6, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, backgroundColor: 'rgba(255,255,255,.7)' },
  creditText: { fontFamily: fonts.medium, fontSize: 9, color: colors.ink },
  fit: { position: 'absolute', right: 12, top: 12, width: 38, height: 38, borderRadius: 12, backgroundColor: 'white', borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  tip: { position: 'absolute', left: 12, bottom: 12, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, backgroundColor: 'white', borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  notice: { position: 'absolute', left: 12, right: 60, top: 12, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10, backgroundColor: 'white' },
  tipText: { fontFamily: fonts.medium, fontSize: 11, color: colors.ink },
});
