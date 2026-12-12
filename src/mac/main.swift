import Cocoa
import WebKit
import GameController
import QuartzCore

private let joyConActionsKey = "joycon"
private let windowFrameKey = "guandan.window.frame"
private let windowFullscreenKey = "guandan.window.fullscreen"

final class ControllerHub {
    struct Snapshot {
        let index: Int
        let name: String
        let short: String
    }

    private var timer: Timer?
    private var controllers: [GCController] = []
    private var slots: [ObjectIdentifier: Int] = [:]
    private var previousButtons: [ObjectIdentifier: Set<String>] = [:]
    private var previousDirections: [ObjectIdentifier: Set<String>] = [:]
    private var repeatAt: [ObjectIdentifier: [String: TimeInterval]] = [:]
    private var lastLoggedButtons: Set<String> = []

    var onControllersChanged: (([Snapshot]) -> Void)?
    var onAction: ((Int, String) -> Void)?
    var onDebug: ((String) -> Void)?

    init() {
        let center = NotificationCenter.default
        center.addObserver(
            self,
            selector: #selector(controllerConnected(_:)),
            name: .GCControllerDidConnect,
            object: nil
        )
        center.addObserver(
            self,
            selector: #selector(controllerDisconnected(_:)),
            name: .GCControllerDidDisconnect,
            object: nil
        )
        for controller in GCController.controllers() {
            attach(controller)
        }
        startPolling()
        broadcast()
    }

    deinit {
        timer?.invalidate()
        NotificationCenter.default.removeObserver(self)
    }

    @objc private func controllerConnected(_ note: Notification) {
        guard let controller = note.object as? GCController else { return }
        attach(controller)
        broadcast()
    }

    @objc private func controllerDisconnected(_ note: Notification) {
        guard let controller = note.object as? GCController else { return }
        let key = ObjectIdentifier(controller)
        controllers.removeAll { $0 === controller }
        slots.removeValue(forKey: key)
        previousButtons.removeValue(forKey: key)
        previousDirections.removeValue(forKey: key)
        repeatAt.removeValue(forKey: key)
        broadcast()
    }

    private func attach(_ controller: GCController) {
        guard !controllers.contains(where: { $0 === controller }) else { return }
        controllers.append(controller)
        assignSlot(for: controller)
        // A 60Hz poll is more forgiving than per-element handlers across
        // Joy-Con L/R, Pro Controller and third-party gamepads.
        GCController.startWirelessControllerDiscovery {}
    }

    private func assignSlot(for controller: GCController) {
        let key = ObjectIdentifier(controller)
        if slots[key] != nil { return }
        var candidate = 0
        while slots.values.contains(candidate) { candidate += 1 }
        slots[key] = candidate
    }

    func currentSnapshots() -> [Snapshot] {
        controllers
            .compactMap { controller -> Snapshot? in
                let key = ObjectIdentifier(controller)
                guard let slot = slots[key] else { return nil }
                let name = controller.vendorName ?? controller.productCategory
                return Snapshot(index: slot, name: name, short: shortName(for: name))
            }
            .sorted { $0.index < $1.index }
    }

    /// 「重新检测」：把系统当前认到的手柄再同步一遍，并让系统再找一次无线手柄。
    func rescan() {
        for controller in GCController.controllers() {
            attach(controller)
        }
        GCController.startWirelessControllerDiscovery {}
        broadcast()
    }

    private func shortName(for name: String) -> String {
        let lower = name.lowercased()
        if lower.contains("joy-con (l)") || lower.contains("joy-con l") { return "Joy-Con L" }
        if lower.contains("joy-con (r)") || lower.contains("joy-con r") { return "Joy-Con R" }
        if lower.contains("joy-con") { return "Joy-Con" }
        if lower.contains("pro controller") { return "Pro 手柄" }
        if lower.contains("dualsense") { return "DualSense" }
        if lower.contains("dualshock") { return "DualShock" }
        if lower.contains("xbox") { return "Xbox 手柄" }
        return name
    }

    private func broadcast() {
        let list = currentSnapshots()
        DispatchQueue.main.async { [weak self] in
            self?.onControllersChanged?(list)
        }
    }

