import type { VideoPlayer } from 'expo-video';

type Picture = Pick<VideoPlayer, 'playing' | 'play' | 'pause' | 'status' | 'duration' | 'currentTime' | 'playbackRate'>;
type Frame = { now:number; audio:number; rate:number; shift:number; moving:boolean; nudge:boolean };

/** One controller per source. The audio engine is always authoritative. */
export function createMvSync() {
  let seekAt = -Infinity, lead = .15, learnAt = 0;
  let previous: Frame | undefined;
  let stallT = -1, stallSince = 0, direction = 0;
  let waiting = false;
  return (player: Picture, frame: Frame) => {
    const { now, audio, rate, shift, moving, nudge } = frame;
    const target = audio + shift;
    const elapsed = previous ? Math.max(0, now - previous.now) / 1000 : 0;
    const jumped = !!previous && Math.abs(audio - previous.audio -
      (previous.moving ? elapsed * previous.rate : 0)) > .6;
    const adjusted = !!previous && shift !== previous.shift;
    // A stationary decoder does not catch up. One fine seek on the paused
    // timeline must replace the still, even below the moving drift threshold.
    const scrubbed = !!previous && !moving && !previous.moving && audio !== previous.audio;
    previous = frame;
    const duration = player.duration;
    const atEnd = duration > 0 && target >= duration - .2;
    const ct = player.currentTime;
    const loading = player.status === 'loading';
    const drift = ct - target;
    const distance = Math.abs(drift);
    const seek = (seconds: number, running: boolean) => {
      player.currentTime = Math.max(0, seconds);
      seekAt = now;
      learnAt = running ? now + 450 : 0;
      direction = 0;
      stallT = -1;
      waiting = true;
    };
    if (!moving || target < 0 || atEnd) {
      // Rate writes can start AVPlayer even while the music is paused.
      if (player.playing) player.pause();
      stallT = -1;
      learnAt = direction = 0;
      const still = atEnd ? Math.max(0, duration - .1) : Math.max(0, target);
      const requested = adjusted || jumped || scrubbed;
      if (Math.abs(ct - still) > (requested ? .04 : .5) &&
          (requested || (!loading && now - seekAt > 800))) seek(still, false);
      return;
    }
    const setRate = (r:number) => {
      if (Math.abs(player.playbackRate - r) > .001) player.playbackRate = r;
    };
    // Re-seeking on every loading tick can cancel the decoder's pending request.
    // A new scrub or timing adjustment still takes priority immediately.
    if (loading && !jumped && !adjusted) {
      stallT = -1;
      if (!waiting && !player.playing) player.play();
      waiting = true;
      return;
    }
    waiting = false;
    if (Math.abs(ct - stallT) > .05) {
      stallT = ct;
      stallSince = now;
    }
    const stalled = now - stallSince > 1600 && now - seekAt > 6000 &&
      player.status === 'readyToPlay';
    const settling = now - seekAt < 1200;
    if (adjusted || (jumped && distance > .08) || stalled ||
        (!settling && (nudge || distance > .6))) {
      if (stalled) player.pause();
      seek(target + lead * rate, true);
      setRate(rate);
    } else if (!settling || distance <= .6) {
      if (learnAt && now >= learnAt) {
        learnAt = 0;
        if (distance < 1.5) lead = Math.max(0, Math.min(.65, lead - drift * .6 / rate));
      }
      // Enter correction at 120ms, leave at 40ms to avoid repeated rate changes.
      const sign = Math.sign(drift);
      direction = distance > .12 || (direction === sign && distance >= .04) ? sign : 0;
      setRate(rate * (1 - direction * (distance > .3 ? .06 : .03)));
    }
    if (!player.playing) player.play();
  };
}
