import Foundation
import Darwin

enum LanCastFailure: LocalizedError {
  case message(String)
  var errorDescription: String? { if case let .message(value) = self { return value }; return nil }
}

private final class LanXML: NSObject, XMLParserDelegate {
  var values: [String: String] = [:]
  var services: [[String: String]] = []
  private var stack: [String] = []
  private var text = ""
  private var service: [String: String]?
  func parse(_ data: Data) throws {
    let source = String(decoding: data, as: UTF8.self).lowercased()
    guard !source.contains("<!doctype"), !source.contains("<!entity") else { throw LanCastFailure.message("电视描述格式不受支持") }
    let parser = XMLParser(data: data)
    parser.shouldResolveExternalEntities = false
    parser.delegate = self
    guard parser.parse() else { throw LanCastFailure.message("无法读取电视返回的信息") }
  }
  func parser(_ parser: XMLParser, didStartElement name: String, namespaceURI: String?, qualifiedName: String?, attributes: [String: String]) {
    let name = name.components(separatedBy: ":").last!
    stack.append(name); text = ""
    if name == "service" { service = [:] }
  }
  func parser(_ parser: XMLParser, foundCharacters string: String) { text += string }
  func parser(_ parser: XMLParser, didEndElement name: String, namespaceURI: String?, qualifiedName: String?) {
    guard let key = stack.popLast() else { return }
    let value = text.trimmingCharacters(in: .whitespacesAndNewlines)
    if !value.isEmpty { values[key] = value; if service != nil { service?[key] = value } }
    if key == "service", let item = service { services.append(item); service = nil }
    text = ""
  }
}

private final class LanNoRedirect: NSObject, URLSessionTaskDelegate {
  func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
      newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
}

struct LanDevice {
  let id: String
  let name: String
  let manufacturer: String
  let model: String
  let control: URL
  let service: String
  var payload: [String: Any] { ["id": id, "name": name, "manufacturer": manufacturer, "model": model, "address": control.host!] }
}

/// SSDP + UPnP AVTransport. Device control URLs are accepted only from a local SSDP responder.
final class JuguangLanCast {
  private let lock = NSLock()
  private var generation = 0
  private var devices: [String: LanDevice] = [:]
  private let redirect = LanNoRedirect()
  private lazy var http: URLSession = {
    let config = URLSessionConfiguration.ephemeral
    config.timeoutIntervalForRequest = 3
    config.timeoutIntervalForResource = 4
    config.httpShouldSetCookies = false
    config.urlCredentialStorage = nil
    config.urlCache = nil
    return URLSession(configuration: config, delegate: redirect, delegateQueue: nil)
  }()

  static func isLocal(_ host: String) -> Bool {
    let parts = host.split(separator: ".").compactMap { Int($0) }
    guard parts.count == 4, parts.allSatisfy({ (0...255).contains($0) }) else { return false }
    return parts[0] == 10 || (parts[0] == 172 && (16...31).contains(parts[1])) ||
      (parts[0] == 192 && parts[1] == 168) || (parts[0] == 169 && parts[1] == 254)
  }

  func cancelDiscovery() { lock.lock(); generation += 1; lock.unlock() }
  private func valid(_ key: Int) -> Bool { lock.lock(); defer { lock.unlock() }; return generation == key }

