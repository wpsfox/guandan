import Foundation

// 内置联机服务器的命令行外壳：不开 App 也能把它跑起来，自动化测试用。
// 用法：gd-server-cli <网页目录> [端口] [存档路径]     端口给 0 表示让系统随便挑一个
let arguments = CommandLine.arguments
guard arguments.count >= 2 else {
    FileHandle.standardError.write(Data("用法：gd-server-cli <网页目录> [端口] [存档路径]\n".utf8))
    exit(2)
}
let webRoot = URL(fileURLWithPath: arguments[1], isDirectory: true)
let port = arguments.count > 2 ? UInt16(arguments[2]) ?? 5278 : 5278
let saveURL = arguments.count > 3 ? URL(fileURLWithPath: arguments[3]) : nil
let server = GDEmbeddedServer(webRoot: webRoot, pollWait: 0.4, saveURL: saveURL)
do {
    let info = try server.start(preferredPort: port, attempts: 0)
    let report: [String: Any] = ["port": Int(info.port), "code": info.code, "urls": info.urls, "local": info.localUrl]
    let data = try JSONSerialization.data(withJSONObject: report)
    FileHandle.standardOutput.write(data)
    FileHandle.standardOutput.write(Data("\n".utf8))
} catch {
    FileHandle.standardError.write(Data("启动失败：\(error.localizedDescription)\n".utf8))
    exit(1)
}
dispatchMain()