    private func startPolling() {
        timer?.invalidate()
        let timer = Timer(timeInterval: 1.0 / 60.0, repeats: true) { [weak self] _ in
            self?.poll()
        }
        RunLoop.main.add(timer, forMode: .common)
        self.timer = timer
    }

    private func poll() {
        let now = CACurrentMediaTime()
        for controller in controllers {
            let key = ObjectIdentifier(controller)
            guard let slot = slots[key] else { continue }
            let profile = controller.physicalInputProfile
            let model = "\(controller.productCategory) \(controller.vendorName ?? "")".lowercased()
            let singleJoyCon = model.contains("joy-con") && !model.contains("pair") &&
                (model.contains("(l)") || model.contains("(r)") || model.contains("joy-con l") || model.contains("joy-con r"))
            let down = previousButtons[key] ?? []
            var nextDown = Set<String>()

            for (name, button) in profile.buttons {
                let pressed = button.isPressed || button.value > 0.55
                if pressed {
                    nextDown.insert(name)
                    if !down.contains(name), let action = action(forButton: name, singleJoyCon: singleJoyCon) {
                        send(slot: slot, action: action)
                    }
                }
                if pressed, !lastLoggedButtons.contains(name) {
                    lastLoggedButtons.insert(name)
                    onDebug?("button: \(name)")
                }
            }
            previousButtons[key] = nextDown

            let directions = previousDirections[key] ?? []
            var nextDirections = Set<String>()
            var pads = Array(profile.dpads.values)
            if let extended = controller.extendedGamepad {
                pads += [extended.dpad, extended.leftThumbstick, extended.rightThumbstick]
            }
            if let micro = controller.microGamepad { pads.append(micro.dpad) }
            for pad in pads {
                let x = pad.xAxis.value
                let y = pad.yAxis.value
                let threshold: Float = 0.55
                if pad.up.isPressed || y > threshold { nextDirections.insert("up") }
                if pad.down.isPressed || y < -threshold { nextDirections.insert("down") }
                if pad.left.isPressed || x < -threshold { nextDirections.insert("left") }
                if pad.right.isPressed || x > threshold { nextDirections.insert("right") }
            }
            for direction in ["up", "down", "left", "right"] where nextDirections.contains(direction) {
                let held = directions.contains(direction)
                let due = repeatAt[key]?[direction] ?? 0
                if !held || now >= due {
                    send(slot: slot, action: direction)
                    repeatAt[key, default: [:]][direction] = now + (held ? 0.13 : 0.36)
                }
            }
            previousDirections[key] = nextDirections
        }
    }

    private func send(slot: Int, action: String) {
        DispatchQueue.main.async { [weak self] in
            self?.onAction?(slot, action)
        }
    }

