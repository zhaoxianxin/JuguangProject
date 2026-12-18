package com.juguang.debuglog

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.wifi.WifiManager
import android.util.Xml
import org.xmlpull.v1.XmlPullParser
import java.io.*
import java.net.*
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.max
import kotlin.math.min

internal data class LanDevice(val id: String, val name: String, val manufacturer: String,
  val model: String, val control: URL, val service: String) {
  fun payload() = mapOf("id" to id, "name" to name, "manufacturer" to manufacturer, "model" to model, "address" to control.host)
}

/** Local-only SSDP and AVTransport. Raw HTTP is scoped to discovered private IPv4 addresses. */
internal class LanCastClient(private val context: Context) {
  private val devices = ConcurrentHashMap<String, LanDevice>()
  private val generation = AtomicInteger()
  fun cancelDiscovery() { generation.incrementAndGet() }
  private fun wifi() = (context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager).let { manager ->
    manager.allNetworks.firstOrNull { manager.getNetworkCapabilities(it)?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true }
  }

  companion object {
    fun isLocal(host: String): Boolean {
      val parts = host.split('.').map { it.toIntOrNull() ?: return false }
      if (parts.size != 4 || parts.any { it !in 0..255 }) return false
      return parts[0] == 10 || (parts[0] == 172 && parts[1] in 16..31) ||
        (parts[0] == 192 && parts[1] == 168) || (parts[0] == 169 && parts[1] == 254)
    }
    fun escape(value: String) = value.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;").replace("'", "&apos;")
    fun milliseconds(value: String?): Long {
      val parts = value?.split(':')?.map { it.toDoubleOrNull() ?: return 0L } ?: return 0L
      return if (parts.size == 3) ((parts[0] * 3600 + parts[1] * 60 + parts[2]) * 1000).toLong() else 0L
    }
  }

  private fun xml(bytes: ByteArray): Pair<Map<String, String>, List<Map<String, String>>> {
    val source = bytes.toString(Charsets.UTF_8)
    require(!source.contains("<!DOCTYPE", true) && !source.contains("<!ENTITY", true)) { "电视描述格式不受支持" }
    val parser = Xml.newPullParser()
    parser.setFeature(XmlPullParser.FEATURE_PROCESS_NAMESPACES, true)
    parser.setInput(StringReader(source))
    val values = mutableMapOf<String, String>()
    val services = mutableListOf<Map<String, String>>()
    var service: MutableMap<String, String>? = null
    var text = ""
    var event = parser.eventType
    while (event != XmlPullParser.END_DOCUMENT) {
      when (event) {
        XmlPullParser.START_TAG -> { text = ""; if (parser.name == "service") service = mutableMapOf() }
        XmlPullParser.TEXT -> text += parser.text
        XmlPullParser.END_TAG -> {
          val value = text.trim()
          if (value.isNotEmpty()) { values[parser.name] = value; service?.set(parser.name, value) }
          if (parser.name == "service") { service?.let { services.add(it.toMap()) }; service = null }
          text = ""
        }
      }
      event = parser.next()
    }
    return values to services
  }

