import AppIntents
import SwiftUI
import WidgetKit

private let coral = Color(red: 0.96, green: 0.40, blue: 0.44)

struct MachineChoice: AppEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Virtual machine"
    static let defaultQuery = Machines()
    let id: String
    let name: String
    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }
}
struct Machines: EntityStringQuery {
    func suggestedEntities() async throws -> [MachineChoice] {
        Snapshot.read().machines.map { MachineChoice(id: $0.id, name: $0.name) }
    }
    func entities(for identifiers: [String]) async throws -> [MachineChoice] {
        try await suggestedEntities().filter { identifiers.contains($0.id) }
    }
    func entities(matching string: String) async throws -> [MachineChoice] {
        try await suggestedEntities().filter { $0.name.localizedCaseInsensitiveContains(string) }
    }
}
struct LayoutChoice: AppEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "AI layout"
    static let defaultQuery = Layouts()
    let id: String
    let name: String
    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }
}
struct Layouts: EntityQuery {
    func suggestedEntities() async throws -> [LayoutChoice] {
        Snapshot.read().layouts.map { LayoutChoice(id: $0.id, name: $0.title) }
    }
    func entities(for identifiers: [String]) async throws -> [LayoutChoice] {
        try await suggestedEntities().filter { identifiers.contains($0.id) }
    }
}
enum LogRows: String, AppEnum {
    case none, one, two, three
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Log lines"
    static let caseDisplayRepresentations: [Self: DisplayRepresentation] = [
        .none: "Off", .one: "1 line", .two: "2 lines", .three: "3 lines"
    ]
    var count: Int { Self.allCases.firstIndex(of: self) ?? 0 }
}
struct PickVM: WidgetConfigurationIntent {
    static let title: LocalizedStringResource = "Choose a VM"
    @Parameter(title: "Virtual machine") var machine: MachineChoice?
    @Parameter(title: "Follow the most urgent issue", default: false) var follow: Bool
    @Parameter(title: "Recent log lines", default: .three) var logs: LogRows
}
struct PickLayout: WidgetConfigurationIntent {
    static let title: LocalizedStringResource = "Choose a layout"
    @Parameter(title: "Layout") var layout: LayoutChoice?
}

struct Entry: TimelineEntry {
    let date = Date()
    let data: Snapshot
    var selection: String?
    var follow = false
    var lines = 3
    static let preview = Entry(data: Snapshot(machines: [.init(id: "demo", name: "My VM", status: "running")],
        headlines: [.init(title: "Recent actor activity", detail: "Threat intelligence")],
        layouts: [.init(id: "demo", title: "Quick actions", tiles: [.init(kind: "images", value: nil), .init(kind: "call", value: nil)])]), selection: "demo")
}
struct Source: TimelineProvider {
    func placeholder(in context: Context) -> Entry { .preview }
    func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) {
        completion(context.isPreview ? .preview : Entry(data: .read()))
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        completion(Timeline(entries: [Entry(data: .read())], policy: .never))
    }
}
struct SelectionSource<Choice: WidgetConfigurationIntent>: AppIntentTimelineProvider {
    let selection: (Choice) -> String?
    func placeholder(in context: Context) -> Entry { .preview }
    func makeEntry(_ choice: Choice) -> Entry {
        let vm = choice as? PickVM
        return Entry(data: .read(), selection: selection(choice), follow: vm?.follow ?? false, lines: vm?.logs.count ?? 3)
    }
    func snapshot(for configuration: Choice, in context: Context) async -> Entry {
        context.isPreview ? .preview : makeEntry(configuration)
    }
    func timeline(for configuration: Choice, in context: Context) async -> Timeline<Entry> {
        Timeline(entries: [makeEntry(configuration)], policy: .after(Date().addingTimeInterval(900)))
    }
}

struct Panel: View {
    let entry: Entry
    let title: String
    let icon: String
    let tiles: [Tile]
    @Environment(\.widgetFamily) private var family

