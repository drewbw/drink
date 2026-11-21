package __PACKAGE__

import android.app.*
import android.app.job.*
import android.appwidget.*
import android.content.*
import android.graphics.*
import android.net.Uri
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.text.TextPaint
import android.text.TextUtils
import android.util.Base64
import android.view.View
import android.view.WindowManager
import android.widget.RemoteViews
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.*
import com.facebook.react.uimanager.ViewManager
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.KeyStore
import java.util.concurrent.Executors
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import com.google.firebase.messaging.RemoteMessage
import expo.modules.notifications.service.ExpoFirebaseMessagingService

private object MomentsStore {
  val executor = Executors.newSingleThreadExecutor()
  private const val PERIODIC = 270101
  private const val IMMEDIATE = 270102
  private const val KEY = "drink2-moments-widget"
  fun hasWidgets(c: Context) = AppWidgetManager.getInstance(c).getAppWidgetIds(ComponentName(c,MomentsWidgetReceiver::class.java)).isNotEmpty()
  fun prefs(c: Context) = c.getSharedPreferences(KEY, Context.MODE_PRIVATE)
  private fun image(c: Context) = File(c.noBackupFilesDir, "moment-widget.jpg")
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
  @Synchronized fun configure(c: Context, endpoint: String, token: String, owner: String) {
    val uri = Uri.parse(endpoint)
    require(uri.scheme == "https" && uri.host == "aanlrvuwtmunkbmejoeg.supabase.co" && uri.path == "/functions/v1/moments-widget")
    require(token.matches(Regex("[0-9a-f]{64}")))
    if (prefs(c).getString("owner", "") != owner) { prefs(c).edit().clear().commit(); image(c).delete() }
    prefs(c).edit().putString("endpoint", endpoint).putString("token", seal(token)).putString("owner", owner).commit()
    schedule(c)
  }
  @Synchronized fun clear(c: Context) {
    prefs(c).edit().clear().commit(); image(c).delete()
    cancel(c)
    render(c)
  }
  fun cancel(c: Context) {
    val scheduler = c.getSystemService(Context.JOB_SCHEDULER_SERVICE) as JobScheduler
    scheduler.cancel(PERIODIC); scheduler.cancel(IMMEDIATE)
  }
  fun schedule(c: Context, immediate: Boolean = true) {
    if (!prefs(c).contains("token") || !hasWidgets(c)) return
    val scheduler = c.getSystemService(Context.JOB_SCHEDULER_SERVICE) as JobScheduler
    val service = ComponentName(c, MomentsWidgetJob::class.java)
    scheduler.schedule(JobInfo.Builder(PERIODIC, service).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
      .setPeriodic(15 * 60 * 1000L).setBackoffCriteria(30_000, JobInfo.BACKOFF_POLICY_EXPONENTIAL).build())
    if (immediate) scheduler.schedule(JobInfo.Builder(IMMEDIATE, service).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setMinimumLatency(0).build())
  }
  fun refresh(c: Context): Boolean {
    if (!hasWidgets(c)) return true
    val encrypted = prefs(c).getString("token", null) ?: return false.also { render(c) }
    val endpoint = prefs(c).getString("endpoint", null) ?: return false
    try {
      val connection = URL(endpoint).openConnection() as HttpURLConnection
      connection.connectTimeout = 8_000; connection.readTimeout = 8_000
      connection.requestMethod = "POST"; connection.doOutput = true
      connection.setRequestProperty("Authorization", "Bearer ${unseal(encrypted)}")
      connection.setRequestProperty("Content-Type", "application/json")
      connection.outputStream.use { it.write("{}".toByteArray()) }
      val response = try {
        if (connection.responseCode == 401) {
          synchronized(this) { if (prefs(c).getString("token", "") == encrypted) clear(c) }
          return false
        }
        if (connection.responseCode != 200) throw IllegalStateException("Widget unavailable")
        JSONObject(connection.inputStream.bufferedReader().use { it.readText() })
      } finally { connection.disconnect() }
      val post = response.optJSONObject("post")
      var bytes: ByteArray? = null
      if (post != null) {
        val url = Uri.parse(post.getString("image_url"))
        require(url.scheme == "https" && url.host == "aanlrvuwtmunkbmejoeg.supabase.co")
        val photo = URL(url.toString()).openConnection() as HttpURLConnection
        photo.connectTimeout = 8_000; photo.readTimeout = 8_000; photo.instanceFollowRedirects = false
        try {
          require(photo.responseCode == 200)
          bytes = photo.inputStream.use { it.readBytesLimited(2 * 1024 * 1024) }
        } finally { photo.disconnect() }
      }
      synchronized(this) {
        // Logout/account switching can happen during either HTTP request.
        if (prefs(c).getString("token", "") != encrypted) return false
        if (post == null) {
          image(c).delete(); prefs(c).edit().remove("post").remove("expires").commit()
        } else {
          val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
          BitmapFactory.decodeByteArray(bytes!!,0,bytes!!.size,bounds)
          require(bounds.outWidth in 1..16000 && bounds.outHeight in 1..16000)
          val options = BitmapFactory.Options().apply {
            inSampleSize = 1
            while (bounds.outWidth / inSampleSize > 1200 || bounds.outHeight / inSampleSize > 1200) inSampleSize *= 2
          }
          val bitmap = BitmapFactory.decodeByteArray(bytes!!, 0, bytes!!.size,options) ?: throw IllegalArgumentException("Bad thumbnail")
          try {
            val scale = 600f / maxOf(bitmap.width, bitmap.height)
            val small = Bitmap.createScaledBitmap(bitmap, (bitmap.width * minOf(1f,scale)).toInt().coerceAtLeast(1), (bitmap.height * minOf(1f,scale)).toInt().coerceAtLeast(1), true)
            try { image(c).outputStream().use { small.compress(Bitmap.CompressFormat.JPEG, 86, it) } }
            finally { if (small !== bitmap) small.recycle() }
          } finally { bitmap.recycle() }
          prefs(c).edit().putString("post", post.toString()).putLong("expires", post.getLong("expires_ms")).commit()
          val intent = Intent(c, MomentsWidgetReceiver::class.java).setAction("__PACKAGE__.MOMENTS_EXPIRE")
          val pending = PendingIntent.getBroadcast(c, 2701, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
          (c.getSystemService(Context.ALARM_SERVICE) as AlarmManager).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, post.getLong("expires_ms"), pending)
        }
        render(c)
      }
      return true
    } catch (_: Exception) { render(c); return false }
  }
  @Synchronized fun render(c: Context) {
    val manager = AppWidgetManager.getInstance(c)
    val ids = manager.getAppWidgetIds(ComponentName(c, MomentsWidgetReceiver::class.java))
    val stored = prefs(c).getString("post", null)
    val post = if (stored != null && prefs(c).getLong("expires", 0)>System.currentTimeMillis()) runCatching { JSONObject(stored) }.getOrNull() else null
    val bitmap = if (post != null && image(c).exists()) BitmapFactory.decodeFile(image(c).absolutePath) else null
    // Launcher grid cells are often rectangular. Draw a square once and fit it
    // inside the allotted area so every launcher preserves the product shape.
    @Suppress("DEPRECATION")
    val displayMode = c.getSystemService(WindowManager::class.java).defaultDisplay.mode
    // The RemoteViews bitmap budget uses the physical display, even when an
    // emulator or accessibility setting overrides the app's logical resolution.
    val pixelSize = minOf(512, kotlin.math.sqrt(.75 * displayMode.physicalWidth * displayMode.physicalHeight).toInt()).coerceAtLeast(64)
    val tile = Bitmap.createBitmap(pixelSize, pixelSize, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(tile)
    canvas.scale(pixelSize / 600f, pixelSize / 600f)
    val bounds = RectF(0f, 0f, 600f, 600f)
    canvas.clipPath(Path().apply { addRoundRect(bounds, 84f, 84f, Path.Direction.CW) })
    canvas.drawColor(Color.rgb(20,20,20))
    val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
    val label = TextPaint(Paint.ANTI_ALIAS_FLAG).apply { color=Color.WHITE; textSize=44f; typeface=Typeface.create("sans-serif-medium",Typeface.NORMAL) }
    if (bitmap != null) {
      val side = minOf(bitmap.width,bitmap.height)
      val left=(bitmap.width-side)/2; val top=(bitmap.height-side)/2
      canvas.drawBitmap(bitmap,Rect(left,top,left+side,top+side),bounds,paint)
      paint.shader=LinearGradient(0f,360f,0f,600f,intArrayOf(Color.TRANSPARENT,0xC9000000.toInt()),null,Shader.TileMode.CLAMP)
      canvas.drawRect(bounds,paint)
      canvas.drawText(TextUtils.ellipsize(post?.optString("author") ?: "",label,504f,TextUtils.TruncateAt.END).toString(),48f,548f,label)
      if (post?.optString("kind")=="video") { label.textSize=40f; canvas.drawText("▶",504f,88f,label) }
    } else {
      label.textAlign=Paint.Align.CENTER; label.textSize=56f
      canvas.drawText("Moments",300f,290f,label)
      label.textSize=28f; label.color=0xFFAFAFAB.toInt()
      canvas.drawText("Your circle, right here.",300f,344f,label)
    }
    try { for (id in ids) {
      val views = RemoteViews(c.packageName, R.layout.moments_widget)
      views.setImageViewBitmap(R.id.moments_photo,tile)
      views.setContentDescription(R.id.moments_photo,if(bitmap!=null) "Moment from ${post?.optString("author")}" else "Moments. Your circle, right here.")
      val link = "drink2://moments" + (if (bitmap != null) "/${post?.optString("id")}" else "")
      val intent = Intent(Intent.ACTION_VIEW,Uri.parse(link),c,MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
      views.setOnClickPendingIntent(R.id.moments_root,PendingIntent.getActivity(c,id,intent,PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
      runCatching { manager.updateAppWidget(id,views) }
    } } finally { bitmap?.recycle(); tile.recycle() }
  }
  private fun java.io.InputStream.readBytesLimited(limit: Int): ByteArray {
    val out = java.io.ByteArrayOutputStream()
    val buffer = ByteArray(8192)
    while (true) { val count = read(buffer); if (count<0) break; require(out.size()+count<=limit); out.write(buffer,0,count) }
    return out.toByteArray()
  }
}

class MomentsWidgetReceiver : AppWidgetProvider() {
  override fun onDisabled(c: Context) { MomentsStore.cancel(c) }
  override fun onUpdate(c: Context, manager: AppWidgetManager, ids: IntArray) { MomentsStore.render(c); MomentsStore.schedule(c) }
  override fun onReceive(c: Context, intent: Intent) {
    super.onReceive(c,intent)
    if (intent.action == "__PACKAGE__.MOMENTS_EXPIRE") { MomentsStore.render(c); MomentsStore.schedule(c) }
    if (intent.action == Intent.ACTION_BOOT_COMPLETED || intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) MomentsStore.schedule(c)
  }
}
// Preserve Expo's complete notification/token handling, with a native widget
// refresh hint even when React Native is not running. No second FCM consumer.
class MomentsFirebaseMessagingService : ExpoFirebaseMessagingService() {
  override fun onMessageReceived(remoteMessage: RemoteMessage) {
    try { super.onMessageReceived(remoteMessage) } finally {
      val kind = remoteMessage.data["notificationKind"] ?: runCatching { JSONObject(remoteMessage.data["body"] ?: "{}").optString("notificationKind") }.getOrDefault("")
      if (kind == "moment-post" || kind == "moment-reaction") MomentsStore.schedule(applicationContext)
    }
  }
}
class MomentsWidgetJob : JobService() {
  override fun onStartJob(params: JobParameters): Boolean {
    MomentsStore.executor.execute { val ok = MomentsStore.refresh(applicationContext); jobFinished(params,!ok) }
    return true
  }
  override fun onStopJob(params: JobParameters) = true
}
class Drink2MomentsModule(private val c: ReactApplicationContext) : ReactContextBaseJavaModule(c) {
  override fun getName() = "Drink2Moments"
  @ReactMethod fun configure(endpoint: String, token: String, owner: String, promise: Promise) {
    try {
      MomentsStore.configure(c,endpoint,token,owner)
      MomentsStore.executor.execute { MomentsStore.refresh(c) }
      promise.resolve(true)
    } catch(e: Exception) { promise.reject("MOMENTS_WIDGET",e.message,e) }
  }
  @ReactMethod fun clear(promise: Promise) { try { MomentsStore.clear(c); promise.resolve(true) } catch(e: Exception) { promise.reject("MOMENTS_WIDGET",e.message,e) } }
  @ReactMethod fun refresh(promise: Promise) { MomentsStore.executor.execute { promise.resolve(MomentsStore.refresh(c)) } }
  @ReactMethod fun requestPin(promise: Promise) {
    val manager = AppWidgetManager.getInstance(c)
    if (Build.VERSION.SDK_INT >= 26 && manager.isRequestPinAppWidgetSupported) promise.resolve(manager.requestPinAppWidget(ComponentName(c,MomentsWidgetReceiver::class.java),null,null))
    else promise.resolve(false)
  }
}
class Drink2MomentsPackage : ReactPackage {
  override fun createNativeModules(c: ReactApplicationContext): List<NativeModule> = listOf(Drink2MomentsModule(c))
  override fun createViewManagers(c: ReactApplicationContext): List<ViewManager<*,*>> = emptyList()
}
