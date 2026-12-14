import Foundation
import Network
import JavaScriptCore

/* =========================================================
   掼蛋 · App 内置的联机服务器
   做两件事（和 server/server.js 一样，只是外壳换成了 Swift）：
   1. 把游戏网页发给来访问的手机；
   2. 提供房间接口，并定时让牌桌往前走。
   规则、牌桌、接口逻辑都是直接运行 Resources/web/js 里的同一套脚本，
   所以 App 开的房间和 Node 服务器开的房间，行为完全一样。
   ========================================================= */

/// 给浏览器的应答
struct GDHTTPReply {
    var status: Int
    var type: String
    var body: Data
    var cache: String

    static func json(_ status: Int, _ text: String) -> GDHTTPReply {
        GDHTTPReply(status: status, type: "application/json; charset=utf-8", body: Data(text.utf8), cache: "no-store")
    }

    static func text(_ status: Int, _ text: String, type: String = "text/plain; charset=utf-8") -> GDHTTPReply {
        GDHTTPReply(status: status, type: type, body: Data(text.utf8), cache: "no-store")
    }
}

/// 读进来的一条请求
private struct GDHTTPRequest {
    var method: String
    var target: String
    var contentLength: Int
    var body: Data
}

/// 一条连接上压着的轮询：牌桌有变化、或者压够了时间，再回答
private final class PendingPoll {
    let id: String
    let since: Int
    weak var client: ClientConnection?
    var timer: DispatchSourceTimer?

    init(id: String, since: Int, client: ClientConnection) {
        self.id = id
        self.since = since
        self.client = client
    }
}

private final class ClientConnection {
    let connection: NWConnection
    var buffer = Data()
    var poll: PendingPoll? // 这条连接上还没回答的轮询；压着的时候不再处理它后面的请求
    var dropped = false

    init(connection: NWConnection) {
        self.connection = connection
    }
}

/// 跨线程带回一个值（等监听器就绪的时候用）
private final class Box<T> {
    var value: T

    init(_ value: T) {
        self.value = value
    }
}

final class GDEmbeddedServer {
    struct Info {
        let port: UInt16
        let addresses: [String]
        let code: String

        var urls: [String] { addresses.map { "http://\($0):\(port)/" } }
        var localUrl: String { "http://127.0.0.1:\(port)/" }
    }

    enum Failure: LocalizedError {
        case message(String)

        var errorDescription: String? {
            if case .message(let text) = self { return text }
            return nil
        }
    }

    private static let defaultPort: UInt16 = 5278
    private static let maxBody = 32 * 1024
    private static let maxBuffer = 128 * 1024
    private static let maxConnections = 64 // 四个人带着手机来来回回，远用不到这个数
    private static let mime: [String: String] = [
        ".html": "text/html; charset=utf-8",
        ".js": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".svg": "image/svg+xml",
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".ico": "image/x-icon",
        ".mp3": "audio/mpeg",
        ".txt": "text/plain; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".webmanifest": "application/manifest+json",
    ]
    private static let noCache: Set<String> = [".html", ".js", ".css", ".webmanifest"]

    // 排查问题时打开：GUANDAN_DIAGNOSTICS=1 或 GUANDAN_SERVER_DEBUG=1
    private static let debug = ProcessInfo.processInfo.environment["GUANDAN_SERVER_DEBUG"] == "1"
        || ProcessInfo.processInfo.environment["GUANDAN_DIAGNOSTICS"] == "1"

    private static func log(_ text: @autoclosure () -> String) {
        if debug { NSLog("[Guandan] 服务器：%@", text()) }
    }

    private let queue = DispatchQueue(label: "guandan.embedded-server")
    private let webRoot: URL
    private let pollWait: TimeInterval
    private let saveURL: URL?

