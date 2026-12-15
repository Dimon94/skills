#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 2 || ! $2 =~ ^[0-9a-f]{40}$ ]]; then
  printf 'Usage: %s <release.json> <source-commit>\n' "$0" >&2
  exit 2
fi

manifest=$1
expected_commit=$2
artifact_dir=$(cd "$(dirname "$manifest")" && pwd -P)
if ! version=$(jq -er --arg commit "$expected_commit" '
  select(.commit == $commit and .dirty == false and .channel == "preview"
    and .platform == "mac" and .arch == "arm64")
  | .version | select(test("^[0-9]+\\.[0-9]+\\.[0-9]+-preview\\.[0-9]+\\.[0-9]+$"))
' "$manifest"); then
  printf 'Expected a clean macOS arm64 Preview from %s in %s\n' "$expected_commit" "$manifest" >&2
  exit 1
fi

dmg="Refresh-$version-arm64.dmg"
zip="Refresh-$version-arm64.zip"
jq -e --arg dmg "$dmg" --arg zip "$zip" '
  ([.artifacts[].name] | index($dmg) != null and index($zip) != null)
  and all(.artifacts[]; (.name | test("^[A-Za-z0-9][A-Za-z0-9._-]*$")) and (.sha256 | test("^[0-9a-f]{64}$")))
' "$manifest" >/dev/null
jq -r '.artifacts[] | "\(.sha256)  \(.name)"' "$manifest" | (cd "$artifact_dir" && shasum -a 256 -c)
hdiutil verify "$artifact_dir/$dmg"
unzip -tq "$artifact_dir/$zip"

scratch=$(mktemp -d "${TMPDIR:-/tmp}/refresh-preview-verify.XXXXXX")
mount_dir="$scratch/mount"
mounted=false
cleanup() {
  if [[ "$mounted" == true ]] && ! hdiutil detach "$mount_dir" >/dev/null; then
    printf 'Could not detach verification image at %s\n' "$mount_dir" >&2
    exit 1
  fi
  rm -rf -- "$scratch"
}
trap cleanup EXIT
mkdir -p "$mount_dir" "$scratch/state"
hdiutil attach -readonly -nobrowse -mountpoint "$mount_dir" "$artifact_dir/$dmg" >/dev/null
mounted=true

app="$mount_dir/Refresh.app"
exe="$app/Contents/MacOS/Refresh"
[[ ! -e "$app/Contents/Resources/app-update.yml" ]]
[[ "$(lipo -archs "$exe")" == arm64 ]]
codesign --verify --deep --strict "$app"
cli_version=$(env NO_COLOR=1 ELECTRON_RUN_AS_NODE=1 REFRESH_HOME="$scratch/state" \
  T3CODE_HOME="$scratch/state" T3CODE_TELEMETRY_ENABLED=false \
  "$exe" "$app/Contents/Resources/app.asar/apps/server/dist/bin.mjs" --version)
if [[ "$cli_version" != "refresh v$version" ]]; then
  printf 'Expected refresh v%s, got %s\n' "$version" "$cli_version" >&2
  exit 1
fi
printf '%s\n' "$cli_version"
printf 'Verified macOS arm64 Preview from %s\n' "$expected_commit"
