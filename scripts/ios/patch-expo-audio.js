#!/usr/bin/env node
// Patches expo-audio's iOS MediaController (the Lock Screen / Control Center "Now Playing" card)
// before the native build. Run after `npm ci` / `expo prebuild`, before `pod install`.
//
// 1. Artwork once per song. expo-audio rebuilds the Now Playing info on every status tick
//    (4×/s while playing) and each time re-downloads and re-decodes the cover from its URL.
//    Now it is loaded once per URL and reused. The stale-snapshot race is also gone: a late
//    download used to write back an old copy of the info (old title, old position).
// 2. The lyric line on the Lock Screen (src/services/nowPlaying/lockLine.ts) goes through
//    expo-audio's own updateLockScreenMetadata; with (1) a new line no longer re-downloads the
//    cover, and the late write-back can no longer put an old line (or old title) back.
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
const MARK = '// HOLYSIC-PATCH v2';
const COMMANDS = '// HOLYSIC-COMMANDS v1';
const CLOCK = '// HOLYSIC-JUKEBOX-CLOCK v1';
const recordsFile = path.join(path.dirname(file), 'AudioRecords.swift');
let records = fs.readFileSync(recordsFile,'utf8');

const edits = [
  {
    name: 'init',
    from: `  private var cachedArtwork: MPMediaItemArtwork?\n`,
    to: `  private var cachedArtwork: MPMediaItemArtwork?

  ${MARK}
  private var artworkTriedAt = Date.distantPast
`,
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
];

for (const e of (src.includes(MARK) ? [] : edits)) {
  const n = src.split(e.from).length - 1;
  if (n !== 1) {
    console.error(`patch-expo-audio: "${e.name}" matched ${n}× (expected 1) — expo-audio changed?`);
    process.exit(1);
  }
  src = src.replace(e.from, e.to);
}

// Block-based MPRemoteCommand handlers must be removed by token. Replacing
// an AVPlayer for every track otherwise leaves multiple toggles on the headset.
if (!src.includes(COMMANDS)) {
  const names = ['play', 'pause', 'togglePlayPause', 'changePlaybackPosition', 'skipForward', 'skipBackward'];
  function once(from, to) {
    if (src.split(from).length !== 2) throw Error('Unexpected expo-audio remote command layout: ' + from);
    src = src.replace(from,to);
  }
  const enable = '  private func enableRemoteCommands(options: LockScreenOptions?) {';
  once(enable,`  ${COMMANDS}
  private var holyTargets: [(MPRemoteCommand, Any)] = []

  private func clearHolyTargets() {
    for (command, token) in holyTargets { command.removeTarget(token) }
    holyTargets.removeAll()
  }

${enable}
    clearHolyTargets()`);
  for (const name of names) {
    const add = 'remoteCommandCenter.' + name + 'Command.addTarget {';
    once(add, 'let ' + name + 'Token = ' + add);
  }
  const enabled = '    remoteCommandCenter.playCommand.isEnabled = true';
  once(enabled, '    holyTargets = [\n' + names.map(name =>
    '      (remoteCommandCenter.' + name + 'Command, ' + name + 'Token)'
  ).join(',\n') + '\n    ]\n' + enabled);
  once(names.map(name => '    remoteCommandCenter.' + name + 'Command.removeTarget(self)').join('\n'),
    '    clearHolyTargets()');
}

if (!src.includes(CLOCK)) {
  function exact(from,to) {
    if(src.split(from).length!==2)throw Error('Unexpected expo-audio clock layout: '+from);
    src=src.replace(from,to);
  }
  exact('    nowPlayingInfo[MPMediaItemPropertyPlaybackDuration] = player.duration\n    nowPlayingInfo[MPNowPlayingInfoPropertyElapsedPlaybackTime] = player.currentTime',
    '    '+CLOCK+'\n'+
    '    let origin = player.metadata?.holyOrigin ?? 0\n'+
    '    let measured = player.metadata?.holyDuration ?? player.duration\n'+
    '    nowPlayingInfo[MPMediaItemPropertyPlaybackDuration] = measured\n'+
    '    nowPlayingInfo[MPNowPlayingInfoPropertyElapsedPlaybackTime] = min(measured, max(0, player.currentTime - origin))');
  exact('    nowPlayingInfo[MPNowPlayingInfoPropertyPlaybackRate] = player.isPlaying ? player.ref.rate : 1.0',
    '    nowPlayingInfo[MPNowPlayingInfoPropertyPlaybackRate] = player.isPlaying ? player.ref.rate : 0.0');
  exact('      let seekTime = CMTime(seconds: event.positionTime, preferredTimescale: 1)\n      player.ref.seek(to: seekTime)',
    '      guard event.positionTime.isFinite else { return .commandFailed }\n'+
    '      if let origin = player.metadata?.holyOrigin, let lo = player.metadata?.holyMin, let hi = player.metadata?.holyMax {\n'+
    '        let seekTime = CMTime(seconds: min(hi, max(lo, event.positionTime + origin)), preferredTimescale: 1000)\n'+
    '        player.ref.seek(to: seekTime, toleranceBefore: .zero, toleranceAfter: .zero)\n'+
    '      } else {\n'+
    '        player.ref.seek(to: CMTime(seconds: event.positionTime, preferredTimescale: 1))\n'+
    '      }');
}
if (!records.includes(CLOCK)) {
  const begin='struct Metadata: Record {';
  if(records.split(begin).length!==2)throw Error('Unexpected ExpoAudio Metadata layout');
  records=records.replace(begin,begin+'\n  '+CLOCK+'\n'+
    '  @Field var holyOrigin: Double?\n  @Field var holyDuration: Double?\n  @Field var holyMin: Double?\n  @Field var holyMax: Double?');
}
fs.writeFileSync(recordsFile, records);
fs.writeFileSync(file, src);
console.log('patch-expo-audio: MediaController patched (artwork once per song)');
