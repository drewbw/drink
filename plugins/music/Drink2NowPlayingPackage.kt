package __PACKAGE__

import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.IntentFilter
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.util.Base64
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule
import com.facebook.react.uimanager.ViewManager
import java.io.ByteArrayOutputStream

/**
 * Android only lets an app see other apps' media sessions (Spotify, Samsung Music, YouTube Music, ...) when the
 * person has granted it notification access. This service exists only so drink2 can be listed there; it does
 * nothing with notifications themselves.
 */
class Drink2NowPlayingListener : NotificationListenerService()

class Drink2NowPlayingPackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> = listOf(Drink2NowPlayingModule(context))
  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}

class Drink2NowPlayingModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  private val main = Handler(Looper.getMainLooper())
  private val listener = ComponentName(context, Drink2NowPlayingListener::class.java)
  private var manager: MediaSessionManager? = null
  private var controller: MediaController? = null
  private var watching = false
  private var volumeWatching = false
  /** Volume changes from the side buttons (or anyone else) re-send the snapshot, so other phones' sliders follow. */
  private val volumeChanged = object : BroadcastReceiver() {
    override fun onReceive(receiver: Context?, intent: Intent?) { main.post { emit() } }
  }
  private var lastArtworkKey: String? = null
  private var lastArtwork: String? = null

  override fun getName() = "Drink2NowPlaying"

  @ReactMethod fun addListener(@Suppress("UNUSED_PARAMETER") eventName: String) = Unit
  @ReactMethod fun removeListeners(@Suppress("UNUSED_PARAMETER") count: Double) = Unit

  @ReactMethod
  fun hasAccess(promise: Promise) {
    promise.resolve(NotificationManagerCompat.getEnabledListenerPackages(context).contains(context.packageName))
  }

  /** Opens drink2's own notification-access switch where Android supports it, otherwise the full list. */
  @ReactMethod
  fun openAccessSettings(promise: Promise) {
    val activity = context.currentActivity
    val direct = if (Build.VERSION.SDK_INT >= 30) Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
      .putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, listener.flattenToString()) else null
    val fallback = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
    for (intent in listOfNotNull(direct, fallback)) {
      try {
        if (activity != null) activity.startActivity(intent) else context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        promise.resolve(true)
        return
      } catch (_: Exception) { }
    }
    promise.resolve(false)
  }

  /** Opens the first music app on the phone from `packages` (in order); resolves its package, or null if none is installed. */
  @ReactMethod
  fun openMusicApp(packages: ReadableArray, promise: Promise) {
    val pm = context.packageManager
    for (index in 0 until packages.size()) {
      val name = packages.getString(index) ?: continue
      val launch = try { pm.getLaunchIntentForPackage(name) } catch (_: Exception) { null } ?: continue
      try {
        val activity = context.currentActivity
        if (activity != null) activity.startActivity(launch) else context.startActivity(launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        promise.resolve(name)
        return
      } catch (_: Exception) { }
    }
    promise.resolve(null)
  }

  /** Starts following whatever is playing; changes arrive as "Drink2NowPlayingChanged" events. */
  @ReactMethod
  fun start(promise: Promise) {
    main.post {
      try {
        val sessions = context.getSystemService(MediaSessionManager::class.java)
        if (!watching) {
          sessions.addOnActiveSessionsChangedListener(sessionsChanged, listener, main)
          watching = true
        }
        if (!volumeWatching) {
          try {
            ContextCompat.registerReceiver(context, volumeChanged, IntentFilter("android.media.VOLUME_CHANGED_ACTION"), ContextCompat.RECEIVER_EXPORTED)
            volumeWatching = true
          } catch (_: Exception) { }
        }
        manager = sessions
        follow(pick(sessions.getActiveSessions(listener)))
        promise.resolve(snapshot())
      } catch (error: SecurityException) {
        promise.reject("no_access", "drink2 needs notification access to see your music.", error)
      } catch (error: Exception) {
        promise.reject("music_failed", error.message ?: "Couldn't read what's playing.", error)
      }
    }
  }

  @ReactMethod
  fun stop() {
    main.post {
      try { if (watching) manager?.removeOnActiveSessionsChangedListener(sessionsChanged) } catch (_: Exception) { }
      watching = false
      if (volumeWatching) { try { context.unregisterReceiver(volumeChanged) } catch (_: Exception) { } }
      volumeWatching = false
      controller?.unregisterCallback(callback)
      controller = null
    }
  }

  @ReactMethod
  fun current(promise: Promise) { main.post { promise.resolve(snapshot()) } }

  /** Sets the music's volume (0-1): the phone's media volume, or a cast speaker's when the music plays there. */
  @ReactMethod
  fun setVolume(fraction: Double, promise: Promise) {
    main.post {
      val active = controller
      if (active == null) { promise.resolve(false); return@post }
      try {
        val max = active.playbackInfo?.maxVolume ?: 0
        if (max <= 0) { promise.resolve(false); return@post }
        val level = Math.round(fraction.coerceIn(0.0, 1.0) * max).toInt()
        active.setVolumeTo(level, 0)
        promise.resolve(true)
      } catch (error: Exception) {
        promise.reject("music_volume_failed", error.message ?: "Couldn't change the volume.", error)
      }
    }
  }

  /** play | pause | toggle | next | previous */
  @ReactMethod
  fun control(action: String, promise: Promise) {
    main.post {
      val active = controller ?: try { manager?.getActiveSessions(listener)?.let(::pick)?.also(::follow) } catch (_: Exception) { null }
      if (active == null) { promise.resolve(false); return@post }
      val controls = active.transportControls
      val playing = active.playbackState?.state == PlaybackState.STATE_PLAYING
      try {
        when (action) {
          "play" -> controls.play()
          "pause" -> controls.pause()
          "toggle" -> if (playing) controls.pause() else controls.play()
          "next" -> controls.skipToNext()
          "previous" -> controls.skipToPrevious()
          else -> { promise.resolve(false); return@post }
        }
        promise.resolve(true)
      } catch (error: Exception) {
        promise.reject("music_control_failed", error.message ?: "The music app didn't respond.", error)
      }
    }
  }

  override fun invalidate() {
    stop()
    super.invalidate()
  }

  private val sessionsChanged = MediaSessionManager.OnActiveSessionsChangedListener { list -> follow(pick(list ?: emptyList())) }

  private val callback = object : MediaController.Callback() {
    override fun onPlaybackStateChanged(state: PlaybackState?) {
      // Another app may have started playing: hand over to whichever session is actually playing now.
      if (state?.state != PlaybackState.STATE_PLAYING) {
        val playing = try { manager?.getActiveSessions(listener)?.firstOrNull { it.packageName != context.packageName && it.playbackState?.state == PlaybackState.STATE_PLAYING } } catch (_: Exception) { null }
        if (playing != null && playing.sessionToken != controller?.sessionToken) { follow(playing); return }
      }
      emit()
    }
    override fun onMetadataChanged(metadata: MediaMetadata?) = emit()
    override fun onAudioInfoChanged(info: MediaController.PlaybackInfo) = emit()
    override fun onSessionDestroyed() {
      controller?.unregisterCallback(this)
      controller = null
      follow(try { manager?.getActiveSessions(listener)?.let(::pick) } catch (_: Exception) { null })
    }
  }

  /** The session that's playing, otherwise the most recent one (Android lists the most recent first). */
  private fun pick(all: List<MediaController>): MediaController? {
    // drink2's own sounds (message send, etc.) never count as "the music".
    val list = all.filter { it.packageName != context.packageName }
    return list.firstOrNull { it.playbackState?.state == PlaybackState.STATE_PLAYING } ?: list.firstOrNull { it.metadata != null }
  }

  private fun follow(next: MediaController?) {
    if (next?.sessionToken != controller?.sessionToken) {
      controller?.unregisterCallback(callback)
      controller = next
      next?.registerCallback(callback, main)
    }
    emit()
  }

  private fun emit() {
    if (!context.hasActiveReactInstance()) return
    context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java).emit("Drink2NowPlayingChanged", snapshot())
  }

  private fun snapshot(): WritableMap? {
    val active = controller ?: return null
    val metadata = active.metadata ?: return null
    val title = metadata.getString(MediaMetadata.METADATA_KEY_TITLE) ?: metadata.getString(MediaMetadata.METADATA_KEY_DISPLAY_TITLE) ?: return null
    val state = active.playbackState
    val actions = state?.actions ?: 0L
    val artist = metadata.getString(MediaMetadata.METADATA_KEY_ARTIST) ?: metadata.getString(MediaMetadata.METADATA_KEY_ALBUM_ARTIST) ?: metadata.getString(MediaMetadata.METADATA_KEY_DISPLAY_SUBTITLE)
    val album = metadata.getString(MediaMetadata.METADATA_KEY_ALBUM)
    val duration = metadata.getLong(MediaMetadata.METADATA_KEY_DURATION)
    return Arguments.createMap().apply {
      putString("title", title)
      putString("artist", artist)
      putString("album", album)
      putString("sourcePackage", active.packageName)
      putString("sourceName", appName(active.packageName))
      putString("sourceIcon", appIcon(active.packageName))
      putBoolean("isPlaying", state?.state == PlaybackState.STATE_PLAYING || state?.state == PlaybackState.STATE_BUFFERING)
      if (state != null && state.position >= 0) putDouble("positionMs", state.position.toDouble()) else putNull("positionMs")
      // Where the position was measured, as wall-clock time, so other phones can keep the bar moving.
      if (state != null) putDouble("positionAt", (System.currentTimeMillis() - (android.os.SystemClock.elapsedRealtime() - state.lastPositionUpdateTime)).toDouble()) else putNull("positionAt")
      if (duration > 0) putDouble("durationMs", duration.toDouble()) else putNull("durationMs")
      // Spotify and others mark explicit songs for car screens with this key (androidx.media MediaConstants).
      putBoolean("explicit", try { metadata.getLong("android.media.IS_EXPLICIT") == 1L } catch (_: Exception) { false })
      val audio = active.playbackInfo
      if (audio != null && audio.maxVolume > 0) putDouble("volume", audio.currentVolume.toDouble() / audio.maxVolume) else putNull("volume")
      putBoolean("canNext", actions == 0L || actions and PlaybackState.ACTION_SKIP_TO_NEXT != 0L)
      putBoolean("canPrevious", actions == 0L || actions and PlaybackState.ACTION_SKIP_TO_PREVIOUS != 0L)
      val key = "${active.packageName}|$title|$artist|$album"
      putString("artworkKey", key)
      putString("artwork", artwork(key, metadata))
    }
  }

  private fun artwork(key: String, metadata: MediaMetadata): String? {
    if (key == lastArtworkKey) return lastArtwork
    val bitmap = metadata.getBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART) ?: metadata.getBitmap(MediaMetadata.METADATA_KEY_ART) ?: metadata.getBitmap(MediaMetadata.METADATA_KEY_DISPLAY_ICON)
    lastArtworkKey = key
    lastArtwork = bitmap?.let {
      try {
        val side = 160
        val scaled = Bitmap.createScaledBitmap(it, side, side, true)
        val out = ByteArrayOutputStream()
        scaled.compress(Bitmap.CompressFormat.JPEG, 72, out)
        "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
      } catch (_: Exception) { null }
    }
    // Some apps only hand over a web link to the cover instead of the picture: other phones can load that directly.
    if (lastArtwork == null) {
      lastArtwork = listOf(MediaMetadata.METADATA_KEY_ALBUM_ART_URI, MediaMetadata.METADATA_KEY_ART_URI, MediaMetadata.METADATA_KEY_DISPLAY_ICON_URI)
        .mapNotNull { metadata.getString(it) }
        .firstOrNull { it.startsWith("https://") && it.length <= 2000 }
    }
    // Some apps only attach the cover a moment after the title: try again next time rather than caching "none".
    if (lastArtwork == null) lastArtworkKey = null
    return lastArtwork
  }

  private val icons = HashMap<String, String?>()

  /** The music app's own launcher icon (its real logo), as a small PNG data URI. */
  private fun appIcon(packageName: String): String? = icons.getOrPut(packageName) {
    try {
      val drawable = context.packageManager.getApplicationIcon(packageName)
      val side = 72
      val bitmap = Bitmap.createBitmap(side, side, Bitmap.Config.ARGB_8888)
      val canvas = android.graphics.Canvas(bitmap)
      drawable.setBounds(0, 0, side, side)
      drawable.draw(canvas)
      val out = ByteArrayOutputStream()
      bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
      "data:image/png;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
    } catch (_: Exception) { null }
  }

  private fun appName(packageName: String): String = try {
    val pm = context.packageManager
    pm.getApplicationLabel(pm.getApplicationInfo(packageName, PackageManager.GET_META_DATA)).toString()
  } catch (_: Exception) { packageName }
}
