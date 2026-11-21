package __PACKAGE__

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.ViewManager
import java.io.File
import java.util.UUID
import java.util.concurrent.Executors

/** Lets DRINK2 appear in the Android share sheet for photos and videos, and hands the shared file to Moments. */
class Drink2SharePackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> = listOf(Drink2ShareModule(context))
  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}

class Drink2ShareModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context), ActivityEventListener {
  private val executor = Executors.newSingleThreadExecutor()
  private var pending: Intent? = null

  init { context.addActivityEventListener(this) }

  override fun getName() = "Drink2Share"

  override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) = Unit

  override fun onNewIntent(intent: Intent) {
    if (!isMediaShare(intent)) return
    pending = intent
    if (context.hasActiveReactInstance()) {
      context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java).emit("Drink2ShareReceived", null)
    }
  }

  @ReactMethod fun addListener(@Suppress("UNUSED_PARAMETER") eventName: String) = Unit
  @ReactMethod fun removeListeners(@Suppress("UNUSED_PARAMETER") count: Double) = Unit

  /** Resolves the newest shared photo/video as a private file copy, or null. Each share is handed out once. */
  @ReactMethod
  fun takeShared(promise: Promise) {
    var intent = pending
    pending = null
    if (intent == null) {
      val launch = context.currentActivity?.intent
      if (launch != null && isMediaShare(launch)) {
        intent = launch
        // A JS reload must not reopen the same share.
        context.currentActivity?.intent = Intent(launch).setAction(Intent.ACTION_MAIN).also { it.removeExtra(Intent.EXTRA_STREAM) }
      }
    }
    val share = intent
    if (share == null) { promise.resolve(null); return }
    executor.execute {
      try {
        val uri = streamOf(share) ?: run { promise.resolve(null); return@execute }
        val resolver = context.contentResolver
        val mime = resolver.getType(uri) ?: share.type ?: "application/octet-stream"
        if (!mime.startsWith("image/") && !mime.startsWith("video/")) { promise.resolve(null); return@execute }
        val extension = MimeTypeMap.getSingleton().getExtensionFromMimeType(mime) ?: if (mime.startsWith("video/")) "mp4" else "jpg"
        val folder = File(context.cacheDir, "shared-moments").apply { mkdirs() }
        // Keep only the most recent few shares on disk.
        folder.listFiles()?.sortedByDescending { it.lastModified() }?.drop(4)?.forEach { it.delete() }
        val target = File(folder, "${UUID.randomUUID()}.$extension")
        resolver.openInputStream(uri)?.use { input -> target.outputStream().use { output -> input.copyTo(output) } }
          ?: throw IllegalStateException("The shared file could not be opened.")
        val result = Arguments.createMap().apply {
          putString("uri", Uri.fromFile(target).toString())
          putString("mimeType", mime)
          putString("kind", if (mime.startsWith("video/")) "video" else "photo")
          putString("name", displayName(uri))
        }
        promise.resolve(result)
      } catch (error: Exception) {
        promise.reject("share_failed", error.message ?: "The shared file could not be opened.", error)
      }
    }
  }

  private fun isMediaShare(intent: Intent): Boolean {
    if (intent.action != Intent.ACTION_SEND && intent.action != Intent.ACTION_SEND_MULTIPLE) return false
    val type = intent.type ?: return streamOf(intent) != null
    return type.startsWith("image/") || type.startsWith("video/") || type == "*/*"
  }

  @Suppress("DEPRECATION")
  private fun streamOf(intent: Intent): Uri? = when (intent.action) {
    Intent.ACTION_SEND -> if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java) else intent.getParcelableExtra(Intent.EXTRA_STREAM)
    Intent.ACTION_SEND_MULTIPLE -> (if (Build.VERSION.SDK_INT >= 33) intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java) else intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM))?.firstOrNull()
    else -> null
  } ?: intent.clipData?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.uri

  private fun displayName(uri: Uri): String? = try {
    context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
      if (cursor.moveToFirst()) cursor.getString(0) else null
    }
  } catch (_: Exception) { null }
}
