import Foundation

/// A drawn avatar's finish (`src/shared/types.ts` AvatarFinish). Flat is nil/unset.
public enum AvatarFinish: String, Codable, Hashable, Sendable {
    case felt
    case glass

    /// Maps legacy `"fluffy"` to `.felt` (plush) and drops unknown values.
    public static func parse(_ raw: String?) -> AvatarFinish? {
        switch raw {
        case "fluffy", "felt": return .felt
        case "glass": return .glass
        default: return nil
        }
    }
}

extension Agent {
    /// Its character shows in plush: no picture over it, and one of the characters the plush was made for.
    public var inPlush: Bool { picture == nil && kind != "tuca" && avatarFinish == .felt && Plush.has(Plush.avatarId(avatar)) }

    /// It shows a drawn character. The plain face with no finish is the app's own, drawn by the app.
    public var isDrawn: Bool { avatar != nil && picture == nil && kind != "tuca" && (avatarFinish != nil || Plush.avatarId(avatar) != "tucano-face") }
}

/// Metadata for the 23 plush fur bodies bundled in `Resources/plush.json`.
public enum Plush {
    public static let ids: Set<String> = [
        "tucano-face",
        "barbell", "book", "brain", "bull", "bunny", "camera", "cat", "chat",
        "cloud", "controller", "ghost", "lightbulb", "magnifier", "mug",
        "paint-brush", "palette", "rocket", "shield", "sprout", "star",
        "watering-can", "witch-hat",
    ]

    public static func has(_ id: String?) -> Bool {
        guard let id else { return false }
        return ids.contains(id)
    }

    public static func avatarId(_ def: JSON?) -> String? {
        if case .object(let o)? = def { return o["id"]?.plain }
        return nil
    }

    /// The default face as a drawn character (`src/shared/felt.ts` FACE), so it can wear plush.
    public static let defaultFace: JSON = .object([
        "version": .number(1),
        "id": .string("tucano-face"),
        "name": .string("Face"),
        "body": .object([
            "path": .string("M35 12H65Q88 12 88 35V65Q88 88 65 88H35Q12 88 12 65V35Q12 12 35 12Z"),
        ]),
        "eyes": .object([
            "x": .number(50),
            "y": .number(47),
            "spacing": .number(25),
            "scale": .number(1.2),
        ]),
    ])
}
