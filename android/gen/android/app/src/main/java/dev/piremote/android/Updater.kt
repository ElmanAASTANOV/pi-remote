package dev.piremote.android

import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageInstaller.SessionParams
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import androidx.core.content.ContextCompat
import androidx.core.content.IntentCompat
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate

private const val ANSWER = "dev.piremote.android.INSTALLED"
private const val WAIT = 20_000
/** Now and then a way to GitHub hangs, and the next try gets through at once. So it tries again soon. */
private const val CONNECT = 4_000
private const val TRIES = 4

/** Gets a new version of this app, looks who made it, and hands it to Android. src/update.rs says which one. */
class Updater(private val activity: Activity) {
  private val packages get() = activity.packageManager
  private val file = File(activity.cacheDir, "update.apk")
  /** Gets what became of the last try: see `place`. */
  private var tell: ((String, Boolean) -> Unit)? = null
  /** The user looks at the app, so Android may ask them. */
  private var asks = false

  init {
    val receiver = object : BroadcastReceiver() {
      override fun onReceive(context: Context, answer: Intent) = answered(answer)
    }
    ContextCompat.registerReceiver(activity, receiver, IntentFilter(ANSWER), ContextCompat.RECEIVER_NOT_EXPORTED)
  }

  // ---- from GitHub

  private fun <T> open(address: String, how: String, use: (HttpURLConnection) -> T): T {
    val line = reach(address, how)
    try {
      if (line.responseCode != 200) throw IOException("GitHub answered with ${line.responseCode}. Try again later.")
      return use(line)
    } finally {
      line.disconnect()
    }
  }

  /** Tries again only as long as nothing came. */
  private fun reach(address: String, how: String): HttpURLConnection {
    var n = 1
    while (true) {
      val line = URL(address).openConnection() as HttpURLConnection
      line.requestMethod = how
      line.connectTimeout = CONNECT
      line.readTimeout = WAIT
      try {
        line.responseCode
        return line
      } catch (e: IOException) {
        line.disconnect()
        if (n++ == TRIES || e is java.net.UnknownHostException) throw e
      }
    }
  }

  fun text(address: String): String = open(address, "GET") { it.inputStream.bufferedReader().readText() }

  /** How many bytes there are to get, or -1 if nobody says. */
  fun size(address: String): Long = open(address, "HEAD") { it.contentLengthLong }

  /** Set by somebody who no longer wants what `file` gets. */
  @Volatile var stopped = false

  /** Gets a file of the Store, and no more than `size` bytes of it. */
  fun file(address: String, to: File, size: Long) {
    stopped = false
    open(address, "GET") { line ->
      line.inputStream.use { from ->
        to.outputStream().use { out ->
          val some = ByteArray(1 shl 15)
          var got = 0L
          while (true) {
            val n = from.read(some)
            if (n < 0) break
            got += n
            if (stopped) throw IOException("You stopped it")
            if (got > size) throw IOException("The download is larger than the Store says, so it was not used.")
            out.write(some, 0, n)
          }
          if (got < size) throw IOException("The download broke off. Try again.")
        }
      }
    }
  }

  /** Gets the file, unless this very version is here already, and lets nothing pass that Android would refuse later. */
  fun fetch(address: String, version: String, part: (Double) -> Unit) {
    if (here() == version) return part(1.0)
    val half = File(file.path + ".part")
    try {
      open(address, "GET") { line ->
        val all = line.contentLengthLong
        var (got, told) = Pair(0L, 0.0)
        line.inputStream.use { from ->
          half.outputStream().use { to ->
            val some = ByteArray(1 shl 16)
            while (true) {
              val n = from.read(some)
              if (n < 0) break
              to.write(some, 0, n)
              got += n
              val now = if (all > 0) got.toDouble() / all else 0.0
              if (now - told >= 0.01 && now < 1) { told = now; part(now) }
            }
          }
        }
        if (all > 0 && got != all) throw IOException("The download broke off. Try again.")
      }
      part(1.0)
      check(half, version)
      if (!half.renameTo(file)) throw IOException("The phone could not keep the download.")
    } finally {
      half.delete()
    }
  }

  // ---- who made it

  private fun own() = packages.getPackageInfo(activity.packageName, PackageManager.GET_SIGNING_CERTIFICATES)
  private fun signers(app: PackageInfo) = app.signingInfo?.apkContentsSigners?.map { it.toCharsString() }?.toSet()

