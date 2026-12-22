import AVFoundation
import CallKit
import ExpoModulesCore
import UIKit
import OSLog
import Speech

public final class HanasandCallModule: Module {
    private var call: AgentCall?

    public func definition() -> ModuleDefinition {
        Name("HanasandCall")
        Events("callState")
        Function("preferredLanguages") { Locale.preferredLanguages }
        AsyncFunction("recognizeWhisper") { (audio: String, preferred: [String]) async -> [String: String] in
            if #available(iOS 26.0, *) {
                return await LocalDictation.recognize(audio, preferred: preferred)
            }
            return [:]
        }
        AsyncFunction("start") { [weak self] (id: String, locale: String) in
            guard let self, self.call == nil, let uuid = UUID(uuidString: id) else {
                throw NSError(domain: "HanasandCall", code: 1)
            }
            let call = AgentCall(uuid, locale) { [weak self] state, text in
                if state == "ended" { self?.call = nil }
                self?.sendEvent("callState", ["id": id, "state": state, "text": text, "whispered": self?.call?.whispered ?? false])
            }
            self.call = call
            call.requestAccess()
        }.runOnQueue(.main)
        AsyncFunction("style") { (id: String, mode: String) in
            if self.call?.id == UUID(uuidString: id) { self.call?.setStyle(mode) }
        }.runOnQueue(.main)
        AsyncFunction("cue") { (id: String, language: String) in
            if self.call?.id == UUID(uuidString: id) { self.call?.cue(language) }
        }.runOnQueue(.main)
        AsyncFunction("progress") { (id: String, text: String, language: String) in
            if self.call?.id == UUID(uuidString: id) { self.call?.cue(language, progress: text) }
        }.runOnQueue(.main)
        AsyncFunction("audioReply") { (id: String, text: String, language: String, pcm: String) in
            if self.call?.id == UUID(uuidString: id) { self.call?.reply(text, language, pcm: pcm) }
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

@available(iOS 26.0, macOS 26.0, *)
private enum LocalDictation {
    static func recognize(_ audio: String, preferred: [String]) async -> [String: String] {
        guard audio.utf8.count <= 2_000_000, let data = Data(base64Encoded: audio),
              !data.isEmpty, data.count.isMultiple(of: 2) else { return [:] }
        func code(_ locale: Locale) -> String {
            let value = locale.language.languageCode?.identifier ?? ""
            return ["nb", "nn"].contains(value) ? "no" : value
        }
        let installed = await DictationTranscriber.installedLocales
        for name in preferred where !name.isEmpty {
            let requested = Locale(identifier: name)
            guard let locale = installed.first(where: { $0 == requested }) ??
                    installed.first(where: { code($0) == code(requested) }) else { continue }
            let module = DictationTranscriber(locale: locale, contentHints: [.shortForm],
                transcriptionOptions: [], reportingOptions: [], attributeOptions: [.transcriptionConfidence])
            guard let format = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16000, channels: 1, interleaved: false),
                  let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(data.count / 2)),
                  let samples = buffer.int16ChannelData?[0] else { return [:] }
            buffer.frameLength = buffer.frameCapacity
            data.copyBytes(to: UnsafeMutableRawBufferPointer(start: samples, count: data.count))
            let analyzer = SpeechAnalyzer(modules: [module])
            let input = AsyncStream<AnalyzerInput> { stream in
                stream.yield(AnalyzerInput(buffer: buffer))
                stream.finish()
            }
            let deadline = Task {
                try await Task.sleep(nanoseconds: 1_500_000_000)
                await analyzer.cancelAndFinishNow()
            }
            defer { deadline.cancel() }
            do {
                _ = try await analyzer.analyzeSequence(input)
                try await analyzer.finalizeAndFinishThroughEndOfInput()
                var segments = [String]()
                var scores = [Double]()
                for try await result in module.results {
                    segments.append(String(result.text.characters))
                    scores += result.text.runs.compactMap { $0.transcriptionConfidence }
                }
                guard let minimum = scores.min() else { return [:] }
                return ["language": code(locale), "result": segments.joined(separator: " "),
                        "confidence": String(scores.reduce(0, +) / Double(scores.count)), "minimum": String(minimum)]
            } catch {
                await analyzer.cancelAndFinishNow()
                return [:]
            }
        }
        return [:]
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
        primer.voice = voice(locale)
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
            try audio.setCategory(.playAndRecord, mode: .voiceChat, options: [.allowBluetoothHFP])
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
        if let output = whisperOutput {
            do { try output.start(); whisperPlayer?.play() }
            catch { finish("Could not resume call audio.") }
        } else if currentSpeech != nil { speaker.continueSpeaking() }
        advance()
    }