    private var listener: NWListener?
    private var tickTimer: DispatchSourceTimer?
    private var connections: [ObjectIdentifier: ClientConnection] = [:]
    private var pending: [PendingPoll] = []
    private var context: JSContext?
    private var fnParse: JSValue?
    private var fnStringify: JSValue?
    private var fnHandle: JSValue?
    private var fnPoll: JSValue?
    private var fnPollReady: JSValue?
    private var fnPollBody: JSValue?
    private var fnTick: JSValue?
    private var currentInfo: Info?
    // 只通过 App 桥接交给本机页面，不放进房间公开信息或存档。
    let ownerKey = UUID().uuidString

    init(webRoot: URL, pollWait: TimeInterval = 6, saveURL: URL? = nil) {
        self.webRoot = webRoot.standardizedFileURL
        self.pollWait = pollWait
        self.saveURL = saveURL
    }

    /// 已经启动的话就是当前的房间信息
    var info: Info? {
        queue.sync {
            guard let currentInfo else { return nil }
            return Info(port: currentInfo.port, addresses: currentInfo.addresses, code: fnCodeOnQueue())
        }
    }

    /** 启动。会占用调用它的线程最多几秒钟（要等监听器就绪），别在主线程上调。 */
    @discardableResult
    func start(preferredPort: UInt16 = GDEmbeddedServer.defaultPort, attempts: UInt16 = 9) throws -> Info {
        if let current = info { return current }
        let ready = Box<DispatchSemaphore?>(nil)
        let failure = Box<Error?>(nil)
        var setupError: Error?
        queue.sync {
            do {
                try prepareOnQueue(preferredPort: preferredPort, attempts: attempts, ready: ready, failure: failure)
            } catch {
                setupError = error
            }
        }
        if let setupError {
            queue.sync { stopOnQueue() }
            throw setupError
        }
        // 等“已经在监听”或者“没监听成”。这些消息是在 queue 上送的，所以要到外面来等。
        if let semaphore = ready.value {
            _ = semaphore.wait(timeout: .now() + 3)
        }
        if let current = info { return current }
        let reason: Error? = queue.sync { failure.value }
        queue.sync { stopOnQueue() }
        throw reason ?? Failure.message("内置服务器没能启动")
    }

    func stop() {
        queue.sync { stopOnQueue() }
    }

    // ---------- 启动、停止 ----------

