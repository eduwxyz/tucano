#!/usr/bin/env python3
"""Lists the words the Android app says (t("…"), tp("…")) that have no English yet.

The keys are the iPhone's (../ios/Tucano/Localizable.xcstrings, Portuguese, with Swift's placeholders);
what only Android says goes in app/src/main/assets/android-strings.json as {"português": "English"}.
Exit status 1 when something lacks English.
"""
import glob, json, os, re, sys

here = os.path.dirname(os.path.abspath(__file__))
root = os.path.dirname(here)
catalog = json.load(open(os.path.join(root, '..', 'ios', 'Tucano', 'Localizable.xcstrings')))['strings']
assets = os.path.join(root, 'app', 'src', 'main', 'assets')
extra = json.load(open(os.path.join(assets, 'android-strings.json')))
for f in glob.glob(os.path.join(assets, 'strings', '*.json')):
    extra.update(json.load(open(f)))
has_en = {k for k, v in catalog.items() if 'en' in v.get('localizations', {}) or v.get('shouldTranslate') is False}
call = re.compile(r'\b(?:t|tp|tpAt)\(\s*"((?:[^"\\]|\\.)*)"')
missing = {}
for f in glob.glob(os.path.join(root, 'app', 'src', 'main', 'java', '**', '*.kt'), recursive=True):
    src = open(f).read()
    for m in call.finditer(src):
        key = bytes(m.group(1), 'utf-8').decode('unicode_escape').encode('latin-1').decode('utf-8')
        key = key.replace('\\$', '$')
        if '${' in key or '$' in re.sub(r'%\d+\$', '', key):
            missing.setdefault(key, []).append(os.path.relpath(f, root) + ' (template: use placeholders)')
            continue
        if not re.search(r'[A-Za-zÀ-ú]', re.sub(r'%(\d+\$)?(lld|ld|d|@|lf|f)', '', key)):
            continue
        if key not in has_en and key not in extra:
            missing.setdefault(key, []).append(os.path.relpath(f, root))
for k, files in sorted(missing.items()):
    print(f'no English: {k!r}  <- {files[0]}')
print(f'{len(missing)} without English')
sys.exit(1 if missing else 0)