  private func request(_ url: URL, action: String? = nil, body: String? = nil) throws -> Data {
    guard url.scheme == "http", let host = url.host, Self.isLocal(host), url.user == nil, url.password == nil else {
      throw LanCastFailure.message("电视控制地址必须位于本地网络")
    }
    var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 3)
    request.httpMethod = action == nil ? "GET" : "POST"
    if let action {
      request.setValue("\"\(action)\"", forHTTPHeaderField: "SOAPACTION")
      request.setValue("text/xml; charset=\"utf-8\"", forHTTPHeaderField: "Content-Type")
      request.httpBody = body?.data(using: .utf8)
    }
    let semaphore = DispatchSemaphore(value: 0)
    var result: (Data?, URLResponse?, Error?) = (nil, nil, nil)
    let task = http.dataTask(with: request) { data, response, error in result = (data, response, error); semaphore.signal() }
    task.resume()
    guard semaphore.wait(timeout: .now() + 5) == .success else { task.cancel(); throw LanCastFailure.message("电视响应超时，请确认电视在线且与 App 连接同一网络") }
    guard result.2 == nil, let data = result.0, data.count <= 262144,
        let response = result.1 as? HTTPURLResponse, response.statusCode == 200 else {
      throw LanCastFailure.message(action == nil ? "电视暂不可访问" : "电视未接受此操作，请确认内置投屏服务可用")
    }
    return data
  }

  func discover(_ timeoutMs: Int) throws -> [[String: Any]] {
    cancelDiscovery()
    lock.lock(); let key = generation; lock.unlock()
    let fd = Darwin.socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP)
    guard fd >= 0 else { throw LanCastFailure.message("无法启动局域网设备搜索") }
    defer { Darwin.close(fd) }
    var receive = timeval(tv_sec: 0, tv_usec: 200000)
    setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &receive, socklen_t(MemoryLayout<timeval>.size))
    var interfaces: UnsafeMutablePointer<ifaddrs>?
    if getifaddrs(&interfaces) == 0 {
      var cursor = interfaces
      while let item = cursor {
        let entry = item.pointee
        if String(cString: entry.ifa_name).hasPrefix("en"), let address = entry.ifa_addr, address.pointee.sa_family == sa_family_t(AF_INET) {
          var local = UnsafeRawPointer(address).assumingMemoryBound(to: sockaddr_in.self).pointee.sin_addr
          setsockopt(fd, IPPROTO_IP, IP_MULTICAST_IF, &local, socklen_t(MemoryLayout<in_addr>.size))
          break
        }
        cursor = entry.ifa_next
      }
      freeifaddrs(interfaces)
    }
    var address = sockaddr_in()
    address.sin_family = sa_family_t(AF_INET); address.sin_port = in_port_t(1900).bigEndian
    inet_pton(AF_INET, "239.255.255.250", &address.sin_addr)
    var sent = false
    for target in ["urn:schemas-upnp-org:device:MediaRenderer:1", "urn:schemas-upnp-org:service:AVTransport:1", "ssdp:all"] {
      let message = "M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 2\r\nST: \(target)\r\n\r\n"
      let bytes = Array(message.utf8)
      let count = withUnsafePointer(to: &address) { pointer in
        pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) { Darwin.sendto(fd, bytes, bytes.count, 0, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) }
      }
      sent = sent || count > 0
    }
    guard sent else { throw LanCastFailure.message("无法发送设备搜索，请检查本地网络权限和安装包的多播授权") }
    let end = Date().addingTimeInterval(Double(min(8000, max(1000, timeoutMs))) / 1000)
    var locations: [(URL, String)] = []
    var seen = Set<String>()
    var buffer = [UInt8](repeating: 0, count: 8192)
    while valid(key) && Date() < end && locations.count < 32 {
      var peer = sockaddr_in(); var length = socklen_t(MemoryLayout<sockaddr_in>.size)
      let count = withUnsafeMutablePointer(to: &peer) { pointer in
        pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) { Darwin.recvfrom(fd, &buffer, buffer.count, 0, $0, &length) }
      }
      if count <= 0 { continue }
      var source = peer.sin_addr
      var host = [CChar](repeating: 0, count: Int(INET_ADDRSTRLEN))
      inet_ntop(AF_INET, &source, &host, socklen_t(host.count))
      let sender = String(cString: host)
      guard Self.isLocal(sender) else { continue }
      let response = String(decoding: buffer.prefix(count), as: UTF8.self)
      guard response.uppercased().hasPrefix("HTTP/1.1 200") else { continue }
      for line in response.components(separatedBy: "\r\n") {
        guard let colon = line.firstIndex(of: ":"), line[..<colon].lowercased() == "location" else { continue }
        let value = line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces)
        if let url = URL(string: value), url.host == sender, url.scheme == "http", seen.insert(value).inserted { locations.append((url, sender)) }
      }
    }
    var found: [LanDevice] = []
    let describeUntil = Date().addingTimeInterval(6)
    for (url, host) in locations where valid(key) && Date() < describeUntil {
      do {
        let xml = LanXML(); try xml.parse(request(url))
        guard let service = xml.services.first(where: { $0["serviceType"]?.range(of: "^urn:schemas-upnp-org:service:AVTransport:[1-9][0-9]?$", options: .regularExpression) != nil }),
            let path = service["controlURL"], let type = service["serviceType"] else { continue }
        let base = xml.values["URLBase"].flatMap(URL.init(string:)) ?? url
        guard let control = URL(string: path, relativeTo: base)?.absoluteURL, control.host == host, control.scheme == "http" else { continue }
        let id = xml.values["UDN"] ?? control.absoluteString
        let device = LanDevice(id: id, name: xml.values["friendlyName"] ?? "附近电视", manufacturer: xml.values["manufacturer"] ?? "", model: xml.values["modelName"] ?? "", control: control, service: type)
        lock.lock(); devices[id] = device; lock.unlock()
        if !found.contains(where: { $0.id == id }) { found.append(device) }
      } catch { continue }
    }
    return valid(key) ? found.sorted { $0.name < $1.name }.map(\.payload) : []
  }

  private func device(_ id: String) throws -> LanDevice {
    lock.lock(); defer { lock.unlock() }
    guard let device = devices[id] else { throw LanCastFailure.message("电视记录已失效，请重新搜索") }
    return device
  }
  static func escape(_ value: String) -> String {
    value.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;")
      .replacingOccurrences(of: ">", with: "&gt;").replacingOccurrences(of: "\"", with: "&quot;").replacingOccurrences(of: "'", with: "&apos;")
  }
  private func soap(_ id: String, _ action: String, _ args: [(String, String)] = []) throws -> [String: String] {
    let device = try device(id)
    let content = ([ ("InstanceID", "0") ] + args).map { "<\($0.0)>\(Self.escape($0.1))</\($0.0)>" }.joined()
    let body = "<?xml version=\"1.0\"?><s:Envelope xmlns:s=\"http://schemas.xmlsoap.org/soap/envelope/\" s:encodingStyle=\"http://schemas.xmlsoap.org/soap/encoding/\"><s:Body><u:\(action) xmlns:u=\"\(device.service)\">\(content)</u:\(action)></s:Body></s:Envelope>"
    let xml = LanXML(); try xml.parse(request(device.control, action: device.service + "#" + action, body: body))
    if xml.values["errorCode"] != nil { throw LanCastFailure.message("电视不支持此播放操作") }
    return xml.values
  }
  static func seconds(_ text: String?) -> Int {
    guard let text, text != "NOT_IMPLEMENTED" else { return 0 }
    let parts = text.split(separator: ":", omittingEmptySubsequences: false)
    guard parts.count == 3, let hours = Double(parts[0]), let minutes = Double(parts[1]),
        let seconds = Double(parts[2]), hours >= 0, (0..<60).contains(minutes),
        (0..<60).contains(seconds) else { return 0 }
    let milliseconds = (hours * 3600 + minutes * 60 + seconds) * 1000
    guard milliseconds.isFinite, milliseconds < Double(Int.max) else { return 0 }
    return Int(milliseconds)
  }
  func status(_ id: String) throws -> [String: Any] {
    let transport = try soap(id, "GetTransportInfo")
    let position = try soap(id, "GetPositionInfo")
    return ["state": transport["CurrentTransportState"] ?? "UNKNOWN", "positionMs": Self.seconds(position["RelTime"]), "durationMs": Self.seconds(position["TrackDuration"]), "mediaUrl": (position["TrackURI"]?.hasPrefix("http") == true ? position["TrackURI"]! : "")]
  }
  func connect(_ id: String, _ uri: String, _ title: String, _ positionMs: Int) throws {
    guard let url = URL(string: uri), ["http", "https"].contains(url.scheme ?? ""), url.user == nil, url.password == nil else { throw LanCastFailure.message("视频地址无效") }
    let metadata = "<DIDL-Lite xmlns=\"urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/\" xmlns:dc=\"http://purl.org/dc/elements/1.1/\" xmlns:upnp=\"urn:schemas-upnp-org:metadata-1-0/upnp/\"><item id=\"0\" parentID=\"-1\" restricted=\"1\"><dc:title>\(Self.escape(title))</dc:title><upnp:class>object.item.videoItem</upnp:class><res protocolInfo=\"http-get:*:video/mp4:*\">\(Self.escape(uri))</res></item></DIDL-Lite>"
    _ = try soap(id, "SetAVTransportURI", [("CurrentURI", uri), ("CurrentURIMetaData", metadata)])
    _ = try soap(id, "Play", [("Speed", "1")])
    if positionMs > 0 {
      for _ in 0..<10 {
        if (try? soap(id, "GetTransportInfo"))?["CurrentTransportState"] == "PLAYING" { break }
        Thread.sleep(forTimeInterval: 0.15)
      }
      // Some renderers can play but reject time seeking; do not tear down successful playback.
      try? command(id, "SEEK", positionMs)
    }
  }
  func command(_ id: String, _ action: String, _ positionMs: Int) throws {
    switch action {
    case "PLAY": _ = try soap(id, "Play", [("Speed", "1")])
    case "PAUSE": _ = try soap(id, "Pause")
    case "STOP": _ = try soap(id, "Stop")
    case "SEEK":
      let seconds = max(0, positionMs / 1000)
      let stamp = String(format: "%02d:%02d:%02d", seconds / 3600, seconds / 60 % 60, seconds % 60)
      _ = try soap(id, "Seek", [("Unit", "REL_TIME"), ("Target", stamp)])
    default: throw LanCastFailure.message("不支持的电视遥控操作")
    }
  }
}