    func provider(_ provider: CXProvider, didDeactivate audioSession: AVAudioSession) {
        guard start.path == .system else { return }
        active = false
        stopListening()
        if let output = whisperOutput { whisperPlayer?.pause(); output.pause() }
        else if currentSpeech != nil { speaker.pauseSpeaking(at: .immediate) }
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
        stopWhisper()
        if currentSpeech != nil { currentSpeech = nil; speaker.stopSpeaking(at: .immediate) }
        controller.request(CXTransaction(action: CXEndCallAction(call: id))) { [weak self] error in
            if error != nil { DispatchQueue.main.async { self?.finish() } }
        }
    }

    func finish(_ error: String = "", report: Bool = true) {
        guard !ended else { return }
        ended = true
        stopListening()
        stopWhisper()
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
            utterance.voice = voice(locale)
            emit("speaking", "")
            if let audio = queuedAudio {
                queuedAudio = nil
                playServerAudio(audio, utterance)
            } else {
                play(utterance)
            }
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
            let whispered = detector.acoustics.whispered
            if let preview = detector.takePreview() {
                DispatchQueue.main.async { [weak self] in
                    guard let self, self.generation == token, self.active, !self.muted, !self.ended else { return }
                    self.whispered = whispered
                    self.emit("preview", preview.base64EncodedString())
                }
            }
            guard let pcm = result else { return }
            DispatchQueue.main.async { [weak self] in
                guard let self, self.generation == token, self.active, !self.muted, !self.ended else { return }
                self.stopListening()
                self.whispered = whispered
                self.waiting = true
                self.emit("thinking", pcm.base64EncodedString())
            }
        }
        do { try engine.start(); emit("listening", "") }
        catch { finish("Could not start the microphone.") }
    }

    private var renderingWhisper = false
    private var queuedAudio: AVAudioPCMBuffer?
    private var whisperOutput: AVAudioEngine?
    private var whisperPlayer: AVAudioPlayerNode?
    private var whisperOverride: Bool?
    var whispered = false
    func setStyle(_ mode: String) {
        whisperOverride = mode == "auto" ? nil : mode == "whisper"
    }

    private func playServerAudio(_ audio: AVAudioPCMBuffer, _ utterance: AVSpeechUtterance) {
        currentSpeech = utterance
        renderingWhisper = true
        if whisperOverride ?? whispered { WhisperRenderer().process(audio) }
        let output = AVAudioEngine()
        let player = AVAudioPlayerNode()
        output.attach(player)
        output.connect(player, to: output.mainMixerNode, format: audio.format)
        whisperOutput = output
        whisperPlayer = player
        player.scheduleBuffer(audio, completionCallbackType: .dataPlayedBack) { [weak self] _ in
            DispatchQueue.main.async { self?.resume(after: utterance) }
        }
        do { try output.start(); player.play() }
        catch { resume(after: utterance) }
    }

    private func play(_ utterance: AVSpeechUtterance) {
        currentSpeech = utterance
        // Keep sentence endings distinct on compact voices without slowing short updates.
        if utterance.speechString.count > 55 { utterance.rate = AVSpeechUtteranceDefaultSpeechRate * 0.96 }
        guard whisperOverride ?? whispered else {
            speaker.speak(utterance)
            return
        }
        utterance.rate = AVSpeechUtteranceDefaultSpeechRate * 0.94
        renderingWhisper = true
        let renderer = WhisperRenderer()
        // Stay on the call's existing audio session and route. Never fall back
        // to full-volume speech if a whisper cannot be rendered.
        speaker.write(utterance) { [weak self] buffer in
            guard let audio = buffer as? AVAudioPCMBuffer else { return }
            if audio.frameLength > 0, !audio.format.isInterleaved { renderer.process(audio) }
            DispatchQueue.main.async {
                guard let self, self.currentSpeech === utterance, !self.ended else { return }
                guard audio.frameLength > 0 else {
                    guard let player = self.whisperPlayer else { return self.resume(after: utterance) }
                    guard let tail = AVAudioPCMBuffer(pcmFormat: player.outputFormat(forBus: 0), frameCapacity: 1) else {
                        return self.resume(after: utterance)
                    }
                    tail.frameLength = 1
                    for i in 0..<Int(tail.format.channelCount) { tail.floatChannelData?[i][0] = 0 }
                    player.scheduleBuffer(tail, completionCallbackType: .dataPlayedBack) { [weak self] _ in
                        DispatchQueue.main.async { self?.resume(after: utterance) }
                    }
                    return
                }
                guard audio.floatChannelData != nil, !audio.format.isInterleaved else {
                    return self.resume(after: utterance)
                }
                if self.whisperPlayer == nil {
                    let output = AVAudioEngine()
                    let player = AVAudioPlayerNode()
                    output.attach(player)
                    output.connect(player, to: output.mainMixerNode, format: audio.format)
                    self.whisperOutput = output
                    self.whisperPlayer = player
                    if self.active {
                        do { try output.start(); player.play() }
                        catch { return self.resume(after: utterance) }
                    }
                }
                self.whisperPlayer?.scheduleBuffer(audio)
            }
        }
    }

    private func stopWhisper() {
        renderingWhisper = false
        whisperPlayer?.stop()
        whisperOutput?.stop()
        whisperPlayer = nil
        whisperOutput = nil
    }

    private func voice(_ language: String) -> AVSpeechSynthesisVoice? {
        let code = (language == "no" || language == "nn") ? "nb" : language
        let exact = ["nb": "nb-NO", "en": "en-US", "es": "es-ES"][code] ?? code
        let installed = AVSpeechSynthesisVoice.speechVoices().filter {
            if #available(iOS 17, *), !$0.voiceTraits.isEmpty { return false }
            return ($0.language == exact || (!exact.contains("-") && $0.language.hasPrefix(exact + "-"))) && $0.quality.rawValue > AVSpeechSynthesisVoiceQuality.default.rawValue
        }
        return installed.max { $0.quality.rawValue < $1.quality.rawValue } ?? AVSpeechSynthesisVoice(language: exact)
    }

    func cue(_ language: String, progress: String? = nil) {
        guard waiting, active, !ended, currentSpeech == nil else { return }
        let text = progress ?? ["nb": "Et øyeblikk.", "no": "Et øyeblikk.", "en": "One moment.", "es": "Un momento."][language] ?? "Hmm."
        let utterance = AVSpeechUtterance(string: text)
        utterance.voice = voice(language.isEmpty ? locale : language)
        play(utterance)
    }

    func reply(_ text: String, _ language: String, pcm: String? = nil) {
        guard waiting, !ended else { return }
        queuedAudio = pcm.flatMap { ServerSpeech.decode($0) }
        waiting = false
        if let selected = voice(language) { locale = selected.language }
        queued = text.isEmpty ? nil : text
        // If the short cue is still playing, its delegate delivers the queued reply.
        advance()
    }

    private func resume(after utterance: AVSpeechUtterance) {
        guard currentSpeech === utterance else { return }
        currentSpeech = nil
        stopWhisper()
        DispatchQueue.main.asyncAfter(deadline: .now() + (queued == nil ? 0.35 : 0)) { [weak self] in self?.advance() }
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) { if !renderingWhisper { resume(after: utterance) } }
    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) { if !renderingWhisper { resume(after: utterance) } }
}

