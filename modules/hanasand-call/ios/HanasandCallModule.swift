import AVFoundation
import CallKit
import ExpoModulesCore
import UIKit
import OSLog

public final class HanasandCallModule: Module {
    private var call: AgentCall?

    public func definition() -> ModuleDefinition {
        Name("HanasandCall")
        Events("callState")
        AsyncFunction("start") { [weak self] (id: String, locale: String) in
            guard let self, self.call == nil, let uuid = UUID(uuidString: id) else {
                throw NSError(domain: "HanasandCall", code: 1)
            }
            let call = AgentCall(uuid, locale) { [weak self] state, text in
                if state == "ended" { self?.call = nil }
                self?.sendEvent("callState", ["id": id, "state": state, "text": text])
            }
            self.call = call
            call.requestAccess()
        }.runOnQueue(.main)
        AsyncFunction("cue") { (id: String, language: String) in
            if self.call?.id == UUID(uuidString: id) { self.call?.cue(language) }
        }.runOnQueue(.main)
        AsyncFunction("progress") { (id: String, text: String, language: String) in
            if self.call?.id == UUID(uuidString: id) { self.call?.cue(language, progress: text) }
        }.runOnQueue(.main)
        AsyncFunction("reply") { (id: String, text: String, language: String) in
            if self.call?.id == UUID(uuidString: id) { self.call?.reply(text, language) }
        }.runOnQueue(.main)
        AsyncFunction("end") { (id: String) in
            if self.call?.id == UUID(uuidString: id) { self.call?.hangUp() }
        }.runOnQueue(.main)
        OnDestroy { [weak self] in
            let active = self?.call
            DispatchQueue.main.async { active?.finish() }
        }
    }
}

// CallKit may become ready before or after the microphone permission dialog.
private struct CallStart {
    enum Path { case waiting, system, inApp, ended }
    private(set) var path = Path.waiting
    var providerReady = false
    var microphoneAllowed = false

    mutating func begin(providerTimedOut: Bool = false) -> Path? {
        guard path == .waiting, microphoneAllowed, providerReady || providerTimedOut else { return nil }
        path = providerReady ? .system : .inApp
        return path
    }

    mutating func useInAppAudio() -> Bool {
        guard path == .system else { return false }
        path = .inApp
        return true
    }

    mutating func end() { path = .ended }
}

// All state transitions run on the main queue. Only the fallback activates audio itself.
private final class AgentCall: NSObject, CXProviderDelegate, AVSpeechSynthesizerDelegate, @unchecked Sendable {
    let id: UUID
    private var locale: String
    private let emit: (String, String) -> Void
    private let provider: CXProvider
    private let controller = CXCallController()
    private let speaker = AVSpeechSynthesizer()
    private let engine = AVAudioEngine()
    private var listening = false
    // Querying isSpeaking synchronously can deadlock the UI against the TTS worker.
    private var currentSpeech: AVSpeechUtterance?
    private var generation = 0
    private var active = false
    private var ended = false
    private var muted = false
    private var waiting = false
    private var queued: String?
    private var connected = false
    private var start = CallStart()
    private var ending = false
    private var interruption: NSObjectProtocol?
    private var background: NSObjectProtocol?
    private let log = Logger(subsystem: "com.hanasand.app", category: "AgentCall")

    init(_ id: UUID, _ locale: String, emit: @escaping (String, String) -> Void) {
        self.id = id
        self.locale = locale
        self.emit = emit

        let config = CXProviderConfiguration()
        config.supportedHandleTypes = [.generic]
        config.maximumCallsPerCallGroup = 1
        config.maximumCallGroups = 1
        config.includesCallsInRecents = false
        provider = CXProvider(configuration: config)
        super.init()
        provider.setDelegate(self, queue: .main)
        // Initialize voice assets during call setup. Discard all buffers without playback.
        let primer = AVSpeechUtterance(string: "…")
        primer.voice = AVSpeechSynthesisVoice(language: locale)
        speaker.delegate = self
        speaker.usesApplicationAudioSession = true
        speaker.write(primer) { _ in }
    }

