import SwiftUI
import TucanoCore

// The pieces the redesign repeats (the "nova proposta" canvas): the big pill buttons, the chips,
// the step dots, a title and its line under it. Screens use these instead of system styles, so
// the whole app keeps one look: the paper, the ink, the toucan's orange, round everything.

/// The one big action of a screen: an orange pill, full width.
struct BigButtonStyle: ButtonStyle {
    var color: Color? = nil
    var text: Color? = nil
    func makeBody(configuration: Configuration) -> some View {
        Body(configuration: configuration, color: color, text: text)
    }

    private struct Body: View {
        let configuration: Configuration
        let color: Color?
        let text: Color?
        var body: some View {
            let fill = color ?? Theme.action
            let fg = text ?? (color == nil ? Theme.onAction : .white)
            configuration.label
                .font(.system(size: 18, weight: .bold))
                .foregroundStyle(fg)
                .frame(maxWidth: .infinity, minHeight: 58)
                .background(fill, in: Capsule())
                .opacity(configuration.isPressed ? 0.85 : 1)
                .scaleEffect(configuration.isPressed ? 0.98 : 1)
                .animation(.spring(duration: 0.2), value: configuration.isPressed)
        }
    }
}

/// A second way out under the big one: no fill, quieter text.
struct QuietButtonStyle: ButtonStyle {
    var color: Color? = nil
    func makeBody(configuration: Configuration) -> some View {
        Body(configuration: configuration, color: color)
    }

    private struct Body: View {
        let configuration: Configuration
        let color: Color?
        var body: some View {
            configuration.label
                .font(.system(size: 16, weight: .semibold))
                .foregroundStyle(color ?? Theme.text2)
                .frame(maxWidth: .infinity, minHeight: 48)
                .contentShape(Rectangle())
                .opacity(configuration.isPressed ? 0.6 : 1)
        }
    }
}

/// A soft pill: a secondary action with a fill (Pedir ajuste, Copiar o link).
struct SoftButtonStyle: ButtonStyle {
    var color: Color? = nil
    var text: Color? = nil
    func makeBody(configuration: Configuration) -> some View {
        Body(configuration: configuration, color: color, text: text)
    }

    private struct Body: View {
        let configuration: Configuration
        let color: Color?
        let text: Color?
        var body: some View {
            configuration.label
                .font(.system(size: 16, weight: .semibold))
                .foregroundStyle(text ?? Theme.text)
                .frame(maxWidth: .infinity, minHeight: 50)
                .background(color ?? Theme.chip, in: Capsule())
                .opacity(configuration.isPressed ? 0.8 : 1)
        }
    }
}

extension ButtonStyle where Self == BigButtonStyle { static var big: BigButtonStyle { BigButtonStyle() } }
extension ButtonStyle where Self == QuietButtonStyle { static var quiet: QuietButtonStyle { QuietButtonStyle() } }
extension ButtonStyle where Self == SoftButtonStyle { static var soft: SoftButtonStyle { SoftButtonStyle() } }

/// A choice in a row of them: ink when chosen, a soft fill when not.
struct Chip: View {
    let title: String
    var selected = false
    var action: () -> Void = {}
    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.system(size: 14, weight: .semibold))
                .foregroundStyle(selected ? Theme.onInk : Theme.text)
                .padding(.horizontal, 16).frame(minHeight: 40)
                .background(selected ? Theme.ink : Theme.chip, in: Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

/// Where you are in a few steps: the current one a longer dash.
struct StepDots: View {
    let step: Int // 1-based
    let of: Int
    var body: some View {
        HStack(spacing: 6) {
            ForEach(1...max(of, 1), id: \.self) { i in
                Capsule().fill(i <= step ? Theme.action : Theme.track).frame(width: i == step ? 22 : 6, height: 6)
            }
        }
        .accessibilityElement()
        .accessibilityLabel(String(localized: "Passo \(step) de \(of)"))
    }
}

/// A screen's big title and the line under it, as every onboarding step opens.
struct Headline: View {
    let title: String
    var subtitle: String? = nil
    var size: CGFloat = 34
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(title).font(.display(size, .black)).foregroundStyle(Theme.text).fixedSize(horizontal: false, vertical: true)
            if let subtitle { Text(subtitle).font(.system(size: 16)).foregroundStyle(Theme.text2).fixedSize(horizontal: false, vertical: true) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// A small label over a group: "PODE USAR", "ESTE MÊS".
struct GroupLabel: View {
    let text: String
    var body: some View {
        Text(text.uppercased()).font(.system(size: 12, weight: .bold)).tracking(0.6).foregroundStyle(Theme.text3)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// A big text field on the paper: rounded type, a fill, the orange ring when focused.
struct BigField: View {
    let placeholder: String
    @Binding var text: String
    var focused = false
    var body: some View {
        TextField(placeholder, text: $text)
            .font(.display(22, .heavy))
            .padding(.horizontal, 18).frame(minHeight: 58)
            .background(Theme.panel, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).strokeBorder(focused ? Theme.action : .clear, lineWidth: 2))
    }
}

/// A round icon tile: the colored square an option or a row starts with.
struct IconTile: View {
    let systemImage: String
    var tint: Color? = nil
    var fill: Color? = nil
    var size: CGFloat = 44
    var body: some View {
        Image(systemName: systemImage).font(.system(size: size * 0.42, weight: .semibold)).foregroundStyle(tint ?? Theme.actionText)
            .frame(width: size, height: size)
            .background(fill ?? Theme.accentSoft, in: RoundedRectangle(cornerRadius: size * 0.34, style: .continuous))
    }
}
