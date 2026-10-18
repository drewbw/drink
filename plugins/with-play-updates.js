const fs = require('node:fs/promises');
const path = require('node:path');
const { withAppBuildGradle, withMainApplication, withDangerousMod } = require('expo/config-plugins');

// Ask Play for the build available to this account/track; no guessed release numbers.
module.exports = (config) => {
  config = withAppBuildGradle(config, (mod) => {
    if (!mod.modResults.contents.includes('com.google.android.play:app-update:2.1.0')) {
      mod.modResults.contents = mod.modResults.contents.replace(/dependencies\s*\{/, "dependencies {\n    implementation 'com.google.android.play:app-update:2.1.0'");
    }
    return mod;
  });
  config = withMainApplication(config, (mod) => {
    if (!mod.modResults.contents.includes('add(Drink2PlayUpdatesPackage())')) {
      const next = mod.modResults.contents.replace(/PackageList\(this\)\.packages\.apply\s*\{/, '$&\n              add(Drink2PlayUpdatesPackage())');
      if (next === mod.modResults.contents) throw new Error('Could not register Drink2PlayUpdatesPackage in MainApplication.');
      mod.modResults.contents = next;
    }
    return mod;
  });
  return withDangerousMod(config, ['android', async (mod) => {
    const packageName = mod.android.package;
    const directory = path.join(mod.modRequest.platformProjectRoot, 'app/src/main/java', ...packageName.split('.'));
    await fs.mkdir(directory, { recursive: true });
    await fs.writeFile(path.join(directory, 'Drink2PlayUpdatesPackage.kt'), `package ${packageName}

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.*
import com.facebook.react.uimanager.ViewManager
import com.google.android.play.core.appupdate.AppUpdateManagerFactory
import com.google.android.play.core.install.model.UpdateAvailability

class Drink2PlayUpdatesModule(context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "Drink2PlayUpdates"
  @ReactMethod
  fun check(promise: Promise) {
    AppUpdateManagerFactory.create(reactApplicationContext).appUpdateInfo
      .addOnSuccessListener { info ->
        val available = info.updateAvailability() == UpdateAvailability.UPDATE_AVAILABLE ||
          info.updateAvailability() == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS
        val result = Arguments.createMap()
        result.putBoolean("available", available)
        result.putInt("build", info.availableVersionCode())
        promise.resolve(result)
      }
      .addOnFailureListener { error -> promise.reject("PLAY_UPDATE_CHECK", error.message, error) }
  }
}
class Drink2PlayUpdatesPackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> = listOf(Drink2PlayUpdatesModule(context))
  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}
`);
    return mod;
  }]);
};
