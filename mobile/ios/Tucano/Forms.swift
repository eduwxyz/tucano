import SwiftUI

// What every form sheet does the same way: a save that shows it's going (and can't go twice), and
// changes not thrown away by a swipe or a tap on Cancel without asking.

/// A form's confirming button in the toolbar: a spinner while the save goes, so a second tap can't
/// send it twice and the sheet stays until the server said yes.
struct SavingButton: View {
    let title: LocalizedStringKey
    let busy: Bool
    var disabled = false
    let action: () -> Void

    init(_ title: LocalizedStringKey, busy: Bool, disabled: Bool = false, action: @escaping () -> Void) {
        self.title = title
        self.busy = busy
        self.disabled = disabled
        self.action = action
    }

    var body: some View {
        if busy {
            ProgressView()
        } else {
            Button(title, action: action).disabled(disabled).fontWeight(.semibold)
        }
    }
}

/// "Cancelar" on a form, and the swipe down: with changes not saved, the swipe waits and Cancel asks
/// before throwing them away. While a save goes, neither closes the sheet (its answer shows there).
struct DiscardGuard: ViewModifier {
    let dirty: Bool
    var busy = false
    @Environment(\.dismiss) private var dismiss
    @State private var asking = false

    func body(content: Content) -> some View {
        content
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancelar") { if dirty { asking = true } else { dismiss() } }.disabled(busy)
                }
            }
            .interactiveDismissDisabled(dirty || busy)
            .confirmationDialog("Descartar as mudanças?", isPresented: $asking, titleVisibility: .visible) {
                Button("Descartar", role: .destructive) { dismiss() }
                Button("Continuar editando", role: .cancel) {}
            }
    }
}

extension View {
    /// The form's Cancel button and its swipe down, guarded (DiscardGuard).
    func discardGuard(dirty: Bool, busy: Bool = false) -> some View { modifier(DiscardGuard(dirty: dirty, busy: busy)) }
}