// Each tap owns one utterance. Keep a short pre-roll so initial consonants survive.
private enum ServerSpeech {
    static func decode(_ encoded: String) -> AVAudioPCMBuffer? {
        guard encoded.utf8.count <= 3528000, let data = Data(base64Encoded: encoded),
              !data.isEmpty, data.count.isMultiple(of: 2),
              let format = AVAudioFormat(standardFormatWithSampleRate: 22050, channels: 1),
              let audio = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(data.count / 2)),
              let samples = audio.floatChannelData?[0] else { return nil }
        audio.frameLength = audio.frameCapacity
        data.withUnsafeBytes { raw in
            for i in 0..<Int(audio.frameLength) {
                samples[i] = Float(raw.loadUnaligned(fromByteOffset: i * 2, as: Int16.self)) / 32768
            }
        }
        return audio
    }
}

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
    private var pending = [Int16]()
    private var quiet = 0
    private var voiced = 0
    private var finished = false
    private var floor: Float = 28
    private(set) var acoustics = CallAcoustics()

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
        // Use the same 20 ms pitch window on every input route, including Bluetooth.
        pending.append(contentsOf: UnsafeBufferPointer(start: pcm, count: count))
        while pending.count >= 320 {
            let frame = Array(pending.prefix(320))
            pending.removeFirst(320)
            if let result = frame.withUnsafeBufferPointer({ consumeFrame($0.baseAddress!, count: $0.count) }) {
                return result
            }
        }
        return nil
    }

    private func consumeFrame(_ pcm: UnsafePointer<Int16>, count: Int) -> Data? {
        var energy: Float = 0
        for i in 0..<count { energy += Float(pcm[i]) * Float(pcm[i]) }
        let rms = sqrt(energy / Float(count))
        samples.append(UnsafeRawPointer(pcm).assumingMemoryBound(to: UInt8.self), count: count * 2)
        // Keep quiet syllables in an established whisper without lowering the onset gate.
        let continuing = voiced >= 3200 && acoustics.whispered
        if rms > (continuing ? max(16, floor * 1.7) : max(32, floor * 2.6)) {
            acoustics.observe(pcm, count: count, rms: rms)
            quiet = 0
            candidate = nil
            preview = nil
            voiced += count
        } else {
            quiet += count
            if voiced == 0 { floor = min(600, floor * 0.96 + rms * 0.04) }
        }
        if voiced < 3200 {
            if quiet > 3200 { voiced = 0; acoustics = CallAcoustics() }
            if samples.count > 16000 { samples.removeFirst(samples.count - 16000) }
            return nil
        }
        // Allow 550 ms for whispers and 380 ms for ordinary speech. Never dispatch a truncated command.
        if samples.count > 32000 * 60 { finished = true; return Data() }
        // Begin local recognition during the pause. New speech invalidates this candidate.
        if quiet >= 1280 && candidate == nil && samples.count < 32000 * 15 {
            // Preserve the recognizer's trailing context without waiting to collect silence.
            candidate = acoustics.normalize(samples) + Data(count: max(0, 6080 - quiet) * 2)
            preview = candidate
        }
        guard quiet >= (acoustics.whispered ? 8800 : 6080) else { return nil }
        finished = true
        return candidate ?? acoustics.normalize(samples)
    }
}

