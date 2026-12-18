package com.juguang.debuglog

import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.service.chooser.ChooserResult
import expo.modules.kotlin.Promise
import java.util.UUID

// The receiver is private. The OS can invoke only the one-shot pending intent.
class ShareTargetReceiver : BroadcastReceiver() {
  @Suppress("DEPRECATION")
  override fun onReceive(context: Context, intent: Intent) {
    val flight = active ?: return
    if (intent.action != flight.action) return
    val target = if (Build.VERSION.SDK_INT >= 35) {
      intent.getParcelableExtra(Intent.EXTRA_CHOOSER_RESULT, ChooserResult::class.java)?.selectedComponent
    } else null
    val chosen = target ?: intent.getParcelableExtra<ComponentName>(Intent.EXTRA_CHOSEN_COMPONENT)
    finish(flight, chosen != null && chosen.packageName != context.packageName)
  }

  private data class Flight(val action: String, val callback: PendingIntent, val promise: Promise, val request: Int)
  companion object {
    private val main = Handler(Looper.getMainLooper())
    private var active: Flight? = null
    private var sequence = 0
    private fun finish(flight: Flight, success: Boolean) {
      if (active !== flight) return
      active = null
      flight.callback.cancel()
      flight.promise.resolve(success)
    }

    @Suppress("DEPRECATION")
    fun launch(activity: Activity?, message: String, promise: Promise) {
      if (activity == null || active != null) {
        promise.reject("SHARE_BUSY", "分享暂不可用，请稍后重试", null)
        return
      }
      val request = 31000 + (sequence++ % 1000)
      val action = activity.packageName + ".SHARE." + UUID.randomUUID()
      val flags = PendingIntent.FLAG_ONE_SHOT or
        (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
      val callback = PendingIntent.getBroadcast(activity, request,
        Intent(activity, ShareTargetReceiver::class.java).setAction(action), flags)
      val flight = Flight(action, callback, promise, request)
      active = flight
      val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, message)
      try {
        activity.startActivityForResult(Intent.createChooser(send, "分享剧光", callback.intentSender), request)
      } catch (e: Exception) {
        active = null
        callback.cancel()
        promise.reject("SHARE_FAILED", "无法打开系统分享面板", e)
      }
    }

    fun returned(request: Int) {
      main.post {
        val flight = active ?: return@post
        if (flight.request == request) {
          // Some devices report chooser dismissal just before the target broadcast.
          main.postDelayed({ finish(flight, false) }, 800)
        }
      }
    }

    fun dispose() {
      main.post { active?.let { finish(it, false) } }
    }
  }
}
