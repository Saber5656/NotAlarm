#!/bin/bash
# Only target a caller-selected Simulator with the preview app already installed.
set -euo pipefail
cd "$(dirname "$0")"
device=${1:?Supply a dedicated booted simulator UDID}
case "${2:-}" in
  testAdd|testFlow|testFooter) check=$2 ;;
  *) echo "Choose testAdd, testFlow or testFooter" >&2; exit 2 ;;
esac
[[ "$device" =~ ^[[:xdigit:]]{8}(-[[:xdigit:]]{4}){3}-[[:xdigit:]]{12}$ ]] || exit 2
candidate=${3:?Supply the candidate .app built from the source under review}
installed=$(xcrun simctl get_app_container "$device" app.alreadyup.prototype.preview app)
for name in main.jsbundle AlreadyUpPreview; do
  cmp "$candidate/$name" "$installed/$name" || { echo 'Installed preview differs from the candidate' >&2; exit 1; }
done
work=$(mktemp -d "${TMPDIR:-/tmp}/alreadyup-ux.XXXXXXXX")
echo "Simulator test results in $work"
(cd "$candidate" && shasum -a 256 main.jsbundle AlreadyUpPreview) > "$work/candidate.sha256"
cp Check.swift make.rb "$work"
cd "$work"
ruby make.rb
xcodebuild test -project Check.xcodeproj -scheme Check \
  -destination "platform=iOS Simulator,id=$device" \
  -derivedDataPath "$work/derived" -resultBundlePath "$work/test.xcresult" \
  -parallel-testing-enabled NO "-only-testing:Check/Check/$check"