    private func action(forButton name: String, singleJoyCon: Bool) -> String? {
        let lower = name.lowercased()
        if singleJoyCon {
            if ["sl", "button sl", "left side button"].contains(lower) { return "confirm" }
            if ["sr", "button sr", "right side button"].contains(lower) { return "play" }
            switch name {
            case GCInputLeftShoulder: return "confirm"
            case GCInputRightShoulder: return "play"
            case GCInputLeftTrigger, GCInputRightTrigger: return "hint"
            case GCInputLeftThumbstickButton, GCInputRightThumbstickButton: return "back"
            default: break
            }
        }
        switch name {
        case GCInputButtonA:
            return "confirm"
        case GCInputButtonB:
            return "back"
        case GCInputButtonX:
            return "play"
        case GCInputButtonY:
            return "hint"
        case GCInputButtonMenu, GCInputButtonOptions, GCInputButtonHome:
            return "menu"
        case GCInputButtonShare:
            return "back"
        case GCInputLeftShoulder:
            return "clear"
        case GCInputRightShoulder:
            return "flush"
        case GCInputLeftTrigger, GCInputRightTrigger:
            return "hint"
        default:
            if lower.contains("menu") || lower.contains("start") { return "menu" }
            if lower.contains("share") || lower.contains("select") { return "back" }
            return nil
        }
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate, NSWindowDelegate, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate {
    private var window: NSWindow!
    private var webView: WKWebView!
    private let hub = ControllerHub()
    private var pageReady = false
    private var pendingControllerSync = false
    private var pendingFrameSave: DispatchWorkItem?
    private let defaults = UserDefaults.standard
    private let diagnosticsEnabled = ProcessInfo.processInfo.environment["GUANDAN_DIAGNOSTICS"] == "1"
    // 联机房间：网页说“开”才开，开了一直开到 App 退出（网页刷新、回首页都不关）
    private var embeddedServer: GDEmbeddedServer?
    private var serverStarting = false
    private var hostingActivity: NSObjectProtocol?
    private var playingActivity: NSObjectProtocol?

    func applicationDidFinishLaunching(_ notification: Notification) {
        buildMenu()
        buildWindow()
        window.makeKeyAndOrderFront(nil)
        configureHub()
        loadGame()
        NSApp.activate(ignoringOtherApps: true)

        if defaults.bool(forKey: windowFullscreenKey) {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) { [weak self] in
                guard let self, !self.window.styleMask.contains(.fullScreen) else { return }
                self.window.toggleFullScreen(nil)
            }
        }
    }

    func applicationWillTerminate(_ notification: Notification) {
        saveWindowState()
        if let hostingActivity { ProcessInfo.processInfo.endActivity(hostingActivity) }
        if let playingActivity { ProcessInfo.processInfo.endActivity(playingActivity) }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        true
    }

    private func buildMenu() {
        let mainMenu = NSMenu()

        let appItem = NSMenuItem()
        mainMenu.addItem(appItem)
        let appMenu = NSMenu()
        appItem.submenu = appMenu
        appMenu.addItem(
            withTitle: "关于 掼蛋",
            action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)),
            keyEquivalent: ""
        )
        appMenu.addItem(.separator())
        appMenu.addItem(
            withTitle: "隐藏 掼蛋",
            action: #selector(NSApplication.hide(_:)),
            keyEquivalent: "h"
        )
        let hideOthers = appMenu.addItem(
            withTitle: "隐藏其他",
            action: #selector(NSApplication.hideOtherApplications(_:)),
            keyEquivalent: "h"
        )
        hideOthers.keyEquivalentModifierMask = [.command, .option]
        appMenu.addItem(
            withTitle: "显示全部",
            action: #selector(NSApplication.unhideAllApplications(_:)),
            keyEquivalent: ""
        )
        appMenu.addItem(.separator())
        appMenu.addItem(
            withTitle: "退出 掼蛋",
            action: #selector(NSApplication.terminate(_:)),
            keyEquivalent: "q"
        )

        let gameItem = NSMenuItem()
        mainMenu.addItem(gameItem)
        let gameMenu = NSMenu(title: "游戏")
        gameItem.submenu = gameMenu
        let fullscreen = gameMenu.addItem(
            withTitle: "进入全屏",
            action: #selector(toggleFullScreen(_:)),
            keyEquivalent: "f"
        )
        fullscreen.keyEquivalentModifierMask = [.command, .control]
        gameMenu.addItem(.separator())
        gameMenu.addItem(
            withTitle: "查看规则",
            action: #selector(showRules(_:)),
            keyEquivalent: "/"
        )
        gameMenu.addItem(
            withTitle: "重新载入",
            action: #selector(reloadGame(_:)),
            keyEquivalent: "r"
        )

