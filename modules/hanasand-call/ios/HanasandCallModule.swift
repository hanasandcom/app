import AVFoundation
import CallKit
import ExpoModulesCore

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

// All state transitions run on the main queue. CallKit owns audio activation.
private final class AgentCall: NSObject, CXProviderDelegate, AVSpeechSynthesizerDelegate, @unchecked Sendable {
    let id: UUID
    private var locale: String
    private let emit: (String, String) -> Void
    private let provider: CXProvider
    private let controller = CXCallController()
    private let speaker = AVSpeechSynthesizer()
    private let engine = AVAudioEngine()
    private var listening = false
    private var cuePlaying = false
    private var generation = 0
    private var active = false
    private var ended = false
    private var muted = false
    private var waiting = false
    private var queued: String?
    private var connected = false
    private var submitted = false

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
        speaker.delegate = self
        speaker.usesApplicationAudioSession = true
    }

    func requestAccess() {
        AVAudioSession.sharedInstance().requestRecordPermission { [weak self] allowed in
            DispatchQueue.main.async {
                guard let self, !self.ended else { return }
                guard allowed else { return self.finish("Allow microphone access in Settings to call Hanasand AI.") }
                self.dial()
            }
        }
    }

    private func dial() {

        let action = CXStartCallAction(call: id, handle: CXHandle(type: .generic, value: "Hanasand AI"))
        submitted = true
        controller.request(CXTransaction(action: action)) { [weak self] error in
            if error != nil { DispatchQueue.main.async { self?.finish("iOS could not start the call.") } }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 15) { [weak self] in
            if self?.connected == false { self?.finish("Call audio could not connect.") }
        }
    }

    func provider(_ provider: CXProvider, perform action: CXStartCallAction) {
        guard !ended, action.callUUID == id else { action.fail(); return }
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
        guard !ended else { return }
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
        if speaker.isPaused { speaker.continueSpeaking() }
        advance()
    }

    func provider(_ provider: CXProvider, didDeactivate audioSession: AVAudioSession) {
        active = false
        stopListening()
        if speaker.isSpeaking { speaker.pauseSpeaking(at: .immediate) }
    }

    func provider(_ provider: CXProvider, perform action: CXSetMutedCallAction) {
        muted = action.isMuted
        if muted { stopListening(); emit("muted", "") } else { advance() }
        action.fulfill()
    }

    func providerDidReset(_ provider: CXProvider) { finish(report: false) }

    func provider(_ provider: CXProvider, perform action: CXEndCallAction) {
        action.fulfill()
        finish(report: false)
    }

    func hangUp() {
        guard submitted else { return finish(report: false) }
        controller.request(CXTransaction(action: CXEndCallAction(call: id))) { [weak self] error in
            if error != nil { DispatchQueue.main.async { self?.finish() } }
        }
    }

    func finish(_ error: String = "", report: Bool = true) {
        guard !ended else { return }
        ended = true
        stopListening()
        speaker.stopSpeaking(at: .immediate)
        if submitted && report { provider.reportCall(with: id, endedAt: Date(), reason: .failed) }
        provider.invalidate()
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
        guard active, !ended, !waiting, !speaker.isSpeaking, !listening else { return }
        if let text = queued {
            queued = nil
            let utterance = AVSpeechUtterance(string: text)
            utterance.voice = AVSpeechSynthesisVoice(language: locale)
            emit("speaking", "")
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
            guard let pcm = detector.consume(buffer) else { return }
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

    func cue(_ language: String) {
        guard waiting, active, !ended, !speaker.isSpeaking else { return }
        let text = ["nb": "Et øyeblikk.", "no": "Et øyeblikk.", "en": "One moment.", "es": "Un momento."][language] ?? "Hmm."
        let utterance = AVSpeechUtterance(string: text)
        utterance.voice = voice(language)
        cuePlaying = true
        speaker.speak(utterance)
    }

    func reply(_ text: String, _ language: String) {
        guard waiting, !ended else { return }
        waiting = false
        if let selected = voice(language) { locale = selected.language }
        queued = text.isEmpty ? nil : text
        if cuePlaying { speaker.stopSpeaking(at: .immediate) }
        cuePlaying = false
        advance()
    }

    private func resume() {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { [weak self] in self?.advance() }
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) { resume() }
    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) { resume() }
}

// Each tap owns one utterance. Keep a short pre-roll so initial consonants survive.
private final class SpeechWindow {
    private let converter: AVAudioConverter
    private let output: AVAudioFormat
    private var samples = Data()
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
        // Finish after 480 ms of silence. Never dispatch a truncated command.
        if samples.count > 32000 * 60 { finished = true; return Data() }
        guard quiet >= 7680 else { return nil }
        finished = true
        return samples
    }
}
