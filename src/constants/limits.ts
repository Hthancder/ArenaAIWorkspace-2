// How much listening history the app keeps. Home reads it for what it may say about you — the
// throwback mix wants plays from 1–6 months ago, "Kỷ niệm" looks a week / month / year back — and
// 600 plays reached back only a couple of weeks for someone who listens a lot. Each event is a
// few hundred bytes, so 2000 is ~1 MB on disk; the History list still shows the newest 600.

/** listening events kept (newest first) */
export const HISTORY_CAP = 2000;
/** rows the History list in Library goes up to (it renders every row it shows) */
export const HISTORY_SHOWN = 600;
