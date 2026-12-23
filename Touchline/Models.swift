import Foundation
import SwiftUI

typealias Payload = [String: Any]

enum GameError: LocalizedError {
    case message(String)
    var errorDescription: String? { if case .message(let message) = self { return message }; return nil }
}
enum Language: String, CaseIterable {
    case system, zh = "zh-Hans", zhHant = "zh-Hant", en, ja, fr, de, es, it, pt, ko

    static func preference(stored:String?) -> Language {
        if stored == "zh" { return .zh } // Build 2's explicit Chinese preference.
        return stored.flatMap(Language.init(rawValue:)) ?? .system
    }
    private static func supported(_ identifier:String) -> Language? {
        let tags=identifier.replacingOccurrences(of:"_",with:"-").lowercased().split(separator:"-")
        switch tags.first {
        case "zh":
            if tags.contains("hans") { return .zh }
            if tags.contains("hant") { return .zhHant }
            return tags.contains(where:{["tw","hk","mo"].contains($0)}) ? .zhHant : .zh
        case "ja": return .ja
        case "en": return .en
        case "fr": return .fr
        case "de": return .de
        case "es": return .es
        case "it": return .it
        case "pt": return .pt
        case "ko": return .ko
        default: return nil
        }
    }
    /// Interface text in these languages comes from ui-translations.json, keyed by the English text.
    /// Player and club names stay in their English (Latin-script) form.
    var usesCatalog: Bool { [.fr,.de,.es,.it,.pt,.ko].contains(resolved) }
    /// The picker's label for a language, in that language.
    var nativeName: String {
        switch self {
        case .system, .en: return "English"
        case .zh: return "简体中文"
        case .zhHant: return "繁體中文"
        case .ja: return "日本語"
        case .fr: return "Français"
        case .de: return "Deutsch"
        case .es: return "Español"
        case .it: return "Italiano"
        case .pt: return "Português"
        case .ko: return "한국어"
        }
    }
    /// League place as an ordinal ("3e", "3.", "3.º", "3º", "3위") for the catalog languages.
    func ordinal(_ n:Int) -> String? {
        switch resolved {
        case .fr: return n == 1 ? "1er" : "\(n)e"
        case .de: return "\(n)."
        case .es: return "\(n).º"
        case .it, .pt: return "\(n)º"
        case .ko: return "\(n)위"
        default: return nil
        }
    }
    func resolve(preferred:[String]) -> Language {
        guard self == .system else { return self }
        return preferred.lazy.compactMap(Self.supported).first ?? .en
    }
    var resolved: Language { self == .system ? resolve(preferred:Locale.preferredLanguages) : self }
    func text(_ zh: String, _ en: String, _ ja: String) -> String {
        switch resolved {
        case .zh: return zh
        case .zhHant: return ChineseScript.traditional.convert(zh)
        case .ja: return ja
        case .fr, .de, .es, .it, .pt, .ko: return UICatalog.translate(en,resolved)
        default: return en
        }
    }
    func formattingLocale(preferred:[String],current:Locale) -> Locale {
        guard self == .system else { return Locale(identifier:rawValue) }
        let language=resolve(preferred:preferred)
        if Self.supported(current.identifier) == language { return current }
        if let tag=preferred.first(where:{Self.supported($0)==language}) { return Locale(identifier:tag) }
        return Locale(identifier:language.rawValue)
    }
    var locale: Locale {
        self == .system ? formattingLocale(preferred:Locale.preferredLanguages,current:.autoupdatingCurrent)
                        : Locale(identifier:rawValue)
    }
    func kickoffLabel(_ timestamp:Double) -> String {
        Date(timeIntervalSince1970:timestamp).formatted(Date.FormatStyle(date:.abbreviated,time:.shortened).locale(locale))
    }
}
// Apple's ICU transliterators also cover legacy records and newly downloaded generic zh labels.
// Cache repeated list rows and commentary phrases, with a bound for numbers and interpolated names.
private enum ChineseScript {
    case simplified, traditional
    private static let hans=NSCache<NSString,NSString>()
    private static let hant=NSCache<NSString,NSString>()
    private static let configure:Void = { hans.countLimit=2048; hant.countLimit=2048 }()

    func convert(_ input:String)->String {
        guard !input.isEmpty else { return input }
        _ = Self.configure
        let cache=self == .traditional ? Self.hant : Self.hans
        if let hit=cache.object(forKey:input as NSString) { return hit as String }
        let transform=StringTransform(rawValue:self == .traditional ? "Simplified-Traditional":"Traditional-Simplified")
        let value=input.applyingTransform(transform,reverse:false) ?? input
        cache.setObject(value as NSString,forKey:input as NSString)
        return value
    }
}
/// Interface text for French, German, Spanish, Italian, Portuguese and Korean.
/// Tools/ui-strings.mjs collects the English argument of every language.text/l.tr call and
/// Tools/ui-translations.tsv holds its translations; the build step writes ui-translations.json.
/// Keys with "{0}", "{1}" … stand for Swift interpolations, so "Matchday \(n)" arrives here as
/// "Matchday 7" and is matched against the template "Matchday {0}". Unknown text stays English.
enum UICatalog {
    private struct Template {
        let regex: NSRegularExpression
        let anchor: String
        let values: [String]
    }
    private struct Table {
        var languages: [Language] = []
        var exact: [String:[String]] = [:]
        var templates: [Template] = []
    }
    private static let table: Table = {
        guard let url=Bundle.main.url(forResource:"ui-translations",withExtension:"json"),
              let data=try? Data(contentsOf:url),
              let root=try? JSONSerialization.jsonObject(with:data) as? [String:Any],
              let codes=root["languages"] as? [String],
              let strings=root["strings"] as? [String:[String]] else { return Table() }
        var table=Table()
        table.languages=codes.compactMap(Language.init(rawValue:))
        let placeholder=try? NSRegularExpression(pattern:"\\{(\\d+)\\}")
        var templates:[(length:Int,key:String,template:Template)]=[]
        for (key,values) in strings {
            let unescaped={(text:String) in text.replacingOccurrences(of:"{{",with:"{").replacingOccurrences(of:"}}",with:"}")}
            let range=NSRange(key.startIndex..., in:key)
            guard let placeholder,placeholder.firstMatch(in:key,range:range) != nil else {
                table.exact[unescaped(key)]=values; continue
            }
            // Literal pieces between placeholders; the longest one is a cheap pre-filter.
            var pattern="^", literals:[String]=[], last=key.startIndex
            for match in placeholder.matches(in:key,range:range) {
                guard let whole=Range(match.range,in:key) else { continue }
                let literal=unescaped(String(key[last..<whole.lowerBound]))
                literals.append(literal)
                pattern+=NSRegularExpression.escapedPattern(for:literal)+"(.*?)"
                last=whole.upperBound
            }
            let tail=unescaped(String(key[last...]))
            literals.append(tail)
            pattern+=NSRegularExpression.escapedPattern(for:tail)+"$"
            guard let regex=try? NSRegularExpression(pattern:pattern,options:[.dotMatchesLineSeparators]) else { continue }
            let length=literals.reduce(0){$0+$1.count}
            templates.append((length,key,Template(regex:regex,anchor:literals.max(by:{$0.count<$1.count}) ?? "",values:values)))
        }
        // Most specific first: "{0} sets up {1}, who scores with {2}!" before "{0} scores with {1}!".
        table.templates=templates.sorted{$0.length != $1.length ? $0.length > $1.length : $0.key < $1.key}.map(\.template)
        return table
    }()
    private static let cache=NSCache<NSString,NSString>()
    private static let configure:Void = { cache.countLimit=4096 }()

