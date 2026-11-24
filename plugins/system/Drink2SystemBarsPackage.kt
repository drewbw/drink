package __PACKAGE__

import android.os.Build
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager

class Drink2SystemBarsPackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> = listOf(Drink2SystemBarsModule(context))
  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}

/**
 * Edge-to-edge Android draws a see-through "contrast" strip behind 3-button navigation. Over full-screen dark
 * content (the Moments camera) it shows as a tinted band, so screens can switch it off while they're in front.
 */
class Drink2SystemBarsModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "Drink2SystemBars"

  @ReactMethod
  fun setNavigationBarContrast(enforced: Boolean) {
    if (Build.VERSION.SDK_INT < 29) return
    val activity = context.currentActivity ?: return
    activity.runOnUiThread {
      try { activity.window.isNavigationBarContrastEnforced = enforced } catch (_: Exception) { }
    }
  }
}
