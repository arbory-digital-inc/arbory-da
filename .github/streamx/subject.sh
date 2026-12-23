#!/usr/bin/env bash
#
# The StreamX subject (= search index document id) and fetch URL for one
# arbory-da page, from the `.md` path AEM sends in its resource-published /
# resource-unpublished dispatch. streamx-publish.yaml and streamx-unpublish.yaml
# both call this, so a page is withdrawn under exactly the id it was indexed by.
#
# Usage: subject.sh <dispatch path>
# Env:   EDS_DOMAIN_URL    https://main--arbory-da--arbory-digital-inc.aem.live
# Prints key=value lines for $GITHUB_OUTPUT:
#   subject   the document id, e.g. de:/de/blog/adaptto-2026-recap
#   url       where the StreamX producer fetches the rendered page
#   index     true when the page belongs in search; false for paths the mesh
#             ingest pipeline drops (drafts, fragments, nav/footer, langstore,
#             *-copy, /<locale>/search, /<locale>/taglist)
set -euo pipefail

resource_path="${1:-}"
: "${EDS_DOMAIN_URL:?EDS_DOMAIN_URL is not set}"

if [ -z "$resource_path" ]; then
  echo "subject="
  echo "url="
  echo "index=false"
  exit 0
fi

path="${resource_path%.md}"
namespace=""
if [[ "$path" =~ ^/([a-z]{2}(-[a-z]{2})?)(/|$) ]]; then
  namespace="${BASH_REMATCH[1]}:"
fi
subject="${namespace}${path}"

# A folder's index document is served at the folder: /de/index -> /de/.
# Strip only a trailing /index segment. The previous unanchored `s/index//g`
# also rewrote slugs that merely contained the word.
page_path="$path"
if [[ "$page_path" == */index ]]; then
  page_path="${page_path%index}"
fi
url="${EDS_DOMAIN_URL%/}${page_path}"

index=true
IFS=/ read -r -a segments <<< "${path#/}"
# Drop empty segments from a trailing slash.
cleaned=()
for segment in "${segments[@]}"; do
  [ -n "$segment" ] && cleaned+=("$segment")
done
segments=("${cleaned[@]}")

if [ "${#segments[@]}" -eq 0 ]; then
  index=true
else
  for segment in "${segments[@]}"; do
    case "$segment" in
      drafts|fragments) index=false ;;
    esac
  done
  if [ "${segments[0]}" = "langstore" ]; then
    index=false
  fi
  last="${segments[${#segments[@]}-1]}"
  case "$last" in
    nav|footer|*-copy) index=false ;;
  esac
  if [ "${#segments[@]}" -eq 2 ] && { [ "$last" = "search" ] || [ "$last" = "taglist" ]; }; then
    index=false
  fi
fi

echo "subject=${subject}"
echo "url=${url}"
echo "index=${index}"
