package com.juguang.debuglog

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class JuguangLanCastModule : Module() {
  private val client by lazy { LanCastClient(requireNotNull(appContext.reactContext)) }
  override fun definition() = ModuleDefinition {
    Name("JuguangLanCast")
    AsyncFunction("discover") { timeout: Int -> client.discover(timeout) }
    Function("stopDiscovery") { client.cancelDiscovery() }
    AsyncFunction("connect") { id: String, uri: String, title: String, position: Double -> client.connect(id, uri, title, position.toLong()) }
    AsyncFunction("command") { id: String, action: String, position: Double -> client.command(id, action, position.toLong()) }
    AsyncFunction("status") { id: String -> client.status(id) }
    OnDestroy { client.cancelDiscovery() }
  }
}