    var body: some View {
        VStack(alignment: .leading, spacing: 9) {
            HStack(spacing: 8) {
                Image(systemName: icon).font(.system(size: 14, weight: .medium)).frame(width: 18)
                Text(title).font(.system(size: 14, weight: .semibold)).lineLimit(1)
                Spacer(minLength: 8)
                let logs = tiles.contains { $0.kind == "watch" || ($0.lineCount ?? 0) > 0 }
                let stamp = logs ? entry.data.diagnostics?.checkedAt ?? 0 : entry.data.updated
                if stamp > 0 && (logs || tiles.contains { $0.kind == "vm" || $0.kind == "feed" }) {
                    let time = Date(timeIntervalSince1970: stamp / 1000)
                    Text(time, style: Calendar.current.isDate(time, inSameDayAs: entry.date) ? .time : .date)
                        .font(.system(size: 12, weight: .medium).monospacedDigit()).foregroundStyle(.secondary)
                        .lineLimit(1).fixedSize(horizontal: true, vertical: false)
                }
            }
            if tiles.isEmpty {
                Text("Hold to edit and choose a widget.").font(.caption).foregroundStyle(.secondary)
                Link("Open AI", destination: URL(string: "hanasand://home")!)
            } else {
                ForEach(Array(tiles.enumerated()), id: \.offset) { _, tile in row(tile) }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .containerBackground(for: .widget) { Color(red: 0.065, green: 0.067, blue: 0.065) }
        .environment(\.colorScheme, .dark)
        .foregroundStyle(.white)
        .tint(coral)
    }

    @ViewBuilder func row(_ tile: Tile) -> some View {
        switch tile.kind {
        case "vm", "watch":
            let diagnostics = entry.data.diagnostics
            let automatic = tile.kind == "watch"
            let selected = automatic ? diagnostics?.worst : tile.value
            let report = diagnostics?.machines.first { $0.id == selected }
            if let vm = entry.data.machines.first(where: { $0.id == selected }) {
                HStack(spacing: 8) {
                    Circle().fill(vm.status == "running" ? Color.green : vm.status == "stopped" ? coral : .gray).frame(width: 7, height: 7).frame(width: 18)
                    Link(vm.name, destination: URL(string: "hanasand://vms")!).font(.system(size: 15, weight: .semibold)).lineLimit(1).truncationMode(.middle).privacySensitive()
                    Spacer(minLength: 0)
                    if vm.status == "running" {
                        control("stop", vm.id, "Stop", "stop.fill")
                        control("restart", vm.id, "Restart", "arrow.clockwise")
                    } else if vm.status == "stopped" {
                        control("start", vm.id, "Start", "play.fill")
                    }
                }.frame(height: 34)
                if let count = tile.lineCount, count > 0 {
                    if let report, !report.lines.isEmpty {
                        VStack(alignment: .leading, spacing: 2) {
                            ForEach(Array(report.lines.prefix(count).enumerated()), id: \.offset) { index, line in
                                Text(line).font(.system(size: 12, design: .monospaced))
                                    .foregroundStyle(index == 0 && report.severity == "critical" ? coral :
                                        index == 0 && report.severity == "warning" ? Color.orange : Color.white.opacity(0.78))
                                    .lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
                            }
                        }.privacySensitive()
                    } else {
                        Text(diagnostics == nil ? "Open Infra to update logs" : "No recent log data").font(.caption).foregroundStyle(.secondary)
                    }
                }
            } else if automatic {
                Link(destination: URL(string: "hanasand://vms")!) {
                    Label(diagnostics == nil ? "Open Infra to refresh" :
                        diagnostics?.partial == true ? "No issues found · partial coverage" :
                        diagnostics?.machines.isEmpty == true ? "No monitored VMs" : "No recent issues",
                        systemImage: diagnostics == nil || diagnostics?.partial == true ? "clock" : "checkmark.circle")
                        .font(.subheadline).foregroundStyle(.secondary)
                }
            } else {
                Link("Choose a VM in Edit Widget", destination: URL(string: "hanasand://vms")!).font(.caption)
            }
        case "feed":
            if entry.data.headlines.isEmpty {
                Link("Open Intel to refresh", destination: URL(string: "hanasand://intelligence")!).font(.caption)
            }
            ForEach(entry.data.headlines.prefix(tiles.count > 1 ? 1 : family == .systemLarge ? 6 : 2), id: \.title) { item in
                Button(intent: WidgetAction("intel", item.title, entry.data.scope)) {
                    HStack {
                        Text(item.title).bold().lineLimit(1)
                        Spacer()
                        Text(item.detail).foregroundStyle(.secondary).lineLimit(1)
                    }.font(.caption).frame(minHeight: 28)
                }.buttonStyle(.plain).privacySensitive()
            }
        case "images":
            Link(destination: URL(string: "hanasand://images")!) { shortcut("Images", "photo.stack") }
        case "call":
            Button(intent: WidgetAction("call", "", entry.data.scope)) { shortcut("Call AI", "phone.fill") }.buttonStyle(.plain)
        case "page":
            Button(intent: WidgetAction("page", tile.value ?? "", entry.data.scope)) {
                shortcut(tile.value ?? "Open", "arrow.up.right")
            }.buttonStyle(.plain)
        default: EmptyView()
        }
    }

    func shortcut(_ label: String, _ symbol: String) -> some View {
        HStack {
            Image(systemName: symbol).foregroundStyle(coral)
            Text(label).font(.subheadline.bold()).lineLimit(1)
            Spacer(minLength: 0)
        }.padding(.horizontal, 10).frame(maxWidth: .infinity, minHeight: 36, maxHeight: .infinity)
            .background(.white.opacity(0.09), in: RoundedRectangle(cornerRadius: 13))
    }

    func control(_ action: String, _ target: String, _ label: String, _ symbol: String) -> some View {
        Button(intent: WidgetAction(action, target, entry.data.scope)) {
            Image(systemName: symbol).font(.system(size: 14, weight: .semibold)).frame(width: 34, height: 34).background(.white.opacity(0.1), in: Circle())
        }.buttonStyle(.plain).accessibilityLabel(label)
    }
}

struct ImagesWidget: Widget {
    var body: some WidgetConfiguration { quick("Open Images", "images", "photo.stack") }
}
struct CallWidget: Widget {
    var body: some WidgetConfiguration { quick("Call Hanasand AI", "call", "waveform") }
}
struct FeedWidget: Widget {
    var body: some WidgetConfiguration { quick("Threat intelligence", "feed", "shield") }
}
@MainActor private func quick(_ title: String, _ kind: String, _ symbol: String) -> some WidgetConfiguration {
    StaticConfiguration(kind: "hanasand." + kind, provider: Source()) { entry in
            Panel(entry: entry, title: kind == "feed" ? "Threat Intel" : "Hanasand", icon: symbol, tiles: [Tile(kind: kind, value: nil)])
            .widgetURL(kind == "images" ? URL(string: "hanasand://images") : nil)
        }.configurationDisplayName(Text(title)).description(Text(title))
            .supportedFamilies(kind == "feed" ? [.systemMedium, .systemLarge] : [.systemSmall])
}
struct VMWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "hanasand.vm", intent: PickVM.self, provider: SelectionSource<PickVM> { $0.machine?.id }) { entry in
            Panel(entry: entry, title: entry.follow ? "VM watch" : "Virtual machine",
                  icon: entry.follow ? "waveform.path.ecg" : "server.rack",
                  tiles: [Tile(kind: entry.follow ? "watch" : "vm", value: entry.selection, lineCount: entry.lines)])
        }.configurationDisplayName("VM controls").description("Pin a VM or follow the most urgent issue from the last 15 minutes.").supportedFamilies([.systemMedium])
    }
}
struct CustomWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "hanasand.custom", intent: PickLayout.self, provider: SelectionSource<PickLayout> { $0.layout?.id }) { entry in
            let layout = entry.data.layouts.first { $0.id == entry.selection } ?? (entry.selection == nil ? entry.data.layouts.first : nil)
            Panel(entry: entry, title: layout?.title ?? "Ask AI for a widget", icon: "sparkles", tiles: layout?.tiles ?? [])
        }.configurationDisplayName("AI layout").description("Combine shortcuts, VM controls and Intel in chat.").supportedFamilies([.systemLarge])
    }
}
@main struct HanasandWidgets: WidgetBundle {
    var body: some Widget {
        ImagesWidget()
        CallWidget()
        FeedWidget()
        VMWidget()
        CustomWidget()
    }
}
