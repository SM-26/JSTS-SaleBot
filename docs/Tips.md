# Tips

Recurring tips are short question-and-answer posts, such as a FAQ reminder or a piece of technical advice, that the bot posts by itself in the sales group's topics, silently and one at a time. Moderators keep the pool of tips; an admin sets when they go out. When they go out and in what order is in [Rollout](Rollout.md#tips-adintervalhours).

## Add a tip (moderators)

In a private chat with the bot:

1. Send `/newTip`.
2. Paste the tip as one message: the first line is the question, the rest is the answer. A copy from Telegram that still starts with `[date time] Name:` is fine, the bot drops that part. An answer line that starts with a short label and a colon (`Closed Bolt: ...`) gets the label highlighted.
3. Pick the topic. The buttons come from `adTopics` ([Config](Config.md)), and General is always there.
4. Check the preview, which shows the post as members will see it, and press Save. The same question can't be saved twice.

`/cancel` stops at any step. A tip with any Hebrew in it is posted right-to-left, even when a line starts with an English word.

## List and delete

`/listTips` lists every tip with its topic, 10 to a message, with a 🗑 button for each. Deleting is immediate and has no undo. There is no edit: delete the tip and add it again.

## Set it up (admins)

1. In `config.json`, list the topics moderators may pick in `adTopics` (`{ "<topicId>": "<button label>" }`), then restart the bot. `/config` doesn't take this key.
2. `/config adQuietHours 00:00-08:00` sets the hours (Israel time) when nothing goes out. The default is `22:30-08:00`.
3. `/config adIntervalHours 1` switches tips on: one every hour, or any other number of hours, fractions included (`0.5`). The first tip can go out within a minute.

`/config adIntervalHours null` switches them off again; tips already posted stay in the group.

## Load many tips at once

`pnpm run import-ads -- <file> <topicId>` reads a pasted Telegram copy (each tip starts with `[date time] Name: question`, then its answer lines) and saves every tip into one topic. Topic `1` is General. It needs `MONGO_URI`, refuses a production `BOT_TOKEN` unless `--prod` is given, and skips questions already saved.
