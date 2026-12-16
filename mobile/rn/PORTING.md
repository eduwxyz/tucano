# Porting the Android app to React Native

The Kotlin app in `../android/` is the source of truth. This app (`rn/`, Expo SDK 58, RN 0.88,
TypeScript, React 19) is a **1:1 port**: same screens, same texts, same behavior, same names. Every
file here has its pair in `../android/` (Kotlin file `Chat.kt` → `Chat.tsx`). When in doubt, read the
Kotlin and do what it does. Don't redesign, don't drop features, don't invent new ones.

Comments: keep the Kotlin's comments (translated faithfully, same voice) on the things they explain.

## Layout

| Kotlin | Here |
|---|---|
| `android/core/src/main/kotlin/sh/tucano/core/X.kt` | `src/core/X.ts` |
| `android/core/src/test/kotlin/sh/tucano/core/XTests.kt` | `src/core/__tests__/X.test.ts` (vitest) |
| `android/app/src/main/java/sh/tucano/android/ui/X.kt` | `src/ui/X.tsx` |
| `android/app/src/main/java/sh/tucano/android/app/X.kt` | `src/app/X.ts(x)` |
| `android/app/src/main/java/sh/tucano/android/screens/X.kt` | `src/screens/X.tsx` |
| `MainActivity.kt` | `App.tsx` + `index.ts` |
| assets (`Localizable.xcstrings`, `android-strings.json`, `strings/*.json`, `avatar.js`, `avatars.json`) | `assets/` (generated JSON via `npm run strings`) |
| Certificate pinning (`Pin.kt` + OkHttp) | `modules/tucano-pin` (local Expo module, Kotlin) |

Imports are relative (`../core/Models`, `../ui/Theme`).

## Language mapping