    static func exact(_ english:String,_ language:Language) -> String? {
        guard let column=table.languages.firstIndex(of:language) else { return nil }
        return table.exact[english].flatMap { column < $0.count ? $0[column] : nil }
    }
    static func translate(_ english:String,_ language:Language) -> String {
        guard !english.isEmpty, let column=table.languages.firstIndex(of:language) else { return english }
        if let hit=table.exact[english], column < hit.count { return hit[column] }
        _ = configure
        let cacheKey="\(language.rawValue)|\(english)" as NSString
        if let hit=cache.object(forKey:cacheKey) { return hit as String }
        var result=english
        let range=NSRange(english.startIndex..., in:english)
        for template in table.templates where column < template.values.count {
            if !template.anchor.isEmpty && !english.contains(template.anchor) { continue }
            guard let match=template.regex.firstMatch(in:english,range:range) else { continue }
            var output=template.values[column]
            // Fill from the highest index down so "{1}" is not touched by "{10}".
            for index in stride(from:match.numberOfRanges-1,through:1,by:-1) {
                let value=Range(match.range(at:index),in:english).map{String(english[$0])} ?? ""
                output=output.replacingOccurrences(of:"{\(index-1)}",with:value)
            }
            result=output.replacingOccurrences(of:"{{",with:"{").replacingOccurrences(of:"}}",with:"}")
            break
        }
        cache.setObject(result as NSString,forKey:cacheKey)
        return result
    }
}
protocol Named {
    var id: String { get }
    var en: String { get }
    var zh: String? { get }
    var zhHant: String? { get }
    var ja: String? { get }
}
extension Named {
    var zhHant: String? { nil }
    func name(_ l: Language) -> String {
        func usable(_ value:String?)->String? {
            value.flatMap { $0.allSatisfy(\.isWhitespace) ? nil : $0 }
        }
        switch l.resolved {
        case .zh:
            if let verified = MainlandPlayerNames.byID[id] ?? MainlandLeagueNames.byID[id] { return verified }
            return (usable(zh) ?? usable(zhHant)).map(ChineseScript.simplified.convert) ?? en
        case .zhHant:
            if let regional=usable(zhHant) { return regional }
            // Existing installations can open an old report or match draft without refreshing the roster.
            if id.hasPrefix("Q"),let regional=BundledTraditionalNames.byID[id] { return regional }
            return usable(zh).map(ChineseScript.traditional.convert) ?? en
        case .ja: return usable(ja) ?? en
        case .fr, .de, .es, .it, .pt, .ko:
            // Position names are interface text; people and clubs keep their own names.
            return self is PlayerPosition ? UICatalog.exact(en,l.resolved) ?? en : en
        default: return en
        }
    }
    func matchesName(_ query:String)->Bool {
        if query.isEmpty { return true }
        if [en,zh,zhHant,ja].compactMap({$0}).contains(where:{$0.localizedCaseInsensitiveContains(query)}) { return true }
        guard query.unicodeScalars.contains(where:{(0x3400...0x9FFF).contains($0.value)}) else { return false }
        return name(.zh).localizedCaseInsensitiveContains(ChineseScript.simplified.convert(query))
            || name(.zhHant).localizedCaseInsensitiveContains(ChineseScript.traditional.convert(query))
    }
}
// A script conversion cannot turn a regional transliteration into a mainland football name.
// Resolve by Wikidata person ID at display time so cached rosters, commentary and old reports
// all use the same verified name, even offline or after a refresh returns a generic zh label.
private enum MainlandPlayerNames {
    // AC Milan's Chinese and English 2026/27 first-team profiles, checked 2026-12-02.
    // https://www.acmilan.com/cn/teams/men-first-team
    // https://www.acmilan.com/en/teams/men-first-team
    static let byID: [String: String] = [
        "Q4201935": "彼得罗·泰拉恰诺",
        "Q20994068": "佩尔维斯·埃斯图皮尼安",
        "Q108200391": "科尼·德温特",
        "Q18616995": "鲁本·洛夫图斯-奇克",
        "Q60621615": "贡萨洛·拉莫斯",
        "Q22279773": "克里斯蒂安·普利西奇",
        "Q18962": "阿德里安·拉比奥",
        "Q139829416": "桑孔·迪亚瓦拉",
        "Q483837": "卢卡·莫德里奇",
        "Q17274709": "麦克·迈尼昂",
        "Q57017297": "塞缪尔·丘库埃泽",
        "Q110616805": "迭戈·莫雷拉",
        "Q24068577": "菲卡约·托莫里",
        "Q135528882": "克里斯蒂安·科莫托",
        "Q98816361": "阿尔东·亚沙里",
        "Q61899299": "斯特拉希尼亚·帕夫洛维奇",
        "Q122789756": "大卫·巴特萨吉",
        "Q109255453": "马里奥·希拉",
        "Q137179503": "瓦列里·伊万诺夫·弗拉基米罗夫",
        "Q110137666": "菲利波·泰拉恰诺",
        "Q37893002": "马特奥·加比亚",
        "Q49166190": "阿莱克斯·萨勒马科尔斯",
        "Q124880786": "阿尔法乔·西塞",
        "Q117263625": "弗朗切斯科·卡玛尔达",
        "Q99304192": "尤纳斯·穆萨",
        "Q130316144": "洛伦佐·托里亚尼",
        // Joined after the 2026-12-02 check; the Wikidata label is the Hong Kong "赫捷臣".
        "Q111145131": "奥马里·哈钦森"
    ]
}
private enum BundledTraditionalNames {
    private struct Row:Decodable { let id:String; let zhHant:String? }
    private struct Roster:Decodable { let players:[Row] }
    static let byID:[String:String] = {
        guard let raw=try? Runtime.resource("season","json"),
              let roster=try? JSONDecoder().decode(Roster.self,from:Data(raw.utf8)) else { return [:] }
        var labels=[String:String]()
        for row in roster.players { if let name=row.zhHant { labels[row.id]=name } }
        return labels
    }()
}
struct Club: Codable, Identifiable, Named {
    let id, en, official, homeKit, awayKit: String
    let zh, ja: String?
    let aliases: [String]
}
struct PlayerCountry: Codable, Equatable {
    let iso2: String?
    let name: String
    var qid, zh, ja: String?

    func display(_ language: Language) -> String {
        // Some Wikidata place labels exist only in Traditional script.
        let chinese = language.resolved == .zh ? ChineseScript.simplified.convert(zh ?? "") : zh ?? ""
        // Catalog languages take the system's country name for the ISO code below.
        let translated = language.usesCatalog ? "" : language.text(chinese, name, ja ?? "")
        if !translated.isEmpty { return translated }
        if let iso2,let local=language.locale.localizedString(forRegionCode:iso2) {
            // A provider may pair a football nation with its sovereign state's ISO code.
            let canonical=Locale(identifier:"en").localizedString(forRegionCode:iso2)
            if name==iso2 || canonical?.caseInsensitiveCompare(name) == .orderedSame {return local}
        }
        return name
    }
}
struct CountryEvidence: Codable {
    var citizenships: [PlayerCountry] = []
    var sportCountries: [PlayerCountry] = []
}
struct PlayerBiographies: Decodable {
    struct Entry: Decodable {
        let heightCm: Int?
        let foot, footSource, birthplace: String?
        let citizenships, sportCountries: [String]?
    }
    let byPlayer: [String:Entry]
    let labels: [String:PlayerCountry]

    static let bundled: PlayerBiographies? = {
        guard let url=Bundle.main.url(forResource:"player-biographies",withExtension:"json"),
              let data=try? Data(contentsOf:url) else {return nil}
        return try? JSONDecoder().decode(PlayerBiographies.self,from:data)
    }()
}
struct PlayerPosition: Codable, Named, Identifiable {
    let id, en: String
    var zh, ja, slot: String?
    var isGeneral: Bool {["Q201330","Q336286","Q193592","Q280658"].contains(id)}
}
extension PlayerPosition {
    /// A lineup slot code (CB, LB, DM, LW, ST, ...) as a named position.
    static func slot(_ code:String)->PlayerPosition? {
        let names:[String:(String,String,String)]=[
            "GK":("Goalkeeper","门将","ゴールキーパー"),"CB":("Centre-back","中后卫","センターバック"),
            "LB":("Left-back","左后卫","左サイドバック"),"RB":("Right-back","右后卫","右サイドバック"),
            "LWB":("Left wing-back","左翼卫","左ウイングバック"),"RWB":("Right wing-back","右翼卫","右ウイングバック"),
            "FB":("Full-back","边后卫","サイドバック"),"DM":("Defensive midfielder","防守型中场","守備的ミッドフィールダー"),
            "CM":("Central midfielder","中前卫","セントラルミッドフィールダー"),"LM":("Left midfielder","左前卫","左サイドハーフ"),
            "RM":("Right midfielder","右前卫","右サイドハーフ"),"WM":("Wide midfielder","边前卫","サイドハーフ"),
            "AM":("Attacking midfielder","前腰","攻撃的ミッドフィールダー"),"LW":("Left winger","左边锋","左ウイング"),
            "RW":("Right winger","右边锋","右ウイング"),"W":("Winger","边锋","ウイング"),
            "ST":("Striker","中锋","ストライカー"),"CF":("Centre-forward","中锋","センターフォワード")]
        guard let n=names[code] else {return nil}
        // The engine's formation board names a striker CF and has no wing-back slot.
        let board=["ST":"CF","LWB":"LB","RWB":"RB"][code] ?? code
        return PlayerPosition(id:"slot:"+code,en:n.0,zh:n.1,ja:n.2,slot:board)
    }
}
struct PositionCatalog: Decodable {
    let catalog: [String:PlayerPosition]
    let byPlayer: [String:[String]]
    static let bundled: PositionCatalog? = {
        guard let text=try? Runtime.resource("player-positions","json") else{return nil}
        return try? JSONDecoder().decode(PositionCatalog.self,from:Data(text.utf8))
    }()
    func evidence(_ ids:[String])->[PlayerPosition] {
        Set(ids).compactMap{catalog[$0]}.sorted{a,b in
            if a.isGeneral != b.isGeneral {return !a.isGeneral}
            if (a.slot == nil) != (b.slot == nil) {return a.slot != nil}
            return a.id<b.id
        }
    }
}
struct PlayerProfile: Codable {
    struct Attributes: Codable { let passing, finishing, ballWinning, goalkeeping: Double? }
    var estimatedFrom: String?
    struct Dynamic: Codable { let form, workload: Double? }
    struct Style: Codable { let shooting, discipline: Double? }
    struct Personality: Codable { let shotSelection, challenges: String? }
    struct Trait: Codable, Identifiable {
        let kind, direction: String
        let rate, baseline: Double
        let minutes: Int
        var referenceSource: String?
        var id: String { kind }

        func referenceLabel(_ language:Language,position:String)->String {
            switch referenceSource {
            case "league": return language.text("本季\(position)参考","\(position) reference this season","今季の\(position)基準")
            case "historical": return language.text("2017/18 \(position)参考","2017/18 \(position) reference","2017/18の\(position)基準")
            default: return language.text("\(position)参考","\(position) reference","\(position)基準")
            }
        }

        func title(_ language: Language) -> String? {
            PlayingTendency(kind:kind,direction:direction).title(language)
        }
    }
    struct PlayingTendency: Codable {
        let kind,direction: String
        func title(_ language: Language) -> String? {
            let action: (zh:String,en:String,ja:String)
            switch kind {
            case "shotVolume": action=("射门","Shot attempts","シュート")
            case "passInvolvement": action=("成功传球","Completed passes","パス成功本数")
            case "dribbleFrequency": action=("过人尝试","Take-on attempts","ドリブル突破の試行")
            case "longDistribution": action=("长传尝试","Long passes attempted","ロングパスの試行")
            case "crossing": action=("传中尝试","Crosses attempted","クロスの試行")
            case "chanceCreation": action=("关键传球","Key passes","キーパス")
            case "interceptionFrequency": action=("传球拦截","Pass interceptions","パスカット")
            default: return nil
            }
            switch direction {
            case "high": return language.text(action.zh+"较多","More "+action.en.lowercased(),action.ja+"が多い")
            case "low": return language.text(action.zh+"较少","Fewer "+action.en.lowercased(),action.ja+"が少ない")
            case "typical": return language.text(action.zh,action.en,action.ja)
            default: return nil
            }
        }
    }
    let attributes: Attributes
    let dynamic: Dynamic
    let style: Style
    var personality: Personality?
    var traits: [Trait]?

    func standout(_ language: Language) -> String? {
        // The model orders these by the strength of the observed difference after shrinkage.
        traits?.lazy.filter{$0.direction=="high" || $0.direction=="low"}.compactMap{$0.title(language)}.first
    }
}
struct RecordedAppearance: Codable, Equatable {
    let kickoff, minutes: Double
    var fixtureID, club: String?
}
struct FitnessProfile: Decodable {
    let ageYears: Int?
    let minutes7d, hoursSinceKickoff, estimatedReadiness: Double?
    let observedGames: Int?
}
struct LineupReadiness: Decodable {
    let score, observedGames: Int
    let expectedGames: Int?