  private fun check(apk: File, version: String) {
    val new = packages.getPackageArchiveInfo(apk.path, PackageManager.GET_SIGNING_CERTIFICATES) ?: throw IOException("The download is damaged. Try again.")
    val old = own()
    val from = signers(new)
    if (new.packageName != old.packageName || (from != null && from != signers(old))) throw IOException("The download is not signed with the key of this app, so it was not installed.")
    if (new.versionName != version || new.longVersionCode <= old.longVersionCode) throw IOException("GitHub sent another version than it named. Try again later.")
  }

  /** The version that waits to be installed. */
  fun here(): String? {
    if (!file.exists()) return null
    val new = packages.getPackageArchiveInfo(file.path, 0)
    if (new != null && new.longVersionCode > own().longVersionCode) return new.versionName
    file.delete() // it runs already
    return null
  }

  /** Built on a computer to try it out. Such a copy has the key of that computer, so nothing from GitHub can take its place. */
  fun isTryout(): Boolean = own().signingInfo?.apkContentsSigners?.any {
    val signer = CertificateFactory.getInstance("X.509").generateCertificate(it.toByteArray().inputStream()) as X509Certificate
    signer.subjectX500Principal.name.contains("CN=Android Debug")
  } ?: false

  fun costsData(): Boolean {
    val net = activity.getSystemService(ConnectivityManager::class.java)
    return net.getNetworkCapabilities(net.activeNetwork)?.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED) == false
  }

  // ---- to Android

  /**
   * Installs what `fetch` got. If that works, Android ends the app, so nobody hears of it. Else `tell` gets "no" from somebody
   * who said no, "ask" if Android wants to ask but may not now, "allow" if the settings of the phone forbid it, or what went wrong.
   */
  fun place(mayAsk: Boolean, tell: (String, Boolean) -> Unit) {
    this.tell?.invoke("no", false)
    this.tell = null
    val installer = packages.packageInstaller
    installer.mySessions.forEach { runCatching { installer.abandonSession(it.sessionId) } }
    if (here() == null) throw IOException("The download is gone. Get it again.")
    asks = mayAsk
    val how = SessionParams(SessionParams.MODE_FULL_INSTALL).apply {
      setAppPackageName(activity.packageName)
      setSize(file.length())
      if (Build.VERSION.SDK_INT >= 31) setRequireUserAction(SessionParams.USER_ACTION_NOT_REQUIRED)
    }
    val id = installer.createSession(how)
    installer.openSession(id).use { session ->
      session.openWrite("app", 0, file.length()).use { to ->
        file.inputStream().use { it.copyTo(to, 1 shl 16) }
        session.fsync(to)
      }
      this.tell = tell
      // Android writes its answer into it.
      val open = if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
      val answer = Intent(ANSWER).setPackage(activity.packageName)
      session.commit(PendingIntent.getBroadcast(activity, id, answer, PendingIntent.FLAG_UPDATE_CURRENT or open).intentSender)
    }
  }

  private fun answered(answer: Intent) {
    val status = answer.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
    val id = answer.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1)
    if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
      val question = IntentCompat.getParcelableExtra(answer, Intent.EXTRA_INTENT, Intent::class.java)
      val allowed = packages.canRequestPackageInstalls()
      if (asks && allowed && question != null) return activity.startActivity(question)
      done(if (asks && !allowed) "allow" else "ask", false)
      runCatching { packages.packageInstaller.abandonSession(id) }
      return
    }
    when (status) {
      PackageInstaller.STATUS_SUCCESS -> done("done", false)
      PackageInstaller.STATUS_FAILURE_ABORTED -> done("no", false)
      PackageInstaller.STATUS_FAILURE_STORAGE -> done("Your phone has too little room for the update.", true)
      PackageInstaller.STATUS_FAILURE_INCOMPATIBLE -> done("This version needs a newer Android.", true)
      PackageInstaller.STATUS_FAILURE_BLOCKED -> done("Your phone does not let this app be updated.", true)
      else -> done("Your phone refused the update: ${answer.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: status}", true)
    }
  }

  private fun done(what: String, wrong: Boolean) {
    tell?.invoke(what, wrong)
    tell = null
  }
}
