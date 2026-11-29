#!/usr/bin/env node
// Patches expo-audio's iOS MediaController (the Lock Screen / Control Center "Now Playing" card)
// before the native build. Run after `npm ci` / `expo prebuild`, before `pod install`.
//
// 1. Artwork once per song. expo-audio rebuilds the Now Playing info on every status tick
//    (4×/s while playing) and each time re-downloads and re-decodes the cover from its URL.
//    Now it is loaded once per URL and reused. The stale-snapshot race is also gone: a late
//    download used to write back an old copy of the info (old title, old position).
// 2. The sung lyric line on the Lock Screen. HolySicAudioSession posts the
//    "HolySicNowPlayingLine" notification (the line plus the song title it belongs to). The
//    card shows it as long as that song is still playing; when the song changes or the line
//    is cleared, the song's own title / artist come back.
//
// Idempotent: a file that is already patched is left alone. If expo-audio changes the code
// this patch expects, the build fails loudly here instead of shipping without the patch.

const fs = require('fs');
const path = require('path');

const file = path.join(process.cwd(), 'node_modules', 'expo-audio', 'ios', 'MediaController.swift');
if (!fs.existsSync(file)) {
  console.log('patch-expo-audio: expo-audio not installed, nothing to do');
  process.exit(0);
}
let src = fs.readFileSync(file, 'utf8');
const MARK = '// HOLYSIC-PATCH v1';
if (src.includes(MARK)) {
  console.log('patch-expo-audio: already patched');
  process.exit(0);
}

const edits = [
  {
    name: 'init',
    from: `  private var cachedArtwork: MPMediaItemArtwork?\n`,
    to: `  private var cachedArtwork: MPMediaItemArtwork?\n\n  ${MARK}\n  private var artworkTriedAt = Date.distantPast\n\n  init() {\n    HolySicLine.start()\n  }\n`,
  },
  {
    name: 'artwork once per URL',
    from: `      if let artworkUrl = userMetadata.artworkUrl {
        if currentArtworkUrl != artworkUrl {
          currentArtworkUrl = artworkUrl
        } else {
          if let cachedArtwork {
            nowPlayingInfo[MPMediaItemPropertyArtwork] = cachedArtwork
            self.nowPlayingInfoCenter.nowPlayingInfo = nowPlayingInfo
          }
        }
        loadArtworkFromURL(url: artworkUrl) { [weak self] artwork in
          if let artwork {
            self?.cachedArtwork = artwork
            nowPlayingInfo[MPMediaItemPropertyArtwork] = artwork
            self?.nowPlayingInfoCenter.nowPlayingInfo = nowPlayingInfo
          }
        }
      }`,
    to: `      if let artworkUrl = userMetadata.artworkUrl {
        // HolySic: this runs on every status tick; load the cover once per URL (a failed
        // download is retried after 15 s, not 4× a second)
        let changed = currentArtworkUrl != artworkUrl
        if changed || (cachedArtwork == nil && Date().timeIntervalSince(artworkTriedAt) > 15) {
          if changed {
            currentArtworkUrl = artworkUrl
            cachedArtwork = nil
            nowPlayingInfo.removeValue(forKey: MPMediaItemPropertyArtwork)
          }
          artworkTriedAt = Date()
          loadArtworkFromURL(url: artworkUrl) { [weak self] artwork in
            guard let self, let artwork, self.currentArtworkUrl == artworkUrl else {
              return
            }
            self.cachedArtwork = artwork
            // merge into the info as it is NOW (not a snapshot from before the download)
            var latest = self.nowPlayingInfoCenter.nowPlayingInfo ?? [String: Any]()
            latest[MPMediaItemPropertyArtwork] = artwork
            self.nowPlayingInfoCenter.nowPlayingInfo = latest
          }
        } else if let cachedArtwork {
          nowPlayingInfo[MPMediaItemPropertyArtwork] = cachedArtwork
        }
      }`,
  },
  {
    name: 'apply the lyric line',
    from: `    nowPlayingInfoCenter.nowPlayingInfo = nowPlayingInfo
  }

  func clearNowPlayingInfo() {`,
    to: `    applyHolySicLine(to: &nowPlayingInfo, player: player)
    nowPlayingInfoCenter.nowPlayingInfo = nowPlayingInfo
  }

  func clearNowPlayingInfo() {`,
  },
];

for (const e of edits) {
  const n = src.split(e.from).length - 1;
  if (n !== 1) {
    console.error(`patch-expo-audio: "${e.name}" matched ${n}× (expected 1) — expo-audio changed?`);
    process.exit(1);
  }
  src = src.replace(e.from, e.to);
}

src += `
${MARK}
// MARK: - HolySic: the sung lyric line on the Lock Screen / Control Center
// HolySicAudioSession posts the line with the song title it belongs to; it applies only while
// that song is still the one playing (a late line can't land on the next song).
final class HolySicLine {
  static var forTitle: String?
  static var title: String?
  static var artist: String?
  private static var observer: NSObjectProtocol?

  static func start() {
    guard observer == nil else {
      return
    }
    observer = NotificationCenter.default.addObserver(
      forName: Notification.Name("HolySicNowPlayingLine"), object: nil, queue: .main
    ) { note in
      let info = note.userInfo ?? [:]
      HolySicLine.forTitle = info["for"] as? String
      HolySicLine.title = info["title"] as? String
      HolySicLine.artist = info["artist"] as? String
      MediaController.shared.refreshHolySicLine()
    }
  }
}

extension MediaController {
  func applyHolySicLine(to info: inout [String: Any], player: AudioPlayer) {
    guard let base = player.metadata else {
      return
    }
    if let wanted = HolySicLine.forTitle, wanted == base.title {
      if let t = HolySicLine.title {
        info[MPMediaItemPropertyTitle] = t
      }
      if let a = HolySicLine.artist {
        info[MPMediaItemPropertyArtist] = a
      }
    } else {
      if let t = base.title {
        info[MPMediaItemPropertyTitle] = t
      }
      if let a = base.artist {
        info[MPMediaItemPropertyArtist] = a
      }
    }
  }

  /// re-apply right away when a new line arrives (between the 250 ms status ticks)
  func refreshHolySicLine() {
    guard let player = activePlayer else {
      return
    }
    let center = MPNowPlayingInfoCenter.default()
    guard var info = center.nowPlayingInfo else {
      return
    }
    applyHolySicLine(to: &info, player: player)
    center.nowPlayingInfo = info
  }
}
`;

fs.writeFileSync(file, src);
console.log('patch-expo-audio: MediaController patched (artwork once per song, lyric line)');