        let windowItem = NSMenuItem()
        mainMenu.addItem(windowItem)
        let windowMenu = NSMenu(title: "窗口")
        windowItem.submenu = windowMenu
        windowMenu.addItem(
            withTitle: "最小化",
            action: #selector(NSWindow.performMiniaturize(_:)),
            keyEquivalent: "m"
        )
        windowMenu.addItem(
            withTitle: "缩放",
            action: #selector(NSWindow.performZoom(_:)),
            keyEquivalent: ""
        )
        NSApp.windowsMenu = windowMenu
        NSApp.mainMenu = mainMenu
    }

    private func savedWindowFrame() -> NSRect? {
        guard
            let data = defaults.dictionary(forKey: windowFrameKey),
            let x = (data["x"] as? NSNumber)?.doubleValue,
            let y = (data["y"] as? NSNumber)?.doubleValue,
            let width = (data["width"] as? NSNumber)?.doubleValue,
            let height = (data["height"] as? NSNumber)?.doubleValue,
            width > 200,
            height > 200
        else { return nil }
        return NSRect(x: x, y: y, width: width, height: height)
    }

    private func clampedWindowFrame(_ frame: NSRect, visible: NSRect) -> NSRect {
        var next = frame
        next.size.width = min(max(next.width, min(920, visible.width)), visible.width)
        next.size.height = min(max(next.height, min(560, visible.height)), visible.height)
        next.origin.x = min(max(next.minX, visible.minX), visible.maxX - next.width)
        next.origin.y = min(max(next.minY, visible.minY), visible.maxY - next.height)
        return next.integral
    }

    private func scheduleWindowStateSave() {
        pendingFrameSave?.cancel()
        let work = DispatchWorkItem { [weak self] in
            self?.saveWindowState()
        }
        pendingFrameSave = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.35, execute: work)
    }

    private func saveWindowState() {
        guard let window else { return }
        let fullscreen = window.styleMask.contains(.fullScreen)
        defaults.set(fullscreen, forKey: windowFullscreenKey)
        guard !fullscreen else { return }
        let frame = window.frame
        defaults.set(
            [
                "x": Double(frame.origin.x),
                "y": Double(frame.origin.y),
                "width": Double(frame.size.width),
                "height": Double(frame.size.height),
            ],
            forKey: windowFrameKey
        )
    }

    func windowDidResize(_ notification: Notification) {
        scheduleWindowStateSave()
    }

    func windowDidMove(_ notification: Notification) {
        scheduleWindowStateSave()
    }

    func windowDidEnterFullScreen(_ notification: Notification) {
        saveWindowState()
    }

    func windowDidExitFullScreen(_ notification: Notification) {
        saveWindowState()
    }

    func windowWillClose(_ notification: Notification) {
        saveWindowState()
    }

    private func buildWindow() {
        // Keep the table comfortable on a TV, but never open larger than the
        // user's current display (some MacBook scaling modes are quite small).
        let visible = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        let saved = savedWindowFrame()
        let target: NSRect
        if let saved {
            target = clampedWindowFrame(saved, visible: visible)
        } else {
            let width = min(1440, max(920, visible.width - 32))
            let height = min(900, max(560, visible.height - 56))
            target = NSRect(
                x: visible.midX - width / 2,
                y: visible.midY - height / 2,
                width: width,
                height: height
            ).integral
        }
        window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: target.width, height: target.height),
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.title = "掼蛋 · Guandan"
        window.titlebarAppearsTransparent = false
        window.titleVisibility = .visible
        window.backgroundColor = NSColor(calibratedRed: 0.012, green: 0.098, blue: 0.071, alpha: 1)
        window.minSize = NSSize(width: min(920, target.width), height: min(560, target.height))
        window.collectionBehavior = [.fullScreenPrimary]
        window.appearance = NSAppearance(named: .darkAqua)
        if saved == nil {
            window.center()
        } else {
            window.setFrame(target, display: false)
        }

        let configuration = WKWebViewConfiguration()
        configuration.preferences.setValue(true, forKey: "developerExtrasEnabled")
        configuration.mediaTypesRequiringUserActionForPlayback = []
        configuration.websiteDataStore = .default()
        let contentController = WKUserContentController()
        contentController.add(self, name: "guandan")
        if diagnosticsEnabled {
            // 排查问题时把网页里的 console 输出转到系统的日志里
            contentController.addUserScript(WKUserScript(
                source: """
                (function () {
                  const send = (level, args) => {
                    try {
                      const text = args.map((item) => {
                        if (typeof item === "string") return item;
                        try { return JSON.stringify(item); } catch (e) { return String(item); }
                      }).join(" ");
                      window.webkit.messageHandlers.guandan.postMessage({ type: "diag-log", level, text });
                    } catch (e) {}
                  };
                  for (const level of ["log", "info", "warn", "error"]) {
                    const original = console[level];
                    console[level] = function () {
                      send(level, Array.from(arguments));
                      original.apply(console, arguments);
                    };
                  }
                  window.addEventListener("error", (event) => send("error", [String(event.message), String(event.filename) + ":" + String(event.lineno)]));
                  window.addEventListener("unhandledrejection", (event) => send("error", ["没接住的异步错误", String((event.reason && event.reason.message) || event.reason)]));
                })();
                """,
                injectionTime: .atDocumentStart,
                forMainFrameOnly: true
            ))
        }
        configuration.userContentController = contentController

        let contentBounds = window.contentView?.bounds
            ?? NSRect(origin: .zero, size: NSSize(width: target.width, height: target.height))
        webView = WKWebView(frame: contentBounds, configuration: configuration)
        webView.autoresizingMask = [.width, .height]
        webView.navigationDelegate = self
        webView.uiDelegate = self
        // 牌桌由网页自己画不透明背景。这里保持不透明并使用同一底色，
        // 重绘时就不会透出容器层、看起来像整屏闪一下。
        webView.setValue(true, forKey: "drawsBackground")
        webView.underPageBackgroundColor = window.backgroundColor
        webView.allowsMagnification = false
        webView.allowsBackForwardNavigationGestures = false

        // Leave room for the traffic lights while keeping the felt edge-to-edge.
        let container = NSView(frame: contentBounds)
        container.autoresizingMask = [.width, .height]
        container.wantsLayer = true
        container.layer?.backgroundColor = window.backgroundColor.cgColor
        container.addSubview(webView)
        window.contentView = container
        window.delegate = self
    }

    private func loadGame() {
        guard
            let resourceURL = Bundle.main.resourceURL,
            let indexURL = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "web")
        else {
            let alert = NSAlert()
            alert.messageText = "游戏资源缺失"
            alert.informativeText = "没有找到内置的 web/index.html，请重新安装掼蛋。"
            alert.runModal()
            NSApp.terminate(nil)
            return
        }
        pageReady = false
        webView.loadFileURL(indexURL, allowingReadAccessTo: resourceURL)
    }

    private func configureHub() {
        hub.onControllersChanged = { [weak self] list in
            guard let self else { return }
            let payload: [[String: Any]] = list.map { snapshot in
                [
                    "index": snapshot.index,
                    "name": snapshot.name,
                    "short": snapshot.short,
                    "id": "\(snapshot.name)-\(snapshot.index)",
                ]
            }
            self.sendBridge(["type": "controllers", "controllers": payload])
        }
        hub.onAction = { [weak self] index, action in
            self?.sendBridge(["type": "action", "index": index, "action": action])
        }
        hub.onDebug = { message in
            #if DEBUG
            NSLog("[Guandan] %@", message)
            #endif
        }
    }

    private func sendBridge(_ payload: [String: Any]) {
        guard pageReady else {
            pendingControllerSync = true
            return
        }
        guard
            let data = try? JSONSerialization.data(withJSONObject: payload),
            let json = String(data: data, encoding: .utf8)
        else { return }
        let script = "window.GDControllerBridge && window.GDControllerBridge.receive(\(json));"
        webView.evaluateJavaScript(script, completionHandler: nil)
    }

    private func sendControllersNow() {
        let list = hub.currentSnapshots()
        let payload: [[String: Any]] = list.map { snapshot in
            [
                "index": snapshot.index,
                "name": snapshot.name,
                "short": snapshot.short,
                "id": "\(snapshot.name)-\(snapshot.index)",
            ]
        }
        sendBridge(["type": "controllers", "controllers": payload])
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        pageReady = true
        sendControllersNow()
        pendingControllerSync = false

        guard ProcessInfo.processInfo.environment["GUANDAN_DIAGNOSTICS"] == "1" else { return }
        let probe = """
        JSON.stringify({
          href: location.href,
          title: document.title,
          ready: document.readyState,
          active: document.querySelector('.screen.is-active')?.id || null,
          activeOpacity: document.querySelector('.screen.is-active')
            ? getComputedStyle(document.querySelector('.screen.is-active')).opacity : null,
          text: (document.body.innerText || '').replace(/\\s+/g, ' ').slice(0, 100),
          cards: document.querySelectorAll('.playing-card').length
        })
        """
        webView.evaluateJavaScript(probe) { result, error in
            NSLog("[Guandan] page probe: %@ %@", result as? String ?? "nil", error?.localizedDescription ?? "")
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) { [weak self] in
            self?.saveDiagnosticSnapshot("/tmp/guandan-webview.png")
        }
        if let flow = ProcessInfo.processInfo.environment["GUANDAN_DIAGNOSTICS_FLOW"] {
            runDiagnosticFlow(flow)
        }
    }

    private func saveDiagnosticSnapshot(_ path: String) {
        let probe = """
        JSON.stringify({
          active: document.querySelector('.screen.is-active')?.id || null,
          phase: window.__gd?.phase || null,
          cards: document.querySelectorAll('#big-hand .playing-card').length,
          openhands: !document.querySelector('#openhands-overlay')?.hidden,
          menu: !document.querySelector('#menu-overlay')?.hidden,
          rules: !document.querySelector('#rules-overlay')?.hidden,
          tribute: !document.querySelector('#tribute-overlay')?.hidden
        })
        """
        webView.evaluateJavaScript(probe) { result, error in
            NSLog("[Guandan] state before %@: %@ %@", path, result as? String ?? "nil", error?.localizedDescription ?? "")
        }
        let config = WKSnapshotConfiguration()
        webView.takeSnapshot(with: config) { image, error in
            guard
                let image,
                let tiff = image.tiffRepresentation,
                let bitmap = NSBitmapImageRep(data: tiff),
                let png = bitmap.representation(using: .png, properties: [:])
            else {
                NSLog("[Guandan] snapshot failed: %@", error?.localizedDescription ?? "no image")
                return
            }
            try? png.write(to: URL(fileURLWithPath: path))
            NSLog("[Guandan] snapshot saved: %@", path)
        }
    }

    private func runDiagnosticFlow(_ flow: String) {
        func clickScript(_ selector: String) -> String {
            "document.querySelector(\"\(selector)\")?.click();"
        }

        let steps: [(TimeInterval, String)]
        switch flow {
        case "game":
            steps = [
                (0.45, clickScript("#start-known-btn")),
                (2.30, "SNAP:/tmp/guandan-game.png"),
                (2.55, clickScript("#game-rules-btn")),
                (3.15, "SNAP:/tmp/guandan-rules.png"),
                (3.35, clickScript("#rules-close-btn")),
                (3.65, clickScript("#game-menu-btn")),
                (4.15, "SNAP:/tmp/guandan-menu.png"),
                (4.55, clickScript("#menu-resume-btn")),
                (4.95, "SNAP:/tmp/guandan-game-return.png"),
            ]
        case "solo", "party4":
            steps = [
                (0.40, clickScript("#start-known-btn")),
                (2.40, "SNAP:/tmp/guandan-solo.png"),
                (2.65, clickScript("#game-rules-btn")),
                (3.25, "SNAP:/tmp/guandan-solo-rules.png"),
            ]
        case "online":
            // 开房间、入座；等三个“手机”（另开的浏览器）坐进来再开局，然后托管，让整桌自己打
            let status = "window.__gdDebug.online.status()"
            let probe = "JSON.stringify({ status: \(status), text: (document.querySelector('.screen.is-active')?.innerText || '').replace(/\\s+/g, ' ').slice(0, 160) })"
            steps = [
                (0.45, clickScript("#start-online-btn")),
                (1.80, "(() => { const input = document.querySelector('#lobby-name'); input.value = '老张'; document.querySelector('#lobby-join-btn').click(); })()"),
                (3.20, "SNAP:/tmp/guandan-online.png"),
                (3.30, probe),
                (0, "WHEN \(status).humans === 4 THEN 0.3 document.querySelector('#lobby-start-btn').click();"),
                (0, "WHEN \(status).stage === 'playing' THEN 2.0 (() => { window.__gdDebug.online.act({ type: 'auto', value: true }); })()"),
                (0, "WHEN \(status).stage === 'playing' THEN 9.0 SNAP:/tmp/guandan-online-game.png"),
                (0, "WHEN \(status).stage === 'playing' THEN 9.1 \(probe)"),
                (0, "WHEN \(status).stage === 'roundOver' || \(status).stage === 'matchOver' THEN 1.0 SNAP:/tmp/guandan-online-result.png"),
                (0, "WHEN \(status).stage === 'roundOver' || \(status).stage === 'matchOver' THEN 1.1 \(probe)"),
            ]
        case "tribute":
            steps = [
                (0.45, clickScript("#start-known-btn")),
                (2.05, "window.__gdDebug && window.__gdDebug.forceHumanTribute();"),
                (2.65, "SNAP:/tmp/guandan-tribute.png"),
                (2.90, "document.querySelector('#tribute-hand .playing-card:not(.is-ineligible)')?.click();"),
                (3.25, "SNAP:/tmp/guandan-tribute-selected.png"),
                (3.50, clickScript("#tribute-confirm-btn")),
                (4.15, "SNAP:/tmp/guandan-tribute-done.png"),
            ]
        default:
            return
        }

        for (delay, step) in steps {
            DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in
                self?.runDiagnosticStep(step)
            }
        }
    }

    private func runDiagnosticStep(_ step: String) {
        if step.hasPrefix("SNAP:") {
            saveDiagnosticSnapshot(String(step.dropFirst(5)))
        } else if step.hasPrefix("WHEN ") {
            // WHEN <条件> THEN <几秒后> <动作>：每半秒看一次条件，成立后过一会儿再做动作（最多等十分钟：四个人都托管，一局也要好几分钟）
            let parts = step.dropFirst(5).components(separatedBy: " THEN ")
            guard parts.count == 2 else { return }
            let head = parts[1].split(separator: " ", maxSplits: 1).map(String.init)
            guard head.count == 2, let wait = Double(head[0]) else { return }
            var tries = 0
            weak let weakSelf = self
            func check() {
                guard let self = weakSelf else { return }
                tries += 1
                self.webView.evaluateJavaScript("Boolean(\(parts[0]))") { result, _ in
                    if (result as? Bool) == true {
                        DispatchQueue.main.asyncAfter(deadline: .now() + wait) { weakSelf?.runDiagnosticStep(head[1]) }
                    } else if tries < 1200 {
                        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { check() }
                    } else {
                        NSLog("[Guandan] diag step 等不下去了：%@", parts[0])
                    }
                }
            }
            check()
        } else if step.hasPrefix("JSON.stringify") {
            webView.evaluateJavaScript(step) { result, error in
                NSLog("[Guandan] diag probe: %@ %@", result as? String ?? "nil", error?.localizedDescription ?? "")
            }
        } else {
            webView.evaluateJavaScript(step) { _, error in
                if let error {
                    NSLog("[Guandan] diag step failed: %@", error.localizedDescription)
                }
            }
        }
    }

    func webView(
        _ webView: WKWebView,
        didFail navigation: WKNavigation!,
        withError error: Error
    ) {
        NSLog("[Guandan] navigation failed: %@", error.localizedDescription)
    }

    func webView(
        _ webView: WKWebView,
        didFailProvisionalNavigation navigation: WKNavigation!,
        withError error: Error
    ) {
        NSLog("[Guandan] provisional navigation failed: %@", error.localizedDescription)
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptAlertPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping () -> Void
    ) {
        let alert = NSAlert()
        alert.messageText = "掼蛋"
        alert.informativeText = message
        alert.runModal()
        completionHandler()
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        if let url = navigationAction.request.url, url.isFileURL {
            decisionHandler(.allow)
        } else if navigationAction.navigationType == .other {
            decisionHandler(.allow)
        } else {
            decisionHandler(.cancel)
        }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
        if type == "haptic" {
            let strong = body["strong"] as? Bool ?? false
            NSHapticFeedbackManager.defaultPerformer.perform(
                strong ? .levelChange : .alignment,
                performanceTime: .now
            )
        } else if type == "table-visible" {
            if body["visible"] as? Bool == true, playingActivity == nil {
                playingActivity = ProcessInfo.processInfo.beginActivity(
                    options: .idleSystemSleepDisabled, reason: "正在掼蛋牌桌上"
                )
            } else if body["visible"] as? Bool == false, let playingActivity {
                ProcessInfo.processInfo.endActivity(playingActivity)
                self.playingActivity = nil
            }
        } else if type == "rescan" {
            hub.rescan()
        } else if type == "open-bluetooth" {
            openBluetoothSettings()
        } else if type == "server-start" {
            startEmbeddedServer()
        } else if type == "diag-log" {
            guard diagnosticsEnabled else { return }
            NSLog("[Guandan] 网页[%@]：%@", body["level"] as? String ?? "?", body["text"] as? String ?? "")
        }
    }

    /** 网页要开联机房间（首页点“联机对局”）。开好后把端口和网址告诉它。 */
    private func startEmbeddedServer() {
        if let info = embeddedServer?.info {
            replyServerInfo(info)
            return
        }
        guard !serverStarting else { return }
        guard let webRoot = Bundle.main.resourceURL?.appendingPathComponent("web", isDirectory: true) else {
            sendBridge(["type": "server", "ok": false, "error": "找不到游戏文件，请重新安装掼蛋"])
            return
        }
        serverStarting = true
        // 启动要等监听器就绪，最多几秒钟：放到后台去做，窗口不卡
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            let saveURL = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first?
                .appendingPathComponent("Guandan", isDirectory: true)
                .appendingPathComponent("Room.json")
            let server = GDEmbeddedServer(webRoot: webRoot, saveURL: saveURL)
            do {
                let info = try server.start()
                DispatchQueue.main.async {
                    guard let self else { return }
                    self.serverStarting = false
                    self.embeddedServer = server
                    if self.hostingActivity == nil {
                        // 开着房间的时候别让电脑自己睡了，也别让系统给这个 App “打盹”
                        // （窗口在后台时定时器会被放慢，牌桌就走得磕磕绊绊），不然手机会连不上、觉得卡
                        self.hostingActivity = ProcessInfo.processInfo.beginActivity(
                            options: [.idleSystemSleepDisabled, .userInitiated],
                            reason: "正在开着掼蛋联机房间"
                        )
                    }
                    NSLog("[Guandan] 联机房间已开：端口 %d，房间号 %@，网址 %@", Int(info.port), info.code, info.urls.joined(separator: " "))
                    self.replyServerInfo(info)
                }
            } catch {
                DispatchQueue.main.async {
                    self?.serverStarting = false
                    NSLog("[Guandan] 联机房间没开成：%@", error.localizedDescription)
                    self?.sendBridge(["type": "server", "ok": false, "error": error.localizedDescription])
                }
            }
        }
    }

    private func replyServerInfo(_ info: GDEmbeddedServer.Info) {
        sendBridge([
            "type": "server",
            "ok": true,
            "port": Int(info.port),
            "addresses": info.addresses,
            "urls": info.urls,
            "code": info.code,
            "ownerKey": embeddedServer?.ownerKey ?? "",
        ])
    }

    private func openBluetoothSettings() {
        if let url = URL(string: "x-apple.systempreferences:com.apple.BluetoothSettings"),
           NSWorkspace.shared.open(url) {
            return
        }
        NSWorkspace.shared.open(URL(fileURLWithPath: "/System/Applications/System Settings.app"))
    }

    @objc private func toggleFullScreen(_ sender: Any?) {
        window.toggleFullScreen(sender)
    }

    @objc private func showRules(_ sender: Any?) {
        webView.evaluateJavaScript(
            "document.querySelector('#screen-game.is-active #game-rules-btn, #screen-home.is-active #home-rules-btn')?.click()",
            completionHandler: nil
        )
    }

    @objc private func reloadGame(_ sender: Any?) {
        pageReady = false
        webView.reload()
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