    func requestAccess() {
        AVAudioSession.sharedInstance().requestRecordPermission { [weak self] allowed in
            DispatchQueue.main.async {
                guard let self, !self.ended else { return }
                guard allowed else { return self.finish("Allow microphone access in Settings to call Hanasand AI.") }
                self.start.microphoneAllowed = true
                self.dial()
                DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak self] in
                    self?.dial(providerTimedOut: true)
                }
            }
        }
    }

    func providerDidBegin(_ provider: CXProvider) {
        start.providerReady = true
        dial()
    }

    private func dial(providerTimedOut: Bool = false) {
        #if targetEnvironment(simulator)
        // Simulator CallKit can accept a transaction and then reset without activating audio.
        start.providerReady = false
        guard start.begin(providerTimedOut: true) != nil else { return }
        return beginInAppAudio()
        #else
        guard let path = start.begin(providerTimedOut: providerTimedOut) else { return }
        guard !controller.callObserver.calls.contains(where: { !$0.hasEnded }) else {
            return finish("End your other call before calling Hanasand AI.", report: false)
        }
        if path == .inApp {
            log.notice("CallKit provider did not become ready. Starting in-app voice.")
            return beginInAppAudio()
        }
        let action = CXStartCallAction(call: id, handle: CXHandle(type: .generic, value: "Hanasand AI"))
        controller.request(CXTransaction(action: action)) { [weak self] error in
            guard let error = error as NSError? else { return }
            DispatchQueue.main.async { self?.startRejected(error) }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 15) { [weak self] in
            if self?.connected == false { self?.finish("Call audio could not connect.") }
        }
        #endif
    }

    private func startRejected(_ error: NSError) {
        guard !ending, !connected, start.path == .system else { return }
        log.error("CallKit start rejected (\(error.domain, privacy: .public), \(error.code))")
        let transaction = error.domain == CXErrorDomainRequestTransaction
            ? CXErrorCodeRequestTransactionError.Code(rawValue: error.code) : nil
        let providerError = error.domain == CXErrorDomain ? CXError.Code(rawValue: error.code) : nil
        if transaction == .maximumCallGroupsReached || transaction == .callIsProtected {
            return finish("End your other call before calling Hanasand AI.", report: false)
        }
        guard transaction == .unknownCallProvider || transaction == .unentitled || transaction == .unknown ||
              providerError == .unentitled || providerError == .missingVoIPBackgroundMode else {
            return finish("iOS declined the call (code \(error.code)). Please try again.", report: false)
        }
        if start.useInAppAudio() { beginInAppAudio() }
    }

    private func beginInAppAudio() {
        provider.invalidate()
        guard !controller.callObserver.calls.contains(where: { !$0.hasEnded }),
              UIApplication.shared.applicationState != .background else {
            return finish("Open Hanasand after your other call has ended.", report: false)
        }
        let audio = AVAudioSession.sharedInstance()
        do {
            try audio.setCategory(.playAndRecord, mode: .voiceChat, options: [.allowBluetoothHFP, .defaultToSpeaker])
            try audio.setActive(true)
            active = true
            connected = true
            // No system call controls in this mode. Stop when the app is no longer visible.
            background = NotificationCenter.default.addObserver(forName: UIApplication.didEnterBackgroundNotification,
                                                                 object: nil, queue: .main) { [weak self] _ in
                self?.finish(report: false)
            }
            interruption = NotificationCenter.default.addObserver(forName: AVAudioSession.interruptionNotification,
                                                                   object: audio, queue: .main) { [weak self] event in
                if event.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt == AVAudioSession.InterruptionType.began.rawValue {
                    self?.finish(report: false)
                }
            }
            advance()
        } catch {
            log.error("In-app call audio activation failed (\((error as NSError).code))")
            finish("Could not use the microphone. Close any other call and try again.", report: false)
        }
    }

    func provider(_ provider: CXProvider, perform action: CXStartCallAction) {
        guard start.path == .system, !ending, action.callUUID == id else { action.fail(); return }
        do {
            try AVAudioSession.sharedInstance().setCategory(.playAndRecord, mode: .voiceChat, options: [.allowBluetoothHFP])
            provider.reportOutgoingCall(with: id, startedConnectingAt: Date())
            action.fulfill()
        } catch {
            action.fail()
            finish("Call audio is unavailable.")
        }
    }

    func provider(_ provider: CXProvider, didActivate audioSession: AVAudioSession) {
        guard start.path == .system, !ending else { return }
        active = true
        if !connected {
            connected = true
            provider.reportOutgoingCall(with: id, connectedAt: Date())
            let update = CXCallUpdate()
            update.localizedCallerName = "Hanasand AI"
            update.supportsHolding = false
            update.supportsGrouping = false
            update.supportsUngrouping = false
            update.supportsDTMF = false
            provider.reportCall(with: id, updated: update)
        }
        if currentSpeech != nil { speaker.continueSpeaking() }
        advance()
    }

    func provider(_ provider: CXProvider, didDeactivate audioSession: AVAudioSession) {
        guard start.path == .system else { return }
        active = false
        stopListening()
        if currentSpeech != nil { speaker.pauseSpeaking(at: .immediate) }
    }

    func provider(_ provider: CXProvider, perform action: CXSetMutedCallAction) {
        guard start.path == .system, !ending, action.callUUID == id else { action.fail(); return }
        muted = action.isMuted
        if muted { stopListening(); emit("muted", "") } else { advance() }
        action.fulfill()
    }

    func providerDidReset(_ provider: CXProvider) {
        // invalidate() may deliver a late reset after switching to in-app voice.
        start.providerReady = false
        guard start.path == .system else { return }
        if !connected && !ending && !ended && start.useInAppAudio() {
            log.notice("Call provider reset during startup. Starting in-app voice.")
            beginInAppAudio()
        } else { finish(report: false) }
    }

    func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
        guard start.path == .system, action.callUUID == id else { action.fail(); return }
        action.fulfill()
        finish(report: false)
    }

    func hangUp() {
        guard !ending, !ended else { return }
        ending = true
        guard start.path == .system else { return finish(report: false) }
        active = false
        stopListening()
        if currentSpeech != nil { currentSpeech = nil; speaker.stopSpeaking(at: .immediate) }
        controller.request(CXTransaction(action: CXEndCallAction(call: id))) { [weak self] error in
            if error != nil { DispatchQueue.main.async { self?.finish() } }
        }
    }

    func finish(_ error: String = "", report: Bool = true) {
        guard !ended else { return }
        ended = true
        stopListening()
        if currentSpeech != nil { currentSpeech = nil; speaker.stopSpeaking(at: .immediate) }
        if let interruption { NotificationCenter.default.removeObserver(interruption) }
        if let background { NotificationCenter.default.removeObserver(background) }
        let path = start.path
        start.end()
        if path == .inApp {
            if active { try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation) }
        } else {
            if path == .system && report { provider.reportCall(with: id, endedAt: Date(), reason: .failed) }
            provider.invalidate()
        }
        active = false
        emit("ended", error)
    }

    private func stopListening() {
        generation += 1
        guard listening else { return }
        listening = false
        engine.stop()
        engine.inputNode.removeTap(onBus: 0)
    }

    private func advance() {
        guard active, !ended, !waiting, currentSpeech == nil, !listening else { return }
        if let text = queued {
            queued = nil
            let utterance = AVSpeechUtterance(string: text)
            utterance.voice = AVSpeechSynthesisVoice(language: locale)
            emit("speaking", "")
            currentSpeech = utterance
            speaker.speak(utterance)
            return
        }
        guard !muted else { emit("muted", ""); return }
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0,
              let detector = SpeechWindow(format) else { return finish("Microphone unavailable.") }
        let token = generation
        listening = true
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self] buffer, _ in
            let result = detector.consume(buffer)
            if let preview = detector.takePreview() {
                DispatchQueue.main.async { [weak self] in
                    guard let self, self.generation == token, self.active, !self.muted, !self.ended else { return }
                    self.emit("preview", preview.base64EncodedString())
                }
            }
            guard let pcm = result else { return }
            DispatchQueue.main.async { [weak self] in
                guard let self, self.generation == token, self.active, !self.muted, !self.ended else { return }
                self.stopListening()
                self.waiting = true
                self.emit("thinking", pcm.base64EncodedString())
            }
        }
        do { try engine.start(); emit("listening", "") }
        catch { finish("Could not start the microphone.") }
    }

    private func voice(_ language: String) -> AVSpeechSynthesisVoice? {
        let code = (language == "no" || language == "nn") ? "nb" : language
        let exact = ["nb": "nb-NO", "en": "en-US", "es": "es-ES"][code] ?? code
        return AVSpeechSynthesisVoice(language: exact) ??
            AVSpeechSynthesisVoice.speechVoices().first { $0.language.hasPrefix(code + "-") }
    }

    func cue(_ language: String, progress: String? = nil) {
        guard waiting, active, !ended, currentSpeech == nil else { return }
        let text = progress ?? ["nb": "Et øyeblikk.", "no": "Et øyeblikk.", "en": "One moment.", "es": "Un momento."][language] ?? "Hmm."
        let utterance = AVSpeechUtterance(string: text)
        utterance.voice = voice(language.isEmpty ? locale : language)
        currentSpeech = utterance
        speaker.speak(utterance)
    }

    func reply(_ text: String, _ language: String) {
        guard waiting, !ended else { return }
        waiting = false
        if let selected = voice(language) { locale = selected.language }
        queued = text.isEmpty ? nil : text
        // If the short cue is still playing, its delegate delivers the queued reply.
        advance()
    }

    private func resume(after utterance: AVSpeechUtterance) {
        guard currentSpeech === utterance else { return }
        currentSpeech = nil
        DispatchQueue.main.asyncAfter(deadline: .now() + (queued == nil ? 0.35 : 0)) { [weak self] in self?.advance() }
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) { resume(after: utterance) }
    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) { resume(after: utterance) }
}

