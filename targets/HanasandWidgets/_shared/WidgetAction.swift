import AppIntents
import Foundation

private let group = "group.com.hanasand.app.widgets"
struct Machine: Codable {
    let id, name, status: String
}
struct Headline: Codable {
    let title, detail: String
}
struct Incident: Codable {
    let id, severity: String
    let lines: [String]
}
struct Diagnostics: Codable {
    let checkedAt: Double
    let partial: Bool
    let worst: String?
    let machines: [Incident]
}
struct Tile: Codable {
    let kind: String
    let value: String?
    var lineCount: Int? = nil
}
struct Layout: Codable {
    let id, title: String
    let tiles: [Tile]
}
struct Snapshot: Codable {
    var scope = ""
    var updated = 0.0
    var machines: [Machine] = []
    var headlines: [Headline] = []
    var diagnostics: Diagnostics? = nil
    var layouts: [Layout] = []

    static func read() -> Self {
        guard let raw = UserDefaults(suiteName: group)?.string(forKey: "snapshot"),
              let data = try? JSONDecoder().decode(Self.self, from: Data(raw.utf8)) else { return Self() }
        return data
    }
}

// Only a system-invoked intent can enqueue an action. URL schemes never carry power commands.
@available(iOS 17.0, *)
struct WidgetAction: AppIntent {
    static let title: LocalizedStringResource = "Open Hanasand control"
    static let openAppWhenRun = true
    static let authenticationPolicy: IntentAuthenticationPolicy = .requiresAuthentication
    static let isDiscoverable = false
    @Parameter(title: "Action") var action: String
    @Parameter(title: "Target") var target: String
    @Parameter(title: "Workspace") var scope: String

    init() {}
    init(_ action: String, _ target: String, _ scope: String) {
        self.action = action
        self.target = target
        self.scope = scope
    }
    func perform() async throws -> some IntentResult {
        let snapshot = Snapshot.read()
        guard !scope.isEmpty, snapshot.scope == scope else { return .result() }
        let request = ["id": UUID().uuidString, "action": action, "target": target, "scope": scope,
                       "time": String(Int(Date().timeIntervalSince1970 * 1000))]
        let data = try JSONEncoder().encode(request)
        UserDefaults(suiteName: group)?.set(String(decoding: data, as: UTF8.self), forKey: "request")
        return .result()
    }
}