    private func prepareOnQueue(
        preferredPort: UInt16,
        attempts: UInt16,
        ready: Box<DispatchSemaphore?>,
        failure: Box<Error?>
    ) throws {
        // 1. 挑一个没人用的端口（5278 被占就往后试）
        var port = preferredPort
        var found = false
        for offset in 0...attempts {
            let candidate = preferredPort + offset
            if GDEmbeddedServer.portIsFree(candidate) {
                port = candidate
                found = true
                break
            }
        }
        guard found else {
            throw Failure.message("\(preferredPort) 到 \(preferredPort + attempts) 这些端口都被别的程序占着，开不了房间")
        }
        let urls = GDEmbeddedServer.lanAddresses().map { "http://\($0):\(port)/" }

        // 2. 规则和牌桌：跑和网页同一套脚本
        let context = JSContext()!
        context.exceptionHandler = { _, value in
            NSLog("[Guandan] 房间脚本出错：%@", value?.toString() ?? "?")
        }
        for name in ["engine.js", "ai.js", "table.js", "host.js"] {
            let url = webRoot.appendingPathComponent("js").appendingPathComponent(name)
            let script = try String(contentsOf: url, encoding: .utf8)
            context.evaluateScript(script, withSourceURL: url)
            if let error = context.exception {
                throw Failure.message("载入 \(name) 失败：\(error.toString() ?? "?")")
            }
        }
        context.setObject(urls, forKeyedSubscript: "GD_URLS" as NSString)
        context.setObject(ownerKey, forKeyedSubscript: "GD_OWNER_KEY" as NSString)
        let saved = saveURL.flatMap { try? String(contentsOf: $0, encoding: .utf8) } ?? "null"
        context.setObject(saved, forKeyedSubscript: "GD_SAVED" as NSString)
        let save: @convention(block) (String) -> Void = { [saveURL] json in
            guard let saveURL else { return }
            do {
                try FileManager.default.createDirectory(at: saveURL.deletingLastPathComponent(),
                                                       withIntermediateDirectories: true)
                try Data(json.utf8).write(to: saveURL, options: .atomic)
                try FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: saveURL.path)
            } catch {
                NSLog("[Guandan] 无法保存联机牌局：%@", error.localizedDescription)
            }
        }
        context.setObject(saveURL != nil, forKeyedSubscript: "GD_SAVE_ENABLED" as NSString)
        context.setObject(save, forKeyedSubscript: "GD_SAVE" as NSString)
        context.evaluateScript(
            """
            (function () {
              let snapshot = null;
              try { snapshot = JSON.parse(GD_SAVED); } catch (_) {}
              const host = GDHost.createHost({
                snapshot,
                ownerKey: GD_OWNER_KEY,
                onSave: GD_SAVE_ENABLED ? (state) => GD_SAVE(JSON.stringify(state)) : null
              });
              // 把局域网网址告诉页面：大厅里要显示给手机用
              globalThis.__gdHandle = function (method, path, body) {
                const out = host.handle(method, path, body);
                if (out.body && out.body.room) out.body.room.urls = GD_URLS;
                if (out.body && out.body.view && out.body.view.room) out.body.view.room.urls = GD_URLS;
                return out;
              };
              globalThis.__gdPoll = function (id, token, since, back) { return host.poll({ id: id, token: token, since: since, back: back }); };
              globalThis.__gdPollReady = function (id, since) { return host.pollReady(id, since); };
              globalThis.__gdPollBody = function (id, since) { return host.pollBody(id, since); };
              globalThis.__gdTick = function () { return host.tick(); };
              globalThis.__gdCode = function () { return host.table.code; };
            })();
            """
        )
        if let error = context.exception {
            throw Failure.message("牌桌没有准备好：\(error.toString() ?? "?")")
        }
        self.context = context
        fnParse = context.objectForKeyedSubscript("JSON").objectForKeyedSubscript("parse")
        fnStringify = context.objectForKeyedSubscript("JSON").objectForKeyedSubscript("stringify")
        fnHandle = context.objectForKeyedSubscript("__gdHandle")
        fnPoll = context.objectForKeyedSubscript("__gdPoll")
        fnPollReady = context.objectForKeyedSubscript("__gdPollReady")
        fnPollBody = context.objectForKeyedSubscript("__gdPollBody")
        fnTick = context.objectForKeyedSubscript("__gdTick")

        // 3. 监听：任何网卡上的连接都收（手机是从局域网连进来的）
        // 对方悄悄没了（手机没电、走出 Wi-Fi 范围）时，系统隔一会儿探一下，好把死连接收掉
        let tcp = NWProtocolTCP.Options()
        tcp.enableKeepalive = true
        tcp.keepaliveIdle = 30
        let parameters = NWParameters(tls: nil)
        parameters.defaultProtocolStack.internetProtocol = tcp
        parameters.allowLocalEndpointReuse = true
        let listener = try NWListener(using: parameters, on: NWEndpoint.Port(rawValue: port)!)
        let semaphore = DispatchSemaphore(value: 0)
        ready.value = semaphore
        listener.stateUpdateHandler = { [weak self] state in
            switch state {
            case .ready:
                self?.currentInfo = Info(
                    // 让系统随便挑端口时（测试用端口 0），要以实际挑到的为准
                    port: self?.listener?.port?.rawValue ?? port,
                    addresses: GDEmbeddedServer.lanAddresses(),
                    code: self?.fnCodeOnQueue() ?? ""
                )
                semaphore.signal()
            case .failed(let error):
                failure.value = error
                semaphore.signal()
            case .waiting(let error):
                // 多半是系统没放行（防火墙、本地网络权限），或者网络还没准备好。
                // 不马上认输：start() 那边最多等三秒，这期间要是变成了 .ready 就没事。
                failure.value = Failure.message("没法开始监听，请看系统有没有弹窗询问是否允许联网（\(error.localizedDescription)）")
            default:
                break
            }
        }
        // 必须在 start 之前设好：没有它，这个系统上的监听器一启动就报“参数无效”
        listener.newConnectionHandler = { [weak self] connection in
            self?.acceptOnQueue(connection)
        }
        self.listener = listener
        listener.start(queue: queue)

