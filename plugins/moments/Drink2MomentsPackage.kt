package __PACKAGE__

import android.app.*
import android.app.job.*
import android.appwidget.*
import android.content.*
import android.content.res.Configuration
import android.graphics.*
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.text.TextPaint
import android.text.TextUtils
import android.util.AtomicFile
import android.util.Base64
import android.util.SizeF
import android.view.WindowManager
import android.widget.RemoteViews
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.ListenableWorker
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequest
import androidx.work.PeriodicWorkRequest
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.*
import com.facebook.react.uimanager.ViewManager
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.KeyStore
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import com.google.firebase.messaging.RemoteMessage
import expo.modules.notifications.service.ExpoFirebaseMessagingService

/**
 * Moments home-screen widget.
 *
 * Data flow: the JS app exchanges its Supabase session for a scoped, read-only
 * widget token (bound to that auth session server-side) and hands it to
 * [MomentsStore.configure]. From then on the widget is self-sufficient:
 * WorkManager refreshes it in the background, fetches up to 5 of the newest
 * valid moments from the moments-widget edge function, downloads and
 * downscales each thumbnail into app-private files, and writes a snapshot
 * atomically. Rendering only ever reads local files, never remote URLs, and
 * drops expired moments by their own expiry, even when the app never opens.
 * A failed fetch never wipes the last good snapshot.
 */
private object MomentsStore {
  val executor = Executors.newSingleThreadExecutor()
  private val lock = Any()
  const val EXPIRE = "__PACKAGE__.MOMENTS_EXPIRE"
  private const val KEY = "drink2-moments-widget"
  private const val PERIODIC_WORK = "drink2-moments-widget-periodic"
  private const val NOW_WORK = "drink2-moments-widget-now"
  private const val LEGACY_PERIODIC = 270101
  private const val LEGACY_IMMEDIATE = 270102
  private const val MAX_POSTS = 5
  private const val IMAGE_EDGE = 480
  // ARGB tile bytes travel through Binder with every RemoteViews update; keep
  // them far below the ~1 MB transaction limit (360^2 * 4 = ~518 KB).
  private const val TILE_PX = 360
  private const val TILE_PX_FALLBACK = 220
  // Author chip avatar: a tiny circle-cropped PNG (~37 KB decoded), drawn into
  // the tile itself, so it adds nothing to the RemoteViews bitmap budget.
  private const val AVATAR_PX = 96
  // Quick post widget: its frame is smaller than the photo widget and shares the
  // update with two label bitmaps, so it gets a slightly smaller ceiling.
  private const val QUICK_FRAME_PX = 320
  private const val LABEL_DP = 20f
  const val CAMERA_LINK = "drink2://moments/camera"
  const val UPLOAD_LINK = "drink2://moments/upload"
  // App palette (src/theme.ts).
  private const val INK = 0xFF11110F.toInt()
  private const val MUTED = 0xFF6F706B.toInt()
  private const val SURFACE = 0xFFF5F5F2.toInt()
  private const val LINE = 0xFFE6E6E1.toInt()
  private val AVATAR_FILE = Regex("a-[0-9a-f]{32}\\.png")
  private val HEX_COLOR = Regex("#[0-9A-Fa-f]{6}")
  private val GOOGLE_HOST = Regex("lh[0-9]+\\.googleusercontent\\.com")
  private val ID = Regex("[0-9a-fA-F-]{36}")
  private val running = AtomicBoolean(false)
  @Volatile private var again = false

