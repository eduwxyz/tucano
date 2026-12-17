import SwiftUI
import WidgetKit

private struct Entry: TimelineEntry {
    let date = Date()
}

private struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> Entry { Entry() }
    func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) { completion(Entry()) }
    func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        completion(Timeline(entries: [Entry()], policy: .never))
    }
}

@main
struct QuickWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "QuickWidget", provider: Provider()) { _ in
            ShortcutsView().containerBackground(.background, for: .widget)
        }
        .configurationDisplayName("Tucano")
        .supportedFamilies([.systemMedium])
    }
}

private struct ShortcutsView: View {
    @Environment(\.locale) private var locale

    var body: some View {
        let pt = locale.language.languageCode?.identifier == "pt"
        VStack(alignment: .leading, spacing: 16) {
            Text("Tucano").font(.headline)
            HStack {
                destination("today", pt ? "Hoje" : "Today", "sun.max")
                destination("chats", pt ? "Conversas" : "Chats", "bubble.left.and.bubble.right")
                destination("team", pt ? "Time" : "Team", "person.2")
            }
        }
    }

    private func destination(_ key: String, _ title: String, _ symbol: String) -> some View {
        Link(destination: URL(string: "tucano://widget/" + key)!) {
            VStack {
                Image(systemName: symbol).foregroundStyle(.orange)
                Text(verbatim: title).font(.caption).bold()
            }.frame(maxWidth: .infinity, minHeight: 48)
        }
    }
}