    func label(_ language:Language)->String {
        let fitness=language.text("体能","Fitness","体力")+" \(score)"
        guard let expectedGames,observedGames<expectedGames else{return fitness}
        return fitness+" · "+language.text("已知 \(observedGames)/\(expectedGames) 场",
                                           "\(observedGames)/\(expectedGames) matches recorded",
                                           "\(expectedGames)試合中\(observedGames)試合を記録")
    }
}
struct LineupFitnessInput: Encodable, Equatable {
    let id, role: String
    let birthDate: String?
    let recentAppearances: [RecordedAppearance]?
    let recentAppearanceFixtures: Int?
    let simulatedAppearances: [RecordedAppearance]?

    init(_ player: Player) {
        id=player.id; role=player.role; birthDate=player.birthDate
        recentAppearances=player.recentAppearances
        recentAppearanceFixtures=player.recentAppearanceFixtures
        simulatedAppearances=player.simulatedAppearances
    }
}
enum DataUpdateChannel: String, CaseIterable {
    case cached, openfootball, calendar, roster, wikidata, sportmonks, openData
}

struct Player: Codable, Identifiable, Named {
    let id, club, en: String
    /// GK, DF, MF or FW; "UNK" until a source names it (see LeagueStore.mergeBiographies).
    var role: String
    /// "wikipedia" for a player the open squad file misses and the club season page lists.
    var listedBy: String?
    var zh, ja, original, qid, source, revision, reason: String?
    var zhHant: String?
    var availability: String
    var number, providerID: Int?
    var stats: [String: Double]
    var traitReference: [String: Double]?
    var recent: [String: Double]?
    var statsCovered: Bool?
    var availabilityUpdatedAt: Double?
    var countries: CountryEvidence?
    var positionEvidence: [PlayerPosition]?
    var providerPosition: PlayerPosition?
    var providerNationality: PlayerCountry?
    var profile: PlayerProfile?
    var birthDate, providerBirthDate, wikidataBirthDate: String?
    var recentAppearances: [RecordedAppearance]?
    var recentAppearanceFixtures: Int?
    var recentAppearanceScope: String?
    var publicStats: PublicPlayerStats?
    var ratings: PlayerRating?
    /// Carried over from earlier fixtures of the simulated season (Engine.seasonConsequences):
    /// "injured" or "suspended", with the return time or the matches still to serve.
    var seasonAbsence: String?
    var absentUntil: Double?
    var bannedMatches: Int?
    var seasonYellows: Int?
    var simulatedAppearances: [RecordedAppearance]?
}
/// Touchline's own rating of a player (Tools/player-ratings.mjs): an overall score out
/// of 100 and detailed attributes, rebuilt from public sources and downloaded with the
/// match model. `measured` lists the attributes the sources measure; the others are estimates.
struct PlayerRating: Codable, Equatable {
    var overall: Int
    var group: String
    var attrs: [String: Int]
    var personality: [String: Int]?
    /// Hidden attributes (consistency, big matches, versatility, ...); `hiddenMeasured`
    /// lists those that rest on evidence rather than estimate.
    var hidden: [String: Int]?
    var hiddenMeasured: [String]?
    var specialties: [String]?
    var captain: Bool?
    var captainEstimated: Bool?
    var measured: [String]?
    var confidence: Double?
    var engine: [String: Double]
    var version: Int?
    /// Plain facts gathered with the ratings for every registered player, so the
    /// player page is complete where Wikidata has gaps (Tools/build-player-ratings.mjs).
    var profile: RatingProfile?
}
struct RatingProfile: Codable, Equatable {
    var positions: [String]?
    var foot: String?
    /// Use of the weaker foot, 1–5.
    var weakFoot: Int?
    var heightCm: Int?
    var birthDate: String?
    var country: PlayerCountry?
    var number: Int?
    var contractEnd: String?
    /// This season's statistics as percentiles among players of the same line, 0–100, higher is better.
    var percentiles: [String: Int]?
}
/// Real injuries and suspensions (Models/availability.json, Tools/build-availability.mjs).
struct AvailabilityFile: Codable {
    struct Entry: Codable { let status: String; let until: String?; let sources: [String]? }
    let format: Int
    let version: Int
    let generatedAt: String
    let players: [String: Entry]
}
/// Ratings of real matches out of 10 (Models/match-ratings.json, Tools/build-match-ratings.mjs):
/// fixture id, club id, player id. The club is the player's club on the day.
struct MatchRatingsFile: Codable {
    let format: Int
    let version: Int
    let fixtures: [String: [String: [String: Double]]]
}
struct PlayerRatingsFile: Codable {
    let format: Int
    let version: Int
    let players: [String: PlayerRating]
}
/// Season totals from public Wikipedia season articles, refreshed on the device.
struct PublicPlayerStats: Codable, Equatable {
    var source: String
    var season: Int?
    var minutes: Double
    var minutesEstimated: Bool?
    var games, starts, goals, assists, conceded, yellow, red: Double?
    var involvement: Double?
}
struct Fixture: Codable, Identifiable {
    let id, home, away: String
    var day: String
    let round: Int
    var status: String
    var kickoff: Double?
    var score: [Int]?
    var providerID, seasonID, homeID, awayID: Int?
    var formVerifiedAt: Double?
    var kickoffSource: String?
}
struct PublicBookingEvent: Codable {
    let club, name, type: String
    let playerID: String?
    let minute, added: Int
}

struct PublicBookingReport: Codable {
    let score: [Int]
    let article, updated: String
    let revision: Int
    let events: [PublicBookingEvent]
}

struct Season: Codable {
    var publicBookings: [String:PublicBookingReport]?
    let season: String
    var rosterHash, rosterDate: String
    var clubs: [Club]
    var fixtures: [Fixture]
    var players: [Player]
    var leaderboards: [String:PublicLeaderboard]?
    var publicReports: [String:PublicMatchReport]?
    var publicStatsUpdated: Date?
}
struct PublicMatchReport: Codable {
    let score: [Int]
    let events: [PublicGoal]
    let revision: Int
    let article: String
    let officialURL: URL?
    var sourceURL: URL? { URL(string:"https://en.wikipedia.org/w/index.php?oldid=\(revision)") }
}
struct PublicGoal: Codable, Identifiable {
    let club,player,kind: String
    let playerID: String?
    let minute: Int
    let added: Int?
    var id: String { "\(club)|\(player)|\(minute)|\(added ?? 0)|\(kind)" }
}
// Pre-match forecast from the dynamic attack/defence ratings (ratings.js).
struct MatchForecast: Codable, Equatable {
    struct Likely: Codable, Equatable {let score:[Int];let p:Double}
    let goals:[Double]
    let probs:[Double]
    var likely:[Likely]?
    var asOf:String?
}
struct ClubRating: Codable, Identifiable, Equatable {
    let club:String
    let attack,defence,goalsFor,goalsAgainst,rating:Double
    let games:Int
    var id:String{club}
}
struct SeasonOutlook: Codable, Equatable {
    let through:String?
    let forecasts:[String:MatchForecast]
    let table:[ClubRating]
}
struct Standing: Codable, Identifiable {
    let club: String
    let rank: Int
    let gp,w,d,l,gf,ga,gd,pts: Int?
    let form: String
    var id: String { club }
}
/// A player in a saved lineup who cannot play the next fixture.
struct LineupIssue: Identifiable, Equatable {
    enum Reason: String { case injured, suspended, left, unregistered, number }
    let id: String
    let player: Player?
    let reason: Reason
    let starter: Bool
    static func == (a: LineupIssue, b: LineupIssue) -> Bool { a.id == b.id && a.reason == b.reason && a.starter == b.starter }
}
struct Draft: Codable {
    var shape = "4-3-3"
    var ids: [String?] = []
    /// Slots dragged by hand on the tactics board: eleven [x, y] points in metres
    /// (x from the side's own goal line, y from its left touchline). nil is the plain shape.
    var layout: [[Double]]?
    var bench: [String]?
    /// Team instructions chosen before kickoff; the engine starts the match with them.
    var instructions: TeamInstructions?
}
struct ReportPlayer: Codable, Identifiable, Named {
    let id, en, club, role: String
    let zh, ja: String?
    var zhHant: String?
    let number: Int?
    let stats: [String: Double]
    var started,appeared: Bool?
    var entered,exited: Int?
    var fitnessAtEntry,fitnessAtExit: Int?
    var fitnessHistory: Bool?
    var injury: String?
}
struct PastTeamReport: Codable {
    let fixtureID, status: String
    let providerID: Int?
    let kickoff: Double
    let rows: [ReportPlayer]
}
struct SavedMatch: Identifiable {
    let id: String
    let start: Double
    let score: [Int]
}
struct MatchDraft: Identifiable {
    let id: String
    let kickoff, savedAt: Double
    let pausedAt: Double?
    let start:Double
}
struct Point2: Codable { let x,y: Double }
struct Marker: Codable, Identifiable {
    let id: String
    let x,y: Double
    let side,number: Int
    let keeper: Bool
}
struct Movement: Codable {
    let begin,end,travel,delay: Double
    let from,to: [Marker]
    let ballFrom,ballTo: Point2
    let sourceID,receiverID: String?
}
struct ActivePlayer: Codable, Identifiable, Named {
    let id,en,role,availability: String
    let zh,ja: String?
    var zhHant: String?
    let number: Int?
    var appeared: Bool
    var yellow,played: Int?
    var red:Int?
    var injury:String?
    var fitness: Int?
    var fitnessHistory: Bool?
    var playingTendency: PlayerProfile.PlayingTendency?
    var positions: [PlayerPosition]?
}
extension ActivePlayer {
    func commentaryName(_ language:Language) -> String {
        let playerName=name(language)
        guard let number else {return playerName}
        return language.text("\(number) 号 \(playerName)","#\(number) \(playerName)","\(number)番 \(playerName)")
    }
}
struct ActiveTeam: Codable {
    let club,kit: String
    var shape: String
    var layout: [[Double]]?
    var ids: [String?]
    let bench: [String]
    var subs,windows: Int
    var pending: Bool
    var players: [ActivePlayer]
    var injuryVacancies:[String:Int]?
    var instructions: TeamInstructions?
}
/// FM-style team instructions. Each lever is -1, 0 or 1. Route: -1 patient build-up
/// and through balls, +1 direct long balls on the counter. Delivery: -1 low crosses
/// and cut-backs, +1 high crosses.
struct TeamInstructions: Codable, Equatable {
    var mentality = 0
    var pressing = 0
    var tempo = 0
    var width = 0
    var route = 0
    var delivery = 0
    static let keys = ["mentality","pressing","tempo","width","route","delivery"]
    init() {}
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        mentality = try c.decodeIfPresent(Int.self, forKey: .mentality) ?? 0
        pressing = try c.decodeIfPresent(Int.self, forKey: .pressing) ?? 0
        tempo = try c.decodeIfPresent(Int.self, forKey: .tempo) ?? 0
        width = try c.decodeIfPresent(Int.self, forKey: .width) ?? 0
        route = try c.decodeIfPresent(Int.self, forKey: .route) ?? 0
        delivery = try c.decodeIfPresent(Int.self, forKey: .delivery) ?? 0
    }
    subscript(key: String) -> Int {
        get { switch key { case "mentality": mentality; case "pressing": pressing; case "tempo": tempo; case "route": route; case "delivery": delivery; default: width } }
        set { switch key { case "mentality": mentality=newValue; case "pressing": pressing=newValue; case "tempo": tempo=newValue; case "route": route=newValue; case "delivery": delivery=newValue; default: width=newValue } }
    }
    var payload: [String: Int] { ["mentality":mentality,"pressing":pressing,"tempo":tempo,"width":width,"route":route,"delivery":delivery] }
}
struct MatchEvent: Codable, Identifiable {
    let id,side,time,half,minute,added: Int
    let kind: String
    let a,b: String?
    var reason: String?
    var minimum: Int?
    var move: String?
    var shotBody,shotOrigin: String?
    var passType,shotType: String?
    /// Chance of scoring when the shot was taken (shots only).
    var expectedGoals: Double?
    /// Metres from the winner's own goal line (tackles and interceptions only).
    var ownX: Int?
    /// The skill that beat the man (take-ons only): stepover, roulette, elastico or rainbow.
    var trick: String?
    var stamp: String { added > 0 ? "\(minute)+\(added)′" : "\(minute)′" }
}
struct LiveGame: Codable {
    var dataMode: String?
    var dataChannel: String?
    var verifiedAt: Double?
    var rosterAsOf: String?
    var availabilityAsOf: Double?
    var usedCachedData: Bool?
    var rulesVersion: Int?
    let fixture: String
    var phase: String
    let start: Double
    var elapsed: Double
    var half: Int
    let controlled: Int
    var clock,interval: Int
    /// Match seconds per real second; nil for matches started before speed control.
    var speed: Double?
    var added: Int?
    var score: [Int]
    let confirmed: Bool
    var motion: Movement
    var events: [MatchEvent]
    /// Every goal and card so far, oldest first (nil from older engines).
    var keyEvents: [MatchEvent]?
    var teams: [ActiveTeam]
}
struct DisplayFrame: Decodable {
    struct TeamUpdate: Decodable {
        let shape: String
        let layout: [[Double]]?
        let ids: [String?]
        let subs, windows: Int
        let pending: Bool
        let played, yellow: [Int]
        let appeared: [Bool]
        let fitness: [Int]?
        let injury:[String?]?
        let red:[Int]?
        let injuryVacancies:[String:Int]?
        let instructions: TeamInstructions?

