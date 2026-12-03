#!/usr/bin/env bash
# Update Winslow: bring the newest release into this copy without losing the
# owner's own changes. Run by .github/workflows/update-winslow.yml, which
# fetches the newest copy of this script from the original repo first.
#
#   bash scripts/update.sh <upstream-ref> [overwrite]
#
# For every file the new release changed:
#   - not edited here         -> take the new version
#   - edited here             -> STOP and list it (nothing is changed)
#   - listed in .winslow-keep -> leave it alone
# Files the release didn't change are never touched, so your edits to them stay.
# A file the release moved or dropped is removed, unless you edited it or
# listed it in .winslow-keep; then it stays and the summary says so.
# "overwrite" takes the new version of every changed file, edits or not.
# Never touched: wrangler.toml (your database ID) and .github/workflows/.
set -euo pipefail
UP="${1:?usage: update.sh <upstream-ref> [overwrite]}"
OVERWRITE="${2:-}"

blob() { git hash-object -- "$1" 2>/dev/null || true; }       # this copy's file
upblob() { git rev-parse -q --verify "$UP:$1" 2>/dev/null || true; }  # the release's file

# The fingerprints of the release this copy last took.
if [ ! -f .winslow-manifest ]; then
  echo "Note: no .winslow-manifest here yet. Treating every file that differs from the new release as possibly edited."
fi
base_of() { [ -f .winslow-manifest ] && awk -v p="$1" 'substr($0, 43) == p { print $1; exit }' .winslow-manifest || true; }

keep() {  # true if $1 matches a line in .winslow-keep (exact path, a folder/, or a shell glob)
  [ -f .winslow-keep ] || return 1
  local line
  while IFS= read -r line || [ -n "$line" ]; do
    line="${line%%#*}"; line="$(echo "$line" | xargs)"
    [ -n "$line" ] || continue
    case "$1" in $line|"${line%/}"/*) return 0 ;; esac
  done < .winslow-keep
  return 1
}

TAKE=(); EDITED=(); KEPT=()
while IFS= read -r -d '' f; do
  case "$f" in wrangler.toml|.winslow-keep|.github/workflows/*) continue ;; esac
  new="$(upblob "$f")"
  base="$(base_of "$f")"
  [ -n "$base" ] && [ "$new" = "$base" ] && continue        # the release didn't change it
  here="$( [ -f "$f" ] && blob "$f" || echo "")"
  [ "$here" = "$new" ] && continue                           # already the new version
  if [ "$f" != ".winslow-manifest" ] && keep "$f"; then KEPT+=("$f"); continue; fi
  if [ -z "$here" ] || [ "$f" = ".winslow-manifest" ] || [ "$here" = "$base" ] || [ -n "$OVERWRITE" ]; then
    TAKE+=("$f")                                             # new file, or not edited here
  else
    EDITED+=("$f")                                           # edited here AND changed in the release
  fi
done < <(git ls-tree -r -z --name-only "$UP")
# Files the last release had that the new one dropped (moved or deleted):
# remove them here unless the owner edited them or keeps them.
GONE=(); LEFT=()
if [ -f .winslow-manifest ]; then
  while IFS= read -r f; do
    [ -n "$f" ] || continue
    case "$f" in wrangler.toml|.winslow-keep|.winslow-manifest|.github/workflows/*) continue ;; esac
    [ -n "$(upblob "$f")" ] && continue                        # still in the release
    [ -f "$f" ] || continue                                    # already gone here
    if keep "$f"; then KEPT+=("$f"); continue; fi
    if [ "$(blob "$f")" = "$(base_of "$f")" ] || [ -n "$OVERWRITE" ]; then GONE+=("$f"); else LEFT+=("$f"); fi
  done < <(cut -c43- .winslow-manifest)
fi

SUMMARY="${GITHUB_STEP_SUMMARY:-/dev/null}"
if [ ${#EDITED[@]} -gt 0 ]; then
  {
    echo "## Update stopped: you changed files that this release also changes"
    echo
    echo "Nothing was changed. These files have your own edits, and the new release changes them too:"
    echo
    for f in "${EDITED[@]}"; do echo "- \`$f\`"; done
    echo
    echo "Choose one:"
    echo "- **Keep yours:** add those paths to a file named \`.winslow-keep\` (one per line) and run Update again. You won't get the release's changes to them."
    echo "- **Take the new version:** run Update again with **overwrite my changes** ticked. Your old versions stay in your repo's history."
    echo "- **Combine them by hand:** copy your changes into the new version, then run Update with overwrite."
  } | tee -a "$SUMMARY"
  exit 1
fi

if [ ${#TAKE[@]} -eq 0 ] && [ ${#GONE[@]} -eq 0 ]; then
  echo "Already up to date." | tee -a "$SUMMARY"
  exit 0
fi
[ ${#TAKE[@]} -eq 0 ] || git checkout "$UP" -- "${TAKE[@]}"
[ ${#GONE[@]} -eq 0 ] || git rm -q -- "${GONE[@]}"
{
  echo "Updated ${#TAKE[@]} file(s) from the new release."
  if [ ${#GONE[@]} -gt 0 ]; then echo "Removed ${#GONE[@]} file(s) the new release moved or dropped: ${GONE[*]}"; fi
  if [ ${#LEFT[@]} -gt 0 ]; then echo "Left in place because you edited them (the new release no longer has them, so delete them when you're done): ${LEFT[*]}"; fi
  if [ ${#KEPT[@]} -gt 0 ]; then echo "Kept yours (listed in .winslow-keep): ${KEPT[*]}"; fi
} | tee -a "$SUMMARY"
