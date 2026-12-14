# Personal AI DJ

The DJ can prepare a mix from music you own and new catalogue results, or answer a question about an actual listening day. The app verifies tracks, counts and dates. A model saying “I made a playlist” is not a playlist: you review the card and decide whether to play, queue or save it.

## Thử trong app

1. Vào **AI & Quyền riêng tư → Kết nối & mô hình**, lưu endpoint và model hỗ trợ gọi công cụ. Trong **Quyền & dữ liệu**, bật AI DJ và xác nhận đúng nơi nhận. Tra thư viện, xem trình phát và tra lịch sử theo ngày là các lựa chọn riêng.
2. Trong **Nói với DJ**, thử: *“Tạo playlist từ một bài đã thích và một bài mới theo từ khóa night jazz.”* Bật quyền tra nhạc đã lưu nếu muốn dùng phần đã thích. Xem danh sách và bấm **Lưu playlist** nếu đồng ý; chưa bấm thì playlist chưa được tạo.
3. Thử *“Thứ Ba tuần trước mình nghe những bài gì?”* với quyền tra lịch sử theo ngày. Đọc ngày và số lượt trên thẻ lịch sử; ngày lưu một ghi chú không chứng minh bạn đã nghe bài đó.
4. Muốn đổi một tin đã gửi? Chọn **Tuỳ chọn → Sửa và gửi lại**. App xoá tin đã chọn và phần sau trong chính hội thoại đó; không giữ bản sao. Sửa bản nháp rồi bấm **Gửi bản sửa**.

5. Trong thẻ đề xuất, chọn **Thay một bài trong bản xem trước**, chọn đúng vị trí rồi chọn bài thay thế. Kiểm tra cặp bài cũ → mới và xác nhận. **Hoàn tác thay bài ở vị trí…** chỉ trả lại thay đổi đó nếu vị trí vẫn hợp lệ; không xoá các chỉnh sửa khác, không sửa playlist hoặc hàng chờ.

## What happens in a turn

- **Playlist goals.** For a recognised English/Vietnamese request for a list of songs, the agent checks progress against a real preview (and the requested count when recognised). It can try a different search when a source is empty, partial or unavailable. Repeated identical queries do not mean new evidence. It reports a verified preview, a partial result, or that it could not build one. It does not fill missing slots with invented tracks.
- **Tools, not unrestricted access.** Eight compiled capabilities: search enabled catalogues, inspect current playback, read up to eight upcoming queue items, consult the last visible proposal, find saved tracks, recall a listening day, suggest a memory, and propose a queue. Only eligible tools are offered. Catalogue search returns at most 24 compact rows; saved lookup returns at most 12 from Likes or one unambiguously named personal playlist in the request. It does not list private collection names. Limits are 100 playlists and 1,000 tracks scanned per saved lookup.
- **Bounds.** A goal turn gets at most seven provider calls and eight tool calls; ordinary turns allow up to four tool rounds then a final answer. The turn deadline is no more than 120 seconds. No-progress limits can stop a turn earlier. The configured context budget limits prior messages and reserves output tokens for each call; the input token estimate is not the endpoint's exact tokenizer.
- **Confirmation.** The app resolves only disclosed handles. At confirmation it rechecks the visible card, blocked tracks, and the source, current membership and recipient permission for private rows. Repeated taps do not repeat the same successful action on that card. Neither asking for an action nor opening the preview starts playback or edits a library. An independently tapped action already completed cannot be undone by cancelling chat.

## Personal context and its recipients

**Personalization & memory**, **Permissions & data**, **Connection & model**, **How the DJ responds**, and **Manage local data** are separate settings pages. Review the saved provider, not an unsaved URL draft. A partial/obsolete consent is not a grant; changing endpoints requires fresh confirmation and never reuses the former endpoint's credentials.

| Context | Boundary |
|---|---|
| Prompt and conversation | Sent to the configured inference endpoint with current consent and a bounded history. Replies derived from private context carry its permission and recipient; they are not replayed to a different recipient or after the relevant permission is removed. Replies from older app versions without origin metadata stay readable on the device, but are omitted from model history, even after regrant. Revoking consent cannot retract completed transfers. |
| Public catalogue | An enabled music catalogue receives a search phrase, not library records, notes or event logs. Once private context is involved, outbound phrases must come from the user's request rather than a new phrase invented from private data. No stream URLs, artwork URLs or device IDs are needed in model tool results. |
| Saved music and playback | Separate opt-ins. The model gets bounded display metadata, not library dumps or arbitrary device access. A playable proposal uses per-turn handles; listening history and queue positions are not playable IDs. |
| Dated notes | A note's creation/edit date describes a local note, not a listening event. A suggestion is based on an exact, self-stated musical preference, not inferred behaviour. You can edit, dismiss or save it; a suggestion never writes itself. Local notes and sharing notes with the endpoint are separate decisions. Up to 20 notes, 160 characters each; the selected prompt block is at most 900 characters. |
| Listening day | A separate opt-in from the composer's listening-taste summary. The user must ask about listening and name a resolvable day. The app computes local midnight boundaries, including daylight-saving changes. The eligible play count and up to 12 chronological title/artist pairs can go to the chosen endpoint, but exact event times, local IDs and file paths stay on device. |

