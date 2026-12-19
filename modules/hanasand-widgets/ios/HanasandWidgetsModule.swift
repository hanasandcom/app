import ExpoModulesCore
import WidgetKit

public final class HanasandWidgetsModule: Module {
    private let storage = UserDefaults(suiteName: "group.com.hanasand.app.widgets")

    public func definition() -> ModuleDefinition {
        Name("HanasandWidgets")
        AsyncFunction("hasMonitor") { (promise: Promise) in
            WidgetCenter.shared.getCurrentConfigurations { result in
                let kinds = (try? result.get())?.map(\.kind) ?? []
                promise.resolve(kinds.contains("hanasand.vm"))
            }
        }
        Function("snapshot") { self.storage?.string(forKey: "snapshot") }
        Function("publish") { (json: String?) in
            if json == nil { self.storage?.removeObject(forKey: "request") }
            guard json != self.storage?.string(forKey: "snapshot") else { return }
            self.storage?.set(json, forKey: "snapshot")
            WidgetCenter.shared.reloadAllTimelines()
        }
        Function("consume") { () -> String? in
            guard let json = self.storage?.string(forKey: "request") else { return nil }
            self.storage?.removeObject(forKey: "request")
            return json
        }
    }
}
