#!/bin/sh
# Synthesized PCM only. No device capture, audio sessions or playback.
set -eu
cd "$(dirname "$0")/.."
{
    echo 'import AVFoundation'
    sed -n '/^private final class SpeechWindow/,$p' modules/hanasand-call/ios/HanasandCallModule.swift
    cat <<'SWIFT'
private func check() {
    let format = AVAudioFormat(standardFormatWithSampleRate: 16000, channels: 1)!
    let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 320)!
    buffer.frameLength = 320
    let voiced = SpeechWindow(format)!
    let whisper = SpeechWindow(format)!
    let silence = SpeechWindow(format)!
    let renderer = WhisperRenderer()
    let splitWindow = SpeechWindow(format)!
    let chunk = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 80)!
    chunk.frameLength = 80
    var split: Data?
    var normal: Data?
    var breath: Data?
    for frame in 0..<90 {
        let pcm = buffer.floatChannelData![0]
        for i in 0..<320 { pcm[i] = 0 }
        precondition(silence.consume(buffer) == nil)
        if (20..<60).contains(frame) {
            for i in 0..<320 {
                let phase = Float(i) * 2 * Float.pi / 80
                pcm[i] = 0.005 * sin(phase) + 0.003 * sin(phase * 3) + 0.002 * sin(phase * 9)
            }
        }
        if let result = voiced.consume(buffer) { normal = result }
        renderer.process(buffer)
        for i in 0..<320 {
            precondition(pcm[i].isFinite && abs(pcm[i]) <= 0.45)
            pcm[i] *= 3
        }
        for offset in stride(from: 0, to: 320, by: 80) {
            chunk.floatChannelData![0].update(from: pcm + offset, count: 80)
            if let result = splitWindow.consume(chunk) { split = result }
        }
        if let result = whisper.consume(buffer) { breath = result }
    }
    precondition(normal != nil && !voiced.acoustics.whispered)
    precondition(breath != nil && whisper.acoustics.whispered)
    precondition(split == breath && splitWindow.acoustics.whispered)
    precondition(normal!.withUnsafeBytes { $0.bindMemory(to: Int16.self).max()! } > 500)
}
check()
SWIFT
} | xcrun swift -module-cache-path "${TMPDIR:-/tmp}/hanasand-call-tests" -
