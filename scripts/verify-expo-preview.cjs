const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const files = [
  'index.ts',
  'App.tsx',
  'src/screens/MomentsScreen.tsx',
  'src/screens/MomentCameraScreen.tsx',
  'src/components/ManualOrderSheet.tsx',
  'src/components/SmoothModal.tsx',
  'src/components/ModalMotionNative.tsx',
  'src/components/MotionSurfaceNative.tsx',
  'src/screens/HomeScreen.tsx',
  'src/screens/PriceMarketScreen.tsx',
  'src/screens/PriceHistoryScreen.tsx',
  'src/components/PriceChart.tsx',
  'src/lib/priceMarketAvailability.ts',
  'src/components/InlineEventGallery.tsx',
  'src/components/AutoStockControl.tsx',
  'src/components/MarketSparkline.tsx',
  'src/components/PriceProductImage.tsx',
  'src/screens/FriendsScreen.tsx',
  'src/screens/ProfileScreen.tsx',
  'src/components/VerifiedBadge.tsx',
  'src/screens/WelcomeScreen.tsx',
  'src/components/EventWrappedCard.tsx',
  'src/components/PeopleSearchPanel.tsx',
  'src/lib/momentImageBudget.ts',
  'src/lib/moments.ts',
  'src/lib/priceMarket.ts',
  'src/lib/priceProductIcons.ts',
  'src/screens/EventDetailsScreen.tsx',
  'src/screens/DrinkRequestScreen.tsx',
  'src/components/DrinkMenu.tsx',
  'src/components/NewYearCelebration.tsx',
  'src/lib/bar.ts',
  'src/lib/modalTransition.ts',
  'src/lib/orderCollapseMotion.ts',
  'src/components/MomentEmojiPicker.tsx',
  'src/components/MomentSheets.tsx',
  'src/components/MomentFilmPhoto.tsx',
  'src/lib/momentMedia.ts',
  'src/lib/momentFraming.ts',
  'src/navigation/actions.ts',
  'src/components/CountUpNative.tsx',
  'src/components/CountUp.tsx',
  'src/components/MomentCameraZoom.tsx',
  'src/components/HomeMomentsEntry.tsx',
  'src/lib/sounds.ts',
  'src/components/ProfileAvatar.tsx',
  'src/components/EntranceNative.tsx',
  'src/components/StockPresets.tsx',
  'src/components/ContentTransitionNative.tsx',
  'src/components/OrderCollapseNative.tsx',
  'src/components/EventExitSurfaceNative.tsx',
  'src/components/InvitePoster.tsx',
];
const hash = (value) => createHash('sha256').update(value).digest('hex');

async function verifyExpoPreview(root, base) {
  const manifestResponse = await fetch(base, {
    headers: { accept: 'application/expo+json', 'expo-platform': 'android', 'cache-control': 'no-cache' },
    signal: AbortSignal.timeout(15000),
  });
  const manifest = await manifestResponse.json();
  if (!manifestResponse.ok || !manifest.launchAsset?.url) throw new Error('Android preview manifest is unavailable.');
  const bundleResponse = await fetch(manifest.launchAsset.url, { signal: AbortSignal.timeout(120000) });
  const bundle = Buffer.from(await bundleResponse.arrayBuffer());
  if (!bundleResponse.ok || bundle.length < 1_000_000) throw new Error('Android preview bundle failed to build.');
  const mapUrl = new URL(manifest.launchAsset.url);
  mapUrl.pathname = mapUrl.pathname.replace(/\.bundle$/, '.map');
  const mapResponse = await fetch(mapUrl, { signal: AbortSignal.timeout(60000) });
  if (!mapResponse.ok) throw new Error('Preview source map is unavailable.');
  const sources = [];
  function collect(map) {
    map.sources?.forEach((source, index) => sources.push({ source, content: map.sourcesContent?.[index] }));
    for (const section of map.sections || []) collect(section.map);
  }
  collect(await mapResponse.json());
  const matches = files.map((file) => {
    const absolute = path.resolve(root, file);
    const served = sources.find((entry) => path.resolve(entry.source) === absolute);
    const localHash = hash(fs.readFileSync(absolute));
    if (typeof served?.content !== 'string' || hash(served.content) !== localHash) {
      throw new Error(`Preview does not match this checkout: ${file}`);
    }
    return { file, sha256: localHash, matches: true };
  });
  return { host: manifest.extra?.expoClient?.hostUri, dev: new URL(manifest.launchAsset.url).searchParams.get('dev'), bundleBytes: bundle.length, bundleSha256: hash(bundle), sources: matches };
}

module.exports = { verifyExpoPreview };
if (require.main === module) {
  verifyExpoPreview(path.resolve(__dirname, '..'), process.argv[2] || 'http://127.0.0.1:8083')
    .then((result) => console.log(JSON.stringify(result, null, 2)))
    .catch((error) => { console.error(error.message); process.exitCode = 1; });
}
