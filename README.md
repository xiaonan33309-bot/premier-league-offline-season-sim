# Premier League: Offline Season Sim

An open-source, single-player iPhone football manager for England's 2026/27 Premier League season. Choose a club, name its starting eleven and watch a numbered 2D pitch with live commentary. During a match you can change formation, set team instructions (mentality, pressing, tempo and width) and make substitutions. Player movement, decisions, the referee's clock and every simulated result are computed on the device.

This project is a port of [Serie A: Offline Season Sim](https://github.com/xiaonan33309-bot/serie-a-offline-season-sim) and keeps its match engine, app and tooling. Contributions are welcome under the [MIT license](LICENSE).

## Port status

| Area | State |
| --- | --- |
| Clubs | All 20 clubs of 2026/27, including promoted Coventry City, Hull City and Ipswich Town, with English, Chinese and Japanese names and kit colours (`Tools/season.mjs`). |
| Fixtures | All 380 fixtures from [openfootball](https://github.com/openfootball/football.json) `2026-27/en.1.json`, kickoffs in UK time ([CSV](docs/2026-27-premier-league-fixtures.csv)). |
| Scores | Results that openfootball has published. The rest of the played rounds still need a second source (the English Wikipedia season article). |
| Ratings history | Premier League and Championship results 2017/18 to 2025/26 from openfootball, used for the pre-match forecasts. |
| Squads and players | Not yet bundled. The open squad file, Wikidata names and the club season articles still have to be read for the 20 English clubs. Until then the bundled season has no players and the test suite that plays matches does not pass. |
| Match reports, bookings, scorers, injuries and news | Still read from Italian sources; to be moved to English ones. The scheduled data workflows are disabled until then. |
| Match model | Trained on public Wyscout event data from Serie A; the same public dataset also covers the 2017/18 Premier League for a future refit. |

## Run the iPhone app

1. On a Mac with Xcode 26 or later, open [Touchline.xcodeproj](Touchline.xcodeproj).
2. Choose the **Touchline** scheme and an iPhone simulator running iOS 17 or later. Press **Run**. For a physical device, select your own development team in Signing & Capabilities.
3. Choose your club. Open Settings to change your language, update data now or connect an optional Sportmonks account.

`Touchline` is the internal Xcode project and scheme name. SwiftUI handles the screens, SpriteKit renders the pitch, JavaScriptCore runs the match logic and SQLite stores the season and both report histories. There is no application backend to deploy.

## Develop and test

From the repository root, use Node.js 24 to install the locked dependencies and run the tests.

```sh
npm ci
npm test
```

To see how a complete match works without Xcode or live data, run the [synthetic replay example](docs/MATCH_ENGINE.md#a-credential-free-replay-check). It creates two invented lineups, plays to 15 minutes, restores a checkpoint and checks both event histories and player reports through full time. To run native tests on a Mac, select the Touchline scheme in Xcode and use **Product → Test**. The [iOS workflow](.github/workflows/ios.yml) defines the automated build checks.

The [match-engine guide](docs/MATCH_ENGINE.md) explains how passes, runs, shot probabilities, recent form, fatigue and added time are computed. The [contributor guide](CONTRIBUTING.md) covers the data contracts, local storage, localization and how to compare an algorithm change with the previous model.

## License and data

See the [project license](LICENSE) for original project code. Third-party software, season data and model inputs have separate notices, including author credits and applicable data licenses. Keep personal football-data tokens in the iOS Keychain and Apple signing credentials in your release environment. [Data and dependency notices](Touchline/Resources/Notices.txt)
