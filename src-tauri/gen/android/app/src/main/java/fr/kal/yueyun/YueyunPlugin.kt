package fr.kal.yueyun

import android.app.Activity
import android.net.Uri
import androidx.activity.result.ActivityResult
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import kotlin.concurrent.thread

/** Android file windows used by the app's Rust commands. */
@TauriPlugin
class YueyunPlugin(private val activity: Activity) : Plugin(activity) {
  @Command
  fun save_file(invoke: Invoke) = safely(invoke) {
    startActivityForResult(invoke, UserFiles.createIntent(invoke.getArgs().getString("name")), "saveFileResult")
  }

  @ActivityCallback
  fun saveFileResult(invoke: Invoke, result: ActivityResult) = inBackground(invoke) {
    val target = pickedFile(result)
    if (target != null) UserFiles.write(activity, target, invoke.getArgs().getString("text"))
    invoke.resolve(JSObject().put("done", target != null))
  }

  @Command
  fun open_file(invoke: Invoke) = safely(invoke) {
    startActivityForResult(invoke, UserFiles.openIntent(), "openFileResult")
  }

  @ActivityCallback
  fun openFileResult(invoke: Invoke, result: ActivityResult) = inBackground(invoke) {
    val source = pickedFile(result)
    val answer = JSObject().put("done", source != null)
    if (source != null) answer.put("text", UserFiles.read(activity, source))
    invoke.resolve(answer)
  }

  private fun pickedFile(result: ActivityResult): Uri? {
    if (result.resultCode != Activity.RESULT_OK) return null
    return result.data?.data ?: throw IllegalStateException("the file window gave no file")
  }

  /** Document providers may be slow or remote: keep I/O off the UI thread. */
  private fun inBackground(invoke: Invoke, action: () -> Unit) {
    thread(name = "user-file") { safely(invoke, action) }
  }

  private inline fun safely(invoke: Invoke, action: () -> Unit) {
    try {
      action()
    } catch (error: Exception) {
      invoke.reject(error.message ?: error.javaClass.simpleName, error)
    }
  }
}
