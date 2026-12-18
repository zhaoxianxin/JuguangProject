package com.juguang.debuglog

import android.util.Log
import android.view.WindowManager
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class JuguangDebugLogModule : Module() {
  private var guarded = false
  private var added = false
  private fun applyProtection(active: Boolean): Boolean {
    val window = appContext.currentActivity?.window
    guarded = active
    if (window == null) {
      if (active) throw IllegalStateException("Player window unavailable")
      return false
    }
    val secure = WindowManager.LayoutParams.FLAG_SECURE
    if (active && (window.attributes.flags and secure) == 0) {
      window.addFlags(secure)
      added = true
    } else if (!active && added) {
      window.clearFlags(secure)
      added = false
    }
    return false
  }
  override fun definition() = ModuleDefinition {
    Name("JuguangDebugLog")
    Events("playbackCapture")
    AsyncFunction("shareText") { message: String, promise: expo.modules.kotlin.Promise ->
      ShareTargetReceiver.launch(appContext.currentActivity, message, promise)
    }.runOnQueue(Queues.MAIN)
    OnActivityResult { _, result -> ShareTargetReceiver.returned(result.requestCode) }
    AsyncFunction("protectPlayback") { active: Boolean -> applyProtection(active) }.runOnQueue(Queues.MAIN)
    OnActivityEntersForeground {
      if (guarded) appContext.currentActivity?.runOnUiThread { if (guarded) applyProtection(true) }
    }
    OnDestroy {
      ShareTargetReceiver.dispose()
      appContext.currentActivity?.runOnUiThread { applyProtection(false) }
    }
    Constants("isDebugBuild" to BuildConfig.DEBUG)
    Function("write") { level: String, message: String ->
      if (BuildConfig.DEBUG) {
        val priority = when (level) {
          "error" -> Log.ERROR
          "warn" -> Log.WARN
          "debug" -> Log.DEBUG
          else -> Log.INFO
        }
        message.chunked(2500).forEach { Log.println(priority, "JuguangRN", it) }
      }
    }
  }
}