        func apply(to team: inout ActiveTeam) throws {
            let count=team.players.count
            guard played.count==count, yellow.count==count, appeared.count==count,
                  fitness == nil || fitness?.count == count,red == nil || red?.count == count,
                  injury == nil || injury?.count == count else {throw GameError.message("lineup")}
            team.shape=shape; team.layout=layout; team.ids=ids; team.subs=subs; team.windows=windows; team.pending=pending
            team.injuryVacancies=injuryVacancies
            team.instructions=instructions
            for i in team.players.indices {
                team.players[i].played=played[i]; team.players[i].yellow=yellow[i]; team.players[i].appeared=appeared[i]
                if let fitness {team.players[i].fitness=fitness[i]}
                if let injury {team.players[i].injury=injury[i]}
                if let red {team.players[i].red=red[i]}
            }
        }
    }
    struct Update: Decodable {
        let half: Int
        let phase: String
        let added: Int?
        let score: [Int]
        let motion: Movement?
        let events: [MatchEvent]
        let keyEvents: [MatchEvent]?
        let teams: [TeamUpdate]?
    }
    let revision: String
    let elapsed: Double
    let clock,interval: Int
    let speed: Double?
    let game: LiveGame?
    let update: Update?

    func applying(to previous:LiveGame?, fixture:String) throws -> LiveGame {
        guard var state=game ?? previous, state.fixture==fixture else{throw GameError.message("missing")}
        state.elapsed=elapsed; state.clock=clock; state.interval=interval
        if let speed {state.speed=speed}
        if let update {
            state.half=update.half; state.phase=update.phase; state.added=update.added; state.score=update.score
            if let motion=update.motion {state.motion=motion}
            if !update.events.isEmpty {state.events=Array((update.events+state.events).prefix(35))}
            if let keyEvents=update.keyEvents {state.keyEvents=keyEvents}
            if let teams=update.teams {
                guard teams.count==state.teams.count else{throw GameError.message("lineup")}
                for i in teams.indices {try teams[i].apply(to:&state.teams[i])}
            }
        }
        return state
    }
}
extension Encodable {
    func object() throws -> Any {
        try JSONSerialization.jsonObject(with: JSONEncoder().encode(self), options: .fragmentsAllowed)
    }
}
extension Color {
    init(hex: String) {
        let n = UInt32(hex.trimmingCharacters(in: CharacterSet(charactersIn: "#")), radix: 16) ?? 0x44554A
        self.init(red: Double(n >> 16 & 255)/255, green: Double(n >> 8 & 255)/255, blue: Double(n & 255)/255)
    }
}
/// Every formation the engine knows, grouped by the number of defenders.
struct ShapeGroup: Identifiable {
    let backs: Int
    let shapes: [String]
    var id: Int { backs }
}
let shapeGroups: [ShapeGroup] = [
    ShapeGroup(backs: 4, shapes: ["4-3-3", "4-4-2", "4-2-3-1", "4-1-4-1", "4-4-1-1", "4-3-2-1", "4-3-1-2", "4-1-2-1-2", "4-2-2-2", "4-1-3-2", "4-5-1", "4-2-4"]),
    ShapeGroup(backs: 3, shapes: ["3-5-2", "3-4-3", "3-4-2-1", "3-4-1-2", "3-1-4-2"]),
    ShapeGroup(backs: 5, shapes: ["5-3-2", "5-4-1", "5-2-3", "5-2-1-2"])
]
let shapes = shapeGroups.flatMap(\.shapes)
/// A slot of the tactics board: its line (GK, DF, MF, FW) and spot in metres.
struct BoardSlot: Decodable, Equatable {
    let role: String
    let x, y: Double
    var point: [Double] { [x, y] }
}


/// The name on a pitch marker: the surname, as on a shirt. English names keep the last
/// word; translated names keep the part after the middle dot (劳塔罗·马丁内斯 → 马丁内斯),
/// so a long name fits under the marker instead of being cut off.
func pitchName(_ full:String,language:Language)->String {
    let separators:Set<Character>=["·","・","•","‧"]
    if full.contains(where:{separators.contains($0)}),
       let last=full.split(whereSeparator:{separators.contains($0)}).last.map({$0.trimmingCharacters(in:.whitespaces)}),!last.isEmpty {
        return last
    }
    if language.resolved == .en || language.usesCatalog, let last=full.split(separator:" ").last {return String(last)}
    return full
}

