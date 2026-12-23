import SwiftUI
import WebKit

/// One shot, won ball or skill to be shown as a film: the event and the last few movements that led to it.
struct FilmClip: Encodable, Identifiable {
    let event: MatchEvent
    let moves: [Movement]
    let kits: [String]
    /// Whether the move before the shot is shown too.
    let build: Bool
    var id: Int { event.id }

    /// Nil unless the movement of the shot itself is among `recent` (oldest first).
    init?(event: MatchEvent, recent: [Movement], kits: [String], build: Bool) {
        guard ["goal","ownGoal","save","miss","tackle","intercept"].contains(event.kind) || (event.kind == "carry" && event.trick != nil && event.b != nil),
              kits.count == 2, event.a != nil,
              // An own goal is nobody's shot: the ball simply ends in the net.
              let last = recent.lastIndex(where: {
                  switch event.kind {
                  case "ownGoal": return min($0.ballTo.x, 105-$0.ballTo.x) < 2
                  // The ball was with the man who lost it and ended with the one who won it.
                  case "tackle", "intercept": return $0.sourceID == event.b && $0.receiverID == event.a
                  // He keeps the ball all the way.
                  case "carry": return $0.sourceID == event.a && $0.receiverID == event.a
                  default: return $0.sourceID == event.a
                  }
              }) else { return nil }
        // Only a pass along the ground can be cut out by a sliding foot.
        if event.kind == "intercept", !(8...28).contains(hypot(recent[last].ballTo.x-recent[last].ballFrom.x, recent[last].ballTo.y-recent[last].ballFrom.y)) { return nil }
        // Only what follows on without a gap belongs to the move.
        var first = last
        while first > 0, last-first < 3, recent[first].begin-recent[first-1].end < 0.5 { first -= 1 }
        self.event = event
        self.moves = Array(recent[first...last])
        self.kits = kits
        self.build = build
    }
}

/// Plays the films. The page, the models and the code are files in the app; nothing is loaded
/// from the network. One stage belongs to one match screen and keeps its page warm.
@MainActor final class FilmStage: ObservableObject {
    @Published private(set) var clip: FilmClip?
    /// The film is on screen (its first picture has been drawn).
    @Published private(set) var showing = false
    /// A corner picture beside the running match, on the side away from the ball.
    @Published private(set) var small = false
    private(set) var left = false
    @Published private(set) var web: WKWebView?
    private var ready = false
    private var recent: [Movement] = []
    private var limit: Task<Void, Never>?

    func prepare() {
        guard web == nil, !Guide.isTesting, Bundle.main.url(forResource: "Film", withExtension: nil) != nil else { return }
        let configuration = WKWebViewConfiguration()
        configuration.setURLSchemeHandler(FilmFiles(), forURLScheme: FilmFiles.scheme)
        configuration.userContentController.add(FilmMessages { [weak self] in self?.receive($0) }, name: "film")
        configuration.websiteDataStore = .nonPersistent()
        let view = WKWebView(frame: .zero, configuration: configuration)
        view.isOpaque = false
        view.backgroundColor = .black
        view.scrollView.isScrollEnabled = false
        view.isUserInteractionEnabled = false
        view.accessibilityElementsHidden = true
        view.load(URLRequest(url: URL(string: "\(FilmFiles.scheme)://app/index.html")!))
        web = view
    }
    func note(_ movement: Movement) {
        if let last = recent.last {
            if last.begin == movement.begin { return }
            if last.begin > movement.begin { recent = [] }
        }
        recent.append(movement)
        if recent.count > 6 { recent.removeFirst(recent.count-6) }
    }
    /// Shows the shot if its movement was seen and the page is ready; otherwise nothing happens.
    @discardableResult func show(_ event: MatchEvent, kits: [String], build: Bool, small: Bool = false, moves: [Movement]? = nil) -> Bool {
        guard ready, clip == nil, let web,
              let next = FilmClip(event: event, recent: moves ?? recent, kits: kits, build: build),
              let data = try? JSONEncoder().encode(next), let json = String(data: data, encoding: .utf8) else { return false }
        self.small = small
        left = (next.moves.last?.ballTo.x ?? 0) > 52.5
        clip = next
        web.evaluateJavaScript("film.play(\(json));0")
        limit?.cancel()
        limit = Task { [weak self] in
            // A page that stalls never holds up the match.
            do { try await Task.sleep(for: .seconds(4)) } catch { return }
            guard let self else { return }
            if !self.showing { self.stop(); return }
            do { try await Task.sleep(for: .seconds(30)) } catch { return }
            self.stop()
        }
        return true
    }
    /// Play is on again: a film that fills the pitch goes on in the corner, so nothing live is hidden.
    func shrink() {
        if clip != nil, !small { small = true }
    }
    func stop() {
        limit?.cancel()
        guard clip != nil else { return }
        clip = nil
        showing = false
        web?.evaluateJavaScript("film.stop();0")
    }
    func close() {
        stop()
        ready = false
        web?.stopLoading()
        web = nil
    }
    private func receive(_ message: String) {
        switch message {
        case "ready": ready = true
        case "started": if clip != nil { showing = true }
        case "ended": stop()
        default: close()
        }
    }
}

