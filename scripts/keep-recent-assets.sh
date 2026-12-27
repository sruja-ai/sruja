#!/usr/bin/env bash
# Adds the asset files of recent builds of main to the build about to be published. Each build names its files by their
# contents, so a page opened before an update still asks for the old names when it first opens a panel.
#
# Usage: GH_TOKEN=… keep-recent-assets.sh <repository> <build folder> [number of builds]
set -euo pipefail

repository=$1
build=$2
builds=${3:-20}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# Keeping older files is a help to open pages, never a reason to hold back the new build.
if ! gh api "repos/$repository/actions/artifacts?name=site&per_page=$builds" --jq '
  .artifacts[] | select(.expired | not) | .workflow_run as $run
  | select($run.head_branch == "main" and $run.head_repository_id == $run.repository_id) | .id' > "$work/ids"; then
  echo '::warning::The list of recent builds could not be read, so none of their files are kept.'
  exit 0
fi

before=$(find "$build/assets" -type f | wc -l)
export repository work
xargs -P 5 -I{} sh -c 'gh api "repos/$repository/actions/artifacts/{}/zip" > "$work/{}.zip" || true' < "$work/ids"
while read -r id; do
  if unzip -q "$work/$id.zip" 'assets/*' -d "$work/$id"; then
    (cd "$work/$id/assets" && find . -type f) | while read -r file; do
      if [ ! -e "$build/assets/$file" ]; then
        mkdir -p "$(dirname "$build/assets/$file")"
        cp "$work/$id/assets/$file" "$build/assets/$file"
      fi
    done
  else
    echo "::warning::The files of build artifact $id could not be kept."
  fi
  rm -rf "${work:?}/$id" "$work/$id.zip"
done < "$work/ids"
echo "Kept $(($(find "$build/assets" -type f | wc -l) - before)) files of $(wc -l < "$work/ids" | tr -d ' ') recent builds."