// BEGIN generated by Tools/mainland-names.mjs from Tools/mainland-player-names.tsv
private enum MainlandLeagueNames {
    static let byID: [String: String] = [
        "Q98431212": "乔尔杰·彼得罗维奇", // Đorđe Petrović
        "Q57242266": "朱利安·阿劳霍", // Julián Araujo
        "Q98198106": "阿德里安·特吕费尔", // Adrien Truffert
        "Q17496370": "刘易斯·库克", // Lewis Cook
        "Q60734582": "詹姆斯·希尔", // James Hill
        "Q121142176": "胡里奥·索莱尔", // Julio Soler
        "Q27909737": "大卫·布鲁克斯", // David Brooks
        "Q106778648": "亚历克斯·斯科特", // Alex Scott
        "Q69975567": "埃万尼尔松", // Evanilson
        "Q16236700": "瑞安·克里斯蒂", // Ryan Christie
        "Q110739094": "本·甘农-多克", // Ben Gannon-Doak
        "Q19871581": "泰勒·亚当斯", // Tyler Adams
        "Q111962649": "安东尼奥·席尔瓦", // António Silva
        "Q59065": "亚当·史密斯", // Adam Smith
        "Q37996874": "马库斯·塔韦尼耶", // Marcus Tavernier
        "Q348813": "弗雷泽·福斯特", // Fraser Forster
        "Q59528545": "巴福德·迪亚基特", // Bafodé Diakité
        "Q26934107": "于斯廷·克鲁伊维特", // Justin Kluivert
        "Q42317168": "米凯莱·迪格雷戈里奥", // Michele Di Gregorio
        "Q66586702": "阿明·阿德利", // Amine Adli
        "Q117774884": "埃利·朱尼尔·克鲁皮", // Eli Junior Kroupi
        "Q110164175": "胡安卢·桑切斯", // Juanlu Sánchez
        "Q125570083": "亚历克斯·托特", // Alex Tóth
        "Q56641599": "马克斯·阿伦斯", // Max Aarons
        "Q106766809": "丹尼尔·杰比森", // Daniel Jebbison
        "Q114901851": "阿尔瓦罗·罗德里格斯", // Álvaro Rodríguez
        "Q115937989": "拉扬", // Rayan
        "Q97059231": "威尔·丹尼斯", // Will Dennis
        "Q123150301": "韦利科·米洛萨夫列维奇", // Veljko Milosavljević
        "Q131593074": "本·温特伯恩", // Ben Winterburn
        "BOU-haroldwilliam": "哈罗德·威廉", // Harold William
        "Q19665907": "大卫·拉亚", // David Raya
        "Q56868118": "威廉·萨利巴", // William Saliba
        "Q110458872": "克里斯蒂安·莫斯克拉", // Cristhian Mosquera
        "Q27839155": "本·怀特", // Ben White
        "Q25175970": "加布里埃尔·马加良斯", // Gabriel Magalhães
        "Q59306386": "布卡约·萨卡", // Bukayo Saka
        "Q16902219": "马丁·厄德高", // Martin Ødegaard
        "Q28445512": "埃贝雷奇·埃泽", // Eberechi Eze
        "Q53952196": "尤里安·廷伯", // Jurriën Timber
        "Q3195361": "凯帕·阿里萨瓦拉加", // Kepa Arrizabalaga
        "Q47075606": "维克托·约克雷斯", // Viktor Gyökeres
        "Q27063854": "埃兹里·孔萨", // Ezri Konsa
        "Q96182871": "克里斯托斯·佐利斯", // Christos Tzolis
        "Q66801705": "诺尼·马杜埃凯", // Noni Madueke
        "Q17612631": "米克尔·梅里诺", // Mikel Merino
        "Q27310755": "凯·哈费尔茨", // Kai Havertz
        "Q56249966": "伊兰·梅利耶", // Illan Meslier
        "Q97999586": "里卡尔多·卡拉菲奥里", // Riccardo Calafiori
        "Q63384759": "马丁·苏比门迪", // Martín Zubimendi
        "Q58323172": "布鲁诺·吉马良斯", // Bruno Guimarães
        "Q30007142": "德克兰·赖斯", // Declan Rice
        "Q118571844": "迈尔斯·刘易斯-斯凯利", // Myles Lewis-Skelly
        "Q130442747": "马克斯·道曼", // Max Dowman
        "Q135615356": "马利·萨蒙", // Marli Salmon
        "Q67498669": "铃木彩艳", // Zion Suzuki
        "Q23041943": "马蒂·卡什", // Matty Cash
        "Q4125587": "维克托·林德勒夫", // Victor Lindelöf
        "Q68485418": "泰勒·哈伍德-贝利斯", // Taylor Harwood-Bellis
        "Q16235643": "泰朗·明斯", // Tyrone Mings
        "Q326240": "罗斯·巴克利", // Ross Barkley
        "Q10547335": "约翰·麦金", // John McGinn
        "Q29962926": "布巴卡尔·卡马拉", // Boubacar Kamara
        "Q18637343": "埃米利亚诺·布恩迪亚", // Emiliano Buendía
        "Q100144350": "尼古拉斯·杰克逊", // Nicolas Jackson
        "Q97365426": "马泰奥·鲁杰里", // Matteo Ruggeri
        "Q43384100": "保·托雷斯", // Pau Torres
        "Q111366053": "亚历杭德罗·加纳乔", // Alejandro Garnacho
        "Q24050378": "塔米·亚伯拉罕", // Tammy Abraham
        "Q129088593": "易卜拉欣·姆巴耶", // Ibrahim Mbaye
        "Q136338210": "贾马尔丁·吉莫-阿洛巴", // Jamaldeen Jimoh-Aloba
        "Q69495231": "伊恩·马特森", // Ian Maatsen
        "Q99328435": "阿马杜·奥纳纳", // Amadou Onana
        "Q104737263": "拉马雷·博哈德", // Lamare Bogarde
        "Q520721": "莱昂·格雷茨卡", // Leon Goretzka
        "Q50137347": "阿隆·万-比萨卡", // Aaron Wan-Bissaka
        "Q103312425": "若昂·戈梅斯", // João Victor Gomes da Silva
        "Q133462797": "布赖恩·马乔", // Brian Madjo
        "Q218937": "马尔科·比佐特", // Marco Bizot
        "Q130279495": "詹姆斯·赖特", // James Wright
        "Q125376751": "约翰·曼赞比", // Johan Manzambi
        "Q127257240": "阿利松", // Alysson
        "Q132719377": "莫杜·凯巴·西塞", // Modou Kéba Cissé
        "Q137570377": "乔治·赫明斯", // George Hemmings
        "Q130360244": "特拉维斯·帕特森", // Travis Patterson
        "Q115814681": "罗里·威尔逊", // Rory Wilson
        "Q129084705": "梅森·科彻", // Mason Cotcher
        "Q125918322": "弗莱彻·博伊德", // Fletcher Boyd
        "Q64627435": "奎维恩·凯莱赫", // Caoimhín Kelleher
        "Q64010525": "阿伦·希基", // Aaron Hickey
        "Q18637460": "里科·亨利", // Rico Henry
        "Q50398907": "塞普·范登贝赫", // Sepp van den Berg
        "Q97630957": "叶霍尔·亚尔莫柳克", // Yehor Yarmolyuk
        "Q103845834": "凯文·沙德", // Kevin Schade
        "Q21264946": "马蒂亚斯·延森", // Mathias Jensen
        "Q83639138": "伊戈尔·蒂亚戈", // Igor Thiago
        "Q36696872": "乔什·达席尔瓦", // Josh Dasilva
        "Q108000402": "丹戈·瓦塔拉", // Dango Ouattara
        "Q107863326": "哈康·瓦尔迪马松", // Hákon Valdimarsson
        "Q5022998": "卡勒姆·威尔逊", // Callum Wilson
        "Q104784711": "法比奥·卡瓦略", // Fábio Carvalho
        "Q108067127": "安东尼·米兰博", // Antoni Milambo
        "Q99296828": "马马杜·桑加雷", // Mamadou Sangaré
        "Q103417114": "杰登·安东尼", // Jaidon Anthony
        "Q18157457": "克里斯托弗·阿耶", // Kristoffer Ajer
        "Q63067287": "内森·科林斯", // Nathan Collins
        "Q62269289": "基恩·刘易斯-波特", // Keane Lewis-Potter
        "Q45034698": "米克尔·达姆斯高", // Mikkel Damsgaard
        "Q123479947": "哈吉·马利克·迪乌夫", // El Hadji Malick Diouf
        "Q26212017": "维塔利·亚内尔特", // Vitaly Janelt
        "Q104761621": "埃勒里·鲍尔科姆", // Ellery Balcombe
        "Q120668096": "迈克尔·卡约德", // Michael Kayode
        "Q117277515": "金志洙", // Kim Ji-soo
        "Q125179502": "古斯塔沃·努内斯", // Gustavo Nunes
        "Q123149162": "扬尼克·舒斯特", // Jannik Schuster
        "Q121602801": "凯耶·富罗", // Kaye Furo
        "Q118957173": "本杰明·弗雷德里克", // Benjamin Fredrick
        "Q98682558": "巴特·费布鲁亨", // Bart Verbruggen
        "Q98561102": "贾乌恩·哈贾姆", // Jaouen Hadjam
        "Q78218410": "帕斯卡尔·斯特勒伊克", // Pascal Struijk
        "Q6536506": "刘易斯·邓克", // Lewis Dunk
        "Q44395063": "三笘薰", // Kaoru Mitoma
        "Q118791841": "杰克·欣谢尔伍德", // Jack Hinshelwood
        "Q115973968": "斯特凡诺斯·齐马斯", // Stefanos Tzimas
        "Q74051767": "乔尔吉尼奥·鲁特尔", // Georginio Rutter
        "Q115399505": "扬库巴·明泰", // Yankuba Minteh
        "Q112988067": "普罗米斯·戴维", // Promise David
        "Q509489": "帕斯卡尔·格罗斯", // Pascal Groß
        "Q127932393": "切马·安德烈斯", // Chema Andrés
        "Q117350353": "易卜拉欣·奥斯曼", // Ibrahim Osman
        "Q117360254": "哈拉兰博斯·科斯图拉斯", // Charalampos Kostoulas
        "Q85038325": "科斯蒂尼亚", // Costinha
        "Q19968607": "奥利维耶·博斯卡利", // Olivier Boscagli
        "Q509809": "贾森·斯蒂尔", // Jason Steele
        "Q26719541": "费尔迪·卡迪奥格鲁", // Ferdi Kadıoğlu
        "Q115978703": "迭戈·戈麦斯", // Diego Gómez
        "Q103979811": "亚辛·阿亚里", // Yasin Ayari
        "Q58767078": "马茨·维弗", // Mats Wieffer
        "Q68650133": "埃文·弗格森", // Evan Ferguson
        "Q85928265": "马克西姆·德克伊珀", // Maxim De Cuyper
        "Q55813157": "米夏埃尔·斯沃博达", // Michael Svoboda
        "Q35829599": "马特·奥赖利", // Matt O'Riley
        "Q124734146": "马利克·亚尔库耶", // Malick Yalcouyé
        "Q135491767": "扎多克·约哈纳", // Zadok Yohanna
        "Q98925668": "汤姆·麦吉尔", // Tom McGill
        "Q105789835": "费米·阿齐兹", // Femi Azeez
        "Q115162374": "卢卡·武什科维奇", // Luka Vušković
        "Q141478491": "尤内斯·易卜拉欣", // Younes Ibrahim
        "Q3275904": "埃米利亚诺·马丁内斯", // Emiliano Martínez
        "Q123825412": "马尔科·帕莱斯特拉", // Marco Palestra
        "Q65029821": "韦斯利·福法纳", // Wesley Fofana
        "Q107542811": "瓦伦丁·巴尔科", // Valentín Barco
        "Q60286976": "马克桑斯·拉克鲁瓦", // Maxence Lacroix
        "Q107766903": "利瓦伊·科尔威尔", // Levi Colwill
        "Q30036972": "佩德罗·内托", // Pedro Neto
        "Q64005114": "若昂·佩德罗", // João Pedro
        "Q99760796": "科尔·帕尔默", // Cole Palmer
        "Q111627959": "杰米·吉滕斯", // Jamie Gittens
        "Q273715": "乔丹·亨德森", // Jordan Henderson
        "Q61598452": "摩根·罗杰斯", // Morgan Rogers
        "Q188457": "丹尼·维尔贝克", // Danny Welbeck
        "Q115059438": "约雷尔·哈托", // Jorrel Hato
        "Q99352518": "埃马努埃尔·埃梅加", // Emanuel Emegha
        "Q123499230": "热奥瓦尼·昆达", // Geovany Quenda
        "Q39076401": "里斯·詹姆斯", // Reece James
        "Q87715532": "莫伊塞斯·凯塞多", // Moisés Caicedo
        "Q78752401": "马洛·古斯托", // Malo Gusto
        "Q98970365": "泰迪·沙曼-洛", // Teddy Sharman-Lowe
        "Q96040600": "佩普·查瓦里亚", // Pep Chavarría
        "Q123227962": "亚伦·安塞尔米诺", // Aaron Anselmino
        "Q140775528": "雷吉·沃森", // Reggie Watson
        "Q136678208": "马赫迪·尼科尔-贾祖利", // Mahdi Nicoll-Jazuli
        "Q123411792": "乔希·阿昌庞", // Josh Acheampong
        "Q141950721": "奥卢塔约·苏布洛耶", // Olutayo Subuloye
        "Q113515002": "迈克·彭德斯", // Mike Penders
        "Q115332579": "埃斯特旺", // Estevão
        "Q86218147": "加布里埃尔·斯洛尼纳", // Gabriel Slonina
        "Q108649714": "罗密欧·拉维亚", // Roméo Lavia
        "CHE-denner": "丹纳", // Denner
        "Q36999329": "伊桑·平诺克", // Ethan Pinnock
        "Q21572868": "杰伊·达席尔瓦", // Jay Dasilva
        "Q97059250": "博比·托马斯", // Bobby Thomas
        "Q78488478": "杰克·鲁多尼", // Jack Rudoni
        "Q16236759": "马特·格兰姆斯", // Matt Grimes
        "Q62085112": "坂元达裕", // Tatsuhiro Sakamoto
        "Q130337999": "凯莱布·伊伦基", // Caleb Yirenkyi
        "Q105062238": "埃利斯·西姆斯", // Ellis Simms
        "Q27107132": "埃夫隆·梅森-克拉克", // Ephron Mason-Clark
        "Q19787021": "哈吉·赖特", // Haji Wright
        "Q134547817": "斯蒂芬·姆富尼", // Stephen Mfuni
        "Q16000020": "本·威尔逊", // Ben Wilson
        "Q20932574": "塔伊沃·阿沃尼伊", // Taiwo Awoniyi
        "Q56292818": "弗兰克·奥涅卡", // Frank Onyeka
        "Q108703725": "卢姆·查乌纳", // Loum Tchaouna
        "Q107985580": "卡尔·拉什沃思", // Carl Rushworth
        "Q104733764": "凯恩·凯斯勒-海登", // Kaine Kesler-Hayden
        "Q1678818": "杰克·比德韦尔", // Jake Bidwell
        "Q30729099": "乔尔·拉蒂博迪埃", // Joel Latibeaudiere
        "Q26251815": "布兰登·托马斯-阿桑特", // Brandon Thomas-Asante
        "Q111805882": "奥雷尔·阿门达", // Aurèle Amenda
        "Q5216541": "丹·本特利", // Dan Bentley
        "Q35554570": "卢克·伍尔芬登", // Luke Woolfenden
        "Q66124842": "米兰·范埃韦克", // Milan van Ewijk
        "Q58754102": "乔什·埃克尔斯", // Josh Eccles
        "Q100144433": "维克托·托普", // Victor Torp
        "Q66107406": "扬·格博奥", // Yann Gboho
        "Q27995477": "古斯塔沃·哈默", // Gustavo Hamer
        "COV-riccardoditrolio": "里卡多·迪特罗利奥", // Riccardo Di Trolio
        "COV-lukebell": "卢克·贝尔", // Luke Bell
        "Q124219755": "西迪基·谢里夫", // Sidiki Cherif
        "COV-georgeshepherd": "乔治·谢泼德", // George Shepherd
        "Q125676489": "艾丹·道施", // Aidan Dausch
        "Q28059260": "迪恩·亨德森", // Dean Henderson
        "Q96943831": "泰里克·米切尔", // Tyrick Mitchell
        "Q104784108": "查迪·里亚德", // Chadi Riad
        "Q23887767": "阿克塞尔·迪萨西", // Axel Disasi
        "Q129404148": "杰迪·坎沃", // Jaydee Canvot
        "Q26924482": "伊斯梅拉·萨尔", // Ismaïla Sarr
        "Q16300824": "赫费尔松·莱尔马", // Jefferson Lerma
        "Q41259115": "埃迪·恩凯蒂亚", // Eddie Nketiah
        "Q100735281": "耶雷米·皮诺", // Yéremy Pino
        "Q53652291": "德怀特·麦克尼尔", // Dwight McNeil
        "Q123090257": "扎维尔·戈佐", // Zavier Gozo
        "Q26964668": "让-菲利普·马特塔", // Jean-Philippe Mateta
        "Q21286402": "富安健洋", // Takehiro Tomiyasu
        "Q20039495": "镰田大地", // Daichi Kamada
        "Q133920": "威尔·休斯", // Will Hughes
        "Q113488911": "亚当·沃顿", // Adam Wharton
        "Q129796620": "奥内斯特·阿哈诺", // Honest Ahanor
        "Q28933132": "约根·斯特兰德·拉森", // Jørgen Strand Larsen
        "Q53996595": "昆腾·廷伯", // Quinten Timber
        "Q110805295": "达里奥·尤特罗尼奇", // Darío Yutronic
        "Q118206666": "阿南·哈莱利", // Anan Khalaili
        "Q60839691": "克里斯·理查兹", // Chris Richards
        "Q47490408": "谢克·杜库雷", // Cheick Doucouré
        "Q98593672": "埃万·盖桑", // Evann Guessand
        "Q102292155": "奥斯卡·明格萨", // Óscar Mingueza
        "Q21061926": "雷米·马修斯", // Remi Matthews
        "Q21621029": "本·奇尔韦尔", // Ben Chilwell
        "Q17064018": "沃尔特·贝尼特斯", // Walter Benítez
        "Q13014035": "乔丹·皮克福德", // Jordan Pickford
        "Q18614641": "安斯利·梅特兰-奈尔斯", // Ainsley Maitland-Niles
        "Q70780349": "贾拉德·布兰思韦特", // Jarrad Branthwaite
        "Q80712": "迈克尔·基恩", // Michael Keane
        "Q6144020": "詹姆斯·塔科夫斯基", // James Tarkowski
        "Q83632882": "基尔南·迪尤斯伯里-哈尔", // Kiernan Dewsbury-Hall
        "Q16056053": "杰克·格拉利什", // Jack Grealish
        "Q116860945": "蒂埃诺·巴里", // Thierno Barry
        "Q59913688": "马克·特拉弗斯", // Mark Travers
        "Q110565461": "杰克·奥布赖恩", // Jake O'Brien
        "Q37875995": "维塔利·米科连科", // Vitaliy Mykolenko
        "Q123002942": "泰里克·乔治", // Tyrique George
        "Q115973966": "泰勒·迪布林", // Tyler Dibling
        "Q66108160": "布伦南·约翰逊", // Brennan Johnson
        "Q5109980": "克里斯蒂安·诺尔高", // Christian Nørgaard
        "Q88130791": "卡洛斯·阿尔卡拉斯", // Carlos Alcaraz
        "Q104764328": "海登·哈克尼", // Hayden Hackney
        "Q27139397": "汤姆·金", // Tom King
        "Q99752352": "梅林·罗尔", // Merlin Röhl
        "Q61908191": "詹姆斯·加纳", // James Garner
        "Q129702132": "哈里森·阿姆斯特朗", // Harrison Armstrong
        "Q123554514": "布雷登·格雷厄姆", // Braiden Graham
        "EVE-harveyfoster": "哈维·福斯特", // Harvey Foster
        "Q309966": "贝恩德·莱诺", // Bernd Leno
        "Q14495103": "肯尼·泰特", // Kenny Tete
        "Q97059010": "卡尔文·巴西", // Calvin Bassey
        "Q28972640": "豪尔赫·昆卡", // Jorge Cuenca
        "Q15943423": "约阿希姆·安德森", // Joachim Andersen
        "Q15054978": "哈里森·里德", // Harrison Reed
        "Q118869601": "贡萨洛·加西亚", // Gonzalo García Torres
        "Q117661592": "塞萨尔·帕拉西奥斯", // César Palacios
        "Q97097982": "罗德里戈·穆尼斯", // Rodrigo Muniz
        "Q1061904": "汤姆·凯尔尼", // Tom Cairney
        "Q110056642": "凯文", // Kevin
        "Q110466658": "奥斯卡·鲍勃", // Oscar Bobb
        "Q111586862": "胡戈·拉尔森", // Hugo Larsson
        "Q20675980": "桑德·贝尔格", // Sander Berge
        "Q21091691": "阿莱克斯·伊沃比", // Alex Iwobi
        "Q112214607": "谢伊·查尔斯", // Shea Charles
        "Q119454675": "曼努埃尔·安赫尔", // Manuel Ángel
        "Q18041089": "蒂莫西·卡斯塔涅", // Timothy Castagne
        "Q65948590": "达维德·阿丰格鲁伯", // David Affengruber
        "Q2070900": "本杰明·勒孔特", // Benjamin Lecomte
        "Q131518757": "乔什·金", // Joshua King
        "Q26250297": "瑞安·塞塞尼翁", // Ryan Sessegnon
        "Q55820249": "埃米尔·史密斯-罗", // Emile Smith Rowe
        "Q35778151": "安东尼·罗宾逊", // Antonee Robinson
        "Q141582821": "奇布佐·恩沃科", // Chibuzo Nwoko
        "FUL-macauleyzepa": "麦考利·泽帕", // Macauley Zepa
        "FUL-alexborto": "亚历克斯·博尔托", // Alex Borto
        "Q313089": "杰克·巴特兰", // Jack Butland
        "Q22003774": "刘易·科伊尔", // Lewie Coyle
        "Q59914064": "瑞安·贾尔斯", // Ryan Giles
        "Q116413058": "查利·休斯", // Charlie Hughes
        "Q56254739": "守田英正", // Hidemasa Morita
        "Q21592164": "塞米·阿贾伊", // Semi Ajayi
        "Q105482087": "索尔巴·托马斯", // Sorba Thomas
        "Q98829607": "艾略特·玛塔佐", // Eliot Matazo
        "Q16239659": "奥利·麦克伯尼", // Oli McBurnie
        "Q107294602": "巴希尔·贝卢米", // Bachir Belloumi
        "Q62209358": "乔·盖尔哈特", // Joe Gelhardt
        "Q17496506": "迪伦·菲利普斯", // Dillon Phillips
        "Q119997086": "延斯·耶托-达尔", // Jens Hjertø-Dahl
        "Q150332": "约翰·伊根", // John Egan
        "Q18142105": "帕迪·麦克奈尔", // Paddy McNair
        "Q110654763": "布鲁克·诺顿-卡菲", // Brooke Norton-Cuffy
        "Q67228775": "康斯坦丁诺斯·措拉基斯", // Konstantinos Tzolakis
        "Q113467730": "奥斯卡·桑布拉诺", // Óscar Zambrano
        "Q117789805": "埃利奥特·斯特劳德", // Elliot Stroud
        "Q133105064": "卢卡斯·赫林顿", // Lucas Herrington
        "Q18128628": "马特·塔吉特", // Matt Targett
        "Q112801051": "达科·吉亚比", // Darko Gyabi
        "Q17496496": "马特·克鲁克斯", // Matt Crooks
        "Q18627270": "基兰·道尔", // Kieran Dowell
        "Q48545157": "里根·斯莱特", // Regan Slater
        "Q124260632": "伊利亚斯·安萨", // Ilyas Ansah
        "Q97349304": "卢卡斯·古尔纳-杜阿特", // Lucas Gourna-Douath
        "Q116053269": "诺贝尔·门迪", // Nobel Mendy
        "Q27832286": "阿卜杜勒卡迪尔·奥穆尔", // Abdülkadir Ömür
        "Q126031006": "赫里斯托斯·穆扎基蒂斯", // Christos Mouzakitis
        "Q111027477": "蒂姆·伊罗格布南", // Tim Iroegbunam
        "Q131826846": "罗比尼奥·瓦斯", // Robinio Vaz
        "Q98777530": "穆罕默德-阿里·乔", // Mohamed-Ali Cho
        "Q60733809": "亚历克斯·帕尔默", // Alex Palmer
        "Q19356677": "达内尔·富朗", // Darnell Furlong
        "Q60194671": "莱夫·戴维斯", // Leif Davis
        "Q33129919": "塞德里克·基普雷", // Cédric Kipré
        "Q27908084": "阿佐尔·马图西瓦", // Azor Matusiwa
        "Q21621180": "伊萨·迪奥普", // Issa Dioo
        "Q105812639": "阿卜杜勒·法塔乌", // Abdul Fatawu Issahak
        "Q116464263": "辛德雷·瓦勒·埃格利", // Sindre Walle Egeli
        "Q40451970": "齐安·弗莱明", // Zian Flemming
        "Q85872272": "胡利奥·恩西索", // Julio César Enciso
        "Q106916429": "杰登·菲洛金", // Jaden Philogene
        "Q26924424": "弗洛伦蒂诺·路易斯", // Florentino Luís
        "Q27915090": "杰克·泰勒", // Jack Taylor
        "Q117089936": "埃梅尔松", // Emersonn
        "Q110086287": "凯西·麦卡蒂尔", // Kasey McAteer
        "Q19594166": "萨沙·卢基奇", // Saša Lukić
        "Q66685109": "雅各布·格里夫斯", // Jacob Greaves
        "Q19345715": "埃塞基耶尔·帕拉西奥斯", // Exequiel Palacios
        "Q56331751": "达拉·奥谢", // Dara O'Shea
        "Q1173879": "大卫·巴顿", // David Button
        "Q18387424": "克里斯蒂安·沃尔顿", // Christian Walton
        "Q13467456": "丘巴·阿克波姆", // Chuba Akpom
        "Q87447048": "马塞利诺·努涅斯", // Marcelino Núñez
        "Q101310788": "阿尼斯·梅赫梅蒂", // Anis Mehmeti
        "Q42913004": "谢尔·舍彭", // Kjell Scherpen
        "Q27990906": "前田大然", // Daizen Maeda
        "Q131366878": "阿卜杜勒·瓦塔拉", // Abdoul Ouattara
        "Q57078908": "杰克·克拉克", // Jack Clarke
        "Q107985608": "詹姆斯·特拉福德", // James Trafford
        "Q56223640": "杰登·博格尔", // Jayden Bogle
        "Q29318963": "加布里埃尔·古德曼德松", // Gabriel Gudmundsson
        "Q26250324": "伊桑·阿姆帕杜", // Ethan Ampadu
        "Q106620882": "塔里克·穆哈雷莫维奇", // Tarik Muharemović
        "Q47658470": "乔·罗登", // Joe Rodon
        "Q30689579": "丹尼尔·詹姆斯", // Daniel James
        "Q28542599": "肖恩·朗斯塔夫", // Sean Longstaff
        "Q19956709": "多米尼克·卡尔弗特-勒温", // Dominic Calvert-Lewin
        "Q2476368": "哈里·威尔逊", // Harry Wilson
        "Q33129609": "布伦登·阿伦森", // Brenden Aaronson
        "Q39082413": "卢卡斯·恩梅查", // Lukas Nmecha
        "Q47088780": "亚卡·比约尔", // Jaka Bijol
        "Q17124764": "米夏埃尔·策特雷尔", // Michael Zetterer
        "Q66712655": "安东·施塔赫", // Anton Stach
        "Q55286732": "诺亚·奥卡福", // Noah Okafor
        "LEE-alexcairns": "亚历克斯·凯恩斯", // Alex Cairns
        "Q27920148": "田中碧", // Ao Tanaka
        "Q116052667": "让-马特奥·巴霍亚", // Jean-Mattéo Bahoya
        "Q26251403": "詹姆斯·贾斯廷", // James Justin
        "Q55865078": "梅尔文·巴德", // Melvin Bard
        "Q18637339": "尼科·埃尔韦迪", // Nico Elvedi
        "Q66433945": "伊利亚·格鲁耶夫", // Ilia Gruev
        "Q115492364": "马特奥·约瑟夫", // Mateo Joseph
        "Q18237361": "阿利松·贝克尔", // Alisson Becker
        "Q17505113": "乔·戈麦斯", // Joe Gomez
        "Q10526787": "远藤航", // Wataru Endō
        "Q133903": "维吉尔·范戴克", // Virgil van Dijk
        "Q124283398": "热雷米·雅凯", // Jérémy Jacquet
        "Q110874376": "米洛什·凯尔凯兹", // Milos Kerkez
        "Q94699949": "弗洛里安·维尔茨", // Florian Wirtz
        "Q30134278": "多米尼克·索博斯洛伊", // Dominik Szoboszlai
        "Q23759917": "亚历山大·伊萨克", // Alexander Isak
        "Q33297140": "亚历克西斯·麦卡利斯特", // Alexis Mac Allister
        "Q107031318": "康纳·布拉德利", // Conor Bradley
        "Q26704703": "费代里科·基耶萨", // Federico Chiesa
        "Q126361834": "乔瓦尼·莱奥尼", // Giovanni Leoni
        "Q28801927": "科迪·加克波", // Cody Gakpo
        "Q22005877": "科斯塔斯·齐米卡斯", // Kostas Tsimikas
        "Q100602910": "雨果·埃基蒂克", // Hugo Ekitike
        "Q121422889": "维克托·穆尼奥斯", // Víctor Muñoz
        "Q99529077": "吉奥尔吉·马马尔达什维利", // Giorgi Mamardashvili
        "Q20127322": "弗雷迪·伍德曼", // Freddie Woodman
        "Q99670930": "布拉德利·巴尔科拉", // Bradley Barcola
        "Q67198835": "杰里米·弗林蓬", // Jeremie Frimpong
        "Q56332606": "罗纳德·阿劳霍", // Ronald Araújo
        "Q56257870": "瑞安·格拉文贝尔赫", // Ryan Gravenberch
        "Q123367931": "特雷·尼奥尼", // Trey Nyoni
        "Q112791108": "卢克·钱伯斯", // Luke Chambers
        "Q118767830": "詹姆斯·麦康奈尔", // James McConnell
        "Q112503285": "维捷斯拉夫·亚罗什", // Vítězslav Jaroš
        "Q118725657": "刘易斯·库马斯", // Lewis Koumas
        "Q131466230": "里奥·恩古莫哈", // Rio Ngumoha
        "Q118724922": "杰登·丹斯", // Jayden Danns
        "Q115145113": "哈维·戴维斯", // Harvey Davies
        "Q20830808": "詹路易吉·唐纳鲁马", // Gianluigi Donnarumma
        "Q21621168": "鲁本·迪亚斯", // Rúben Dias
        "Q104762954": "埃利奥特·安德森", // Elliot Anderson
        "Q44737396": "马克·格伊", // Marc Guéhi
        "Q105956269": "伊利曼·恩迪亚耶", // Iliman Ndiaye
        "Q701297": "马特奥·科瓦契奇", // Mateo Kovačić
        "Q28967995": "埃尔林·哈兰德", // Erling Haaland
        "Q64736321": "拉扬·谢尔基", // Rayan Cherki
        "Q59209505": "杰里米·多库", // Jérémy Doku
        "Q16200385": "马库斯·贝蒂内利", // Marcus Bettinelli
        "Q96105248": "恩佐·费尔南德斯", // Enzo Fernández
        "Q50825738": "拉扬·艾特-努里", // Rayan Aït-Nouri
        "Q120277811": "维托·雷斯", // Vitor Reis
        "Q73400656": "约什科·格瓦迪奥尔", // Joško Gvardiol
        "Q96211488": "马特乌斯·努内斯", // Matheus Nunes
        "Q5879014": "赫罗尼莫·鲁利", // Gerónimo Rulli
        "Q122971833": "阿尤布·布阿迪", // Ayyoub Bouaddi
        "Q118645253": "尼科·奥赖利", // Nico O'Reilly
        "Q132307478": "阿兰", // Allan
        "Q52990659": "安托万·塞梅尼奥", // Antoine Semenyo
        "Q111479885": "阿布杜科迪尔·胡萨诺夫", // Abdukodir Khusanov
        "Q30729096": "菲尔·福登", // Phil Foden
        "Q136668030": "瑞安·麦凯杜", // Ryan McAidoo
        "Q105477902": "乔什·威尔逊-埃斯布兰德", // Josh Wilson-Esbrand
        "Q130360009": "凯登·布雷斯韦特", // Kaden Braithwaite
        "Q139889492": "弗洛伊德·桑巴", // Floyd Samba
        "Q113509374": "里科·刘易斯", // Rico Lewis
        "Q98100512": "塞内·拉门斯", // Senne Lammens
        "Q26255506": "迪奥戈·达洛特", // Diogo Dalot
        "Q26266244": "努赛尔·马兹拉维", // Noussair Mazraoui
        "Q26259982": "马泰斯·德利赫特", // Matthijs de Ligt
        "Q165772": "哈里·马圭尔", // Harry Maguire
        "Q30881092": "利桑德罗·马丁内斯", // Lisandro Martínez
        "Q38000669": "梅森·芒特", // Mason Mount
        "Q4979316": "布鲁诺·费尔南德斯", // Bruno Fernandes
        "Q22951255": "马库斯·拉什福德", // Marcus Rashford
        "Q35831063": "马特乌斯·库尼亚", // Matheus Cunha
        "Q65675442": "约书亚·齐尔克塞", // Joshua Zirkzee
        "Q1730695": "卡尔·达洛", // Karl Darlow
        "Q121903982": "帕特里克·多尔古", // Patrick Dorgu
        "Q112039295": "莱尼·约罗", // Leny Yoro
        "Q72603655": "阿马德·迪亚洛", // Amad Diallo
        "Q106171073": "安德雷·桑托斯", // Andrey Santos
        "Q14327453": "尤里·蒂勒曼斯", // Youri Tielemans
        "Q49561427": "布莱恩·姆贝莫", // Bryan Mbeumo
        "Q113472432": "卡洛斯·巴列巴", // Carlos Baleba
        "Q357912": "汤姆·希顿", // Tom Heaton
        "Q93563": "卢克·肖", // Luke Shaw
        "Q27960175": "曼努埃尔·乌加特", // Manuel Ugarte
        "Q130319703": "艾登·海文", // Ayden Heaven
        "Q65950315": "本杰明·谢什科", // Benjamin Šeško
        "Q117207006": "谢伊·莱西", // Shea Lacey
        "Q130564681": "迭戈·莱昂", // Diego León
        "Q114703020": "科比·梅努", // Kobbie Mainoo
        "Q129631946": "杰克·弗莱彻", // Jack Fletcher
        "Q137384640": "泰勒·弗莱彻", // Tyler Fletcher
        "Q119971486": "哈里·阿马斯", // Harry Amass
        "Q134080600": "德莫特·米", // Dermot Mee
        "Q15999945": "尼克·波普", // Nick Pope
        "Q107930811": "蒂诺·利夫拉门托", // Tino Livramento
        "Q110487162": "刘易斯·霍尔", // Lewis Hall
        "Q56183905": "斯文·博特曼", // Sven Norman Botman
        "Q673691": "法比安·舍尔", // Fabian Schär
        "Q106625792": "尼科·冈萨雷斯", // Nicolás González Iglesias
        "Q20047360": "若埃林通", // Joelinton
        "Q135891358": "阿拉吉·邦巴", // Aladji Bamba
        "Q28101965": "约安·维萨", // Yoane Wissa
        "Q111464601": "威廉·奥苏拉", // William Osula
        "Q27974879": "哈维·巴恩斯", // Harvey Barnes
        "Q87268125": "马利克·蒂奥", // Malick Thiaw
        "Q129887028": "肖恩·斯特尔", // Sean Steur
        "Q125805788": "巴祖马纳·图雷", // Bazoumana Touré
        "Q106805131": "安东尼·埃兰加", // Anthony Elanga
        "Q117041294": "马蒂亚斯·费尔南德斯-帕尔多", // Matias Fernandez-Pardo
        "Q100271491": "卢卡斯·霍尼切克", // Lukáš Horníček
        "Q15622117": "雅各布·墨菲", // Jacob Murphy
        "Q133248014": "埃文·雅万", // Ewen Jaouen
        "Q40471152": "乔·威洛克", // Joe Willock
        "Q6767750": "马克·吉莱斯皮", // Mark Gillespie
        "Q5213217": "丹·巴恩", // Dan Burn
        "Q65948595": "阿马尔·德蒂奇", // Amar Dedić
        "Q63228677": "雅各布·拉姆塞", // Jacob Ramsey
        "Q118780753": "刘易斯·迈利", // Lewis Miley
        "Q116753805": "奥斯曼·迪奥曼德", // Ousmane Diomande
        "Q72921909": "内科·威廉姆斯", // Neco Williams
        "Q118220069": "穆里略", // Murillo
        "Q27832634": "伊布拉欣·桑加雷", // Ibrahim Sangaré
        "Q42396622": "卡勒姆·哈德森-奥多伊", // Callum Hudson-Odoi
        "Q29419531": "尼古拉斯·多明格斯", // Nicolás Domínguez
        "Q74548": "克里斯·伍德", // Chris Wood
        "Q28147578": "摩根·吉布斯-怀特", // Morgan Gibbs-White
        "Q65030995": "伊戈尔·杰苏斯", // Igor Jesus
        "Q66685965": "约翰·维克托", // John Victor
        "Q61439485": "丹·恩多耶", // Dan Ndoye
        "Q70068408": "阿诺·卡利穆恩多", // Arnaud Kalimuendo
        "Q99584177": "利亚姆·德拉普", // Liam Delap
        "Q20190657": "克萨韦尔·施拉格", // Xaver Schlager
        "Q28794002": "瑞安·耶茨", // Ryan Yates
        "Q123383036": "雅伊尔·库尼亚", // Jair Cunha
        "Q108653498": "詹姆斯·麦卡蒂", // James McAtee
        "Q96678379": "卢卡·内茨", // Luca Netz
        "Q6792066": "马茨·塞尔斯", // Matz Sels
        "Q56703599": "丹尼尔·穆尼奥斯", // Daniel Muñoz
        "Q23887939": "尼古拉·米伦科维奇", // Nikola Milenković
        "Q70276774": "史蒂文·本达", // Steven Benda
        "Q20730338": "奥拉·艾纳", // Ola Aina
        "Q115751484": "尼科洛·萨沃纳", // Nicolò Savona
        "Q28868192": "凯文·丹索", // Kevin Danso
        "Q56588154": "丹尼尔·巴拉德", // Daniel Ballard
        "Q135855436": "达扬·梅塔利", // Dayann Methalie
        "Q113510254": "切姆斯丁·塔勒比", // Chemsdine Talbi
        "Q16229852": "艾伦·布朗", // Alan Browne
        "Q57456997": "布莱恩·布罗比", // Brian Brobbey
        "Q109301509": "尼尔森·安古罗", // Nilson Angulo
        "Q116077683": "克里斯·瑞格", // Chris Rigg
        "Q2036160": "托马斯·默尼耶", // Thomas Meunier
        "Q16236417": "卢克·奥尼恩", // Luke O'Nien
        "Q121032499": "罗曼·芒德尔", // Romaine Mundle
        "Q41800131": "奥马尔·阿尔德雷特", // Omar Alderete
        "Q24451748": "雷尼尔多·曼达瓦", // Reinildo Mandava
        "Q58484930": "威尔逊·伊西多尔", // Wilson Isidor
        "Q108924143": "哈比卜·迪亚拉", // Habib Diarra
        "Q20745071": "诺尔迪·穆凯莱", // Nordi Mukiele
        "Q7519380": "西蒙·摩尔", // Simon Moore
        "Q122789696": "罗宾·罗夫斯", // Robin Roefs
        "Q112112992": "诺亚·萨迪基", // Noah Sadiki
        "Q64009974": "恩佐·勒菲", // Enzo Le Fée
        "Q140986989": "朱尔·阿霍卡", // Jules Ahoka
        "Q74222613": "梅尔克·埃尔博里", // Melker Ellborg
        "Q110425651": "特赖·休姆", // Trai Hume
        "Q514427": "格拉尼特·扎卡", // Granit Xhaka
        "Q137796970": "若瑟兰·塔比", // Jocelin Ta Bi
        "Q113133054": "马利克·福法纳", // Malick Fofana
        "SUN-ajialese": "阿吉·阿莱塞", // Aji Alese
        "Q106860208": "阿卜杜拉·巴", // Abdoullah Ba
        "Q141915563": "费利克斯·斯科特", // Felix Scott
        "Q136525746": "胡安·里克尔梅·安古洛", // Juan Riquelme Angulo
        "Q117866426": "帖木儿·图特洛夫", // Timur Tuterov
        "Q141915569": "汤姆·普罗克特", // Tom Proctor
        "Q15915040": "安迪·罗伯逊", // Andy Robertson
        "Q21620666": "托辛·阿达拉比奥约", // Tosin Adarabioyo
        "Q23413053": "马科斯·塞内西", // Marcos Senesi
        "Q66828825": "扬·保罗·范赫克", // Jan Paul van Hecke
        "Q65925174": "哈维·西蒙斯", // Xavi Simons
        "Q44737408": "康纳·加拉格尔", // Conor Gallagher
        "Q20806743": "理查利松", // Richarlison
        "Q17517177": "詹姆斯·麦迪逊", // James Maddison
        "Q108106700": "马蒂斯·特尔", // Mathys Tel
        "Q73825355": "德斯蒂尼·乌多杰", // Destiny Udogie
        "Q114826394": "阿奇·格雷", // Archie Gray
        "Q115371638": "卢卡斯·贝里瓦尔", // Lucas Bergvall
        "Q43402334": "桑德罗·托纳利", // Sandro Tonali
        "Q99485542": "萨维尼奥", // Savinho
        "Q114870703": "马特乌斯·费尔南德斯", // Mateus Fernandes
        "Q18336397": "多米尼克·索兰克", // Dominic Solanke
        "Q56877051": "穆罕默德·库杜斯", // Mohammed Kudus
        "Q59914139": "德扬·库卢塞夫斯基", // Dejan Kulusevski
        "Q28065104": "奥马尔·马尔穆什", // Omar Marmoush
        "Q44080929": "佩德罗·波罗", // Pedro Porro
        "Q58494476": "米哈伊洛·穆德里克", // Mykhailo Mudryk
        "Q113464781": "威尔逊·奥多贝尔", // Wilson Odobert
        "Q18817134": "罗德里戈·本坦库尔", // Rodrigo Bentancur
        "Q124647398": "安东宁·金斯基", // Antonín Kinský
        "Q93555": "本·戴维斯", // Ben Davies
        "Q69812902": "米奇·范德文", // Micky van de Ven
        "Q510401": "马丁·杜布拉夫卡", // Martin Dúbravka
        "Q107316392": "布兰登·奥斯汀", // Brandon Austin
        "Q133455007": "卢卡·威廉姆斯-巴尼特", // Luca Williams-Barnett
        "Q56043276": "罗伯特·桑切斯", // Robert Sánchez
        "Q101053044": "皮耶罗·欣卡皮耶", // Piero Hincapié
        "Q137920955": "伊费·易卜拉欣", // Ife Ibrahim
        "Q127703410": "凯达赫·奥尼尔", // Ceadach O'Neill
        "Q137011789": "萨姆·阿拉比", // Sam Alabi
        "COV-isaacmoore": "艾萨克·摩尔", // Isaac Moore
        "COV-callumperry": "卡勒姆·佩里", // Callum Perry
        "Q122972260": "尤努斯·埃姆雷·科纳克", // Yunus Emre Konak
        "Q142639770": "德克斯特·奥利弗", // Dexter Oliver
    ]
}
// END generated mainland names