/// What has been learned since this app was built: data for the films, never code. The page looks for it
/// under learned/ when it opens; what is missing or does not pass its checks is replaced by the bundled files.
enum LearnedFilm {
    /// File names and the most bytes each may have.
    static let files = ["body.json": 8_000_000, "moves.bin": 12_000_000]
    static var folder: URL { URL.applicationSupportDirectory.appendingPathComponent("LearnedFilm", isDirectory: true) }

    static func version(_ name: String) -> Int { UserDefaults.standard.integer(forKey: "film.\(name)") }
    /// Data whose hash has been verified. An empty file takes the learned one away again.
    static func store(_ data: Data, name: String, version: Int) throws {
        guard let most = files[name], data.count <= most else { throw GameError.message("film") }
        let url = folder.appendingPathComponent(name)
        if data.isEmpty {
            if FileManager.default.fileExists(atPath: url.path) { try FileManager.default.removeItem(at: url) }
        } else {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try data.write(to: url, options: .atomic)
        }
        UserDefaults.standard.set(version, forKey: "film.\(name)")
    }
    static func read(_ name: String) -> Data? {
        guard files[name] != nil else { return nil }
        return try? Data(contentsOf: folder.appendingPathComponent(name))
    }
}

/// The page's own files, read from the app; learned/… are the downloaded ones.
private final class FilmFiles: NSObject, WKURLSchemeHandler {
    static let scheme = "touchline-film"
    private static let types = ["html":"text/html","js":"text/javascript","glb":"model/gltf-binary","bin":"application/octet-stream",
                                "webp":"image/webp","json":"application/json"]

    func webView(_ webView: WKWebView, start task: any WKURLSchemeTask) {
        guard let url = task.request.url, let folder = Bundle.main.url(forResource: "Film", withExtension: nil),
              let type = Self.types[url.pathExtension], !url.pathComponents.contains(".."),
              let data = url.path.hasPrefix("/learned/") ? LearnedFilm.read(url.lastPathComponent)
                : try? Data(contentsOf: folder.appendingPathComponent(url.path)),
              let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1",
                                             headerFields: ["Content-Type": type, "Content-Length": String(data.count)]) else {
            task.didFailWithError(URLError(.fileDoesNotExist))
            return
        }
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }
    func webView(_ webView: WKWebView, stop task: any WKURLSchemeTask) {}
}

private final class FilmMessages: NSObject, WKScriptMessageHandler {
    private let receive: @MainActor (String) -> Void
    init(_ receive: @escaping @MainActor (String) -> Void) { self.receive = receive }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        if let text = message.body as? String { receive(text) }
    }
}

private struct FilmPage: UIViewRepresentable {
    let web: WKWebView
    func makeUIView(context: Context) -> WKWebView { web }
    func updateUIView(_ view: WKWebView, context: Context) {}
}

/// Lays the film over a pitch: the whole of it, or a corner while the match goes on beside it.
struct FilmOverlay: ViewModifier {
    @ObservedObject var stage: FilmStage
    @EnvironmentObject private var league: LeagueStore

    func body(content: Content) -> some View {
        content
            .overlay {
                if let web = stage.web {
                    GeometryReader { area in
                        // The page keeps its place, unseen, while there is nothing to show.
                        FilmPage(web: web)
                            .overlay(alignment: .topLeading) {
                                Label(league.tr("回放","Replay","リプレイ"), systemImage: "play.rectangle.fill").modifier(FilmTag())
                            }
                            .overlay(alignment: .bottomTrailing) {
                                if !stage.small { Text(league.tr("跳过","Skip","スキップ")).modifier(FilmTag()) }
                            }
                            .clipShape(RoundedRectangle(cornerRadius: 12))
                            .overlay { if stage.small { RoundedRectangle(cornerRadius: 12).strokeBorder(.white.opacity(0.7), lineWidth: 1.5) } }
                            .contentShape(Rectangle())
                            .onTapGesture { stage.stop() }
                            .frame(width: area.size.width*(stage.small ? 0.52 : 1), height: area.size.height*(stage.small ? 0.52 : 1))
                            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: stage.left ? .topLeading : .topTrailing)
                    }
                    .opacity(stage.showing ? 1 : 0)
                    .allowsHitTesting(stage.showing)
                    .animation(.easeInOut(duration: 0.25), value: stage.showing)
                    .animation(.easeInOut(duration: 0.25), value: stage.small)
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel(league.tr("跳过","Skip","スキップ"))
                    .accessibilityAddTraits(.isButton)
                    .accessibilityAction { stage.stop() }
                    .accessibilityHidden(!stage.showing)
                }
            }
            .onReceive(NotificationCenter.default.publisher(for: UIApplication.didReceiveMemoryWarningNotification)) { _ in stage.close() }
            .onDisappear { stage.close() }
    }
}

private struct FilmTag: ViewModifier {
    func body(content: Content) -> some View {
        content.font(.caption.bold()).foregroundStyle(.white).padding(.horizontal, 9).padding(.vertical, 5)
            .background(.black.opacity(0.45), in: Capsule()).padding(7)
    }
}