// Use periodicity as well as level. A soft voiced vowel still has pitch,
// while whispered vowels have mostly turbulent excitation.
private struct CallAcoustics {
    var frames = 0
    var periodic = 0
    var energy: Float = 0
    var peak: Float = 0
    var whispered: Bool { frames >= 3 && periodic * 2 < frames && energy < Float(frames) * 1300 * 1300 }

    mutating func observe(_ pcm: UnsafePointer<Int16>, count: Int, rms: Float) {
        guard count >= 160 else { return }
        frames += 1
        energy += rms * rms
        for i in 0..<count { peak = max(peak, abs(Float(pcm[i]))) }
        for lag in stride(from: 40, through: min(214, count - 96), by: 2) {
            var dot: Float = 0, a: Float = 0, b: Float = 0
            for i in stride(from: lag, to: count, by: 2) {
                let x = Float(pcm[i]), y = Float(pcm[i-lag])
                dot += x * y
                a += x * x
                b += y * y
            }
            if dot > 0.77 * sqrt(a * b) { periodic += 1; break }
        }
    }

    func normalize(_ original: Data) -> Data {
        let gain = min(12, 16000 / max(1, peak))
        guard gain > 1.1 else { return original }
        var data = original
        data.withUnsafeMutableBytes { raw in
            let values = raw.bindMemory(to: Int16.self)
            for i in values.indices { values[i] = Int16(clamping: Int(Float(values[i]) * gain)) }
        }
        return data
    }
}

// A noise vocoder replaces pitched excitation with breath while keeping the
// original speech envelopes. Filter state must survive synthesis buffer boundaries.
private final class WhisperRenderer {
    private struct Band {
        let c: Float, r: Float, gain: Float
        var x: Float = 0, y: Float = 0, u: Float = 0, v: Float = 0
        var envelope: Float = 0

        init(_ hz: Float, _ rate: Float) {
            let radius = exp(-Float.pi * max(100, hz * 0.24) / rate)
            c = 2 * radius * cos(2 * Float.pi * hz / rate)
            r = radius * radius
            gain = 1 - radius
        }

        mutating func step(_ input: Float, _ noise: Float) -> Float {
            let signal = gain * input + c * x - r * y
            let carrier = gain * noise + c * u - r * v
            let amplitude = abs(signal - y)
            envelope += (amplitude - envelope) * (amplitude > envelope ? 0.025 : 0.004)
            let value = (carrier - v) * envelope
            y = x; x = signal; v = u; u = carrier
            return value
        }
    }
    private var bands: [Band] = []
    private var seed: UInt32 = 711
    func process(_ audio: AVAudioPCMBuffer) {
        guard let channels = audio.floatChannelData else { return }
        if bands.isEmpty {
            let rate = Float(audio.format.sampleRate)
            bands = [270,400,560,750,980,1250,1600,2050,2600,3300,4200,5300,6700,8300]
                .filter { Float($0) < rate * 0.45 }.map { Band(Float($0), rate) }
        }
        for i in 0..<Int(audio.frameLength) {
            let input = channels[0][i]
            seed = 1664525 &* seed &+ 1013904223
            let noise = Float(Int32(bitPattern: seed)) / 2147483648
            var breath: Float = 0
            for j in bands.indices { breath += bands[j].step(input, noise) }
            let output = max(-0.45, min(0.45, input * 0.20 + breath * 1.5))
            for channel in 0..<Int(audio.format.channelCount) { channels[channel][i] = output }
        }
    }
}