  /** The photo widget ("Moments"). */
  fun widgetIds(c: Context): IntArray = AppWidgetManager.getInstance(c).getAppWidgetIds(ComponentName(c, MomentsWidgetReceiver::class.java)) ?: IntArray(0)
  /** The "Moments quick post" widget, which also shows the latest moment and so shares the same snapshot. */
  fun quickIds(c: Context): IntArray = AppWidgetManager.getInstance(c).getAppWidgetIds(ComponentName(c, MomentsQuickWidgetReceiver::class.java)) ?: IntArray(0)
  fun hasWidgets(c: Context) = widgetIds(c).isNotEmpty() || quickIds(c).isNotEmpty()
  fun prefs(c: Context): SharedPreferences = c.getSharedPreferences(KEY, Context.MODE_PRIVATE)
  private fun dir(c: Context) = File(c.noBackupFilesDir, "moments-widget").apply { mkdirs() }
  private fun snapshotFile(c: Context) = AtomicFile(File(dir(c), "snapshot.json"))
  private fun imageFile(c: Context, id: String) = File(dir(c), "m-${id.filter { it.isLetterOrDigit() || it == '-' }.take(64)}.jpg")
  /** Cached per avatar URL (URLs carry a ?v= version), shared by all of one author's moments. */
  private fun avatarFile(c: Context, url: String): File {
    // Signed storage URLs get a new token every fetch; key those by path alone.
    val key = if (url.contains("/storage/v1/object/sign/")) url.substringBefore('?') else url
    val hash = java.security.MessageDigest.getInstance("SHA-256").digest(key.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
    return File(dir(c), "a-${hash.take(32)}.png")
  }
  /** JSON null reads as the string "null" through optString; treat it as absent. */
  private fun JSONObject.text(name: String): String? = if (!has(name) || isNull(name)) null else optString(name).takeIf { it.isNotEmpty() }

  private fun key(): SecretKey {
    val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (store.getKey(KEY, null) as? SecretKey)?.let { return it }
    return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
      init(KeyGenParameterSpec.Builder(KEY, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
    }.generateKey()
  }
  fun seal(value: String): String {
    val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key()) }
    return Base64.encodeToString(cipher.iv + cipher.doFinal(value.toByteArray(Charsets.UTF_8)), Base64.NO_WRAP)
  }
  private fun unseal(value: String): String {
    val bytes = Base64.decode(value, Base64.NO_WRAP)
    val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, bytes.copyOfRange(0, 12))) }
    return String(cipher.doFinal(bytes.copyOfRange(12, bytes.size)), Charsets.UTF_8)
  }

  /** True when a readable token is stored for [owner]. */
  fun configuredFor(c: Context, owner: String): Boolean {
    val p = prefs(c)
    val sealed = p.getString("token", null) ?: return false
    if (p.getString("owner", null) != owner) return false
    // Shared preferences can be restored from a cloud backup onto a new phone
    // whose Keystore lacks the key. Such a token can never be read again.
    return try { unseal(sealed).length == 64 } catch (_: Exception) { dropToken(c, sealed); false }
  }

  fun configure(c: Context, endpoint: String, token: String, owner: String) {
    val uri = Uri.parse(endpoint)
    require(uri.scheme == "https" && uri.host == "aanlrvuwtmunkbmejoeg.supabase.co" && uri.path == "/functions/v1/moments-widget")
    require(token.matches(Regex("[0-9a-f]{64}")))
    synchronized(lock) {
      val p = prefs(c)
      if (p.getString("owner", "") != owner) { p.edit().clear().commit(); wipeFiles(c) }
      p.edit().putString("endpoint", endpoint).putString("token", seal(token)).putString("owner", owner).remove("post").remove("expires").commit()
    }
    File(c.noBackupFilesDir, "moment-widget.jpg").delete() // pre-snapshot builds
    schedule(c, immediate = false)
    render(c)
  }
  fun clear(c: Context) {
    synchronized(lock) { prefs(c).edit().clear().commit(); wipeFiles(c) }
    cancel(c)
    render(c)
  }
  private fun dropToken(c: Context, sealed: String) {
    synchronized(lock) {
      val p = prefs(c)
      if (p.getString("token", null) == sealed) { p.edit().clear().commit(); wipeFiles(c) }
    }
  }
  private fun wipeFiles(c: Context) {
    dir(c).listFiles()?.forEach { it.delete() }
    File(c.noBackupFilesDir, "moment-widget.jpg").delete()
  }

  private fun cancelLegacyJobs(c: Context) {
    runCatching {
      val scheduler = c.getSystemService(Context.JOB_SCHEDULER_SERVICE) as JobScheduler
      scheduler.cancel(LEGACY_PERIODIC); scheduler.cancel(LEGACY_IMMEDIATE)
    }
  }
  private fun expiryIntent(c: Context, flags: Int): PendingIntent? =
    PendingIntent.getBroadcast(c, 2701, Intent(c, MomentsWidgetReceiver::class.java).setAction(EXPIRE), flags or PendingIntent.FLAG_IMMUTABLE)
  fun cancel(c: Context) {
    cancelLegacyJobs(c)
    runCatching { WorkManager.getInstance(c).cancelUniqueWork(PERIODIC_WORK); WorkManager.getInstance(c).cancelUniqueWork(NOW_WORK) }
    expiryIntent(c, PendingIntent.FLAG_NO_CREATE)?.let { (c.getSystemService(Context.ALARM_SERVICE) as AlarmManager).cancel(it) }
  }
  /** Background refresh every 15 minutes (WorkManager survives reboots), plus an optional one-off refresh now. */
  fun schedule(c: Context, immediate: Boolean = true, replace: Boolean = false) {
    cancelLegacyJobs(c)
    if (!prefs(c).contains("token") || !hasWidgets(c)) return
    runCatching {
      val manager = WorkManager.getInstance(c)
      val online = Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
      manager.enqueueUniquePeriodicWork(PERIODIC_WORK, ExistingPeriodicWorkPolicy.KEEP,
        PeriodicWorkRequest.Builder(MomentsWidgetWorker::class.java, 15, TimeUnit.MINUTES)
          .setConstraints(online).setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 1, TimeUnit.MINUTES).build())
      if (immediate) manager.enqueueUniqueWork(NOW_WORK, if (replace) ExistingWorkPolicy.REPLACE else ExistingWorkPolicy.KEEP,
        OneTimeWorkRequest.Builder(MomentsWidgetWorker::class.java)
          .setConstraints(online).setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS).build())
    }
  }

  /** Refreshes the snapshot. Concurrent callers coalesce into one extra pass. False means "retry later". */
  fun refresh(c: Context): Boolean {
    var ok = true
    while (true) {
      if (!running.compareAndSet(false, true)) { again = true; return true }
      try { again = false; ok = refreshOnce(c) } finally { running.set(false) }
      if (!again) return ok
    }
  }

  private fun refreshOnce(c: Context): Boolean {
    val p = prefs(c)
    val sealed = p.getString("token", null)
    val endpoint = p.getString("endpoint", null)
    if (sealed == null || endpoint == null || !hasWidgets(c)) { render(c); return true }
    val owner = p.getString("owner", "") ?: ""
    val token = try { unseal(sealed) } catch (_: Exception) { dropToken(c, sealed); render(c); return true }
    try {
      val connection = URL(endpoint).openConnection() as HttpURLConnection
      val response: Pair<Int, String?> = try {
        connection.connectTimeout = 10_000; connection.readTimeout = 10_000
        connection.requestMethod = "POST"; connection.doOutput = true; connection.useCaches = false
        connection.setRequestProperty("Authorization", "Bearer $token")
        connection.setRequestProperty("Content-Type", "application/json")
        connection.outputStream.use { it.write("{}".toByteArray()) }
        val code = connection.responseCode
        Pair(code, if (code == 200) connection.inputStream.use { String(it.readBytesLimited(256 * 1024), Charsets.UTF_8) } else null)
      } finally { connection.disconnect() }
      val code = response.first
      val body = response.second
      if (code == 401 || code == 403) {
        // The auth session behind this token ended (sign-out, revoked or
        // replaced). Drop it along with its private photos; the app reconnects
        // the widget on its next foreground while the user is still signed in.
        dropToken(c, sealed); render(c); return true
      }
      if (code != 200 || body == null) throw IOException("Widget HTTP $code")
      val json = JSONObject(body)
      val now = System.currentTimeMillis()
      // Expiry is server time. Correct for a wrong device clock, which would
      // otherwise hide fresh moments or keep showing expired ones.
      val serverMs = json.optLong("server_ms", 0L)
      val skew = if (serverMs > 0L) now - serverMs else 0L
      val list = json.optJSONArray("posts") ?: JSONArray().apply { json.optJSONObject("post")?.let { put(it) } }
      val host = Uri.parse(endpoint).host
      // Last good avatar per author: a failed avatar download (flaky network, a
      // filtered host, a new ?v= URL) keeps showing the cached photo, not the initial.
      val previousAvatars = HashMap<String, String>()
      synchronized(lock) { readSnapshot(c) }?.optJSONArray("posts")?.let { old ->
        for (i in 0 until old.length()) {
          val item = old.optJSONObject(i) ?: continue
          val author = item.text("author_id")?.takeIf { it.matches(ID) } ?: continue
          val name = item.text("avatar")?.takeIf { it.matches(AVATAR_FILE) } ?: continue
          if (File(dir(c), name).length() > 0L) previousAvatars[author] = name
        }
      }
      val fresh = JSONArray()
      var wanted = 0
      for (i in 0 until minOf(list.length(), MAX_POSTS)) {
        val post = list.optJSONObject(i) ?: continue
        val id = post.optString("id")
        if (!id.matches(ID)) continue
        val expires = post.optLong("expires_ms", 0L) + skew
        if (expires <= now) continue
        wanted++
        val file = imageFile(c, id)
        if (!file.exists() || file.length() == 0L) {
          if (runCatching { download(post.optString("image_url"), host, file) }.isFailure) continue
        }
        val item = JSONObject().put("id", id).put("author", post.optString("author")).put("kind", post.optString("kind")).put("expires_ms", expires)
        val authorId = post.text("author_id")?.takeIf { it.matches(ID) }
        authorId?.let { item.put("author_id", it) }
        // Author avatar (newer servers only). On failure: the author's last cached
        // avatar, else the initial on a filled circle.
        post.text("avatar_url")?.let { url ->
          val avatar = avatarFile(c, url)
          if ((avatar.exists() && avatar.length() > 0L) || runCatching { downloadAvatar(url, host, avatar) }.isSuccess) item.put("avatar", avatar.name)
          else authorId?.let { previousAvatars[it] }?.let { item.put("avatar", it) }
        }
        post.text("avatar_color")?.takeIf { it.matches(HEX_COLOR) }?.let { item.put("avatar_color", it) }
        post.text("avatar_ink")?.takeIf { it.matches(HEX_COLOR) }?.let { item.put("avatar_ink", it) }
        fresh.put(item)
      }
      // Moments exist but no photo could be fetched: keep the last good snapshot.
      if (wanted > 0 && fresh.length() == 0) throw IOException("Widget thumbnails unavailable")
      synchronized(lock) {
        // Sign-out or account switching can happen during the HTTP requests.
        if (p.getString("token", null) != sealed) return true
        val snapshot = JSONObject().put("owner", owner).put("fetched_ms", now).put("posts", fresh)
        // The viewer's own posting streak, kept until the moment it would lapse.
        json.optJSONObject("streak")?.let { streak ->
          val count = streak.optInt("count", 0)
          val until = streak.optLong("until_ms", 0L)
          if (count > 0 && until > 0L) snapshot.put("streak", count).put("streak_until_ms", until + skew)
        }
        writeSnapshot(c, snapshot)
        p.edit().putLong("ok_ms", now).remove("error_ms").commit()
        val keep = (0 until fresh.length()).flatMap { val item = fresh.getJSONObject(it); listOfNotNull(imageFile(c, item.getString("id")).name, item.text("avatar")) }.toSet()
        dir(c).listFiles()?.forEach { if ((it.name.startsWith("m-") || it.name.startsWith("a-")) && it.name !in keep) it.delete() }
      }
      render(c)
      return true
    } catch (_: Exception) {
      synchronized(lock) { if (p.getString("token", null) == sealed) p.edit().putLong("error_ms", System.currentTimeMillis()).commit() }
      render(c)
      return false
    }
  }

  /** Downloads a thumbnail, center-crops it to a small square and stores a JPEG atomically. */
  private fun fetchBytes(url: String, limit: Int): ByteArray {
    val photo = URL(url).openConnection() as HttpURLConnection
    try {
      photo.connectTimeout = 10_000; photo.readTimeout = 15_000; photo.instanceFollowRedirects = false
      require(photo.responseCode == 200)
      return photo.inputStream.use { it.readBytesLimited(limit) }
    } finally { photo.disconnect() }
  }
  private fun moveInto(temp: File, target: File) {
    if (!temp.renameTo(target)) { target.delete(); if (!temp.renameTo(target)) { temp.delete(); throw IOException("Move failed") } }
  }

  /** Downloads an author avatar (own storage or Google only) and stores a small circle-cropped PNG. */
  private fun downloadAvatar(url: String, host: String?, target: File) {
    val uri = Uri.parse(url)
    require(uri.scheme == "https" && host != null && (uri.host == host || uri.host?.matches(GOOGLE_HOST) == true))
    val bytes = fetchBytes(url, 3 * 1024 * 1024)
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
    require(bounds.outWidth in 1..8000 && bounds.outHeight in 1..8000)
    val options = BitmapFactory.Options().apply {
      inSampleSize = 1
      while (bounds.outWidth / (inSampleSize * 2) >= AVATAR_PX && bounds.outHeight / (inSampleSize * 2) >= AVATAR_PX) inSampleSize *= 2
    }
    val decoded = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options) ?: throw IOException("Bad avatar")
    try {
      val side = minOf(decoded.width, decoded.height)
      val circle = Bitmap.createBitmap(AVATAR_PX, AVATAR_PX, Bitmap.Config.ARGB_8888)
      try {
        val left = (decoded.width - side) / 2f; val top = (decoded.height - side) / 2f
        val scale = AVATAR_PX.toFloat() / side
        val shader = BitmapShader(decoded, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP).apply { setLocalMatrix(Matrix().apply { setTranslate(-left, -top); postScale(scale, scale) }) }
        Canvas(circle).drawCircle(AVATAR_PX / 2f, AVATAR_PX / 2f, AVATAR_PX / 2f, Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG).apply { this.shader = shader })
        val temp = File(target.parentFile, "${target.name}.tmp")
        temp.outputStream().use { if (!circle.compress(Bitmap.CompressFormat.PNG, 100, it)) throw IOException("Encode failed") }
        moveInto(temp, target)
      } finally { circle.recycle() }
    } finally { decoded.recycle() }
  }

  private fun download(url: String, host: String?, target: File) {
    val uri = Uri.parse(url)
    require(uri.scheme == "https" && host != null && uri.host == host)
    val bytes = fetchBytes(url, 6 * 1024 * 1024)
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
    require(bounds.outWidth in 1..16000 && bounds.outHeight in 1..16000)
    val options = BitmapFactory.Options().apply {
      inSampleSize = 1
      while (bounds.outWidth / (inSampleSize * 2) >= IMAGE_EDGE && bounds.outHeight / (inSampleSize * 2) >= IMAGE_EDGE) inSampleSize *= 2
    }
    val decoded = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options) ?: throw IOException("Bad thumbnail")
    try {
      val side = minOf(decoded.width, decoded.height)
      val edge = minOf(IMAGE_EDGE, side)
      val square = Bitmap.createBitmap(edge, edge, Bitmap.Config.ARGB_8888)
      try {
        val left = (decoded.width - side) / 2; val top = (decoded.height - side) / 2
        Canvas(square).drawBitmap(decoded, Rect(left, top, left + side, top + side), Rect(0, 0, edge, edge), Paint(Paint.FILTER_BITMAP_FLAG))
        val temp = File(target.parentFile, "${target.name}.tmp")
        temp.outputStream().use { if (!square.compress(Bitmap.CompressFormat.JPEG, 85, it)) throw IOException("Encode failed") }
        moveInto(temp, target)
      } finally { square.recycle() }
    } finally { decoded.recycle() }
  }

  private fun writeSnapshot(c: Context, snapshot: JSONObject) {
    val file = snapshotFile(c)
    val out = file.startWrite()
    try { out.write(snapshot.toString().toByteArray(Charsets.UTF_8)); file.finishWrite(out) }
    catch (e: Exception) { file.failWrite(out); throw e }
  }
  private fun readSnapshot(c: Context): JSONObject? {
    val file = snapshotFile(c)
    if (!file.baseFile.exists()) return null
    return runCatching { JSONObject(String(file.readFully(), Charsets.UTF_8)) }.getOrNull()
  }

  /** What both widgets draw, read once per render from the local snapshot only. */
  private class Scene(val post: JSONObject?, val photo: Bitmap?, val avatar: Bitmap?, val title: String, val lines: List<String>, val streak: Int, val streakUntil: Long) {
    fun recycle() { photo?.recycle(); avatar?.recycle() }
  }

  private fun scene(c: Context, now: Long): Scene {
    var shown: JSONObject? = null
    var bitmap: Bitmap? = null
    var avatarBitmap: Bitmap? = null
    var title = "Moments"
    var lines = listOf<String>()
    var streak = 0
    var streakUntil = 0L
    synchronized(lock) {
      val p = prefs(c)
      val signedIn = p.contains("token")
      val snapshot = if (signedIn) readSnapshot(c) else null
      val posts = snapshot?.optJSONArray("posts")
      snapshot?.let { snap ->
        val until = snap.optLong("streak_until_ms", 0L)
        if (until > now) { streak = snap.optInt("streak", 0).coerceAtLeast(0); if (streak > 0) streakUntil = until }
      }
      if (posts != null) {
        for (i in 0 until posts.length()) {
          val item = posts.optJSONObject(i) ?: continue
          if (item.optLong("expires_ms", 0L) <= now) continue
          val file = imageFile(c, item.optString("id"))
          val decoded = if (file.exists()) BitmapFactory.decodeFile(file.absolutePath) else null
          if (decoded != null) {
            shown = item; bitmap = decoded
            item.text("avatar")?.takeIf { it.matches(AVATAR_FILE) }?.let { name ->
              val avatar = File(dir(c), name)
              if (avatar.exists()) avatarBitmap = runCatching { BitmapFactory.decodeFile(avatar.absolutePath) }.getOrNull()
            }
            break
          }
        }
      }
      val failing = p.getLong("error_ms", 0L) > p.getLong("ok_ms", 0L)
      if (bitmap == null) {
        if (!signedIn) lines = listOf("Open drink2 and sign in", "to see friends' moments")
        else if (snapshot != null) { title = "No new moments"; lines = if (failing) listOf("Can't refresh right now", "Tap to open drink2") else listOf("Friends' moments", "will show up here") }
        else if (failing) { title = "Can't load moments"; lines = listOf("Check your connection", "or tap to open drink2") }
        else { title = "Loading moments"; lines = listOf("Your circle, right here.") }
      }
    }
    return Scene(shown, bitmap, avatarBitmap, title, lines, streak, streakUntil)
  }

  /** Draws the newest non-expired cached moment, or a clear signed-out / empty / error / loading state, on both widgets. */
  fun render(c: Context) {
    val ids = widgetIds(c)
    val quick = quickIds(c)
    if (ids.isEmpty() && quick.isEmpty()) return
    val scene = scene(c, System.currentTimeMillis())
    val post = scene.post
    // Re-render right after the shown moment expires (or the streak lapses) so neither lingers.
    val alarm = c.getSystemService(Context.ALARM_SERVICE) as AlarmManager
    val next = listOfNotNull(post?.optLong("expires_ms"), scene.streakUntil.takeIf { it > 0L }).minOrNull()
    if (next != null) expiryIntent(c, PendingIntent.FLAG_UPDATE_CURRENT)?.let { runCatching { alarm.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next + 1_000L, it) } }
    else expiryIntent(c, PendingIntent.FLAG_NO_CREATE)?.let { alarm.cancel(it) }

    val link = "drink2://moments" + (if (post != null) "/${post.optString("id")}" else "")
    val streak = if (scene.streak > 0) " ${scene.streak} day posting streak." else ""
    val description = (if (post != null) "Moment from ${post.optString("author")}. Tap to open." else "${scene.title}. ${scene.lines.joinToString(" ")}") + streak
    try {
      if (ids.isNotEmpty()) renderPhotoWidgets(c, ids, scene, link, description)
      if (quick.isNotEmpty()) renderQuickWidgets(c, quick, scene, link, description)
    } finally { scene.recycle() }
  }

  private fun openApp(c: Context, requestCode: Int, link: String): PendingIntent {
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(link), c, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    return PendingIntent.getActivity(c, requestCode, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }

  private fun renderPhotoWidgets(c: Context, ids: IntArray, scene: Scene, link: String, description: String) {
    val manager = AppWidgetManager.getInstance(c)
    for (size in intArrayOf(maxTileSize(c), TILE_PX_FALLBACK)) {
      val tile = drawTile(c, size, scene, light = false, radius = 84f)
      try {
        for (id in ids) {
          val views = RemoteViews(c.packageName, R.layout.moments_widget)
          views.setImageViewBitmap(R.id.moments_photo, tile)
          views.setContentDescription(R.id.moments_photo, description)
          views.setOnClickPendingIntent(R.id.moments_root, openApp(c, id, link))
          manager.updateAppWidget(id, views)
        }
        return
      } catch (_: Exception) {
        // Usually TransactionTooLargeException: retry once with a smaller tile.
      } finally { tile.recycle() }
    }
  }

  /**
   * Quick post layouts, keyed by the smallest size (dp) each one needs. Android 12+
   * receives all of them at once and picks the closest fit itself while the user
   * resizes; older versions get the one [quickLayoutFor] picks from the options.
   */
  private enum class QuickLayout(val layout: Int, val minWidth: Float, val minHeight: Float) {
    ICONS(R.layout.moments_quick_widget_icons, 100f, 40f),
    ROW(R.layout.moments_quick_widget_row, 180f, 40f),
    STACK(R.layout.moments_quick_widget_stack, 100f, 108f),
    WIDE(R.layout.moments_quick_widget_wide, 220f, 108f),
  }

  private fun quickLayoutFor(widthDp: Int, heightDp: Int): QuickLayout = when {
    widthDp <= 0 || heightDp <= 0 -> QuickLayout.WIDE
    heightDp >= QuickLayout.STACK.minHeight -> if (widthDp >= QuickLayout.WIDE.minWidth) QuickLayout.WIDE else QuickLayout.STACK
    widthDp >= QuickLayout.ROW.minWidth -> QuickLayout.ROW
    else -> QuickLayout.ICONS
  }

  private fun renderQuickWidgets(c: Context, ids: IntArray, scene: Scene, link: String, description: String) {
    val manager = AppWidgetManager.getInstance(c)
    val camera = drawLabel(c, "Camera", Color.WHITE)
    val upload = drawLabel(c, "Upload", INK)
    try {
      for (size in intArrayOf(minOf(maxTileSize(c), QUICK_FRAME_PX), TILE_PX_FALLBACK)) {
        val frame = drawTile(c, size, scene, light = true, radius = 64f)
        try {
          for (id in ids) {
            val views = if (Build.VERSION.SDK_INT >= 31) {
              RemoteViews(QuickLayout.values().associate { SizeF(it.minWidth, it.minHeight) to quickViews(c, id, it, frame, camera, upload, link, description) })
            } else {
              // Portrait reports min width x max height; landscape the reverse.
              val options = manager.getAppWidgetOptions(id)
              val landscape = c.resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE
              val width = options.getInt(if (landscape) AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH else AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0)
              val height = options.getInt(if (landscape) AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT else AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0)
              quickViews(c, id, quickLayoutFor(width, height), frame, camera, upload, link, description)
            }
            manager.updateAppWidget(id, views)
          }
          return
        } catch (_: Exception) {
          // Usually TransactionTooLargeException: retry once with a smaller frame.
        } finally { frame.recycle() }
      }
    } finally { camera.recycle(); upload.recycle() }
  }

  private fun quickViews(c: Context, id: Int, layout: QuickLayout, frame: Bitmap, camera: Bitmap, upload: Bitmap, link: String, description: String): RemoteViews {
    val views = RemoteViews(c.packageName, layout.layout)
    views.setOnClickPendingIntent(R.id.quick_camera, openApp(c, id, CAMERA_LINK))
    views.setOnClickPendingIntent(R.id.quick_upload, openApp(c, id, UPLOAD_LINK))
    if (layout != QuickLayout.ICONS) {
      views.setImageViewBitmap(R.id.quick_camera_label, camera)
      views.setImageViewBitmap(R.id.quick_upload_label, upload)
    }
    if (layout == QuickLayout.WIDE) {
      views.setImageViewBitmap(R.id.quick_frame, frame)
      views.setContentDescription(R.id.quick_frame, description)
      views.setOnClickPendingIntent(R.id.quick_frame, openApp(c, id, link))
    }
    return views
  }

  private fun maxTileSize(c: Context): Int {
    // The RemoteViews bitmap budget is based on the physical display.
    @Suppress("DEPRECATION")
    val mode = runCatching { c.getSystemService(WindowManager::class.java).defaultDisplay.mode }.getOrNull() ?: return TILE_PX_FALLBACK
    return minOf(TILE_PX, kotlin.math.sqrt(.5 * mode.physicalWidth * mode.physicalHeight).toInt()).coerceAtLeast(96)
  }

  /**
   * Manrope from res/font. RemoteViews inflate app layouts in a restricted context
   * that ignores android:fontFamily="@font/...", so every widget word is drawn
   * into a bitmap here instead. Resources.getFont needs API 26; older phones
   * (minSdk 24) fall back to the closest system face.
   */
  private val typefaces = java.util.concurrent.ConcurrentHashMap<Int, Typeface>()
  private fun font(c: Context, res: Int, fallback: String): Typeface = typefaces.getOrPut(res) {
    (if (Build.VERSION.SDK_INT >= 26) runCatching { c.resources.getFont(res) }.getOrNull() else null) ?: Typeface.create(fallback, Typeface.NORMAL)
  }

  /** A pill label: text in Manrope SemiBold, 14dp, in a 20dp-tall bitmap the layout scales by height. */
  private fun drawLabel(c: Context, text: String, color: Int): Bitmap {
    val metrics = c.resources.displayMetrics
    val paint = TextPaint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG).apply {
      this.color = color; textSize = 14f * metrics.density; typeface = font(c, R.font.manrope_semibold, "sans-serif-medium")
    }
    val height = kotlin.math.ceil(LABEL_DP * metrics.density).toInt().coerceAtLeast(1)
    val width = kotlin.math.ceil(paint.measureText(text)).toInt() + 2
    val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
    bitmap.density = metrics.densityDpi
    Canvas(bitmap).drawText(text, 1f, height / 2f - (paint.descent() + paint.ascent()) / 2f, paint)
    return bitmap
  }

  private fun drawTile(c: Context, size: Int, scene: Scene, light: Boolean, radius: Float): Bitmap {
    val bitmap = scene.photo
    val post = scene.post
    val tile = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(tile)
    canvas.scale(size / 600f, size / 600f)
    val bounds = RectF(0f, 0f, 600f, 600f)
    canvas.clipPath(Path().apply { addRoundRect(bounds, radius, radius, Path.Direction.CW) })
    canvas.drawColor(if (light && bitmap == null) SURFACE else Color.rgb(20, 20, 20))
    val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
    val label = TextPaint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE; textSize = 44f; typeface = font(c, R.font.manrope_semibold, "sans-serif-medium") }
    if (bitmap != null) {
      val side = minOf(bitmap.width, bitmap.height)
      val left = (bitmap.width - side) / 2; val top = (bitmap.height - side) / 2
      canvas.drawBitmap(bitmap, Rect(left, top, left + side, top + side), bounds, paint)
      // A gentle bottom fade, so the avatar still reads on bright photos.
      paint.shader = LinearGradient(0f, 360f, 0f, 600f, intArrayOf(Color.TRANSPARENT, 0x4D000000), null, Shader.TileMode.CLAMP)
      canvas.drawRect(bounds, paint)
      paint.shader = null
      drawAuthorChip(c, canvas, scene.avatar, post?.optString("author")?.trim() ?: "", post)
      if (post?.optString("kind") == "video") {
        // Play badge: a drawn triangle, never a glyph that could render as an emoji.
        val badge = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0x66000000 }
        canvas.drawCircle(530f, 70f, 34f, badge)
        badge.color = Color.WHITE
        canvas.drawPath(Path().apply { moveTo(520f, 52f); lineTo(520f, 88f); lineTo(550f, 70f); close() }, badge)
      }
    } else {
      label.textAlign = Paint.Align.CENTER; label.textSize = 52f
      label.color = if (light) INK else Color.WHITE
      label.typeface = font(c, R.font.manrope_bold, "sans-serif-medium")
      val top = 300f - scene.lines.size * 22f
      canvas.drawText(TextUtils.ellipsize(scene.title, label, 520f, TextUtils.TruncateAt.END).toString(), 300f, top, label)
      label.textSize = 30f; label.color = if (light) MUTED else 0xFFAFAFAB.toInt()
      label.typeface = font(c, R.font.manrope_medium, "sans-serif")
      scene.lines.forEachIndexed { index, line -> canvas.drawText(TextUtils.ellipsize(line, label, 520f, TextUtils.TruncateAt.END).toString(), 300f, top + 56f + index * 42f, label) }
      if (light) {
        // Hairline edge so the light frame reads as a frame on the white widget.
        val edge = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeWidth = 4f; color = LINE }
        canvas.drawRoundRect(RectF(2f, 2f, 598f, 598f), radius - 2f, radius - 2f, edge)
      }
    }
    if (scene.streak > 0) drawStreak(c, canvas, scene.streak, light = light && bitmap == null)
    return tile
  }

  /**
   * Posting streak: a flame and the day count in a tinted pill, top-left. Warm
   * glass over a photo or the dark tile; a soft clay tint on the light frame.
   * Colours follow the app's streak flame (MomentsScreen / send celebration).
   */
  private fun drawStreak(c: Context, canvas: Canvas, count: Int, light: Boolean) {
    val value = if (count > 999) "999+" else count.toString()
    val text = TextPaint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG).apply {
      textSize = 40f; typeface = font(c, R.font.manrope_bold, "sans-serif-medium")
      color = if (light) 0xFF9B6238.toInt() else 0xFFFFEEDD.toInt()
    }
    val height = 72f; val icon = 44f; val start = 14f; val gap = 4f; val end = 24f
    val left = 28f; val top = 28f
    val box = RectF(left, top, left + start + icon + gap + text.measureText(value) + end, top + height)
    val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = if (light) 0x26C17036 else 0xA84A2610.toInt() }
    canvas.drawRoundRect(box, height / 2f, height / 2f, fill)
    canvas.save()
    canvas.translate(box.left + start, box.centerY() - icon / 2f)
    canvas.scale(icon / 24f, icon / 24f)
    canvas.drawPath(FLAME, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = if (light) 0xFFC17036.toInt() else 0xFFFFA45C.toInt() })
    canvas.restore()
    canvas.drawText(value, box.left + start + icon + gap, box.centerY() - (text.descent() + text.ascent()) / 2f, text)
  }

  /** Ionicons "flame" (the app's streak icon) in a 24-unit box, traced from the icon font. */
  private val FLAME: Path by lazy {
    val data = "M9.42 1.88Q9.94 1.59 11.34 2.06Q13.41 2.72 15.28 4.64Q18.56 7.88 19.31 12.8Q19.69 15.14 19.36 16.73Q18.8 19.5 16.55 21.23Q13.88 23.3 10.55 22.64Q8.06 22.12 6.4 20.23Q4.73 18.33 4.55 15.84Q4.41 14.58 4.88 13.22Q5.3 11.95 6.8 9.61Q7.41 8.67 7.73 8.16Q9.52 5.25 9.09 3Q8.95 2.44 9.07 2.2Q9.19 1.97 9.42 1.88Z" +
      "M11.77 12.84Q11.48 12.66 11.3 12.84Q11.2 12.94 11.06 13.36Q10.92 13.78 10.55 14.62Q9.75 16.36 9.75 17.53Q9.75 19.17 10.55 19.92Q11.11 20.53 12 20.53Q13.64 20.53 14.11 18.75Q14.2 18.33 14.2 17.62Q14.2 16.92 14.11 16.5Q13.83 15.38 13.12 14.3Q12.42 13.27 11.77 12.84Z"
    val tokens = Regex("[MQZ]|-?[0-9.]+").findAll(data).map { it.value }.toList()
    Path().apply {
      fillType = Path.FillType.EVEN_ODD
      var i = 0
      fun n() = tokens[i++].toFloat()
      while (i < tokens.size) when (tokens[i++]) {
        "M" -> moveTo(n(), n())
        "Q" -> quadTo(n(), n(), n(), n())
        "Z" -> close()
      }
    }
  }

  /** Author avatar tucked into the bottom-left corner: a plain circle, no ring or shadow; the initial on a filled circle when there is no photo. */
  private fun drawAuthorChip(c: Context, canvas: Canvas, avatar: Bitmap?, author: String, post: JSONObject?) {
    // Inset 28 units from both edges, matching the streak pill in the opposite corner.
    val r = 40f; val cx = 28f + r; val cy = 600f - 28f - r
    if (avatar != null) {
      // A fresh, fully opaque paint: drawBitmap applies the paint's alpha.
      val photo = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
      // Clip as well, in case a cached avatar predates the circle crop.
      canvas.save()
      canvas.clipPath(Path().apply { addCircle(cx, cy, r, Path.Direction.CW) })
      canvas.drawBitmap(avatar, null, RectF(cx - r, cy - r, cx + r, cy + r), photo)
      canvas.restore()
    } else {
      val fill = post?.text("avatar_color")?.let { runCatching { Color.parseColor(it) }.getOrNull() }
      val ink = post?.text("avatar_ink")?.let { runCatching { Color.parseColor(it) }.getOrNull() }
      val disc = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = fill ?: Color.rgb(58, 58, 60) }
      canvas.drawCircle(cx, cy, r, disc)
      val initial = if (author.isEmpty()) "?" else author.substring(0, author.offsetByCodePoints(0, 1)).uppercase()
      val text = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
        color = if (fill != null) ink ?: Color.rgb(40, 40, 40) else Color.WHITE
        textSize = 40f; textAlign = Paint.Align.CENTER; typeface = font(c, R.font.manrope_semibold, "sans-serif-medium")
      }
      canvas.drawText(initial, cx, cy - (text.descent() + text.ascent()) / 2f, text)
    }
  }

  private fun java.io.InputStream.readBytesLimited(limit: Int): ByteArray {
    val out = java.io.ByteArrayOutputStream()
    val buffer = ByteArray(8192)
    while (true) { val count = read(buffer); if (count < 0) break; if (out.size() + count > limit) throw IOException("Response too large"); out.write(buffer, 0, count) }
    return out.toByteArray()
  }
}

