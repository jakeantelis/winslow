#!/usr/bin/env bash
# Tests for scripts/update.sh (the Update Winslow workflow): an update must
# never silently overwrite the owner's own changes. Builds a throwaway
# "original" repo and a "copy" of it, then runs each case.
#   bash tests/test_update.sh
set -uo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
UPDATE="${UPDATE_CMD:-bash $HERE/scripts/update.sh}"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
FAILS=0
check() { if eval "$2"; then echo "PASS: $1"; else echo "FAIL: $1"; FAILS=$((FAILS+1)); fi; }
g() { git -c user.name=t -c user.email=t@example.com "$@"; }

# The original repo, release 1.
mkdir "$T/up" && cd "$T/up" && g init -q -b main
echo "app v1" > app.js; echo "page v1" > page.html; echo 'name = "orig"' > wrangler.toml; mkdir -p .github/workflows; echo wf > .github/workflows/u.yml
g add -A && python3 "$HERE/scripts/manifest.py" . >/dev/null && g add -A && g commit -qm r1
release() { cd "$T/up"; "$@"; g add -A; python3 "$HERE/scripts/manifest.py" . >/dev/null; g add -A; g commit -qm "r"; }

# The owner's copy (made by the Deploy button: same files, own history).
mkdir "$T/me" && cd "$T/up" && git archive HEAD | tar -x -C "$T/me" && cd "$T/me" && g init -q -b main && echo 'name = "mine"' > wrangler.toml && g add -A && g commit -qm copy
upd() { cd "$T/me"; g fetch -q "$T/up" main; $UPDATE FETCH_HEAD "${1:-}" >"$T/out" 2>&1; echo $? >"$T/rc"; [ -n "${DEBUG:-}" ] && sed 's/^/   | /' "$T/out"; true; }

# 1. Owner edits page.html; the release changes only app.js.
echo "page MINE" > "$T/me/page.html"; (cd "$T/me" && echo "my notes" > notes.txt)
release sh -c 'echo "app v2" > app.js'
upd
check "release-only change is taken" '[ "$(cat $T/me/app.js)" = "app v2" ]'
check "owner's edit to a file the release didn't change is kept" '[ "$(cat $T/me/page.html)" = "page MINE" ]'
check "owner's own new file is untouched" '[ -f $T/me/notes.txt ]'
check "wrangler.toml stays the owner's" 'grep -q mine $T/me/wrangler.toml'
check "update succeeds" '[ "$(cat $T/rc)" = 0 ]'
(cd "$T/me" && g add -A && g commit -qm u1)

# 2. The release changes page.html too: stop, change nothing, list it.
release sh -c 'echo "page v3" > page.html; echo "app v3" > app.js; echo "new" > extra.js'
upd
check "update stops when the owner and the release changed the same file" '[ "$(cat $T/rc)" != 0 ]'
check "the stop message names the file" 'grep -q "page.html" $T/out'
check "nothing is changed when it stops" '[ "$(cat $T/me/page.html)" = "page MINE" ] && [ "$(cat $T/me/app.js)" = "app v2" ] && [ ! -f $T/me/extra.js ]'

# 3. Owner lists page.html in .winslow-keep: the rest updates, page.html stays.
(cd "$T/me" && printf '# mine\npage.html\n' > .winslow-keep)
upd
check "with .winslow-keep the update goes through" '[ "$(cat $T/rc)" = 0 ]'
check "a kept file stays the owner's" '[ "$(cat $T/me/page.html)" = "page MINE" ]'
check "other changes and new files arrive" '[ "$(cat $T/me/app.js)" = "app v3" ] && [ -f $T/me/extra.js ]'
check "the manifest moves to the new release" 'cmp -s $T/me/.winslow-manifest $T/up/.winslow-manifest'

# 4. "overwrite my changes" takes the release's version.
rm "$T/me/.winslow-keep"; (cd "$T/me" && g add -A && g commit -qm u2)
release sh -c 'echo "page v4" > page.html'
upd overwrite
check "overwrite takes the new version" '[ "$(cat $T/me/page.html)" = "page v4" ] && [ "$(cat $T/rc)" = 0 ]'
check "overwrite still leaves wrangler.toml alone" 'grep -q mine $T/me/wrangler.toml'

# 5. The release moves guide.md into docs/ and drops old.md and mine.md.
#    Unedited files the release dropped are removed; an edited one stays.
(cd "$T/me" && g add -A && g commit -qm u3)
release sh -c 'echo guide > guide.md; echo old > old.md; echo theirs > mine.md'
upd; (cd "$T/me" && g add -A && g commit -qm u4)
echo "my edit" > "$T/me/mine.md"; (cd "$T/me" && g add -A && g commit -qm edit)
release sh -c 'mkdir -p docs && git mv guide.md docs/guide.md && git rm -q old.md mine.md'
upd
check "a move goes through" '[ "$(cat $T/rc)" = 0 ]'
check "the moved file arrives in its new place" '[ "$(cat $T/me/docs/guide.md)" = guide ]'
check "the old copy of a moved file is removed" '[ ! -e $T/me/guide.md ]'
check "a file the release dropped is removed" '[ ! -e $T/me/old.md ]'
check "a dropped file the owner edited stays" '[ "$(cat $T/me/mine.md)" = "my edit" ]'
check "the summary names the dropped file it kept" 'grep -q "mine.md" $T/out'
check "the owner's own files are still untouched" '[ -f $T/me/notes.txt ] && grep -q mine $T/me/wrangler.toml && [ -f $T/me/.github/workflows/u.yml ]'

echo; [ $FAILS -eq 0 ] && echo "== ALL PASS ==" || echo "== $FAILS FAILURE(S) =="
exit $FAILS