// Each tap owns one utterance. Keep a short pre-roll so initial consonants survive.
private final class SpeechWindow {
    private let converter: AVAudioConverter
    private let output: AVAudioFormat
    private var samples = Data()
    private var preview: Data?
    private var candidate: Data?
    func takePreview() -> Data? {
        defer { preview = nil }
        return preview
    }
    private var quiet = 0
    private var voiced = 0
    private var finished = false
    private var floor: Float = 70

    init?(_ format: AVAudioFormat) {
        guard let target = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16000, channels: 1, interleaved: false),
              let resampler = AVAudioConverter(from: format, to: target) else { return nil }
        output = target
        converter = resampler
    }

    func consume(_ input: AVAudioPCMBuffer) -> Data? {
        guard !finished else { return nil }
        let capacity = AVAudioFrameCount(ceil(Double(input.frameLength) * 16000 / input.format.sampleRate)) + 64
        guard let buffer = AVAudioPCMBuffer(pcmFormat: output, frameCapacity: capacity) else { return nil }
        var supplied = false
        var error: NSError?
        converter.convert(to: buffer, error: &error) { _, status in
            if supplied { status.pointee = .noDataNow; return nil }
            supplied = true
            status.pointee = .haveData
            return input
        }
        let count = Int(buffer.frameLength)
        guard error == nil, count > 0, let pcm = buffer.int16ChannelData?[0] else { return nil }
        var energy: Float = 0
        for i in 0..<count { energy += Float(pcm[i]) * Float(pcm[i]) }
        let rms = sqrt(energy / Float(count))
        samples.append(UnsafeRawPointer(pcm).assumingMemoryBound(to: UInt8.self), count: count * 2)
        if rms > max(160, floor * 3) {
            quiet = 0
            candidate = nil
            voiced += count
        } else {
            quiet += count
            if voiced == 0 { floor = min(600, floor * 0.96 + rms * 0.04) }
        }
        if voiced < 3200 {
            if quiet > 3200 { voiced = 0 }
            if samples.count > 16000 { samples.removeFirst(samples.count - 16000) }
            return nil
        }
        // Finish after 380 ms of silence. Never dispatch a truncated command.
        if samples.count > 32000 * 60 { finished = true; return Data() }
        // Begin local recognition during the pause. New speech invalidates this candidate.
        if quiet >= 1280 && candidate == nil && samples.count < 32000 * 15 {
            // Preserve the recognizer's trailing context without waiting to collect silence.
            candidate = samples + Data(count: max(0, 6080 - quiet) * 2)
            preview = candidate
        }
        guard quiet >= 6080 else { return nil }
        finished = true
        return candidate ?? samples
    }
}
