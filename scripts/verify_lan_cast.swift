import Foundation

@main
struct VerifyLanCast {
  static func main() throws {
    for malformed in ["NaN:00:00", "1e300:00:00", "00:00:inf", "00::01"] {
      precondition(JuguangLanCast.seconds(malformed) == 0)
    }
    let data = FileHandle.standardInput.readDataToEndOfFile()
    let input = try JSONSerialization.jsonObject(with: data) as! [String: Any]
    let client = JuguangLanCast()
    let devices = try client.discover(4000)
    guard let tv = devices.first(where: { ($0["id"] as? String) == "uuid:juguang-test-tv" }),
        let id = tv["id"] as? String else { fatalError("SSDP fixture was not discovered") }
    precondition(devices.filter { ($0["id"] as? String) == id }.count == 1)
    precondition(tv["name"] as? String == "客厅小米电视 · 协议测试")
    try client.connect(id, input["mediaUrl"] as! String, "剧光投屏测试", 2000)
    var state = try client.status(id)
    precondition(state["state"] as? String == "PLAYING")
    precondition(state["positionMs"] as? Int == 2000)
    try client.command(id, "PAUSE", 0)
    state = try client.status(id)
    precondition(state["state"] as? String == "PAUSED_PLAYBACK")
    try client.command(id, "SEEK", 5000)
    state = try client.status(id)
    precondition(state["positionMs"] as? Int == 5000)
    try client.command(id, "PLAY", 0)
    try client.command(id, "STOP", 0)
    state = try client.status(id)
    precondition(state["state"] as? String == "STOPPED")
    print("PASS native SSDP discovery, deduplication, SOAP handoff, pause, seek, play and stop")
  }
}
