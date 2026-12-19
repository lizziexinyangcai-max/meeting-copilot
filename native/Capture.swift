import AVFoundation
import CoreMedia
import Foundation
import ScreenCaptureKit

let rate = 16_000
let framesPerChunk = rate * 2

func emit(_ fields: [String: Any]) {
    guard let bytes = try? JSONSerialization.data(withJSONObject: fields) else { return }
    FileHandle.standardOutput.write(bytes + Data([10]))
}

func failure(_ message: String) -> NSError {
    NSError(domain: "MeetingCopilotCapture", code: 1, userInfo: [NSLocalizedDescriptionKey: message])
}

final class Track {
    let source: String
    var converter: AVAudioConverter?
    var data = Data()
    var liveData = Data()
    let streaming: Bool
    var cursor: Int?
    var peak: Float = 0
    var emittedLevel = 0

    init(_ source: String, streaming: Bool) {
        self.source = source
        self.streaming = streaming
    }

    func normalized(_ sample: CMSampleBuffer) -> Data? {
        guard let description = sample.formatDescription,
              let asbd = CMAudioFormatDescriptionGetStreamBasicDescription(description),
              let inputFormat = AVAudioFormat(streamDescription: asbd),
              let input = AVAudioPCMBuffer(pcmFormat: inputFormat, frameCapacity: AVAudioFrameCount(sample.numSamples)),
              let outputFormat = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: Double(rate), channels: 1, interleaved: true)
        else { return nil }
        input.frameLength = AVAudioFrameCount(sample.numSamples)
        guard CMSampleBufferCopyPCMDataIntoAudioBufferList(sample, at: 0, frameCount: Int32(sample.numSamples), into: input.mutableAudioBufferList) == noErr else { return nil }
        if converter?.inputFormat != inputFormat {
            converter = AVAudioConverter(from: inputFormat, to: outputFormat)
        }
        let capacity = AVAudioFrameCount(ceil(Double(sample.numSamples) * Double(rate) / inputFormat.sampleRate) + 64)
        guard let output = AVAudioPCMBuffer(pcmFormat: outputFormat, frameCapacity: capacity), let converter else { return nil }
        var inputSent = false
        var error: NSError?
        let status = converter.convert(to: output, error: &error) { _, state in
            if inputSent { state.pointee = .noDataNow; return nil }
            inputSent = true
            state.pointee = .haveData
            return input
        }
        guard status != .error, output.frameLength > 0, let pcm = output.int16ChannelData?[0] else { return nil }
        var current: Float = 0
        for i in 0..<Int(output.frameLength) { current = max(current, abs(Float(pcm[i])) / 32768) }
        peak = max(peak, current)
        return Data(bytes: pcm, count: Int(output.frameLength) * 2)
    }

    func append(_ block: Data, at frame: Int) {
        if let cursor, abs(cursor - frame) > rate / 5 {
            flush()
            self.cursor = max(cursor, frame)
        }
        cursor = cursor ?? frame
        data.append(block)
        cursor! += block.count / 2
        if streaming {
            liveData.append(block)
            let bytesPerPacket = rate * 2 / 5
            while liveData.count >= bytesPerPacket {
                let first = cursor! - liveData.count / 2
                emit(["kind": "stream", "source": source, "frame": first, "base64": liveData.prefix(bytesPerPacket).base64EncodedString()])
                liveData.removeFirst(bytesPerPacket)
            }
        }
        while data.count >= framesPerChunk * 2 {
            let first = cursor! - data.count / 2
            send(data.prefix(framesPerChunk * 2), at: first)
            data.removeFirst(framesPerChunk * 2)
        }
        if cursor! - emittedLevel >= rate / 8 {
            emit(["kind": "level", "source": source, "frame": cursor!, "level": peak])
            peak = 0
            emittedLevel = cursor!
        }
    }

    private func send(_ buffer: Data, at first: Int) {
        emit(["kind": "pcm", "source": source, "frame": first, "base64": buffer.base64EncodedString()])
    }

    func flush() {
        if !liveData.isEmpty, let cursor {
            emit(["kind": "stream", "source": source, "frame": cursor - liveData.count / 2, "base64": liveData.base64EncodedString()])
            liveData.removeAll(keepingCapacity: true)
        }
        if !data.isEmpty, let cursor { send(data, at: cursor - data.count / 2) }
        data.removeAll(keepingCapacity: true)
    }
}

