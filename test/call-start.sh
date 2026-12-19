#!/bin/sh
# Run from a Mac with Xcode. No live calls or microphone access.
set -eu
cd "$(dirname "$0")/.."
node -e 'const modes = require("./app.json").expo.ios.infoPlist.UIBackgroundModes; for (const mode of ["audio", "voip"]) require("node:assert")(modes.includes(mode))'
{
    sed -n '/^private struct CallStart {/,/^}/p' modules/hanasand-call/ios/HanasandCallModule.swift
    cat <<'SWIFT'
private func check() {
    var permissionFirst = CallStart()
    permissionFirst.microphoneAllowed = true
    precondition(permissionFirst.begin() == nil)
    permissionFirst.providerReady = true
    precondition(permissionFirst.begin() == .system)
    precondition(permissionFirst.begin(providerTimedOut: true) == nil)
    precondition(permissionFirst.useInAppAudio())
    precondition(!permissionFirst.useInAppAudio())

    var providerFirst = CallStart()
    providerFirst.providerReady = true
    precondition(providerFirst.begin(providerTimedOut: true) == nil)
    providerFirst.microphoneAllowed = true
    precondition(providerFirst.begin() == .system)
    providerFirst.end()
    precondition(!providerFirst.useInAppAudio())

    var unsupported = CallStart()
    unsupported.microphoneAllowed = true
    precondition(unsupported.begin(providerTimedOut: true) == .inApp)
    unsupported.providerReady = true
    precondition(unsupported.begin() == nil)

    var cancelled = CallStart()
    cancelled.end()
    cancelled.providerReady = true
    cancelled.microphoneAllowed = true
    precondition(cancelled.begin(providerTimedOut: true) == nil)
}
check()
SWIFT
} | xcrun swift -module-cache-path "${TMPDIR:-/tmp}/hanasand-call-tests" -