- **JSON.** `JSON` is plain JS data: `type JSON = string | number | boolean | null | JSON[] | { [k: string]: JSON }`
  (`src/core/Models.ts`). Kotlin's `JSON.String(x)`/`js(x)`/`jsObj(m)`/`jsArr(l)` are just `x`/`m`/`l`;
  `jsNull` is `null`. The readers `.obj .arr .num .bool .str .plain` are functions in `src/core/Models.ts`:
  `obj(j)`, `arr(j)`, `num(j)`, `bool(j)`, `str(j)`, `plain(j)` (each returns `undefined` when it isn't that).
  `Map<String, JSON>` → `Record<string, JSON>`.
- **Models (data classes)** are classes with `readonly` fields, the Kotlin names, and:
  - `static decode(json: JSON): X` (throws `DecodingError`) and `static list: Decodable<X[]>` — so
    `json.decode(Agent)` → `Agent.decode(json)`, `json.decode(Message.list)` → `Message.list(json)`;
    a `Decodable<T>` is `(json: JSON) => T`, and there is `decodeWith(json, X)` helper that accepts either.
  - computed properties (`val isTeam get()`) → getters (`get isTeam()`), so `a.isTeam` reads the same.
  - `copy(...)` → `a.copy({ unread: 0 })` (returns a new instance).
  - Kotlin nullable `String?` → `string | null` (never `undefined` for model fields).
  - structural `==` on data classes → `equals(other)` only where the Kotlin code compares them.
- **Sealed classes / enums** → discriminated unions with a `kind` field, lower-camel:
  `Author.Me` → `{ kind: 'me' }`, `Author.Person(id)` → `{ kind: 'person', id }`; `is Author.Person`
  → `a.kind === 'person'`. Plain enums → string unions. Exceptions (`Link.Failure.*`, `Pairing.RedeemError.*`,
  `DecodingError`, `Refusal`) → classes extending `Error`, checked with `instanceof`.
- **suspend / coroutines** → `async` / `Promise`. `delay(ms)` → `await delay(ms)` from `src/core/L.ts`.
  `store.launch { … }` → `store.launch(async () => { … })`. Cancellation → `AbortController` where it matters.
- **Long/Int/Double** → `number`. `System.currentTimeMillis()` → `Date.now()`.
- Kotlin `?.let { }` / `?:` → `?.` / `??` (careful: Kotlin `?:` triggers only on null, like `??`, not `||`).

## Words (localization)

`t("Conversas")`, `t("há %lld min", n)`, `tp("%lld respostas", n)`, `tpAt(key, count, ...args)` from
`src/ui/L10n.ts` — same semantics as `ui/L10n.kt` (Portuguese is the key; English comes from the
iPhone catalog + Android extras). Keep every key **exactly** as in the Kotlin (they are catalog keys).
The core's `L.t(...)` is in `src/core/L.ts`.

## UI mapping (Compose → React Native)

- `@Composable fun X(...)` → `export function X(props): JSX.Element`. `remember { mutableStateOf(v) }` →
  `useState(v)`. `LaunchedEffect(k) { … }` → `useEffect(() => { … }, [k])` (async inside, guarded
  against unmount). `DisposableEffect` → `useEffect` with cleanup. `derivedStateOf` → plain computation/`useMemo`.
- Colors: **always** the theme, never a loose color: `const T = useTheme()` (from `src/ui/Theme`), then
  `T.bg`, `T.text2`, `T.accent`, `T.agentSoft(color, custom)`… (`Theme.agent(...)`, `Theme.hex`, `Theme.ink(hex)`
  don't depend on dark mode and are also plain functions there). Fonts: `display(34, 'black')` and
  `body(15, 'semibold')` return RN `TextStyle`s (`'normal' | 'medium' | 'semibold' | 'bold' | 'extrabold' | 'black'`,
  plus an optional `lineHeight`).
- Layout: `Column` → `<View>` (flexDirection column), `Row` → `<View style={{flexDirection:'row'}}>`,
  `Box` → `<View>` (use absolute positioning for overlays), `Spacer(weight 1f)` → `<View style={{flex:1}}/>`,
  `LazyColumn` → `<FlatList>`/`<ScrollView>` (FlatList for long/unbounded lists like messages),
  `Modifier.clickable` → `<Pressable>`, `dp` → plain numbers, `sp` → fontSize numbers.
- Icons: `Icons.Chat` etc. → `<Icon name={Icons.Chat} size={22} color={T.text} />` from `src/ui/Design`
  (`Icons` maps the Kotlin names to Material icon names of `@expo/vector-icons/MaterialIcons`).
- Frames (from `src/ui/Scaffolds`): `<Screen title onBack actions={...}>`, `<TopBar>`, `<Sheet visible onDismiss title confirm onConfirm ...>`
  (a full-height RN `Modal` sliding up), `<Confirm>`, `<Notice>`, `<Empty>`, `<BarAction>`. A Compose sheet/dialog that
  is shown by `if (open) Sheet(...)` becomes `{open && <Sheet .../>}` (Sheet/Confirm render a Modal).
- Text fields: `TextInput` styled from `src/ui/Design` helpers (`Field`…), same placeholders.
- Navigation: `useNav()` (Kotlin `LocalNav.current`): `nav.back()`, `nav.open(route)`. Open a screen from
  anywhere: `store.go({ kind: 'chat', id })` (routes are `Route` in `src/app/Nav.ts`, a union with `kind`).
  `LocalTabShown` → `useTabShown()`. Android back button is handled by Root (and by Sheet/Modal `onRequestClose`).
- Opening a URL: `useOpenUrl()` (Kotlin `LocalOpenUrl`) → opens in the in-app browser (expo-web-browser).
- The store: `const store = useStore()` (from `src/app/Store`) re-renders the component when the store
  changes. Read fields as in Kotlin (`store.agents`, `store.timeline(id)`), write the ones the Kotlin writes
  (`store.problem = t("…")`), call actions as `await store.send(...)`. A streaming message's text:
  `useLive(store.live(m))` returns the current string.
- Toasts/haptics: `expo-haptics` where Kotlin uses `HapticFeedback`. Clipboard: `expo-clipboard`.
  Share: `Share` from react-native / `expo-sharing`. Files/photos: `expo-document-picker`, `expo-image-picker`.
  Camera QR: `expo-camera` (`CameraView` with `barcodeScannerSettings={{ barcodeTypes: ['qr'] }}`). Dictation:
  `expo-speech-recognition`. WebViews: `react-native-webview`. Images from the server: `store.fetch(path)` bytes →
  base64 data URI into `expo-image`. Notifications: `expo-notifications` (local).
- Accessibility: keep `contentDescription`s as `accessibilityLabel`, `heading()` as `accessibilityRole="header"`,
  and test tags (`Modifier.testTag("x")`) as `testID="x"`.

## Checks

- `npx tsc --noEmit` must pass (strict). `npm test` runs the core's tests (vitest).
- Don't edit `../android/` or anything outside `rn/`. Don't create `rn/android` or `rn/ios` by hand
  (they're generated by `npx expo prebuild`; native code lives in `modules/` and config plugins).

## The app layer (already written: read these files, don't rewrite them)

- `src/app/Store.ts` — the Kotlin `Store` with the same names, except where JS needed another:
  `store.stop(message)` → `store.stopRun(message)`; `store.closed(id)` → `store.closedConversation(id)`;
  `store.artifacts(messageId)` → `store.artifactsOf(messageId)` (`store.artifacts` is the list);
  `Store.Phase.Live` → the string `'live'` (`'connecting' | 'live' | 'offline' | 'signedOut'`).
  `store.request(method, params, Type)` decodes; `Refusal` (`e.why`, `e.offline`) is what forms show.
  `store.launch(async () => …)` for click handlers. `useStore()` re-renders on any change;
  `useStoreRef()` doesn't. `useLive(store.live(m))` for a streaming message's text. `LiveText` too.
- `src/app/Nav.ts` — `Route` (union + `Route.Chat(id)`, `Route.Org`, `Route.isConversation(r)`), `Nav`,
  `useNav()`, `useTabShown()`. Every screen of every stack stays mounted (hidden when covered), so
  anything the Kotlin does on entering/leaving composition that matters for being **on screen**
  (e.g. `store.opened(id)` / `store.closedConversation(id)` in a DisposableEffect, the composer's focus)
  must follow `useTabShown()` (true only for the screen on top of the tab shown).
- `src/app/Root.tsx`, `TabBar.tsx` (`Emphasized`, `emphasized`, `markdownSafe`, `TeamGlyph`, `YouGlyph`, `Banner` in Root),
  `Servers.ts`, `Secrets.ts`, `Notifications.ts`, `Links.ts`, `Help.ts`, `Platform.ts`. `App.tsx` renders `<Home servers={servers} />`.
- Sheets: `SheetOverlay` (Scaffolds) puts the problem banner above sheets: nothing to do in screens.

## Screens

Props are the Kotlin parameter names (`ChatScreen(conversationId, threadRootId)` →
`<ChatScreen conversationId threadRootId />`; Compose lambdas → functions; `@Composable` slots → ReactNode or render functions).
Export every non-private Kotlin function of the file with the same name (internal ones too: other files use them).
Root imports, by file: Today (`TodayScreen({openConversation})`, `InboxScreen`), Chats (`ChatsScreen`),
Team (`TeamScreen`, `AgentScreen({agentId})`, `RoutinesScreen`), More (`MoreScreen({switchServer})`), Chat (`ChatScreen`),
Wiki (`WikiPageScreen({title})`, `WikiChangeScreen({id})`, `WikiChangesScreen`, `WikiHistoryScreen({title})`, `WikiReviewScreen`,
`WikiSourcesScreen`, `WikiSchemaScreen`), OrgScreen (`OrgScreen`), MemoryUsage (`MemoryScreen`, `UsageScreen`),
Approvals (`ApprovalsScreen`), Connectors (`ConnectorsScreen`, `ConnectorScreen({id})`), Skills (`SkillsScreen`, `SkillScreen({id})`),
Settings (`SettingsScreen`), Advanced (`AdvancedScreen`), People (`PeopleScreen`), Autonomy (`AutonomyScreen`,
`ActionRulesScreen({agentId})`), AgentPanels (`BrowserScreen({agentId})`), Artifacts (`ServerPage({url, onDismiss})`),
Home (`Home({servers})`, `AccessGoneBanner({server, reconnect})`), Join (`NameSheet({onDismiss})`), Onboarding (`OnboardingFlow({done, leave})`).

Screens are ported in parallel by several agents, one group each. A symbol from another group's file:
import it from that file by its Kotlin name (`import { FormSection } from './TeamKit'`) even if the file
isn't there yet; its owner exports it with that name and the Kotlin's parameters.

| Group | Files (`android/.../screens/` → `src/screens/`) |
|---|---|
| chat | Chat, Chats, TalkComposer, TalkText, TalkDictation, Channels, Asked |
| cards | Decisions, Artifacts, WebView, Approvals |
| today | Today, Home, Join, StartScanner |
| start | Onboarding, StartFirstAgent, StartFirstSteps, StartPieces |
| org | OrgScreen, TeamPending, TeamKit |
| team | Team, AgentPanels, AgentEditor, RoutineEditor |
| you | More, YouForms, Settings, Advanced, People, Autonomy |
| wiki | Wiki, MemoryUsage |
| tools | Connectors, Skills |
