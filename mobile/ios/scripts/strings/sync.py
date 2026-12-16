#!/usr/bin/env python3
"""Keeps Tucano/Localizable.xcstrings in step with the code, and says what still lacks English.

The text in the code is Portuguese and is the key (source language pt-BR); English is the
translation. Building in Xcode syncs the catalog by itself; from the terminal, run
scripts/strings/sync.sh, which builds and then runs this: new keys are added, keys the code no
longer uses are dropped, translations already there are kept. Exit status 1 when a key has no
English yet: add it in Xcode (open the catalog) or by hand in the JSON.
"""
import glob, json, re, sys

dd = sys.argv[1]
path = 'Tucano/Localizable.xcstrings'
cat = json.load(open(path))
old = cat['strings']
used = {}
for f in glob.glob(dd + '/Build/Intermediates.noindex/**/*.stringsdata', recursive=True):
    d = json.load(open(f))
    for e in d['tables'].get('Localizable', []):
        used.setdefault(e['key'], e)
spec = re.compile(r'%(?:\d+\$)?(?:lld|ld|d|@|\.?\d*f)')
new, missing = {}, []
for k in sorted(used):
    e = dict(old.get(k, {}))
    if used[k].get('comment'): e['comment'] = used[k]['comment']
    # The Portuguese, always written out: a language with no table of its own falls back to the
    # development region's (English), so without it an iPhone in Portuguese gets English.
    v = used[k].get('value') or k
    e.setdefault('localizations', {})['pt-BR'] = {'stringUnit': {'state': 'translated', 'value': v}}
    if not re.search(r'[A-Za-zÀ-ú]', spec.sub('', k)): e['shouldTranslate'] = False
    elif e.get('shouldTranslate', True) and 'en' not in e.get('localizations', {}): missing.append(k)
    new[k] = e
cat['strings'] = new
json.dump(cat, open(path, 'w'), ensure_ascii=False, indent=2, sort_keys=True)
print(f'{len(new)} keys, {len(set(old) - set(new))} dropped, {len(missing)} without English')
for k in missing: print('  no English:', k)
sys.exit(1 if missing else 0)
