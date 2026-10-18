import { useEffect, useMemo, useRef } from "react";
import { Platform, Text, View } from "react-native";
import { WebView } from "react-native-webview";
import {
  coordinatesValid,
  locationIsFresh,
  type OutingDetails,
  type OutingLocation,
  type OutingPerson,
} from "../lib/outings";
import { LEAFLET_CSS, LEAFLET_JS } from "../lib/outingMapAssets";
import { googleOutingMapHtml, mapAvatar } from "../lib/googleOutingMap";
import { colors, fonts } from "../theme";
type Props = {
  details: OutingDetails;
  people: OutingPerson[];
  locations: OutingLocation[];
  editable: boolean;
  height?: number;
  onChoose: (latitude: number, longitude: number) => void;
};
export function OutingMap({
  details,
  people,
  locations,
  editable,
  onChoose,
  height = 300,
}: Props) {
  const map = useRef<WebView>(null);
  const ready = useRef(false);
  const model = {
    place:
      details.latitude !== null && details.longitude !== null
        ? [details.latitude, details.longitude]
        : null,
    editable,
    markers: locations
      .filter((row) => locationIsFresh(row))
      .map((row) => ({
        id: row.user_id,
        avatar: mapAvatar(
          people.find((person) => person.user_id === row.user_id)?.avatar_url,
        ),
        latitude: row.latitude,
        longitude: row.longitude,
        name:
          people.find((person) => person.user_id === row.user_id)?.name ??
          "Member",
      })),
  };
  const json = JSON.stringify(model).replace(/</g, "\\u003c");
  const latest = useRef(json);
  latest.current = json;
  const googleMapsKey = process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY?.trim();
  const googleHtml = useMemo(
    () => (googleMapsKey ? googleOutingMapHtml(googleMapsKey, json) : null),
    [googleMapsKey],
  );
  const html = useMemo(
    () => `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https://tile.openstreetmap.org data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src https://tile.openstreetmap.org"><style>${LEAFLET_CSS}html,body,#map{width:100%;height:100%;margin:0;background:#ECEDE7}.leaflet-control-attribution{font-size:9px}.meet{background:#11110F;border:4px solid white;border-radius:50%;box-shadow:0 1px 9px #0004}</style></head><body><div id="map"></div><script>${LEAFLET_JS}</script><script>
const map=L.map('map',{zoomControl:true}).setView([0,0],2);L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; OpenStreetMap contributors'}).addTo(map);
const layer=L.layerGroup().addTo(map);let points=[];let lastSet='';let userMoved=false;let edit=false;
const fitEveryone=()=>{if(points.length)map.fitBounds(L.latLngBounds(points).pad(.35),{maxZoom:15});};
map.on('dragstart',()=>{userMoved=true;});
const fitControl=L.control({position:'topright'});fitControl.onAdd=function(){const button=L.DomUtil.create('button');button.type='button';button.textContent='Fit all';button.setAttribute('aria-label','Fit everyone on map');button.style.cssText='border:1px solid #ddd;border-radius:8px;background:white;padding:8px 11px;color:#11110F;font:11px Arial;box-shadow:0 1px 4px #0001';L.DomEvent.disableClickPropagation(button);button.onclick=()=>{userMoved=false;fitEveryone();};return button;};fitControl.addTo(map);
window.updateOuting=function(data){layer.clearLayers();edit=data.editable;points=[];if(data.place){L.marker(data.place,{icon:L.divIcon({className:'meet',iconSize:[22,22]})}).bindTooltip('Meeting point').addTo(layer);points.push(data.place);}for(const p of data.markers){const marker=L.circleMarker([p.latitude,p.longitude],{radius:9,color:'#fff',weight:3,fillColor:'#61A781',fillOpacity:1}).addTo(layer);const label=document.createElement('span');label.textContent=p.name;marker.bindTooltip(label,{permanent:true,direction:'top'});points.push([p.latitude,p.longitude]);}const nextSet=JSON.stringify([data.place,data.markers.map(p=>p.id).sort()]);if(nextSet!==lastSet&&!userMoved)fitEveryone();lastSet=nextSet;};
window.updateOuting(${json});
map.on('contextmenu',function(e){if(edit&&window.ReactNativeWebView)window.ReactNativeWebView.postMessage(JSON.stringify({type:'meeting-point',latitude:e.latlng.lat,longitude:e.latlng.lng}))});
</script></body></html>`,
    [],
  );
  useEffect(() => {
    if (ready.current)
      map.current?.injectJavaScript(`window.updateOuting(${json});true;`);
  }, [json]);
  if (Platform.OS === "web")
    return (
      <View
        style={{
          height,
          backgroundColor: colors.surface,
          justifyContent: "center",
          padding: 24,
        }}
      >
        <Text style={{ color: colors.muted, fontFamily: fonts.medium }}>
          Open the mobile app for the interactive live map.
        </Text>
      </View>
    );
  return (
    <WebView
      ref={map}
      source={{ html: googleHtml ?? html, baseUrl: "https://drink2.co/" }}
      originWhitelist={["https://drink2.co"]}
      applicationNameForUserAgent="DRINK2Outings/1.0"
      javaScriptEnabled
      domStorageEnabled={false}
      mixedContentMode="never"
      setSupportMultipleWindows={false}
      onShouldStartLoadWithRequest={(request) =>
        request.url === "about:blank" ||
        request.url.startsWith("https://drink2.co/")
      }
      onLoadEnd={() => {
        ready.current = true;
        map.current?.injectJavaScript(
          `window.updateOuting(${latest.current});true;`,
        );
      }}
      onMessage={({ nativeEvent }) => {
        try {
          const data = JSON.parse(nativeEvent.data);
          if (
            editable &&
            data.type === "meeting-point" &&
            coordinatesValid(data.latitude, data.longitude)
          )
            onChoose(data.latitude, data.longitude);
        } catch {
          /* Ignore messages outside the fixed map contract. */
        }
      }}
      style={{ height, flex: 0, backgroundColor: colors.surface }}
      accessibilityLabel="Outing meeting point and live participant locations"
    />
  );
}