        // 4. 定时让牌桌往前走（电脑出牌、掉线判定、发下一局）
        let timer = DispatchSource.makeTimerSource(queue: queue)
        timer.schedule(deadline: .now() + 0.25, repeating: 0.25)
        timer.setEventHandler { [weak self] in
            self?.tickOnQueue()
        }
        tickTimer = timer
        timer.resume()
    }

    private func stopOnQueue() {
        for poll in pending { poll.timer?.cancel() }
        pending.removeAll()
        for client in connections.values {
            client.poll = nil
            client.connection.cancel()
        }
        connections.removeAll()
        tickTimer?.cancel()
        tickTimer = nil
        listener?.cancel()
        listener = nil
        currentInfo = nil
        context = nil
        fnParse = nil
        fnStringify = nil
        fnHandle = nil
        fnPoll = nil
        fnPollReady = nil
        fnPollBody = nil
        fnTick = nil
    }

    private func fnCodeOnQueue() -> String {
        context?.objectForKeyedSubscript("__gdCode").call(withArguments: [])?.toString() ?? ""
    }

    // ---------- 连接 ----------

    private func acceptOnQueue(_ connection: NWConnection) {
        guard connections.count < GDEmbeddedServer.maxConnections else {
            GDEmbeddedServer.log("连接太多，先不收")
            connection.cancel()
            return
        }
        let client = ClientConnection(connection: connection)
        connections[ObjectIdentifier(client)] = client
        GDEmbeddedServer.log("新连接 #\(connections.count)")
        connection.stateUpdateHandler = { [weak self, weak client] state in
            switch state {
            case .failed, .cancelled:
                if let client { self?.dropOnQueue(client) }
            default:
                break
            }
        }
        connection.start(queue: queue)
        receiveOnQueue(client)
    }

    private func receiveOnQueue(_ client: ClientConnection) {
        client.connection.receive(minimumIncompleteLength: 1, maximumLength: 64 * 1024) { [weak self, weak client] data, _, isComplete, error in
            guard let self, let client else { return }
            if let data, !data.isEmpty { client.buffer.append(data) }
            if GDEmbeddedServer.debug {
                GDEmbeddedServer.log(
                    "收到 \(data?.count ?? 0) 字节（缓冲区 \(client.buffer.count)），complete=\(isComplete)，error=\(error.map { "\($0)" } ?? "-")，压着的轮询=\(client.poll != nil)"
                )
            }
            if isComplete || error != nil {
                // 对方把连接断了（比如页面刷新）：压着的轮询不用答了
                dropOnQueue(client)
                return
            }
            drainOnQueue(client)
            // 这条连接上可能还压着一个轮询。照样接着收：对方断开时要收得到。
            receiveOnQueue(client)
        }
    }

    private func dropOnQueue(_ client: ClientConnection) {
        guard !client.dropped else { return }
        client.dropped = true
        if let poll = client.poll {
            poll.timer?.cancel()
            pending.removeAll { $0 === poll }
            client.poll = nil
        }
        connections.removeValue(forKey: ObjectIdentifier(client))
        client.connection.cancel()
    }

    /// 把缓冲区里一条条完整的请求处理掉
    private func drainOnQueue(_ client: ClientConnection) {
        while client.poll == nil {
            if client.buffer.count > GDEmbeddedServer.maxBuffer {
                sendOnQueue(GDHTTPReply.text(413, "请求太大"), to: client, close: true)
                client.buffer = Data()
                return
            }
            guard let (request, rest) = GDEmbeddedServer.parse(client.buffer) else {
                GDEmbeddedServer.log("请求还不完整，继续等")
                return
            }
            // 剩下的字节要抄成一份从 0 开始的新数据：切片的下标是从原位置接着数的，
            // 之后再往上追加字节，按位置算长度就会全错（第二条请求永远被当成不完整）。
            client.buffer = Data(rest)
            GDEmbeddedServer.log("处理 \(request.method) \(request.target)")
            if request.contentLength > GDEmbeddedServer.maxBody {
                sendOnQueue(GDHTTPReply.text(413, "请求太大"), to: client, close: true)
                return
            }
            handleOnQueue(request, client)
        }
    }

    // ---------- 处理一条请求 ----------

    private func handleOnQueue(_ request: GDHTTPRequest, _ client: ClientConnection) {
        // 网页是从本机的文件里打开的，和服务器不同源：一律允许跨域
        if request.method == "OPTIONS" {
            var reply = GDHTTPReply.text(204, "", type: "")
            reply.status = 204
            sendOnQueue(reply, to: client)
            return
        }
        let path = String(request.target.prefix { $0 != "?" })
        if path.hasPrefix("/api/") {
            handleApiOnQueue(request, path: path, client: client)
            return
        }
        let headOnly = request.method == "HEAD"
        guard request.method == "GET" || headOnly else {
            sendOnQueue(GDHTTPReply.text(405, "只支持 GET"), to: client, close: true)
            return
        }
        serveStaticOnQueue(path: path, headOnly: headOnly, client: client)
    }

    private func queryItems(_ target: String) -> [String: String] {
        var out: [String: String] = [:]
        let query = target.drop { $0 != "?" }.dropFirst()
        for pair in query.split(separator: "&", omittingEmptySubsequences: true) {
            let parts = pair.split(separator: "=", maxSplits: 1, omittingEmptySubsequences: false)
            let name = String(parts[0]).removingPercentEncoding ?? String(parts[0])
            out[name] = parts.count > 1 ? (String(parts[1]).replacingOccurrences(of: "+", with: " ").removingPercentEncoding ?? String(parts[1])) : ""
        }
        return out
    }

    private func handleApiOnQueue(_ request: GDHTTPRequest, path: String, client: ClientConnection) {
        if path == "/api/poll" && request.method == "GET" {
            let query = queryItems(request.target)
            let id = query["id"] ?? ""
            guard let result = fnPoll?.call(withArguments: [id, query["token"] ?? "", query["since"] ?? "0", query["back"] ?? ""]) else {
                sendOnQueue(GDHTTPReply.json(500, "{\"error\":\"服务器没听懂\"}"), to: client)
                return
            }
            // 有新数据：立刻回答
            if !result.forProperty("wait").toBool() {
                sendOnQueue(replyOnQueue(result), to: client)
                return
            }
            // 暂时没有新数据：把请求压着，牌桌一有变化再回答
            let poll = PendingPoll(id: id, since: Int(query["since"] ?? "") ?? 0, client: client)
            let timer = DispatchSource.makeTimerSource(queue: queue)
            timer.schedule(deadline: .now() + pollWait)
            timer.setEventHandler { [weak self, weak poll] in
                guard let poll else { return }
                self?.answerOnQueue(poll)
            }
            timer.resume()
            poll.timer = timer
            client.poll = poll
            pending.append(poll)
            return
        }

        var body: Any = NSNull()
        if !request.body.isEmpty {
            let text = String(data: request.body, encoding: .utf8) ?? ""
            guard let parsed = fnParse?.call(withArguments: [text]), !parsed.isUndefined else {
                sendOnQueue(GDHTTPReply.json(400, "{\"error\":\"数据格式不对\"}"), to: client)
                return
            }
            body = parsed
        }
        guard let out = fnHandle?.call(withArguments: [request.method, request.target, body]) else {
            sendOnQueue(GDHTTPReply.json(500, "{\"error\":\"服务器没听懂\"}"), to: client)
            return
        }
        sendOnQueue(replyOnQueue(out), to: client)
        // 这次请求可能让牌桌变了：把压着的轮询都看一遍
        flushOnQueue()
    }

    /// 接口给的 { status, body } 变成应答
    private func replyOnQueue(_ value: JSValue) -> GDHTTPReply {
        let status = value.forProperty("status").toInt32()
        guard let content = value.forProperty("body"), let body = fnStringify?.call(withArguments: [content])?.toString() else {
            return GDHTTPReply.json(500, "{\"error\":\"服务器没听懂\"}")
        }
        return GDHTTPReply.json(Int(status), body)
    }

    private func tickOnQueue() {
        guard fnTick?.call(withArguments: [])?.toBool() == true else { return }
        flushOnQueue()
    }

    private func flushOnQueue() {
        for poll in pending {
            if fnPollReady?.call(withArguments: [poll.id, poll.since])?.toBool() == true {
                answerOnQueue(poll)
            }
        }
    }

    private func answerOnQueue(_ poll: PendingPoll) {
        guard let client = poll.client else { return }
        poll.timer?.cancel()
        pending.removeAll { $0 === poll }
        client.poll = nil
        if let out = fnPollBody?.call(withArguments: [poll.id, poll.since]) {
            sendOnQueue(replyOnQueue(out), to: client)
        }
        drainOnQueue(client)
    }

    // ---------- 把网页文件发出去 ----------

    private func serveStaticOnQueue(path: String, headOnly: Bool, client: ClientConnection) {
        guard let decoded = path.removingPercentEncoding, !decoded.contains("..") else {
            sendOnQueue(GDHTTPReply.text(403, "不行"), to: client)
            return
        }
        let parts = decoded.split(separator: "/").map(String.init)
        let relative = parts.isEmpty ? "index.html" : parts.joined(separator: "/")
        var file = webRoot.appendingPathComponent(relative)
        var isDirectory: ObjCBool = false
        if FileManager.default.fileExists(atPath: file.path, isDirectory: &isDirectory), isDirectory.boolValue {
            file.appendPathComponent("index.html")
        }
        // 只发网页目录里的文件
        guard
            file.standardizedFileURL.path.hasPrefix(webRoot.path + "/"),
            let data = try? Data(contentsOf: file)
        else {
            sendOnQueue(GDHTTPReply.text(404, "没有这个文件"), to: client)
            return
        }
        let ext = (file.pathExtension.isEmpty ? "" : "." + file.pathExtension).lowercased()
        sendOnQueue(
            GDHTTPReply(
                status: 200,
                type: GDEmbeddedServer.mime[ext] ?? "application/octet-stream",
                body: data,
                cache: GDEmbeddedServer.noCache.contains(ext) ? "no-cache" : "max-age=3600"
            ),
            to: client,
            headOnly: headOnly
        )
    }

    // ---------- 发送 ----------

    private func sendOnQueue(_ reply: GDHTTPReply, to client: ClientConnection, close: Bool = false, headOnly: Bool = false) {
        var head = "HTTP/1.1 \(reply.status) \(GDEmbeddedServer.reason(reply.status))\r\n"
        if reply.status != 204 {
            head += "Content-Type: \(reply.type)\r\n"
        }
        head += "Content-Length: \(reply.body.count)\r\n"
        head += "Cache-Control: \(reply.cache)\r\n"
        head += "Access-Control-Allow-Origin: *\r\n"
        if reply.status == 204 {
            head += "Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n"
            head += "Access-Control-Allow-Headers: Content-Type\r\n"
            head += "Access-Control-Max-Age: 600\r\n"
        }
        head += "Connection: \(close ? "close" : "keep-alive")\r\n\r\n"
        var data = Data(head.utf8)
        if !headOnly { data += reply.body }
        client.connection.send(content: data, completion: .contentProcessed { [weak self, weak client] _ in
            // 这条连接的回话已经发完才关，对方才收得到
            if close, let client { self?.dropOnQueue(client) }
        })
    }

    // ---------- 小工具 ----------

    private static func reason(_ status: Int) -> String {
        switch status {
        case 200: return "OK"
        case 204: return "No Content"
        case 400: return "Bad Request"
        case 403: return "Forbidden"
        case 404: return "Not Found"
        case 405: return "Method Not Allowed"
        case 409: return "Conflict"
        case 413: return "Payload Too Large"
        default: return "Internal Server Error"
        }
    }

    /// 缓冲区里是不是已经有一整条请求了（请求头 + 请求体）。有就返回它和剩下的字节。
    private static func parse(_ data: Data) -> (GDHTTPRequest, Data)? {
        guard
            let headEnd = data.range(of: Data("\r\n\r\n".utf8)),
            let head = String(data: data[data.startIndex..<headEnd.lowerBound], encoding: .utf8)
        else { return nil }
        var lines = head.components(separatedBy: "\r\n")
        guard !lines.isEmpty else { return nil }
        let requestLine = lines.removeFirst().split(separator: " ", omittingEmptySubsequences: true)
        guard requestLine.count >= 2 else { return nil }
        var length = 0
        for line in lines {
            guard let colon = line.firstIndex(of: ":") else { continue }
            let name = line[..<colon].trimmingCharacters(in: .whitespaces).lowercased()
            if name == "content-length" {
                length = Int(line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces)) ?? 0
            }
        }
        let bodyStart = headEnd.upperBound
        guard data.endIndex - bodyStart >= length else { return nil } // 请求体还没收全
        let body = data[bodyStart..<(bodyStart + length)]
        return (GDHTTPRequest(method: String(requestLine[0]), target: String(requestLine[1]), contentLength: length, body: Data(body)), Data(data[(bodyStart + length)...]))
    }

    /// 这个端口现在有没有别的程序在用。
    /// 这里故意不加 SO_REUSEADDR：实测过，上一个服务器刚关、别人的连接还挂在端口上没收尾时，
    /// 这里的 bind 会失败——而 NWListener 在同样的情况下也绑不上去。两边判断一致，往后挪一个端口才是对的。
    private static func portIsFree(_ port: UInt16) -> Bool {
        let descriptor = socket(AF_INET, SOCK_STREAM, 0)
        guard descriptor >= 0 else { return false }
        defer { close(descriptor) }
        var address = sockaddr_in()
        address.sin_family = sa_family_t(AF_INET)
        address.sin_port = port.bigEndian
        address.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        let result = withUnsafePointer(to: &address) { pointer in
            pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) { sa in
                bind(descriptor, sa, socklen_t(MemoryLayout<sockaddr_in>.size))
            }
        }
        return result == 0
    }

    /// 局域网里别人能连进来的 IPv4 地址（先给 Wi-Fi、有线的，再给别的）
    private static func lanAddresses() -> [String] {
        var list: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&list) == 0, let first = list else { return [] }
        defer { freeifaddrs(list) }
        var preferred: [String] = []
        var others: [String] = []
        for pointer in sequence(first: first, next: { $0.pointee.ifa_next }) {
            guard let address = pointer.pointee.ifa_addr, address.pointee.sa_family == UInt8(AF_INET) else { continue }
            let flags = Int32(pointer.pointee.ifa_flags)
            guard flags & IFF_UP != 0, flags & IFF_LOOPBACK == 0 else { continue }
            var text = [CChar](repeating: 0, count: Int(NI_MAXHOST))
            guard getnameinfo(address, socklen_t(address.pointee.sa_len), &text, socklen_t(text.count), nil, 0, NI_NUMERICHOST) == 0
            else { continue }
            let value = String(cString: text)
            if value.hasPrefix("169.254.") { continue } // 没连上路由器时系统随便给的地址，别人连不进来
            let name = String(cString: pointer.pointee.ifa_name)
            if name.hasPrefix("en") || name.hasPrefix("bridge") {
                preferred.append(value)
            } else {
                others.append(value)
            }
        }
        return preferred.isEmpty ? others : preferred
    }
}
