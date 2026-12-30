package dev.piremote.android

import android.app.Activity
import android.app.KeyguardManager
import android.content.ClipboardManager
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.hardware.biometrics.BiometricManager.Authenticators
import android.hardware.biometrics.BiometricPrompt
import android.net.Uri
import android.os.Build
import android.os.CancellationSignal
import android.os.Environment
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.provider.Settings
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.view.WindowManager
import android.webkit.MimeTypeMap
import androidx.activity.result.ActivityResult
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Channel
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.io.IOException
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import kotlin.concurrent.thread

private const val KEY = "passwords"
private const val STORE = "AndroidKeyStore"
private const val NONCE = 12

@InvokeArg
class TextArgs { var text: String = "" }

@InvokeArg
class PickArgs { var folder: Boolean = false; var to: String = "" }

@InvokeArg
class DarkArgs { var dark: Boolean = false }

@InvokeArg
class AwakeArgs { var on: Boolean = false }

@InvokeArg
class FetchArgs { var address: String = ""; var version: String = ""; lateinit var part: Channel }

@InvokeArg
class FileArgs { var address: String = ""; var to: String = ""; var size: Long = 0 }

@InvokeArg
class PlaceArgs { var asks: Boolean = false }

@InvokeArg
class PathArgs { var paths: Array<String> = arrayOf() }

/** The other half of src/phone.rs. */
@TauriPlugin
class PhonePlugin(private val activity: Activity) : Plugin(activity) {
  private val files get() = activity.contentResolver
  private val updater = Updater(activity)

  /** Off the main thread, so the screen never freezes. */
  private fun work(invoke: Invoke, what: () -> JSObject) {
    thread {
      try {
        invoke.resolve(what())
      } catch (e: Exception) {
        invoke.reject(e.message ?: e.toString())
      }
    }
  }

  private fun answer(text: String) = JSObject().apply { put("text", text) }

  // ---- passwords. The key is made in the key store of the phone and can't be taken out of it.

  private fun key(): SecretKey {
    val store = KeyStore.getInstance(STORE).apply { load(null) }
    (store.getKey(KEY, null) as? SecretKey)?.let { return it }
    val how = KeyGenParameterSpec.Builder(KEY, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
      .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
      .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
      .setKeySize(256)
      .build()
    return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE).apply { init(how) }.generateKey()
  }