  private fun line(input: InputStream): String {
    val bytes = ByteArrayOutputStream()
    while (bytes.size() < 8192) {
      val byte = input.read()
      if (byte < 0 || byte == 10) return bytes.toString("US-ASCII").trimEnd('\r')
      bytes.write(byte)
    }
    throw IOException("电视响应头过长")
  }
  private fun exact(input: InputStream, size: Int): ByteArray {
    val result = ByteArray(size)
    var offset = 0
    while (offset < size) { val count = input.read(result, offset, size - offset)
      if (count < 0) throw EOFException("电视响应不完整")
      offset += count
    }
    return result
  }
  private fun request(url: URL, action: String? = null, body: String? = null): ByteArray {
    require(url.protocol == "http" && isLocal(url.host) && url.userInfo == null) { "电视控制地址必须位于本地网络" }
    val socket = Socket()
    try {
      wifi()?.bindSocket(socket)
      socket.connect(InetSocketAddress(url.host, if (url.port > 0) url.port else 80), 3000)
      socket.soTimeout = 3000
      val data = body?.toByteArray(Charsets.UTF_8) ?: byteArrayOf()
      val path = url.file.ifEmpty { "/" }
      require(!path.contains('\r') && !path.contains('\n'))
      val header = buildString {
        append(if (action == null) "GET" else "POST"); append(" $path HTTP/1.1\r\nHost: ${url.authority}\r\nConnection: close\r\n")
        if (action != null) append("Content-Type: text/xml; charset=\"utf-8\"\r\nSOAPACTION: \"$action\"\r\nContent-Length: ${data.size}\r\n")
        append("\r\n")
      }
      socket.getOutputStream().apply { write(header.toByteArray(Charsets.US_ASCII)); write(data); flush() }
      val input = BufferedInputStream(socket.getInputStream())
      require(line(input).split(' ').getOrNull(1) == "200") { "电视未接受此操作，请确认内置投屏服务可用" }
      val headers = mutableMapOf<String, String>()
      var terminated = false
      repeat(64) {
        if (!terminated) {
          val value = line(input)
          if (value.isEmpty()) terminated = true
          else if (value.contains(':')) headers[value.substringBefore(':').lowercase()] = value.substringAfter(':').trim()
        }
      }
      require(terminated) { "电视响应头过长" }
      val out = ByteArrayOutputStream()
      if (headers["transfer-encoding"]?.contains("chunked", true) == true) {
        while (true) {
          val size = line(input).substringBefore(';').trim().toInt(16)
          if (size == 0) break
          require(size in 1..(262144 - out.size())) { "电视返回数据过大" }
          val chunk = exact(input, size)
          require(chunk.size == size) { "电视响应不完整" }; out.write(chunk); require(line(input).isEmpty())
        }
      } else {
        val declared = headers["content-length"]?.toIntOrNull()
        require(declared == null || declared in 0..262144) { "电视返回数据过大" }
        if (declared != null) {
          val bytes = exact(input, declared); require(bytes.size == declared); out.write(bytes)
        } else {
          val buffer = ByteArray(8192)
          while (true) { val count = input.read(buffer); if (count < 0) break
            require(out.size() + count <= 262144) { "电视返回数据过大" }; out.write(buffer, 0, count) }
        }
      }
      return out.toByteArray()
    } finally { socket.close() }
  }

  fun discover(timeoutMs: Int): List<Map<String, String>> {
    val key = generation.incrementAndGet()
    val manager = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
    val multicast = manager.createMulticastLock("juguang-tv-search").apply { setReferenceCounted(false); acquire() }
    val socket = DatagramSocket()
    val found = mutableListOf<LanDevice>()
    try {
      wifi()?.bindSocket(socket)
      socket.soTimeout = 200
      val group = InetAddress.getByName("239.255.255.250")
      for (target in listOf("urn:schemas-upnp-org:device:MediaRenderer:1", "urn:schemas-upnp-org:service:AVTransport:1", "ssdp:all")) {
        val data = "M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 2\r\nST: $target\r\n\r\n".toByteArray()
        socket.send(DatagramPacket(data, data.size, group, 1900))
      }
      val end = System.currentTimeMillis() + min(8000, max(1000, timeoutMs))
      val locations = linkedMapOf<String, String>()
      while (generation.get() == key && System.currentTimeMillis() < end && locations.size < 32) {
        val packet = DatagramPacket(ByteArray(8192), 8192)
        try { socket.receive(packet) } catch (_: SocketTimeoutException) { continue }
        val host = packet.address.hostAddress ?: continue
        if (!isLocal(host)) continue
        val message = String(packet.data, 0, packet.length, Charsets.UTF_8)
        if (!message.startsWith("HTTP/1.1 200", true)) continue
        val location = message.split("\r\n").firstOrNull { it.substringBefore(':').equals("location", true) }?.substringAfter(':')?.trim() ?: continue
        try { val url = URL(location); if (url.protocol == "http" && url.host == host) locations[location] = host } catch (_: Exception) {}
      }
      val describeUntil = System.currentTimeMillis() + 6000
      for ((location, host) in locations) {
        if (generation.get() != key || System.currentTimeMillis() > describeUntil) break
        try {
          val url = URL(location)
          val (values, services) = xml(request(url))
          val service = services.firstOrNull { it["serviceType"]?.matches(Regex("urn:schemas-upnp-org:service:AVTransport:[1-9][0-9]?")) == true } ?: continue
          val control = URL(values["URLBase"]?.let { URL(it) } ?: url, service["controlURL"] ?: continue)
          if (control.host != host || control.protocol != "http") continue
          val id = values["UDN"] ?: control.toString()
          val device = LanDevice(id, values["friendlyName"] ?: "附近电视", values["manufacturer"] ?: "", values["modelName"] ?: "", control, service["serviceType"]!!)
          devices[id] = device
          if (found.none { it.id == id }) found.add(device)
        } catch (_: Exception) {}
      }
    } finally { socket.close(); if (multicast.isHeld) multicast.release() }
    return if (generation.get() == key) found.sortedBy { it.name }.map { it.payload() } else emptyList()
  }

