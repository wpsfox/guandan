// 把录音转成文字（用 macOS 自带的语音识别，每个结果带时间）。以后换语音、补录时用。
// 编译：swiftc -O -parse-as-library voice-transcribe.swift -o /tmp/voice-transcribe
// 运行：/tmp/voice-transcribe <音频文件>...   输出每行：文件、起点秒、终点秒、文字
import Foundation
import Speech
import AVFAudio

@main
struct Transcribe {
  static func main() async {
    let args = CommandLine.arguments
    guard args.count > 1 else {
      FileHandle.standardError.write("缺少音频文件路径\n".data(using: .utf8)!)
      exit(2)
    }
    let urls = args.dropFirst().map { URL(fileURLWithPath: $0) }
    let wanted = Locale(identifier: "zh-CN")
    guard let locale = await SpeechTranscriber.supportedLocale(equivalentTo: wanted) else {
      FileHandle.standardError.write("这台电脑的语音识别不支持中文\n".data(using: .utf8)!)
      exit(3)
    }
    let probe = SpeechTranscriber(locale: locale, preset: .transcription)
    let status = await AssetInventory.status(forModules: [probe])
    FileHandle.standardError.write("识别组件状态：\(status)\n".data(using: .utf8)!)
    if status != .installed, let request = try? await AssetInventory.assetInstallationRequest(supporting: [probe]) {
      FileHandle.standardError.write("需要下载识别组件……\n".data(using: .utf8)!)
      do {
        try await request.downloadAndInstall()
      } catch {
        FileHandle.standardError.write("下载失败：\(error)\n".data(using: .utf8)!)
        exit(4)
      }
    }
    for url in urls {
      let transcriber = SpeechTranscriber(locale: locale, transcriptionOptions: [], reportingOptions: [], attributeOptions: [.audioTimeRange])
      let analyzer = SpeechAnalyzer(modules: [transcriber])
      let collector = Task { () -> [String] in
        var out: [String] = []
        for try await result in transcriber.results {
          let text = String(result.text.characters)
          let runs = result.text.runs.map { run -> String in
            guard let range = run.audioTimeRange else { return "" }
            return String(format: "%.2f-%.2f", CMTimeGetSeconds(range.start), CMTimeGetSeconds(range.end))
          }.joined(separator: ",")
          out.append(String(format: "%.2f\t%.2f\t%@\t%@", CMTimeGetSeconds(result.range.start), CMTimeGetSeconds(result.range.end), text, runs))
        }
        return out
      }
      do {
        let file = try AVAudioFile(forReading: url)
        _ = try await analyzer.analyzeSequence(from: file)
        try await analyzer.finalizeAndFinishThroughEndOfInput()
      } catch {
        FileHandle.standardError.write("识别出错：\(error)\n".data(using: .utf8)!)
        exit(6)
      }
      let lines = (try? await collector.value) ?? []
      for line in lines { print("\(url.path)\t\(line)") }
    }
  }
}
