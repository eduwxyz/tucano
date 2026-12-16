package sh.tucano.android.app

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue

/** What came from outside: a tucano://connect link (Home asks before pairing), and this phone's look. */
object Links {
    /** A link opened from outside the app (a message, the camera, a page): Home reads it and clears it. */
    var arrived by mutableStateOf<String?>(null)

    /** Development only: a pairing link given at launch, paired without asking (Home). */
    var debugPair: String? = null
    /** Development only: a problem to show, and a conversation (by title) whose notification is tapped. */
    var debugProblem: String? = null
    var debugNotify: String? = null

    /** This phone's look: "system", "light" or "dark" (Você › Aparência). */
    var appearance by mutableStateOf("system")
    var setAppearance: (String) -> Unit = {}
}