  @Command
  fun seal(invoke: Invoke) {
    val text = invoke.parseArgs(TextArgs::class.java).text
    work(invoke) {
      val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key()) }
      answer(Base64.encodeToString(cipher.iv + cipher.doFinal(text.toByteArray()), Base64.NO_WRAP))
    }
  }

  @Command
  fun unseal(invoke: Invoke) {
    val text = invoke.parseArgs(TextArgs::class.java).text
    work(invoke) {
      val sealed = Base64.decode(text, Base64.NO_WRAP)
      val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, sealed, 0, NONCE)) }
      answer(String(cipher.doFinal(sealed, NONCE, sealed.size - NONCE)))
    }
  }

  // ---- the bars of Android, see MainActivity.kt

  @Command
  fun bars(invoke: Invoke) {
    val (top, bottom) = (activity as MainActivity).bars
    invoke.resolve(JSObject().apply { put("top", top.toDouble()); put("bottom", bottom.toDouble()) })
  }

  @Command
  fun ground(invoke: Invoke) {
    (activity as MainActivity).ground(invoke.parseArgs(DarkArgs::class.java).dark)
    invoke.resolve(JSObject())
  }

  @Command
  fun awake(invoke: Invoke) {
    val on = invoke.parseArgs(AwakeArgs::class.java).on
    activity.runOnUiThread {
      if (on) activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
      else activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
      invoke.resolve(JSObject())
    }
  }

  // ---- the owner of the phone: a finger, a face or the code of the lock

  @Command
  fun owner(invoke: Invoke) {
    val why = invoke.parseArgs(TextArgs::class.java).text
    if (!activity.getSystemService(KeyguardManager::class.java).isDeviceSecure) return invoke.resolve(answer("none"))
    activity.runOnUiThread {
      val prompt = BiometricPrompt.Builder(activity).setTitle("Is it you?").setDescription(why)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) prompt.setAllowedAuthenticators(Authenticators.BIOMETRIC_WEAK or Authenticators.DEVICE_CREDENTIAL)
      else @Suppress("DEPRECATION") prompt.setDeviceCredentialAllowed(true)
      prompt.build().authenticate(CancellationSignal(), activity.mainExecutor, object : BiometricPrompt.AuthenticationCallback() {
        override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) = invoke.resolve(answer("yes"))
        override fun onAuthenticationError(code: Int, text: CharSequence) = invoke.resolve(answer("no"))
      })
    }
  }

  // ---- other apps

  @Command
  fun openPage(invoke: Invoke) {
    try {
      activity.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(invoke.parseArgs(TextArgs::class.java).text)))
      invoke.resolve(JSObject())
    } catch (e: Exception) {
      invoke.reject("No app on this phone opens web pages")
    }
  }

  @Command
  fun pasted(invoke: Invoke) {
    activity.runOnUiThread {
      val board = activity.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
      invoke.resolve(answer(board.primaryClip?.getItemAt(0)?.coerceToText(activity)?.toString() ?: ""))
    }
  }

  // ---- new versions of this app, see Updater.kt

  @Command
  fun webText(invoke: Invoke) {
    val address = invoke.parseArgs(TextArgs::class.java).text
    work(invoke) { answer(online { updater.text(address) }) }
  }

  @Command
  fun updateFacts(invoke: Invoke) = work(invoke) {
    JSObject().apply {
      put("here", updater.here())
      put("costsData", updater.costsData())
      put("tryout", updater.isTryout())
      put("quiet", Build.VERSION.SDK_INT >= 31)
    }
  }

  @Command
  fun webSize(invoke: Invoke) {
    val address = invoke.parseArgs(TextArgs::class.java).text
    work(invoke) { JSObject().apply { put("bytes", online { updater.size(address) }) } }
  }

  @Command
  fun fetchVersion(invoke: Invoke) {
    val args = invoke.parseArgs(FetchArgs::class.java)
    work(invoke) {
      online { updater.fetch(args.address, args.version) { args.part.send(JSObject().apply { put("part", it) }) } }
      JSObject()
    }
  }

  /** For the Store: gets one file. `stopFile` ends it. */
  @Command
  fun webFile(invoke: Invoke) {
    val args = invoke.parseArgs(FileArgs::class.java)
    work(invoke) {
      online { updater.file(args.address, File(args.to), args.size) }
      JSObject()
    }
  }

  @Command
  fun stopFile(invoke: Invoke) {
    updater.stopped = true
    invoke.resolve()
  }

  /** What Java says about a lost network is for nobody to read. */
  private fun <T> online(what: () -> T): T = try {
    what()
  } catch (e: IOException) {
    throw if (e.javaClass == IOException::class.java) e else IOException("GitHub did not answer. Check if this phone is online, then try again.")
  }

  @Command
  fun placeVersion(invoke: Invoke) {
    val asks = invoke.parseArgs(PlaceArgs::class.java).asks
    thread {
      try {
        updater.place(asks) { what, wrong -> if (wrong) invoke.reject(what) else invoke.resolve(answer(what)) }
      } catch (e: Exception) {
        invoke.reject(e.message ?: e.toString())
      }
    }
  }

  @Command
  fun allowInstalls(invoke: Invoke) {
    try {
      startActivityForResult(invoke, Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${activity.packageName}")), "allowed")
    } catch (e: Exception) {
      invoke.reject("This phone has no such page. Look for “Install unknown apps” in its settings.")
    }
  }

  @ActivityCallback
  fun allowed(invoke: Invoke, @Suppress("UNUSED_PARAMETER") result: ActivityResult) {
    invoke.resolve(JSObject().apply { put("allowed", activity.packageManager.canRequestPackageInstalls()) })
  }

  // ---- files of the phone, which come as addresses and not as paths, so they are copied first

  @Command
  fun pick(invoke: Invoke) {
    val what = if (invoke.parseArgs(PickArgs::class.java).folder) Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
    else Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
    try {
      startActivityForResult(invoke, what, "picked")
    } catch (e: Exception) {
      invoke.reject("This phone has no app to choose files with")
    }
  }

  @ActivityCallback
  fun picked(invoke: Invoke, result: ActivityResult) {
    val to = File(invoke.parseArgs(PickArgs::class.java).to)
    val data = result.data
    work(invoke) {
      val paths = JSArray()
      val clip = data?.clipData
      val chosen = if (result.resultCode != Activity.RESULT_OK || data == null) listOf()
      else if (clip != null) (0 until clip.itemCount).map { clip.getItemAt(it).uri }
      else listOfNotNull(data.data)
      for (uri in chosen) {
        if (DocumentsContract.isTreeUri(uri)) paths.put(copyFolder(uri, DocumentsContract.getTreeDocumentId(uri), to).path)
        else paths.put(copyFile(uri, free(to, nameOf(uri))).path)
      }
      JSObject().apply { put("paths", paths) }
    }
  }

  /** Another app chose this name, so it must not lead out of the folder. */
  private fun safe(name: String) = name.replace('/', '_').let { if (it.isBlank() || it == "." || it == "..") "file" else it }

  private fun free(folder: File, name: String): File {
    val stem = name.substringBeforeLast('.', name)
    val end = name.substring(stem.length)
    return generateSequence(1) { it + 1 }.map { File(folder, if (it == 1) name else "$stem $it$end") }.first { !it.exists() }
  }

  private fun nameOf(uri: Uri): String {
    val name = files.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null }
    return safe(name ?: uri.lastPathSegment ?: "file")
  }

  private fun copyFile(from: Uri, to: File): File {
    val input = files.openInputStream(from) ?: throw IOException("The phone did not hand over ${to.name}")
    input.use { source -> to.outputStream().use { source.copyTo(it, 1 shl 16) } }
    return to
  }

  private fun copyFolder(tree: Uri, id: String, into: File): File {
    val self = DocumentsContract.buildDocumentUriUsingTree(tree, id)
    val folder = free(into, nameOf(self)).apply { mkdirs() }
    val inside = DocumentsContract.buildChildDocumentsUriUsingTree(tree, id)
    val found = mutableListOf<Triple<String, String, String>>()
    files.query(inside, arrayOf(Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE), null, null, null)?.use {
      while (it.moveToNext()) found.add(Triple(it.getString(0), it.getString(1) ?: "file", it.getString(2) ?: ""))
    }
    for ((child, name, type) in found) {
      if (type == Document.MIME_TYPE_DIR) copyFolder(tree, child, folder)
      else copyFile(DocumentsContract.buildDocumentUriUsingTree(tree, child), free(folder, safe(name)))
    }
    return folder
  }

  @Command
  fun keep(invoke: Invoke) {
    val paths = invoke.parseArgs(PathArgs::class.java).paths
    work(invoke) {
      paths.forEach { keep(File(it), Environment.DIRECTORY_DOWNLOADS + "/Pi Remote") }
      JSObject()
    }
  }

  private fun keep(file: File, folder: String) {
    if (file.isDirectory) return file.listFiles().orEmpty().forEach { keep(it, "$folder/${file.name}") }
    val about = ContentValues().apply {
      put(MediaStore.Downloads.DISPLAY_NAME, file.name)
      put(MediaStore.Downloads.MIME_TYPE, MimeTypeMap.getSingleton().getMimeTypeFromExtension(file.extension.lowercase()) ?: "application/octet-stream")
      put(MediaStore.Downloads.RELATIVE_PATH, folder)
      put(MediaStore.Downloads.IS_PENDING, 1)
    }
    val place = files.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, about) ?: throw IOException("The phone did not take ${file.name}")
    try {
      files.openOutputStream(place)!!.use { out -> file.inputStream().use { it.copyTo(out, 1 shl 16) } }
      files.update(place, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null)
    } catch (e: Exception) {
      files.delete(place, null, null) // never leave half a file
      throw e
    }
  }
}