  private fun soap(id: String, action: String, args: List<Pair<String, String>> = emptyList()): Map<String, String> {
    val device = devices[id] ?: throw IOException("电视记录已失效，请重新搜索")
    val content = (listOf("InstanceID" to "0") + args).joinToString("") { "<${it.first}>${escape(it.second)}</${it.first}>" }
    val body = "<?xml version=\"1.0\"?><s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\" s:encodingStyle=\"http://schemas.xmlsoap.org/soap/encoding/\"><s:Body><u:$action xmlns:u=\"${device.service}\">$content</u:$action></s:Body></s:Envelope>"
    val values = xml(request(device.control, device.service + "#" + action, body)).first
    require(!values.containsKey("errorCode")) { "电视不支持此播放操作" }
    return values
  }
  fun status(id: String): Map<String, Any> {
    val state = soap(id, "GetTransportInfo")
    val position = soap(id, "GetPositionInfo")
    return mapOf("state" to (state["CurrentTransportState"] ?: "UNKNOWN"), "positionMs" to milliseconds(position["RelTime"]), "durationMs" to milliseconds(position["TrackDuration"]), "mediaUrl" to (position["TrackURI"]?.takeIf { it.startsWith("http") } ?: ""))
  }
  fun connect(id: String, uri: String, title: String, positionMs: Long) {
    val url = URL(uri); require(url.protocol in listOf("http", "https") && url.userInfo == null) { "视频地址无效" }
    val metadata = "<DIDL-Lite xmlns=\"urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/\" xmlns:dc=\"http://purl.org/dc/elements/1.1/\" xmlns:upnp=\"urn:schemas-upnp-org:metadata-1-0/upnp/\"><item id=\"0\" parentID=\"-1\" restricted=\"1\"><dc:title>${escape(title)}</dc:title><upnp:class>object.item.videoItem</upnp:class><res protocolInfo=\"http-get:*:video/mp4:*\">${escape(uri)}</res></item></DIDL-Lite>"
    soap(id, "SetAVTransportURI", listOf("CurrentURI" to uri, "CurrentURIMetaData" to metadata))
    soap(id, "Play", listOf("Speed" to "1"))
    if (positionMs > 0) {
      for (attempt in 0 until 10) {
        if (runCatching { soap(id, "GetTransportInfo")["CurrentTransportState"] }.getOrNull() == "PLAYING") break
        Thread.sleep(150)
      }
      // A renderer without time-seek support can still play the video from the beginning.
      runCatching { command(id, "SEEK", positionMs) }
    }
  }
  fun command(id: String, action: String, positionMs: Long) {
    when (action) {
      "PLAY" -> soap(id, "Play", listOf("Speed" to "1"))
      "PAUSE" -> soap(id, "Pause")
      "STOP" -> soap(id, "Stop")
      "SEEK" -> {
        val seconds = max(0L, positionMs / 1000)
        val stamp = "%02d:%02d:%02d".format(java.util.Locale.ROOT, seconds / 3600, seconds / 60 % 60, seconds % 60)
        soap(id, "Seek", listOf("Unit" to "REL_TIME", "Target" to stamp))
      }
      else -> throw IOException("不支持的电视遥控操作")
    }
  }
}