@available(macOS 15.0, *)
final class Capture: NSObject, SCStreamOutput, SCStreamDelegate, @unchecked Sendable {
    let queue = DispatchQueue(label: "app.meetingcopilot.native-audio")
    let tracks: [SCStreamOutputType: Track]
    var stream: SCStream?
    var active = false
    var base = 0
    var origin = 0.0

    init(microphone: Bool, streaming: Bool) {
        var tracks: [SCStreamOutputType: Track] = [.audio: Track("system", streaming: streaming)]
        if microphone { tracks[.microphone] = Track("mic", streaming: streaming) }
        self.tracks = tracks
    }

    func start(device: String) async throws {
        if tracks[.microphone] != nil {
            let status = AVCaptureDevice.authorizationStatus(for: .audio)
            if status == .notDetermined {
                guard await AVCaptureDevice.requestAccess(for: .audio) else { throw failure("请允许 Meeting Copilot 使用麦克风。") }
            } else if status != .authorized {
                throw failure("请在系统设置中授予麦克风权限。")
            }
        }
        let content: SCShareableContent
        do { content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true) }
        catch { throw failure("无法访问系统音频。请在 macOS 的“屏幕与系统音频录制”中授权，退出应用后重开。") }
        guard let display = content.displays.first else { throw failure("未找到可用于系统音频录制的显示器。") }
        let config = SCStreamConfiguration()
        config.width = 32
        config.height = 32
        config.minimumFrameInterval = CMTime(value: 1, timescale: 1)
        config.capturesAudio = true
        config.excludesCurrentProcessAudio = true
        config.sampleRate = rate
        config.channelCount = 1
        config.captureMicrophone = tracks[.microphone] != nil
        if config.captureMicrophone && !device.isEmpty { config.microphoneCaptureDeviceID = device }
        let filter = SCContentFilter(display: display, excludingApplications: [], exceptingWindows: [])
        let stream = SCStream(filter: filter, configuration: config, delegate: self)
        for type in tracks.keys { try stream.addStreamOutput(self, type: type, sampleHandlerQueue: queue) }
        self.stream = stream
        try await stream.startCapture()
        emit(["kind": "ready"])
    }

    func command(_ command: String) {
        queue.sync {
            if command == "resume" {
                base = max(base, tracks.values.compactMap(\.cursor).max() ?? 0)
                origin = CMClockGetTime(CMClockGetHostTimeClock()).seconds
                for track in tracks.values {
                    track.cursor = nil
                    track.emittedLevel = base
                }
                active = true
            } else {
                active = false
                tracks.values.forEach { $0.flush() }
            }
            emit(["kind": "ack", "command": command])
        }
    }

    func stream(_ stream: SCStream, didOutputSampleBuffer sampleBuffer: CMSampleBuffer, of outputType: SCStreamOutputType) {
        guard active, let track = tracks[outputType], sampleBuffer.isValid, sampleBuffer.numSamples > 0 else { return }
        let pts = sampleBuffer.presentationTimeStamp.seconds
        let elapsed = pts - origin
        guard elapsed.isFinite, elapsed > -0.25 else { return }
        guard let bytes = track.normalized(sampleBuffer) else { return }
        let frame = base + Int(max(0, min(elapsed, 48 * 3600)) * Double(rate))
        track.append(bytes, at: frame)
    }

    func stream(_ stream: SCStream, didStopWithError error: Error) {
        queue.async {
            self.active = false
            self.tracks.values.forEach { $0.flush() }
            emit(["kind":"error", "message":"系统音频流已中断，请检查权限或音频输出设备。"])
            exit(1)
        }
    }
}

@main
struct Entry {
    static func main() async {
        if CommandLine.arguments.contains("--devices") {
            let discovery = AVCaptureDevice.DiscoverySession(deviceTypes: [.microphone, .external], mediaType: .audio, position: .unspecified)
            let devices = discovery.devices.map { ["id": $0.uniqueID, "name": $0.localizedName] }
            emit(["kind":"devices", "devices":devices])
            return
        }
        guard #available(macOS 15.0, *) else {
            emit(["kind":"error", "message":"系统音频原生录制需要 macOS 15 或更新版本。"])
            return
        }
        let args = CommandLine.arguments
        let device = args.indices.contains(2) ? args[2] : ""
        let capture = Capture(microphone: args.contains("both"), streaming: args.contains("--live-pcm"))
        do {
            try await capture.start(device: device)
            while let line = readLine() {
                capture.command(line)
                if line == "stop" { break }
            }
            try await capture.stream?.stopCapture()
        } catch {
            emit(["kind":"error", "message":error.localizedDescription])
            exit(1)
        }
    }
}
