# Translating Tucano

Everything the app says is in this folder, with one JSON file per language. English (`en.json`) is the source. Portuguese (`pt.json`) and English are always complete. Any other language can start with a few messages: until a message is translated, the app shows it in English.

```json
"ui.pages.save": "Salvar",
"core.agentImport.nSkillsBeyondSkills": "{n} skill{n, plural, one {} other {s}} além de {skills}"
```

The key is the message's **id**. It names the message by where it's used (`ui.…` for the window, `core.…` for the app's engine, `main.…` for the menu and dialogs, `shared.…` for both sides), and it never changes when the wording does. Edit the text only.

## The format

Messages use [ICU MessageFormat](https://unicode-org.github.io/icu/userguide/format_parse/messages/), the format Weblate, Crowdin and Lokalise edit:

- `{name}` is a value the app fills in. Keep it, and move it wherever your language needs it.
- `{n, plural, one {…} other {…}}` picks a form by number. Write the categories your language has (`zero`, `one`, `two`, `few`, `many`, `other`; see the [CLDR plural rules](https://www.unicode.org/cldr/charts/latest/supplemental/language_plural_rules.html)). Use `=1 {…}` for exactly one. Inside a plural, `#` is the number.
- `{x, select, true {…} other {…}}` picks a wording by a value. Keep the keys, and translate what's inside the braces.
- An apostrophe is just an apostrophe (`isn't`). To write a literal `{`, `}` or `#`, quote it: `'{'`, `'#'`. A doubled `''` is always one apostrophe.

A translation may use fewer of a message's values, never others. `npm run i18n:check` lists any it doesn't know.

Messages under `core.` are often what an **agent** reads: the instructions, tool descriptions and summaries a model gets in this language. They aren't labels. Keep the tool and argument names in them as they are (`docs_guardar`, `pedir_chave`, `ask_user`), and keep the meaning exact rather than the tone, because an agent follows them word for word.

## Adding a language

1. Copy `en.json` to `<code>.json`, using the language's [BCP 47](https://www.rfc-editor.org/info/bcp47) code (`es`, `de`, `pt-PT`), and translate what you can. A message you delete falls back to English.
2. Import it in `src/shared/lang.ts` and add it to `CATALOGS`. It then appears in the language pickers under its own name.
3. Run `npm run i18n:check`.

## Seeing it

`npm run dev` and pick the language in Configurações › Geral (or the first step of the introduction).

To find text that's still in the code, or a layout that breaks when text grows, start a fresh install in the pseudo-language. It shows the English with accents, in brackets, a third longer, and anything outside the catalogs stands out:

```bash
TUCANO_DATA=$(mktemp -d) TUCANO_LOCALE=qps npm run dev
```

Check the window at its narrowest too. A translation that doesn't fit is a layout bug to report. Don't shorten a warning to make it fit.

## For developers

Write `L('ui.pages.save')`, or `L('ui.board.askedByName', { name })` for a message with values, from `src/shared/lang.ts`, and add the id to `en.json` and `pt.json`. A branch that still has `L('Português', 'English')` calls (after a rebase, say) can move them all with `npm run i18n:migrate`: it gives each pair an id, adds both texts to the catalogs and rewrites the call. `npm run i18n:check` (also part of `npm test`) fails on an id the catalogs don't have, a value a call doesn't pass, a message that doesn't parse, Portuguese or English missing a message, or a message nothing uses.