class MomentsWidgetReceiver : AppWidgetProvider() {
  override fun onEnabled(c: Context) { MomentsStore.schedule(c) }
  // The quick post widget shows the same snapshot: keep refreshing while one remains.
  override fun onDisabled(c: Context) { if (!MomentsStore.hasWidgets(c)) MomentsStore.cancel(c) }
  override fun onUpdate(c: Context, manager: AppWidgetManager, ids: IntArray) { MomentsStore.render(c); MomentsStore.schedule(c) }
  override fun onAppWidgetOptionsChanged(c: Context, manager: AppWidgetManager, id: Int, options: Bundle) { MomentsStore.render(c) }
  override fun onReceive(c: Context, intent: Intent) {
    super.onReceive(c, intent)
    when (intent.action) {
      MomentsStore.EXPIRE -> { MomentsStore.render(c); MomentsStore.schedule(c, replace = true) }
      Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED -> { MomentsStore.render(c); MomentsStore.schedule(c) }
    }
  }
}
/**
 * "Moments quick post": Camera and Upload pills that deep-link into the app, plus
 * the latest moment in a frame when there is room. Responsive: see QuickLayout.
 */
class MomentsQuickWidgetReceiver : AppWidgetProvider() {
  override fun onEnabled(c: Context) { MomentsStore.schedule(c) }
  override fun onDisabled(c: Context) { if (!MomentsStore.hasWidgets(c)) MomentsStore.cancel(c) }
  override fun onUpdate(c: Context, manager: AppWidgetManager, ids: IntArray) { MomentsStore.render(c); MomentsStore.schedule(c) }
  // Before Android 12 the layout is chosen from these sizes; 12+ also re-renders harmlessly.
  override fun onAppWidgetOptionsChanged(c: Context, manager: AppWidgetManager, id: Int, options: Bundle) { MomentsStore.render(c) }
  override fun onReceive(c: Context, intent: Intent) {
    super.onReceive(c, intent)
    when (intent.action) {
      Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED -> { MomentsStore.render(c); MomentsStore.schedule(c) }
    }
  }
}
// Preserve Expo's complete notification/token handling, with a native widget
// refresh hint even when React Native is not running. No second FCM consumer.
class MomentsFirebaseMessagingService : ExpoFirebaseMessagingService() {
  override fun onMessageReceived(remoteMessage: RemoteMessage) {
    try { super.onMessageReceived(remoteMessage) } finally {
      val kind = remoteMessage.data["notificationKind"] ?: runCatching { JSONObject(remoteMessage.data["body"] ?: "{}").optString("notificationKind") }.getOrDefault("")
      if (kind == "moment-post" || kind == "moment-reaction") MomentsStore.schedule(applicationContext, replace = true)
    }
  }
}
class MomentsWidgetWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
  override fun doWork(): ListenableWorker.Result {
    if (!MomentsStore.hasWidgets(applicationContext)) return ListenableWorker.Result.success()
    if (MomentsStore.refresh(applicationContext)) return ListenableWorker.Result.success()
    return if (runAttemptCount < 4) ListenableWorker.Result.retry() else ListenableWorker.Result.success()
  }
}
// Older builds scheduled this JobService directly. It stays registered so a job
// left behind by an app update hands over to WorkManager instead of failing.
class MomentsWidgetJob : JobService() {
  override fun onStartJob(params: JobParameters): Boolean {
    MomentsStore.schedule(applicationContext)
    return false
  }
  override fun onStopJob(params: JobParameters) = false
}
class Drink2MomentsModule(private val c: ReactApplicationContext) : ReactContextBaseJavaModule(c) {
  override fun getName() = "Drink2Moments"
  @ReactMethod fun configure(endpoint: String, token: String, owner: String, promise: Promise) {
    try {
      MomentsStore.configure(c, endpoint, token, owner)
      MomentsStore.executor.execute { if (!MomentsStore.refresh(c)) MomentsStore.schedule(c) }
      promise.resolve(true)
    } catch (e: Exception) { promise.reject("MOMENTS_WIDGET", e.message, e) }
  }
  @ReactMethod fun clear(promise: Promise) { try { MomentsStore.clear(c); promise.resolve(true) } catch (e: Exception) { promise.reject("MOMENTS_WIDGET", e.message, e) } }
  @ReactMethod fun refresh(promise: Promise) {
    MomentsStore.executor.execute {
      val ok = try { MomentsStore.refresh(c) } catch (_: Exception) { false }
      if (!ok) MomentsStore.schedule(c)
      promise.resolve(ok)
    }
  }
  /** Lets JS reconnect the widget whenever the native token is missing, unreadable or belongs to someone else. */
  @ReactMethod fun status(owner: String, promise: Promise) {
    MomentsStore.executor.execute {
      try {
        val map = Arguments.createMap()
        map.putBoolean("configured", MomentsStore.configuredFor(c, owner))
        map.putInt("widgets", MomentsStore.widgetIds(c).size + MomentsStore.quickIds(c).size)
        promise.resolve(map)
      } catch (e: Exception) { promise.reject("MOMENTS_WIDGET", e.message, e) }
    }
  }
  @ReactMethod fun requestPin(promise: Promise) {
    val manager = AppWidgetManager.getInstance(c)
    if (Build.VERSION.SDK_INT >= 26 && manager.isRequestPinAppWidgetSupported) promise.resolve(manager.requestPinAppWidget(ComponentName(c, MomentsWidgetReceiver::class.java), null, null))
    else promise.resolve(false)
  }
}
class Drink2MomentsPackage : ReactPackage {
  override fun createNativeModules(c: ReactApplicationContext): List<NativeModule> = listOf(Drink2MomentsModule(c))
  override fun createViewManagers(c: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}
