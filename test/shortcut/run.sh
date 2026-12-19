#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
: "${SIMULATOR_ID:?Set SIMULATOR_ID to a booted simulator with a signed-in test account}"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp Checks.swift suite.rb "$work/"
cd "$work"
if ! ruby -rxcodeproj -e '' 2>/dev/null; then
    export GEM_HOME="$(brew --prefix cocoapods)/libexec"
fi
ruby suite.rb
xcodebuild -project Checks.xcodeproj -scheme Checks -destination "platform=iOS Simulator,id=$SIMULATOR_ID" \
    -derivedDataPath "$work/out" -test-timeouts-enabled YES -default-test-execution-time-allowance 90 -parallel-testing-enabled NO -disableAutomaticPackageResolution \
    -testLanguage en -testRegion US "$@" test
