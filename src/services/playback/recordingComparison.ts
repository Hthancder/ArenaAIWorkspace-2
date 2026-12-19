import type { Track } from '../../types/music';
import { measuredSeconds } from './scheduledTrackSelection';

const normalize = (value: string) => value.trim().normalize('NFC').toLowerCase().replace(/\s+/g, ' ');
const isrc = (track: Track) => {
  const code = track.isrc?.trim().replace(/-/g, '').toUpperCase();
  return code && /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(code) ? code : undefined;
};

// These labels must be stated by the source. Do not classify a song from its title's ordinary words.
function versionOf(title: string) {
  const match = /\s(?:\((live|studio)(?: version)?\)|\[(live|studio)(?: version)?\])$/i.exec(title.trim());
  return match ? { title: normalize(title.trim().slice(0, match.index)), label: (match[1] ?? match[2]).toLowerCase() } : undefined;
}

export function compareRecordings(left: Track, right: Track, room?: number) {
  const leftSeconds = measuredSeconds(left);
  const rightSeconds = measuredSeconds(right);
  const leftCode = isrc(left);
  const rightCode = isrc(right);
  const leftVersion = versionOf(left.title);
  const rightVersion = versionOf(right.title);
  const credits = (track: Track) => (track.artists?.length ? track.artists : [track.artist]).map(normalize);
  const leftArtists = credits(left);
  const rightArtists = credits(right);
  const matchingArtist = leftArtists.length === rightArtists.length &&
    leftArtists.every((artist, index) => !!artist && artist === rightArtists[index]);
  const corroboratesSame = matchingArtist && normalize(left.title) === normalize(right.title) &&
    (!leftSeconds || !rightSeconds || Math.abs(leftSeconds - rightSeconds) <= 2);

  let relationship: 'same_recording' | 'different_recordings' | 'unverified' = 'unverified';
  if (leftCode && leftCode === rightCode && corroboratesSame) relationship = 'same_recording';
  if (leftCode && rightCode && leftCode !== rightCode && matchingArtist &&
      leftVersion && rightVersion && leftVersion.title === rightVersion.title &&
      leftVersion.label !== rightVersion.label) relationship = 'different_recordings';

  return {
    relationship,
    leftSeconds,
    rightSeconds,
    // Positive means the candidate leaves time to spare. Unknown metadata cannot certify a fit.
    difference: room !== undefined && rightSeconds > 0 ? room - rightSeconds : undefined,
    canReplace: room === undefined || (rightSeconds > 0 && rightSeconds <= room),
  };
}
