#!/usr/bin/env bash
# Local checks for subject.sh. Run from the repo root:
#   bash .github/streamx/subject.test.sh
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
script="$root/.github/streamx/subject.sh"
export EDS_DOMAIN_URL="https://main--arbory-da--arbory-digital-inc.aem.live"

fail=0
assert_eq() {
  local label="$1" got="$2" want="$3"
  if [ "$got" != "$want" ]; then
    echo "FAIL $label: got '$got' want '$want'"
    fail=1
  else
    echo "ok   $label"
  fi
}

out="$(bash "$script" "/de/blog/adaptto-2026-recap.md")"
assert_eq "de subject" "$(printf '%s\n' "$out" | awk -F= '/^subject=/{print $2}')" "de:/de/blog/adaptto-2026-recap"
assert_eq "de url" "$(printf '%s\n' "$out" | awk -F= '/^url=/{print $2}')" "https://main--arbory-da--arbory-digital-inc.aem.live/de/blog/adaptto-2026-recap"
assert_eq "de index" "$(printf '%s\n' "$out" | awk -F= '/^index=/{print $2}')" "true"

out="$(bash "$script" "/zh-cn/podcast/adobe-summit-2026-recap.md")"
assert_eq "zh-cn subject" "$(printf '%s\n' "$out" | awk -F= '/^subject=/{print $2}')" "zh-cn:/zh-cn/podcast/adobe-summit-2026-recap"

out="$(bash "$script" "/de/index.md")"
assert_eq "index url" "$(printf '%s\n' "$out" | awk -F= '/^url=/{print $2}')" "https://main--arbory-da--arbory-digital-inc.aem.live/de/"
assert_eq "index still searchable" "$(printf '%s\n' "$out" | awk -F= '/^index=/{print $2}')" "true"

out="$(bash "$script" "/en/blog/indexing-keeps-the-word.md")"
assert_eq "slug containing index" "$(printf '%s\n' "$out" | awk -F= '/^url=/{print $2}')" "https://main--arbory-da--arbory-digital-inc.aem.live/en/blog/indexing-keeps-the-word"

for path in \
  /de/nav.md \
  /de/footer.md \
  /de/search.md \
  /en/taglist.md \
  /fr/drafts/secret.md \
  /fragments/header.md \
  /langstore/en/blog/x.md \
  /en/blog/hero-copy.md
do
  out="$(bash "$script" "$path")"
  assert_eq "drop $path" "$(printf '%s\n' "$out" | awk -F= '/^index=/{print $2}')" "false"
done

if [ "$fail" -ne 0 ]; then
  echo "subject.sh tests failed"
  exit 1
fi
echo "all subject.sh tests passed"