A listening day counts retained, distinct non-live play events after at least 30 seconds, or half a known shorter track. Opening a track, skipping it immediately, or writing a note does not count. Separate plays of the same song can count twice. Device history is capped at 2,000 events; zero results means **none found in retained history**, not “you never listened.” At the 2,000-event cap, the oldest retained day and any previous day may be incomplete, even when the app finds some plays. Use an ISO date if a weekday or numeric date is ambiguous. “Last Tuesday” means the previous occurrence; “thứ Ba tuần trước” means Tuesday of the previous Monday–Sunday week.

## Editing history

**Options → Rewind before message** shows how many messages will be removed. Confirm to delete the selected user turn and everything after it **from this same conversation**. No archive or restorable branch is created. Only after the cut is saved, the tab where you confirmed asks the DJ to continue from the most recent remaining user request, without adding a duplicate user message. If none remains, it waits for input. Reopening the app or observing the change in a second tab never starts a continuation. **Edit and resend** makes the same cut and puts the selected text into a temporary draft; only **Send edit** contacts the endpoint. Closing the app discards this unsent draft. Old replies, proposal cards and model context cannot return after reopening. Previously approved playback, playlists and saved notes are not undone. If storage refuses the change, the original transcript stays intact. Open tabs compare the current stored revision before sending, accepting a reply or writing. If another tab changed the conversation, the stale turn is cancelled instead of restoring deleted text; independent conversations are merged by ID. The web app requires a secure context (HTTPS or localhost) and Web Locks support to make concurrent chat writes safe.

## Apply and verify

From a checkout containing `047c01d`, use the **cumulative patch based on that commit** in a fresh worktree. Do not apply it on top of a previously applied patch.

```sh
git worktree add -b holysic-personal-ai ../holysic-personal-ai 047c01d
cd ../holysic-personal-ai
PATCH=/absolute/path/to/the-delivered-cumulative.patch
git apply --check "$PATCH" && git apply "$PATCH"
npm ci
npm run typecheck
npm run web
```

Stop the dev server before the following checks. In a POSIX shell, install optional test runners outside the repo; use Node 20+ compatible with this Expo version and Python 3.10+:

```sh
T=$(mktemp -d)
npm install --prefix "$T" tsx@4 jsdom@26
for f in scripts/tests/*.test.ts; do TZ=UTC "$T/node_modules/.bin/tsx" "$f" || exit 1; done
python3 -m unittest discover -s scripts/tests -p 'test*.py'
npm run build:web -- --output-dir "$T/web"
NODE_PATH="$T/node_modules" node scripts/tests/ai-dj-web-smoke.cjs "$T/web"
python3 -m venv "$T/venv"
"$T/venv/bin/python" -m pip install playwright
"$T/venv/bin/python" -m playwright install chromium
for f in scripts/tests/*smoke.py; do "$T/venv/bin/python" "$f" "$T/web" || exit 1; done
"$T/venv/bin/python" scripts/tests/ai-dj-mixed-preview-web-smoke.py "$T/web" --timed
```

The real-entry tests include `ai-dj-app-handoff.test.ts` and `ai-dj-listening-handoff.test.ts`. Browser fixtures cover explicit Save of a mixed playlist (including storage failure and retry), note suggestions, verified listening evidence, settings navigation, destructive transcript edits, cross-tab stale/out-of-order writes and real chunked Markdown rendering. Assistant formatting supports headings, lists, emphasis, quoted and fenced text, inline code and completed HTTP(S) links. HTML is plain text; neither streamed links nor code trigger an action by themselves. They intercept external traffic and require no live model key. These checks do not certify native audio routes, every model's tool-calling support, or the completeness of historic listening data.

**Next verification priorities:** (1) repeat mixed-playlist acceptance, stop and endpoint revocation on a physical iOS/Android device; (2) exercise both provider API formats against a consenting user's real model, particularly on small context windows; (3) add date expressions only when their locale and ambiguity can be tested without widening history access.

See [scoped picker specification](AI-DJ-PICKERS-SPEC.md) for the supported track replacement and undo, Ask DJ item disclosure, and timed mix with a pinned closing track.
