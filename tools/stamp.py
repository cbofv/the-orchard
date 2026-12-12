#!/usr/bin/env python3
"""Fingerprint the site's files so browsers can cache them safely.

Run this after changing any .js or .css file:

    python3 tools/stamp.py

It rewrites references such as  src="app.js"  in index.html and login.html to
src="app.js?v=1a2b3c4d", where the code is taken from the file's contents, and
updates the list of files the service worker (sw.js) keeps for offline use.
When a file changes, its code changes, so everyone gets the new version, while
unchanged files load straight from the device.

    python3 tools/stamp.py --check

changes nothing, and fails if anything is out of date (the GitHub check and the
git hook in tools/hooks run this).
"""
import hashlib, pathlib, re, sys

CHECK = "--check" in sys.argv

ROOT = pathlib.Path(__file__).resolve().parent.parent
ASSETS = ["fonts.css", "util.js", "app.css", "app.js", "ui.css", "ui.js", "home-orbit.js", "social.css", "social.js",
          "account.css", "account.js", "supabase.js", "phone.css", "phone.js", "prefs.css", "prefs.js", "layouts.css", "minimal.css", "nav.js", "vault.css", "vault.js", "vault-ink.js", "quotes.css", "fc.css", "study.css", "spanish.css", "spanish.js", "spanish-data.js", "spanish-verbs.js", "plan.js", "plan.css", "revision-data.js", "revision.js", "revision.css", "fun.js", "fun.css", "games/krillion.html", "psy-studies.js", "psy-studies-data.js", "psy-studies-data2.js", "psy-studies.css", "notes.css", "practice.js", "practice.css", "tests.js", "tests.css", "labs.js", "labels.js", "labs/practicals.html", "glass.css", "glass.js"]
# Every subject's extra notes (notes/*.js) are fingerprinted too
ASSETS += sorted(str(p.relative_to(ROOT)) for p in (ROOT / "notes").glob("*.js"))
PAGES = ["index.html", "login.html"]
# Not fingerprinted: config.js (you edit it by hand) and the icons.
PLAIN = ["./", "index.html", "login.html", "welcome.html", "config.js", "icon.svg", "icon-192.png",
         "icon-512.png", "manifest.webmanifest"]

def code(name):
    return hashlib.sha256((ROOT / name).read_bytes()).hexdigest()[:10]

versions = {a: code(a) for a in ASSETS}
changed = []
new_pages = {}
for page in PAGES:
    p = ROOT / page
    text = p.read_text(encoding="utf-8")
    new = text
    for a, v in versions.items():
        new = re.sub(r'((?:src|href)=")' + re.escape(a) + r'(?:\?v=[0-9a-f]+)?(")', r"\g<1>" + a + "?v=" + v + r"\g<2>", new)
    new_pages[page] = new
    if new != text:
        if not CHECK: p.write_text(new, encoding="utf-8")
        changed.append(page)

# Service worker: what to keep for offline use, and a cache name that changes with it.
# Files the pages load straight away are saved when the app is installed. Files loaded
# only when needed (data-src, such as the Long Shot prompts) are saved the first time
# they're used instead, so installing doesn't download them.
used = set()
for page in PAGES:
    used.update(re.findall(r'(?<![\w-])(?:src|href)="([\w./-]+\?v=[0-9a-f]+)"', new_pages[page]))
# Notes are kept for offline use once a subject has been opened (sw.js caches them as they load),
# not downloaded in advance: that would fetch every subject's notes on the first visit
shell = PLAIN + sorted(u for u in used if not u.startswith("notes/"))
cache = "orbit-" + hashlib.sha256(" ".join(shell).encode()).hexdigest()[:8]
sw = ROOT / "sw.js"
text = sw.read_text(encoding="utf-8")
block = "/* stamp:start */\nconst CACHE = %s;\nconst SHELL = [\n%s\n];\n/* stamp:end */" % (
    '"' + cache + '"', ",\n".join('  "%s"' % s for s in shell))
new = re.sub(r"/\* stamp:start \*/.*?/\* stamp:end \*/", lambda m: block, text, flags=re.S)
if new != text:
    if not CHECK: sw.write_text(new, encoding="utf-8")
    changed.append("sw.js")

if CHECK:
    if changed:
        print("Out of date: " + ", ".join(changed) + ". Run  python3 tools/stamp.py  and commit what it changes.")
        sys.exit(1)
    print("Stamps are up to date.")
else:
    print("Updated: " + (", ".join(changed) if changed else "nothing (already up to date)"))
