# Ads (recurring tips) — design

## Why
The group keeps answering the same questions (LiPo care and the like). Moderators keep a pool of
question/answer tips, and the bot reposts one in its topic on a fixed rhythm, so the answers stay
visible without anyone retyping them. Tips, not paid ads.

## Goals
- `/newTip` (mod and above): a short wizard that saves one tip with a question, an answer and a topic.
- `/listTips` (mod and above): shows every tip with a Delete button. No editing: delete it and create it again.
- Every `adIntervalHours`, post one tip in its own topic of `approvedGroupId`. The order is random,
  and every tip goes out once before any repeats.

## Non-goals
- No editing, no scheduling per tip, no stats, no pinning.
- No deleting earlier tip posts when the next one goes out.
- No discovering topics automatically. The Bot API has no method that lists a group's forum topics.

## Approaches
- A. Remember topics as the bot sees messages in them. Works without config, but a quiet topic has no button.
- B. Run `/newTip` inside the target topic. No buttons, and the command shows up in public.
- **C. List the topics in config by hand (picked by the owner).** Simple and predictable; the owner keeps the list current.

## Design
**Config**
- `adTopics`: `{ "<topicId>": "<button label>" }`. Edited in `config.json`, not through `/config`,
  because `/config` only takes single values. An empty map leaves only a General button.
- `adIntervalHours`: a number or `null`, e.g. `1` for hourly or `168` for weekly. `null` (the default)
  means no tips are posted: this is the kill switch. Any positive number, not just whole hours: `0.5` is every 30 minutes, `0.25` every 15.
  An interval from the last post, not cron: no second syntax to learn, `/config` sets it, and a restart
  never skips or doubles a post. Cost: the time of day drifts from wherever the first post landed.

- `adQuietHours`: `"HH:MM-HH:MM"` in Israel time, or `""` for none. Default `"22:30-08:00"`. The range
  may cross midnight. Set through `/config` (a string checked by a pattern). No tip goes out inside it.
  A tip that comes due then waits and goes out at the end of the quiet hours. The next interval counts
  from that post.
  The time zone is a constant, `Asia/Jerusalem` (my call: the group is Israeli and there is no other
  time-of-day setting to share it with).

**Storage**
- A new `ads` collection holding `question`, `answer`, `topicId` (null = General), `createdBy`,
  `createdAt`, `shown` (bool) and `shownAt` (Date|null).

**Wizard**
- The flow lives in `session.data.pendingAd`, so it survives a restart.
- `/newTip` asks for the text. The first line becomes the question, the rest becomes the answer;
  both must be non-empty.
- Then come topic buttons from `adTopics`, plus General. Then a preview with Save / Cancel.
- Works in a private chat only, so drafts never appear in the group. `/cancel` clears it.

**Scheduler**
- A `sweeper` job runs every minute, so `0.25` hours and the end of the quiet hours land on time.
- Nothing happens inside the quiet hours.
- (Added after review) A tip goes only to a topic where a person wrote since that topic's last tip (`tip_activity`, recorded from
  sales-group messages while tips are on). No such topic: skip, check again an hour later.
- When `adIntervalHours` is set, the job finds the newest `shownAt`. If that time plus the interval
  has passed (or no tip has ever gone out), it picks a random tip with `shown: false`.
- When every tip is shown, the job sets all of them back to `shown: false` first. It marks the tip
  `shown` through a single atomic `findOneAndUpdate`, then posts it.
- Sent to `approvedGroupId` in the tip's topic as one rich message, silently (`disable_notification: true`,
  so members get no sound or alert) (owner picked preview "1א"):
  - a red (`danger`) badge button "💡 טיפ קבוע" on top;
  - the question as a size-2 heading;
  - the answer in a block quote, one paragraph per line. A line starting with a short label
    (`label: ...`, label up to 40 chars) gets the label bold and highlighted (`marked`);
  - footer `📌 #טיפ · ...` (a real hashtag, so tapping it lists every tip).
- The badge links to `https://t.me/<bot>?start=faq`. That is a new start payload `faq` which opens
  the FAQ root, the same as `/faq` (when `enableFaq` is off it falls through to the normal /start).
  It is pinned in `checkCallbackData.ts` next to `faq_1`.
- If the send fails (for example, the topic was deleted), the job logs `[ERROR - ads]`. The tip
  stays marked, so one bad tip never blocks the rest.

**Import of the existing tips**
- A one-off script, `scripts/importAds.ts <file> <topicId>`, reads a pasted Telegram chat copy. Each
  `[dd/mm/yyyy hh:mm] Name: ` line starts a new tip; the first line is the question, the rest is the answer.
- The owner's 24 tips go to topic `1` (General) on the test bot first. The owner runs the
  production import.
- It skips a tip whose question already exists, so running it twice adds nothing.

**Docs and checks**
- Update [Commands](../../docs/Commands.md), [Config](../../docs/Config.md) and [Rollout](../../docs/Rollout.md).
- Add locale keys in every language.
- Add a `check-ads` script that covers parsing the text, the deck order (no repeat before the
  round is used up) and the interval gate.

## Left to the builder
- Callback names (new and short, e.g. `ad_t_<topicId>`, `ad_s`, `ad_x`, `ad_d_<adId>`).
- Splitting `/listTips` into several messages when it gets long.
