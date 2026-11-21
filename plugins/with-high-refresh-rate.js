const { withAndroidManifest, withInfoPlist, withMainActivity } = require('expo/config-plugins');

const DISPLAY_SUPPORT = `
  // DRINK2_HIGH_REFRESH_BEGIN
  override fun onResume() {
    super.onResume()
    requestHighRefreshRate()
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    if (hasFocus) requestHighRefreshRate()
  }

  @Suppress("DEPRECATION")
  private fun requestHighRefreshRate() {
    val screen = windowManager.defaultDisplay
    val current = screen.mode
    val maximum = screen.supportedModes
      .filter { it.physicalWidth == current.physicalWidth && it.physicalHeight == current.physicalHeight }
      .maxOfOrNull { it.refreshRate } ?: screen.refreshRate
    val requested = maximum.coerceAtMost(120f)
    val params = window.attributes
    params.preferredRefreshRate = requested
    window.attributes = params
    if (android.os.Build.VERSION.SDK_INT >= 35) {
      window.decorView.requestedFrameRate = requested
    }
  }
  // DRINK2_HIGH_REFRESH_END
`;

function addDisplaySupport(source) {
  source = source.replace(/\r?\n[ \t]*\/\/ DRINK2_HIGH_REFRESH_BEGIN[\s\S]*?\/\/ DRINK2_HIGH_REFRESH_END[ \t]*\r?\n(?:[ \t]*\r?\n)*/g, '\n');
  if (!/class MainActivity\s*:\s*ReactActivity\(\)\s*\{/.test(source)) throw new Error('High-refresh plugin requires the Kotlin Expo MainActivity.');
  return source.replace(/class MainActivity\s*:\s*ReactActivity\(\)\s*\{/, (match) => match + DISPLAY_SUPPORT);
}
module.exports = (config) => {
  config = withInfoPlist(config, (mod) => { mod.modResults.CADisableMinimumFrameDurationOnPhone = true; return mod; });
  config = withAndroidManifest(config, (mod) => {
    const app = mod.modResults.manifest.application?.[0];
    if (app) app.$['android:hardwareAccelerated'] = 'true';
    return mod;
  });
  return withMainActivity(config, (mod) => {
    mod.modResults.contents = addDisplaySupport(mod.modResults.contents);
    return mod;
  });
};
module.exports.addDisplaySupport = addDisplaySupport;
