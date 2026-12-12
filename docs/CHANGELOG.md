# Changelog

All notable changes to this project will be documented in this file.


## Version History
Unreleased - Docs and dev tooling only, nothing changes in the bot.
  - Docs:
    - New [Tips](Tips.md) page: adding, listing and deleting tips, and switching them on.
  - Dependencies:
    - `minimatch` override raised to `^11.0.8` (dev only, through ESLint and nodemon): fixes Dependabot alerts 23 (slow wildcard patterns) and 25 (`escape()`).
3.6.0 - Recurring tips.
  - Notes:
    - Rollback: `BOT_TAG=3.5.0`. The data changes are additive, so 3.5.0 runs on the same database and ignores them.
    - Off until an admin sets `adIntervalHours` (`config.json.example` ships `null`). Nothing reaches members before that.
    - Data change (additive): new collections `ads` (question, answer, topic, round flag) and `tip_activity` (last time a person wrote in each sales-group topic; written only while tips are on). Rollback: both are ignored.
    - New start payload `faq` (a tip's badge opens the FAQ menu), pinned next to `faq_1`. New callbacks `ad_t_`, `ad_s`, `ad_x`, `ad_d_`. Under an older version the badge gives the plain `/start` greeting.
  - Added:
    - **`/newTip` and `/listTips`** (moderators and up, in a private chat): add a tip in one paste, pick a topic from `adTopics`, preview, Save; list and delete. See [Commands](Commands.md).
    - **Rotation:** one tip every `adIntervalHours`, silent, outside `adQuietHours` (default `22:30-08:00`, Israel time), shuffled with no repeat before the round is used up. See [Rollout](Rollout.md#tips-adintervalhours).
    - **No tips into a silent topic:** a tip goes only to a topic where someone wrote since its last tip; otherwise it waits and the bot checks again an hour later.
    - **`pnpm run import-ads`** loads tips from a pasted Telegram copy.
  - Dependencies:
    - `node-telegram-bot-api` 2.4.0 → 2.5.0 (Bot API 10.5). Its breaking changes (`expandableBlockquote` blocks, bot-only fields removed from `User`) touch nothing this bot uses; `callback_query_mode` stays unset.
    - `mongoose` 9.12.1 → 9.13.2.
    - Dev only: `eslint` 10.16.0, `typescript-eslint` 8.74.0, `@types/node` 26.6.11, `globals` 17.15.0.
3.5.0 - Buyer matching precision (measured on an offline replay of the group, 80 labelled wanted posts), and the fixes from the Hebrew walkthrough on the test bot.
  - Notes:
    - Rollback: `BOT_TAG=3.4.1`. Every data change below is additive, so 3.4.1 runs on the same database and ignores the new fields. Links added in 3.5.0 (`f_`, `myposts`, `draft_loc_meetup_`) then get a plain `/start` greeting or the stale-button answer.
    - `captureMode` and `buyerMatches` are unchanged, so nothing new reaches members until an admin switches them. English and Russian strings marked as drafts reach members whose Telegram app is in those languages once `optin` is on.
    - Matching: no config key, no data change, no new update type. Saved searches keep their stored terms. The match rules, round numbers, swap requests and bare two-digit numbers apply to them at once. Price, quantity, ceiling, trade-in and sale-as-wanted parsing apply only to searches saved from now on.
    - The query shown to the buyer (`/alerts`, the alert hint) no longer includes a stated price, a quantity or a trade-in.
    - Benchmark, at least one right item among buyers who get a note: dev 21/40 → 22/23 (53% → 96%), held-out 22/40 → 21/27 (55% → 78%). One held-out useful row is lost, none on dev. The target is 80% on both. Rules and numbers: [Rollout](Rollout.md).
    - Data change (additive): optional `captures.senderUsername` and `listings.sellerUsername` (the seller's @username, when they have one).
    - Data change (additive): optional `members.languageCode`, the Telegram app language of the member's latest sale-topic message (set only when Telegram sends one). No config key, no new collection, no new update type. Rollback: the field is ignored.
  - Changed:
    - **Every model name and one model number must match.** A request for `גלוק 19` no longer gets a Glock 26 or a Glock 17. Model codes (`ssp18`, `v3`) must all match.
    - **Part requests.** `מחסנית לגלוק 17` needs a listing line that sells a magazine. Other requests skip listings that start with a part (holster, magazine, sight, …). The model must be on one line, within a listing's first five lines.
    - **Not search words:** a stated price (₪, ש״ח, `מחיר`), a round number such as `1400`, a quantity such as `14 מ״מ`, and anything after a trade-in cue (`מציע`, `להחלפה`, `תמורת`, `יש לי`). In a listing, what follows `החלפה על` or `מחפש` doesn't match.
    - **Ceilings:** `תקציב 800`, `בתקציב של 1,500`, `1300-1400` (the top counts) and `בין 2000 ל 2800` are ceilings; `2300+` is not.
    - **No note** for a swap request (`מחפש החלפה על…`), a sale posted as wanted (`למכירה` before any model), or a bare two-digit number (`מחפש 45`; `cz 75` is a model, and `cz` must match). A trade-only listing (`רק להחלפה`, or a swap word with no price) never matches.
    - **`/myposts` group section: a legend under the list.** Telegram buttons have no tooltips, so the row icons are spelled out once, from the card's own labels: "🤝 נמכר · 🔄 הקפצה · 🗑 הסרה". The legend is the last line, under the asking setting. `listingRefreshButton` is now "🔄 הקפצה", and the card and toast after it say "הוקפצה" (`listingRefreshedCard`, `listingRefreshedToast`; owner's wording). In English it's "Bump" / "Bumped" everywhere, in the strings and these docs (ru "Поднять" / "Поднято", drafts). One ended listing reads "מודעה אחת שהסתיימה לא מוצגת." (new `myPostsGroupEndedOne`; en/ru drafts).
    - **"Don't ask again" note: `/myposts` can't be tapped, and the button opens it.** In the note, `/myposts` is shown as code (a tap copies it, it no longer sends the command into the group), with a left-to-right mark so the slash stays in front in Hebrew. Its button now links to `start=myposts`, which opens `/myposts` in the bot (it used to open the bot only). The wording of `captureNeverNote` is unchanged.
    - **Titles drop "למכירה".** The word says nothing about the item, so it's removed wherever it stands in a parsed title ("למכירה hello kitty 1911 …" → "hello kitty 1911 …", "גלוק 17 למכירה" → "גלוק 17"), in capture notes, group listings and the one-message draft. Other openers (`לטרייד`, `להחלפה`) are still dropped only when a `:` or `-` follows them. Rows already logged keep their old title.
    - **The first-listing card names the seller properly.** The moderators' take-down card links the seller's name to their Telegram profile and adds their @username when they have one, so a seller with a blank or "-" name can still be found. The card is sent as HTML now (the title and price are escaped).
    - **Private notes follow the member's language, not the group's.** A member who never opened the bot has no user row, so notes, their button toasts and the DMs that follow them used `lang` from `config.json`. Now the order is the user row (`/lang`, then Telegram's hint), then the Telegram language of the press, then `members.languageCode`, then `lang`. Covers capture notes, refresh notes, buyer notes, catch-up offers, nudges and saved-search messages (`memberLocale`).
    - Hebrew text approved by the owner: `captureNoteTrade` (the trade post note) is now "נראה שזו החלפה/טרייד. אפשר לערוך את הפרטים בבוט ולהוסיף לשוק." (en/ru follow it, drafts). `captureEditButton` "✏️ עריכה" is approved as it is. The stale-check DM is approved, with the community named in `staleDmIntro`: "כאן הבוט של קהילת איירסופט ישראל." (en/ru follow it, drafts). The catch-up offer (`catchupOfferNote`, `catchupPickButton`, `catchupNoThanksButton`, `catchupListTitle`, `catchupAllDone`) and the 7-day reminder (`nudgeAsk`, `nudgeStillButton`) are approved as they are. `buyerNoteAlertButton` loses its "↗": Telegram already marks a link button (en/ru too). `takeDownDeleteWarn` (the delete confirmation) now ends with "נא לאשר" (en/ru follow it, drafts).
  - Fixed:
    - **The catch-up note goes once nothing is left.** After the member adds the last offered item in the bot, the group note is deleted, as "No thanks" already did. Before, it stayed up with buttons that led nowhere. One item reads "ראינו שפרסמת כאן לאחרונה פריט אחד. להוסיף אותו לשוק של הבוט?" (new `catchupOfferNoteOne`; en/ru drafts).
    - **Fix and resend reopens the rejected post.** The button on a reject notice now links to `start=f_<postId>` (pinned in `checkCallbackData`). With `quickListing` on, it opens that post as a draft straight on the preview, with the edit buttons and the Beit Dagan toggle, so the seller fixes what was wrong and sends it again. Sending makes a new post, which goes through the usual review; the rejected post stays rejected. A blocked word in it is asked for again first, a live draft is never overwritten (`captureDraftBusy`), and someone else's link answers `captureExpired`. Reject notices sent before this still link to `start=sell`: that now opens the seller's newest rejected post the same way, and gives the one-message hint only when there is none. With `quickListing` off, both start an empty wizard, as before. No new string, no config key, no data change. After a rollback, an `f_` link is a plain `/start` greeting.
    - **Beit Dagan alone in the wizard.** With `quickListing` on, ticking 📍 בית דגן on the location step adds a ▶️ Continue button (`draft_loc_meetup_<userId>`, the existing `draftContinueButton` label), so a seller can pick the meeting point without typing a location. The location stays empty and the post shows just the meeting point. It also works from ✏️ Location on the preview. Untick it and the button goes. No new string, no config key, no data change. After a rollback, a press on that button gets the stale-button answer.
  - Docs:
    - Selling: a section on 🏅 top and ✅ verified sellers, with an example image of the four post layouts (`docs/images/`). `check-docs` accepts links to files there.
  - Dependencies:
    - Removed the `node-telegram-bot-api@2.4.0` `minimumReleaseAgeExclude` from `pnpm-workspace.yaml`: the release is now well over 24 hours old, so pnpm's minimum release age applies to every package again. The lockfile is unchanged.

3.4.1 - Classifier price fixes and a dead-link label, from the first 28 prod labels (24 sale, 4 not sale: all 4 were sales with a wrong price).
  - Notes:
    - Data change (additive): `shadow_log.label` can be `gone`. No config key, no new collection, no new update type. Rollback: `BOT_TAG=3.4.0`. Gone rows stay out of `/label` (they have a label), and 3.4.0's `/stats` counts them in its labeled n but in neither sale nor not sale, so its precision is unchanged.
    - Rows logged before 3.4.1 keep their old tier and price; only new posts are classified with the new rules.
  - Added:
    - **`/label`: 🔗 Dead link** (`lb_<id>_g`), for a row whose group post was deleted. The row is labeled `gone`: it is never offered again, and it counts for neither precision nor the gate's n. `/stats` shows the dead-link count under the label line. New string `labelGone` and a new `statsBody` line (en/he/ru, drafts).
  - Fixed:
    - **Several prices ask the seller.** A post with two or more different prices (a bundle with a price per item) is now `ask`, never `strict`, so automatic capture would not list it at the first item's price. One stated total for everything keeps it `strict` at that total: `הכל`/`הכול`/`ביחד`/`יחד`/`סה״כ` right before the number, exactly one such total, and no smaller than any other price. Not counted as a second price: a struck-through price (a strikethrough entity, in captures and group-post edits, or combining strokes like `9̶0̶0̶`) and a price right after `במקום`, `היה`, `הייתה`, `קניתי` or `שילמתי`. Rules `several-prices` and `price-for-all` are logged.
    - **Price priority.** The price is, in order: a number after `מחיר`/`מבקש`/`מבקשת` (or a total), a line that is only the price, a price with ₪/ש״ח/שקל, then `בNNN`; first in the text within each. `למכירה ב-NNN` (or `למכירה: ב-NNN`) ranks with the cue words. A price in passing ("אפשר להזמין ב 2 שקל") no longer beats `מחיר 450₪` or a price on its own line. `מבקש`/`מבקשת` are price cues (rule `price-cue`).
    - A number and its currency must be on the same line, and `900₪ 750₪` is two prices (it was read as one).
    - The same parse feeds capture notes, group listings and the one-message draft.

3.4.0 - `/faq` as a widget (Bot API 10.4), node-telegram-bot-api 2.4.0, and fixes.
  - Notes:
    - No config key, no data change, no new update type. Nothing to switch on: the widget replaces the text FAQ in private chats at once. Rollback: `BOT_TAG=3.3.0`. `/faq` is then text again; the 📄 Text version button on widgets already sent gets no answer (3.3.0 tries to edit the widget), and sending `/faq` again works.
  - Added:
    - **`/faq` as a widget** (Bot API 10.4, #133). In a private chat, `/faq` and the meeting-point link (`start=faq_1`) send one interactive card: a header, a tab per top-level topic, a card per question that opens on a tap (one at a time). Link answers are pills named after the site (Waze, Google Maps, WhatsApp). An Israeli phone number is a 📋 button that copies it, plus a WhatsApp link for a mobile number: widgets can't open the dialer. A 📄 Text version button under it sends today's text FAQ, which apps without widget support (Telegram X) can still use. If Telegram refuses the widget, the bot sends the text FAQ. The meeting-point link opens the Beit Dagan tab. Tested on Desktop 7.4.1 and Android 13.2.1, Hebrew and English.
    - Widgets draw two right-to-left cases wrong: brackets aren't mirrored, and punctuation right after a number lands on the wrong side. Hebrew widget text gets a right-to-left mark around each bracket and after such punctuation, which fixes both and is invisible where the text is drawn right.
    - FAQ content: Beit Dagan → location now also has the Google Maps link (`1.2.2`), and its title is "קישור למיקום" (en "Location link", ru "Ссылка на место" are drafts).
    - New string `faqTextVersion` (en/he/ru, drafts).
  - Dependencies:
    - Upgraded `node-telegram-bot-api` 2.3.0 → 2.4.0 (pinned exactly), which adds Telegram Bot API 10.4. The bot doesn't set `rateLimit`, so 2.4.0's rate-limiter fix doesn't apply. No code changes were needed.
    - `pnpm-workspace.yaml` exempts exactly `node-telegram-bot-api@2.4.0` from pnpm's `minimumReleaseAge` (published 2026-11-09, under 24 hours before the upgrade; owner-approved). Remove it after 2026-11-10.
  - Fixed:
    - A held catch-up offer (and a held nudge) could stay held when the seller's last capture row got the same millisecond as the hold; `hasSettledSince` now includes that instant.
    - 💸 Change price: the reply prompt no longer sticks. Telegram re-offers a force-reply prompt every time the chat opens until it is answered, so after `/cancel`, a timeout or any other end of the flow the bot kept offering to reply to an old prompt. Every message that ends the flow now clears it (`remove_keyboard`); the retry prompts still ask for a reply.
  - Docs:
    - The wiki is now where the docs are read. Pages live in `docs/` and `.github/workflows/wiki.yml` copies them on every merge to master. The long README became a front page plus one page per topic, and `Agents.md` keeps the rules and links to the rest.
    - `check-docs` in `pnpm test` fails on an undocumented command or config key, a broken page link or a missing source path.

3.3.0 - Seller tiers, price changes and slices 4 to 6 (entries below). 3.2.0 was never deployed; slice 3 reaches prod here too.
  - Added:
    - `tierLayouts` (default off), `topSellerPercent` (60) and `topSellerMinEnded` (3) in `config.json`. With `tierLayouts` off, every post uses the regular layout.
  - Notes:
    - Deploy in `shadow`: `optin`, `buyerMatches: on`, `quickListing`, `nudges` and `tierLayouts` stay off. New posts expire silently at 30 days while `nudges` is off.

3.3.0 (slice 5) - One-message listing and the Beit Dagan meeting point (#104).
  - Added (#128, #121):
    - **Change price in `/myposts`.** A third button, 💸 Change price (`lp_<postId>`), on an approved bot post. The seller replies to a force-reply prompt with the new price (a number; commas and spaces allowed). Lower: the post is re-posted like a bump with the old price struck through (`1,400 ₪ → 1,200 ₪`) on the top, verified and both layouts, and it does **not** count against `dailyBumpLimit`. Higher: a normal counted bump, refused at the limit (after the price is entered), shown plainly, and it clears `previousPrice`. The same price, a non-number, or a post whose price is not a number are refused. The regular layout is unchanged. The prompt lives in the persisted session (`pendingPriceCut`, 30 minutes, survives a restart) and `/cancel` drops it. Sold, taken-down, expired and someone else's posts get the usual toasts. New optional `posts.previousPrice` (additive: 3.1.0 ignores it).
    - **Disabled Bump.** At `dailyBumpLimit` the card shows Bump as Telegram's disabled button (`InlineKeyboardButton.disabled`; a press never reaches the bot), and the card swaps its buttons right after the last bump. Old messages with the live button still get the existing refusal.
    - Risk: cuts are free, so a seller could re-post many times a day by lowering the price a little each time. Each cut must be strictly lower, but there is no other cap.
    - New strings (en/he/ru): `priceChangeButton`, `bumpLimitButton`, `priceChangePrompt`, `priceChangeInvalid`, `priceChangeSame`, `priceChangeNotNumeric`, `priceChangeGone`, `priceChangeCancelled`, `priceChangeCut`, `priceChangeRaised`.
  - Fixed (#123):
    - **Capture-note parsing.** A number followed by a unit (כדור, מחסניות, וואט, גרם and similar, list `units` in `classifierData.json`) is no longer a price. A post with `להחלפה`/`החלפה`/`טרייד`/`לטרייד` and no `שקל`/`שקלים`/`שח`/`NIS`/₪ is a trade: its parse carries `trade: true`, no price, and its note offers Edit only (no Add). A note with an Add button also gets a ✏️ Edit link (`start=c_<captureId>`, no new callback format); the incomplete note keeps its "Finish in bot" link. Titles: cut at a word under 60 characters, a leading `לטרייד:`/`למכירה:` dropped, a taken-out location also loses its `ה` prefix and a leading `אזור`, and leftover punctuation is tidied. Also reaches the one-message draft (same `classify`). New strings `captureEditButton`, `captureNoteTrade` in en/he/ru.
    - **Real-post cases (#123).** A first line that is only an opener (`למכירה,`) is skipped: the next line is the title. A line `אזור <place>` is the location, any place, as written, and leaves the description. A price inside a sentence of the description leaves the sentence whole (only a line that is nothing but the price goes). A decimal such as `14.5` is not a price. The description also keeps the tail of a title cut at 60 characters when an opener or location was dropped from it. **DM photo, then its text** (`quickListing`): a caption-less photo (or album, or a forward of either) waits `QUICK_TEXT_WINDOW_MS` (15 s) for a text sent right after it, which becomes its caption; the hint still goes out at once. The wait lives in the draft (new optional `drafts.awaitText`, additive: older images ignore it, and a draft past it is dropped on the next read), so a restart loses nothing. Text alone starts no draft.
  - Added (#126, stacks on #125):
    - **Post layouts by seller tier.** The layout is chosen at publish time from the seller's current tier and rebuilt on a bump or a sold edit. Regular sellers keep today's post. 🏅 Top seller (sold ÷ ended listings at least 60%, with at least 3 ended; ended = sold + expired + removed) gets the compact price-first layout (mockup V); ✅ Verified (admin-picked) the big-title layout with a marked price and seller line, table and contact button (G4); both get the banner layout with seller stats in the table (X2, without the map). All new layouts: a slideshow of all photos, the location with the meeting point as a link on the words (no button, no "meeting point" wording), the description in a foldable block, and a trust footer with real sales and time in the market. A sold post keeps its layout with a struck-through title and price and a sold line. The contact button is a real `t.me/<username>` link and is left out when the seller has no username. New code in `tierLayouts.ts`; the regular layout is byte-identical (its golden is unchanged).
    - **`/verify <user>` and `/unverify <user>`** (admin): set or clear the ✅ mark, stored as optional `users.verifiedAt` and `verifiedBy`. Additive: 3.1.0 ignores both.
    - **`/test` cases** (test bot only): "Set my tier: regular / top seller / verified / both" (verified is the mark; top seller is three seeded sold listings), and "Post as regular / top seller / verified / both", which puts a made-up sample into the moderation group as a normal card in that tier's layout (Approve, Reject presets); Approve publishes it in that layout. The tier is stored for that post only, in the optional `posts.layoutTier` (set only by these cases; real sellers never get it).
    - Not in this PR: the "other listings of the seller" button, the price drop, and the highlight (pull quote).
    - New strings (en/he/ru): `tierBannerBoth`, `tierDescription`, `tierSellerLabel`, `tierLocationRow`, `tierSellerRow`, `tierSalesRow`, `tierSinceRow`, `tierTopLabel`, `tierVerifiedLabel`, `tierBothLabel`, `tierSales`, `tierSince`, `tierContactButton`, `soldClosed`, `helpVerify`, `helpUnverify`, `verifySuccess`, `unverifySuccess`. New check: `pnpm run check-tiers`.
    - **`quickListing`** (boolean, default off; `config.json.example` ships `false`). With it on, a photo, video or album with a caption sent in DM, with no draft in progress, starts a quick draft. The caption is parsed by the classifier; missing title, price or `minimumPhotos` go to that wizard step, otherwise the preview comes straight away. Album items are collected into one draft and the preview goes out 1.5 s after the last item (an in-memory timer holding only the user id: a restart loses only the send, and `/newpost` then Continue resends). A caption-less album is dropped silently. A `wtb` caption gets no draft: with `buyerMatches: "on"` it gets the list of matches, a hint to use `/alerts <query>` and a "Selling this? Send /newpost" line; otherwise one line pointing to the group and `/newpost`. A first line over 60 characters is kept whole in the description; a bare number under 100 stays in the title, not the price. Blocked words and moderation work as before.
    - **Field-edit buttons and the Beit Dagan toggle** on every preview, and the toggle on the location step (with `quickListing` on). Buttons: `draft_edit_title_<userId>`, `draft_edit_price_<userId>`, `draft_edit_location_<userId>`, `draft_meetup_<userId>`, all frozen and pinned in `check-callbacks`.
    - **`/start sell`** (with `quickListing` on): a live draft gets Continue / Start over, otherwise a hint on how to post in one message.
    - **Meeting point.** Optional `meetup` flag on listings, drafts and posts. Display `📍 {location} · בית דגן`; a location of בית דגן counts as a meetup. On a post the words of the meeting point in the location line link to `start=faq_1`, which opens FAQ node 1 (works whatever `quickListing` says); the link survives a Sold edit. Buyer notes, alert DMs and DM match lists show the place and carry a button to that link when any listed listing is a meetup; with no meetup listing their text and keyboards are unchanged. New file `src/services/meetup.ts`.
    - **`/myposts` survives a photo Telegram refuses.** That post goes as plain text with its Sold and Bump buttons, and the next posts and the Relist section still go.
    - **A single photo with no caption** (with `quickListing` on, no draft) gets a one-line hint; an album item stays silent.
    - **Quick draft description** is only what the title, price and location left.
    - **FAQ messages** carry one line of invisible padding, so their buttons are wide.
    - Tests: new `src/tests/quickListingChecks.ts` (run from `check-flows`), plus coverage in `check-cards`, `check-buyer`, `check-callbacks` and `check-routes`.
  - Notes:
    - Data: additive only. New optional draft fields `quick`, `collecting`, `mediaGroupId`, `caption`, `meetup`; new optional `meetup` on posts and listings. After a rollback to 3.1.0 they are ignored and the `draft_edit_*` / `draft_meetup_*` buttons answer as stale.
    - The version is not bumped here; the owner picks the release order.

3.3.0 - Test stack.
  - Added:
    - `compose.test.yaml`: a local stack for trying the bot on the test bot and test groups, from Docker Desktop. It has its own database and refuses any token but the test bot's.

3.3.0 - Numbered stale-check results.
  - Changed:
    - On a multi-item `/stalecheck` DM, each result line now starts with the item's number ("1 · Refreshed"). `lcItemResult` is a new locale string; a stale button's label must keep starting with `{i}`, which `check-routes` enforces.

3.3.0 - Catch-up scan (slice 6 of "the market", #104).
  - Added:
    - **Catch-up scan.** A one-off way to offer the sale-topic posts members already made, before the bot was listening, as group listings. The owner exports the group history and runs `pnpm run catchup -- <export.json>` on their own machine (no database, no network). It reads the last 30 days, groups posts the way the live capture does, keeps the `strict` and `ask` tiers, merges reposts and writes `catchup.json` (gitignored) plus a counts-only summary. Posts without a title are dropped and counted.
    - **`/catchup`** (admin, private chat). `/catchup` shows counts. Sending `catchup.json` as a file with the caption `/catchup import` stores each seller's items on their `members` record and deletes the file message; a re-import replaces unsent offers. `/catchup send` arms them. Nothing reaches a member before that.
    - **One private note per seller.** After `/catchup send`, a seller's next message in the sale topic gets a held private note (the same ephemeral kind as slice 2) with a button into the bot (`?start=k_<memberId>`). The DM lists their items with an Add button each (`ck_<memberId>_<x|messageId>`, `x` = skip the rest); Add makes a group listing. An item matching a live or recently expired listing of theirs is not added twice. Only items up to 30 days old are offered. "Don't ask again" members are never offered, and a member is never offered twice. A failed send tries again on their next message.
    - Offers that go unsent drop 30 days after `/catchup send` (never-armed imports 30 days after the import); sent offers keep their items 30 days so the link works. An hourly purge removes them; the sent stamp stays.
    - Review fixes: an item the seller already has in any status (even ended) or declined within 30 days is not offered or added again; the offer goes out at most once (only a definite API refusal frees the claim); behind a sale post it is held and a sweeper job sends it once the capture window settles (no further message needed; same rules: optin, armed, once, 30 days); expired catch-up listings do not count as ended for the top-seller tier; `/stats` shows catch-up listings on their own line; the scan summary counts `noPrice`; `scripts/catchup.ts` rejects unknown flags.
    - Tests: `check-catchup` (new, in `pnpm test`), plus coverage in `check-callbacks`, `check-cards`, `check-market`, `check-flows` and `check-routes`. `/test` gained "Catch-up offer to me" (test bot only).
  - Notes:
    - Data: additive only. `members` gains the optional `pendingCatchup` and `catchup` (stamps `importedAt`, `armedAt`, `sentAt`, `heldAt`); `listings` gets an optional `origin: "catchup"`; `posts` and `users` are unchanged. `catchup.json` and the export hold member text: delete both after the import.
    - **Rollback caveat:** to 3.2.0 or older. `ck_` buttons fall to the stale-button catch-all, `k_` links fall to the greeting, and `members.catchup` is ignored. Listings members already added stay. Stamps are harmless leftovers.
    - **Owner gates:** (1) the owner reviews `catchup.json` before the import; (2) the owner approves the final note text, as sent by "Catch-up offer to me" on the test bot; (3) `/catchup send` needs the owner's go-ahead. Delivery also needs `captureMode: optin`, which is a separate switch: with `shadow` armed offers wait (their clock keeps running).
    - Take the `mongodump` from `docs/BACKUP.md` first, before deploying. Deploys need the owner's go-ahead.

3.3.0 (slice 4) - Buyer matches and alerts (slice 4 of "the market", #104).
  - Added:
    - **Buyer notes.** With `buyerMatches: "on"`, a "wanted" message in the sale topic gets a private note to its author listing the live listings that match (or saying there are none), with an **Alert me** link into the bot (`?start=s_<captureId>`). A buyer gets at most one note per 6 hours.
    - **Saved searches and alerts.** The `s_` link saves the search. `/alerts <text>` also saves one, `/alerts` lists them (max 5 per buyer) with remove and renew buttons (`al_<searchId>_<d|r>`), and when the text is too thin the bot asks for one reply to fix it. Only a Telegram reply to the prompt changes a search; a plain next message never does. The sweeper DMs a buyer when a new listing matches (25 per tick, each pair sent once, a 403, meaning the buyer blocked the bot, deletes all of that buyer's saved searches). A search holds the parsed query, never the original message. A renewal offer goes out a few days before expiry.
    - `buyerMatches` accepts `on` besides `off` and `shadow`. The code default stays `off` and `config.json.example` stays `shadow`; `/config buyerMatches shadow` is the kill switch.
    - `/label` also labels buyer matches as useful or not (`lb_<id>_<u|d|m>`), and `/stats` gained a buyer line.
    - Tests: `check-buyer` (new, in `pnpm test`, needs `MONGO_URI`), plus coverage in `check-callbacks`, `check-cards`, `check-routes`, `check-classifier` and `check-rich`. `/test` gained buyer cases. `src/tests/syntheticBuyer.ts` is manual (not in `pnpm test`), TEST bot and groups only.
  - Notes:
    - `s_` carries a capture id, and captures live 7 days, so an `s_` link stops working after 7 days. `/alerts <text>` has no such limit.
    - A listing `/stalecheck` just asked about does not alert until its seller confirms it; the confirm alerts once.
    - A "wanted" post the bot cannot search (no model name, only a ceiling (`עד 800`) or a phone number) gets no note.
    - Private notes are best effort: they reach only apps online when sent. The alert DMs are ordinary messages.
    - The `saved_searches` TTL deletes a search at 60 days in every mode, including `shadow` and `off`.
    - Data: additive only. New collections `saved_searches` and `alert_log`; new optional fields `shadow_log.matchLabel*`, `shadow_log.buyerNoteAt`, `members.lastBuyerNoteAt` and `listings.meetup`. Rolling back to 3.2.0 or 3.1.0 leaves them as harmless leftovers; `al_` buttons fall to the stale toast and `s_` links to the greeting.
    - Take the `mongodump` from `docs/BACKUP.md` first, before deploying. Deploys need the owner's go-ahead. The version is not bumped here; the owner picks the release order.

3.2.0 - Listing lifecycle (slice 3 of "the market", #104).
  - Added:
    - **Nudge.** With `nudges: true`, a listing not refreshed for 7 days gets a DM to its seller (Refresh and Sold; a group listing also gets Remove). A seller the bot cannot DM is held: the nudge arrives as a private note (with Manage) after their next sale-topic message. Held nudges need capture on (`captureMode` not `off`). Bump lifts `hold`, so it shrinks the `/stalecheck` count.
    - **Expiry.** A live listing not refreshed for 30 days expires. This runs whatever `nudges` says (legacy `hold` listings are skipped). An approved bot post stays `approved` when its listing expires; the group message is not touched.
    - **Relist.** `/myposts` shows the seller's expired bot listings with a Relist button. Callbacks `lc_<r|s|x>_<listingId>` (refresh/relist, sold, remove) are frozen. A seller can still never remove an approved bot post: it ends only by Sold, expiry or take-down.
    - **Trust line** on new group cards (sales count plus the date the seller started; nothing extra for a new seller).
    - **`/stalecheck`** (admin, DM only): asks the sellers of the legacy listings that are on hold whether each is still for sale (`sc_go` to send after a dry run, `sc_no` to cancel; the buttons in the seller's DM use `lc_`). `/stalecheck <userId ...>` limits it to those sellers. Unanswered listings expire 7 days after the DM, a blocked seller's expire at once.
    - Tests: `/test` gained "Age my test listing 7 days" / "30 days" and "Stale-check dry run (to me only)" (test bot only); `check-callbacks`, `check-cards` and `check-market` cover the new formats and flows; `src/tests/syntheticLifecycle.ts` (manual, TEST bot only, sends two real DMs to the owner).
    - **Take down and delete original post.** A group listing's take-down card has a second button (`tx_<listingId>_<d|y|n>`, moderators only) that also deletes the member's message and all its photos, after one confirm step that survives a restart. A double press acts once, the press is logged with the moderator, listing and message ids, and if Telegram refuses some deletions (48 h limit, missing right) the card says how many are left. The listing still ends and the seller is told as for a take-down. Bot listings keep the single button; a seller's Remove still never deletes anything.
  - Changed:
    - eslint 10.13.0 → 10.14.0, globals 17.13.0 → 17.14.0, mongoose 9.11.4 → 9.12.0 (mongodb driver 7.8). Removed the `node-telegram-bot-api@2.3.0` `minimumReleaseAgeExclude` from `pnpm-workspace.yaml` (now over 24 h old). TypeScript 7 stays out (blocked by `ts-node` and `typescript-eslint`).
  - Notes:
    - Data: additive only. `listings.nudgeHeld` and `listings.staleSentAt` are new optional fields; `posts` and `users` are unchanged. Rolling back to 3.1.0 is safe: the old image ignores the fields and the `lc_`/`sc_` buttons do nothing.
    - **Rollout order** (owner gates, nothing automatic): (1) deploy with `nudges: false`: legacy listings stay on hold and nothing is sent; expiry runs for non-hold listings. (2) Run `/stalecheck` on the test bot, read the dry run, finalize the text, then "Stale-check dry run (to me only)". (3) On prod, `/stalecheck <pilot ids>`, wait for answers, then `/stalecheck` for the rest. (4) `/config nudges true` only on the owner's go-ahead; at most 25 nudges go out per tick, so the first batch spreads over several ticks.
    - Do not deploy during a `/stalecheck` send. Before deploying, this read-only query should return 0: `db.listings.countDocuments({status:"live",hold:false,refreshedAt:{$lte:new Date(Date.now()-30*864e5)}})`.
    - Take the `mongodump` from `docs/BACKUP.md` first. Deploys need the owner's go-ahead.

3.1.0 - Opt-in capture notes (slice 2 of "the market", #104).
  - Added:
    - **Opt-in capture notes.** With `captureMode: "optin"`, a sale post in the sale topic gets a private note to its author (an ephemeral message only they see; nothing is posted publicly) with **Add** (`mk_<captureId>_a`), **Not now** and **Don't ask again**. Add makes a group listing pointing at the member's own message; a post missing a title or price offers a button into the bot instead. A repost of the same item (same text, or a near-identical text with the same title) refreshes the listing, which follows the newest repost (message, text, price, photos), and sends a short refresh note; a different item that reads alike gets its own note. Limits: 3 notes per seller per 24 h (ask and refresh notes both count), and a text a note was sent for is not asked again for 30 days, answered or not. A blocked word ends the capture silently.
    - **Group listings.** Sold, Refresh and Remove (`ls_<listingId>_<s|f|r>_<n|c|l>`) from the note, from a bot card or from `/myposts`; editing the member's message keeps the listing in step (a blocked word ends it). The member's message is never touched, and a seller can never remove an approved bot post (every `ls_` button is refused on one). A seller's first listing of any kind (no listing yet, neither an approved bot post nor a group listing) sends a **Take down** card (`td_`) to the moderation topic: group listings are post-moderated.
    - **Deep links.** `?start=c_<captureId>` opens a draft prefilled from a captured message (refused while another draft is open); `?start=l_<listingId>` opens a listing's management card.
    - `/myposts` lists group listings with Sold / Refresh / Remove and a stop/resume-asking toggle. `/stats` gained an opt-in line (notes, added, rate).
    - `captureMode` accepts `optin` besides `off` and `shadow`. `config.json.example` stays `shadow`; `/config captureMode shadow` is the kill switch (notes stop at once, existing listings stay manageable in every mode).
    - Tests: `check-cards` (new, in `pnpm test`), plus coverage in `check-callbacks`, `check-routes`, `check-flows` and `check-market`. `/test` gained "Send me a capture note" (test bot only). `src/tests/syntheticOptin.ts` (manual, TEST bot and groups only) sends one real note and one moderation card through the real controller and cleans both up.
  - Fixed:
    - The bot now always names the update types it polls for (`allowedUpdates`). Without the list, Telegram reuses the last one set for the token; on the test bot that dropped every button press.
    - A moderator take-down closes the seller's private note.
  - Notes:
    - Private notes are best effort: they reach only apps online when sent, silently in the background and not at all to a closed app (tested on Telegram Desktop 7.4 and Android 13.2.0). `/myposts` stays the durable path.
    - Data: additive only. `captures.note.kind`, `members.declined` (hashes of the texts a note was sent for, 30 days, 20 max) and `drafts.captureId` are new optional fields; `listings` gained nothing, `posts` and `users` are unchanged.
    - **Rollback caveat:** an older image's wizard would post a draft that has `captureId` as a bot post, so `/start c_` refuses to overwrite a live draft and nothing else creates capture drafts. After a rollback the `mk_` and `ls_` buttons do nothing (no route) and `/myposts` does not show group listings. Listings the members added stay in the database.
    - Take the `mongodump` from `docs/BACKUP.md` first, before deploying.
    - Deploys need the owner's go-ahead.
    - Deploy with `captureMode: shadow` (no behaviour change). Turn on `optin` only on the owner's go-ahead, and only after a second account (not the poster, not an admin) confirmed in the test group that other members do not see the note (#104).

3.0.0 - Trust-based moderation (slice 1 of "the market", #104).
  - Added:
    - **Trusted sellers publish at once.** A seller with an approved or sold bot post and no moderator take-down in the last 90 days is trusted: their new post goes straight to the sales group, and the moderation group gets a "Published (trusted seller)" card to review afterwards. Everyone else still goes through moderation. Captured group listings never grant trust.
    - **Take down.** Every published card (trusted or moderator-approved) carries a Take down button (`td_<listingId>`) when its listing exists. It is atomic (one press wins), removes the group message, marks the listing `taken_down` (the post stays `approved`), and tells the author. A taken-down post can't be bumped or marked sold, and a take-down revokes trust for 90 days. The effects are independent and best-effort, so one failure doesn't block the rest.
    - **Reject presets.** Rejecting shows four preset reasons as buttons (`rr_<postId>_<n>`); the moderator can instead reply to the prompt with their own reason. New prompts have no Skip button; Skip buttons on prompts sent before the upgrade keep working. The reject message to the author has a "Fix and resend" button and, when `rulesUrl` is set, a "Group rules" button.
    - **Blocked-word check at the preview.** A blocked word in the title, description, price or location stops the post before the preview, for everyone including trusted sellers (the hidden URL of a text link in the description counts too): the bot names the word and asks for that field again, then returns to the preview.
    - `/config rulesUrl` is now used (it was reserved in 2.1.0).
    - Seller-post `/test` cases (trusted and new sellers, synthetic preset reject) and `src/tests/syntheticModeration.ts` (manual, test bot and group only). The `/test` cases refuse to run outside the test bot.
  - Changed:
    - The author is told about a rejection exactly once, whichever way the reason arrives (preset, reply, Skip, or a double press): the notice goes through a new atomic claim (`claimRejectionNotice`). The reject itself keeps its atomic claim.
    - Marking a post sold now also ends its listing, so a moderator's Take down finds nothing to remove on a sold post.
    - The rule "every post passes moderation before the sales group" now reads: new sellers pass moderation; trusted sellers publish at once and are reviewed after (`Agents.md`).
    - `pnpm test` gained coverage of these flows in `check-flows`, `check-callbacks` (the `rr_` and `td_` formats are pinned and frozen), `check-claim`, `check-market` and `check-platform`. `check-locals` also fails if a `he` string contains a blocked word.
  - Notes:
    - Data: additive only. `posts` gains the optional `rejectionNotifiedAt` and `drafts` the optional `fixing`; no existing field changes.
    - **Rollback caveat:** the realistic rollback target is 2.1.0, and the 2.0.1 image also runs against the same database. Neither knows about take-down or the new buttons, so after a rollback:
      - Bump and Sold still work on a post a moderator took down (and it shows in `/myposts`).
      - `rr_` and `td_` buttons answer "expired"; a new reject prompt can only be resolved by a typed reply.
      - A typed reply after another moderator's preset can DM the author twice (2.1.0 has no once-only notice claim).
      - Trust revocation survives: the 2.1.0 reconcile leaves `taken_down` listings alone.
      If you roll back after take-downs, treat these as known.
    - Take the `mongodump` from `docs/BACKUP.md` first, before deploying.
    - Deploys need the owner's go-ahead.
    - `rulesUrl` (`https://t.me/airsoft_yad2/54833/115880`) is already set in prod by the owner; with it empty the rules button is hidden.
    - Security: Dependabot alert #21 (GHSA-g3hv-75wg-m249, minimatch globparts DoS). Dev-only (nodemon, eslint, typescript-eslint); production installs with `--prod` and was not affected. No newer nodemon, eslint or typescript-eslint depends on a patched minimatch, so `pnpm-workspace.yaml` now overrides `minimatch` to `^11.0.4`. Lint, build and tests are unchanged.

2.1.0 - Dependency update, and the market core in shadow mode (slice 0 of "the market", #104).
  - **Market core, shadow mode only: nothing is sent to the group or to any member.** `captureMode: "shadow"` records messages in the sale topic (`approvedTopicId`) into per-sender windows (90 s; closed after 30 s of quiet), classifies each as `strict`, `ask`, `wtb` or `none` with a pure Hebrew-aware classifier, and logs what automatic capture would have done. `buyerMatches: "shadow"` also logs up to 5 live listings a "wanted" message would match. Both keys accept only `off` or `shadow` in this slice. New keys `nudges` and `rulesUrl` are accepted by `/config` but unused until a later slice.
  - New `/label` (admin, private chat) shows a random would-list row with its link, tier and parsed price (as a number; no member text is stored), to mark it sale / not sale / skip. New `/stats` (moderator, private chat) shows the numbers behind the go/no-go on automatic capture: rows per tier, would-list and merge counts, label precision.
  - Blocked words: a message containing an entry of `src/config/blockedWords.json` is classified `none`.
  - Existing approved bot posts get a matching `listings` row at startup and then hourly (idempotent). Posts made before `LEGACY_CUTOFF` (2026-11-04, confirm at deploy) are legacy: held out of matching.
  - Data: **new, additive collections** `listings`, `captures` (7-day TTL), `shadow_log` (120-day TTL) and `members`. No existing collection or field changed, and rolling back to 2.0.1 leaves them as harmless leftovers.
  - Tests: `pnpm test` gained `check-config`, `check-classifier` and `check-market` (the last needs `MONGO_URI`); `check-callbacks` and `check-routes` cover the new buttons and commands. `/test` gained "Classify fixtures" and "Shadow: last 5 rows". `src/tests/syntheticCapture.ts` (manual, TEST bot and group only) feeds 20 messages through the real controller and checks the tiers.
  - The blocked-word list (`src/config/blockedWords.json`) is read from disk and re-read within about 60 s of a change, so the owner can edit it on the server with no rebuild or restart. `compose.prod.yaml` mounts a host folder (`./blocklist`) and points `BLOCKED_WORDS_PATH` into it, falling back to the built-in list when the file is missing; see the deploy note in `docs/README.md`. A bad edit keeps the last good list. `/config` now treats `constructor`, `toString` and other `Object.prototype` names as unknown keys.
  - Upgraded `node-telegram-bot-api` 2.2.0 → 2.3.0 (pinned exactly). No code changes were needed and nothing the user sees changes. Notable library changes: a graceful stop (`SIGINT`/`SIGTERM`) now confirms the update being handled, so a deploy no longer redelivers it; `bot.init()` calls `getMe()` once at startup. The bot's own command matcher is unchanged.
  - `pnpm-workspace.yaml` exempts `node-telegram-bot-api@2.3.0` from pnpm's `minimumReleaseAge` (the release was under 24 hours old). It can be removed after 2026-11-05. The Docker build now copies `pnpm-workspace.yaml` too, so image builds honour the same pnpm settings as CI.

2.0.1 - UX fixes found while testing 2.0.0.
  - `/lang`: picking a language removes the menu's buttons, so it can't keep switching (#97).
  - Sellers' formatting in the description (spoiler, bold, italic, links, ...) is kept and shown in the post. It is stored in a new optional `descriptionEntities` field (additive; posts without formatting are unchanged) (#98).
  - `/myposts`: Mark sold re-renders the post card as sold in place, and Bump leaves the card alone. Before, both replaced the card with the summary list (#99).

2.0.0 - Ported to node-telegram-bot-api 2.2.0, and conversations now survive restarts. Release 1 of the v2 migration (issue #84).
  - Upgraded `node-telegram-bot-api` 1.2.0 → 2.2.0 (pinned exactly). The bot is now a v2 middleware chain (`ensureUser`, session, global message handler, commands, callback router, dead-button catch-all), and services call the v2 `Api` with params objects. Every command, button, `callback_data` format and message the user sees is unchanged, except for the items below. Commands and buttons keep working on messages sent by earlier versions.
  - **Persistent flows.** Nothing a user or moderator is in the middle of lives in process memory any more, so a restart or deploy no longer loses it. The `/newPost` wizard is a step machine over a new `drafts` collection (one document per user: step, answers, media, expiry clock). The donation custom-amount prompt and the moderator's pending reject-reason prompt live in the v2 session, kept in a new `bot_sessions` collection (key `chat:user`, 3-day idle TTL; a prompt left unanswered longer than that is dropped). The in-memory session map, `isIdle` flags and the temporary listener bridge are gone.
  - **Behavior change:** `timeOut` now actually expires drafts. The key was read nowhere before (the README showed it struck through). It is minutes of inactivity, checked against the live value on every touch, so a `/config timeOut` change applies at once; `0` means never. Acting on an expired draft says so, and a startup sweep deletes drafts already past the limit. `config.json.example` ships `1440` (one day).
  - New `/cancel`: in a private chat it drops your `/newPost` draft; in the moderation group it forgets your pending reject-reason prompts.
  - `/newPost` with a draft in progress now asks Continue (the current prompt is sent again) or Start over (the draft is deleted), instead of silently starting a second wizard.
  - **Behavior change:** the reject-reason prompt is now a message the moderator REPLIES to, and it carries a ⏩ Skip button (v1 took the moderator's next message in the chat, which could be an unrelated one). Writing without replying gets a hint; another moderator pressing Skip gets "not your button". The author is told once a reason or Skip arrives; a prompt dropped by the session TTL leaves the post rejected and the author is not told. Moderator-facing text in the group uses the default `lang`.
  - **Behavior change:** commands are matched by an anchored, case-insensitive rule that ignores `/command@otherbot` and accepts `@ourbot`. A `/test` inside a URL or the middle of a sentence no longer fires a command.
  - Wizard and prompt buttons with no live flow behind them (confirm, cancel, done-media, skip, continue/start over) answer "This button has expired." and lose their keyboard, instead of doing nothing.
  - Clean shutdown on `SIGINT` and `SIGTERM` is now owned by the library's `run()`: polling stops and Mongo closes.
  - Data: two **new, additive collections**, `bot_sessions` and `drafts`. No existing collection or field changed (`posts` and `users` have no new fields), v1 ignores both, and rolling back to the previous release leaves them as harmless leftovers. `/activeUsers` and `/broadcastUsers` now read "users in the middle of a post" from `drafts`.
  - `/test` suite: "Broadcast Custom Message" was removed (it waited on a typed reply), and "Wizard draft status" was added to show your own draft (step, media count, age against `timeOut`) so persistence can be checked from Telegram.
  - Tests: `pnpm test` now runs `check-callbacks` (golden test pinning the `callback_data` formats; button routing goes through `routeCallback` in `src/controllers/callbackRoutes.ts`), `check-platform` (command matcher and middleware), `check-store` (session store), `check-routes` (route smoke test) and `check-flows` (wizard and reject prompt, including a simulated restart). The last three, and `check-claim`, need `MONGO_URI` and skip without it; CI provides it.
  - Data-safety tooling: a read-only database census (`scripts/census.js`) and a backup/restore runbook (`docs/BACKUP.md`).

1.1.1 - Production deployment. CI publishes the production image to GHCR, and the host runs it from a new `compose.prod.yaml` (issue #82).
  - New `publish-image.yml` workflow: on a `v*` tag (or manually), builds the `production` stage for `linux/amd64` and `linux/arm64` and pushes it to `ghcr.io/sm-26/jsts-salebot`, tagged with the version and `latest`.
  - New `compose.prod.yaml` for the deploy host: pulls the image instead of building, runs it as `node` with no inspector port, binds MongoDB and mongo-express to `127.0.0.1`, and starts mongo-express only with `--profile tools`. It reuses the dev setup's `jsts-salebot_mongodb_data` volume, pins `mongo:8.2` (the version the production data was written with; `latest` is now 9.0), and gives `mongod` 60 seconds to shut down.
  - Fixed shutdown under Docker. Only `SIGINT` was handled, but `docker stop` sends `SIGTERM`, which Node ignores as a container's PID 1 without a handler; every stop waited 10 seconds and then force-killed the bot mid-poll. `SIGTERM` now stops polling and closes Mongo like `SIGINT`.
  - A deliberate shutdown now logs `MongoDB connection closed.` instead of the misleading `MongoDB disconnected. Attempting to reconnect...`.
  - Fixed `config.json.example`, which was not valid JSON (`"faqAllowInGroups": boolean`), so copying it as the setup steps say produced a config the bot could not read. It now holds `false`.

1.1.0 - Production stability. The bot no longer dies on a Telegram error, no longer runs without a database, and two moderators can no longer handle the same post.
  - **Behavior change:** the bot now exits if it cannot reach MongoDB, after `MONGO_MAX_ATTEMPTS` attempts (default 5, 5 seconds apart). `connectDB` previously handled a failed connection by scheduling a background retry and returning normally, so its promise resolved and startup continued: polling began, users were served, and every query sat in Mongoose's command buffer until it timed out. The container logged `Bot is running` with no database behind it. Combined with the new restart policy, Docker now retries until Mongo is reachable instead.
  - **Behavior change:** an admin who abandons the reject-reason prompt now leaves the post rejected without a reason, rather than leaving it pending. This follows from claiming the post at click time; it matches the button that was pressed, and skipping the reason was already a supported outcome.
  - Fixed the crash that took production down. An un-awaited `editMessageText` rejected with a Telegram 400 (`message is not modified`); because it was never awaited, the enclosing `try/catch` could not see it and Node's default unhandled-rejection behaviour killed the process. Unhandled rejections are now logged instead of fatal, `main()`'s failure is caught, and every fire-and-forget `editMessage*` call carries its own labelled `.catch`.
  - Added `restart: unless-stopped` to the `bot` service, which had no restart policy while `mongoserver` and `mongo-express` both did. This is what turned a crash into a two-week outage.
  - Fixed two moderators being able to approve or reject the same post, which notified the author twice. The `status !== "pending"` check was a time-of-check/time-of-use race: `handleRejection` awaits the reason prompt, which waits on a human, and only wrote the status afterwards. Posts are now claimed with an atomic `findOneAndUpdate` filtered on `status: "pending"`, so Mongo picks the winner and the loser gets the "already handled" toast. The claim is released back to `pending` if the subsequent Telegram work throws.
  - Rejection reasons are now persisted. `rejectionReason` has been in the schema all along and `/clearpending` sets it, but the moderation path never wrote it — reasons existed only in the logs. Applies to rejections from this version onward.
  - Quieted polling noise (issue #48). Without a `polling_error` listener the library logs every failure at error level; one Telegram outage produced 19 identical lines in 7 seconds. Transient failures (5xx, `EFATAL`, `ETIMEDOUT`, `ECONNRESET`, `ENOTFOUND`, `EAI_AGAIN`) now log as warnings noting that polling retries, error level is reserved for real failures such as 401/409, and consecutive repeats collapse into a count.
  - `pnpm test` gained two checks: the moderation claim under concurrency (needs a real `MONGO_URI`, skips without one) and polling-error classification. CI runs a `mongo` service so the former runs there rather than skipping.  

1.0.0 - Out of alpha. Telegram Bot API 10.2, Rich Messages throughout, and a new direct-broadcast command.
  - **Breaking:** `/start` no longer creates a post — it now shows a welcome greeting. Post creation moved to the new `/newPost` command.
  - **Breaking:** `minimumPhotos` is now enforced. The code previously read a `minimumMedia` key that does not exist in `config.json`, so the comparison was always against `undefined` and photo-less posts were silently accepted.
  - **Breaking:** `/config` now validates each value against a per-key schema (`src/services/configSchema.ts`), rejecting input it previously accepted (e.g. a number for `lang`, or an arbitrary string for `mediaLayout`). Nullable keys now store a real `null` instead of the string `"null"`.
  - **Breaking:** minimum Node.js is now 20.19+ (required by Mongoose); Rich Message rendering requires an up-to-date Telegram client.
  - Upgraded `node-telegram-bot-api` 0.67.0 → 1.2.0, adopting Telegram Bot API 10.2. Removed `@types/node-telegram-bot-api`, as v1 ships its own TypeScript definitions. Migrated away from API fields dropped upstream (`forward_from` → `forward_origin`, `disable_web_page_preview` → `link_preview_options`).
  - Posts, `/help`, the moderation card, `/myposts`, `/pending` and the wizard preview now render as **Rich Messages** — headings, block quotes, lists, dividers and media galleries.
  - New `mediaLayout` config key: multiple photos render as a swipeable `"slideshow"` or a `"collage"` grid.
  - Sold posts now strike through the title and show a `🔴 SOLD` marker; approved posts carry a "reply to contact the seller" footer.
  - New `/broadcastUsers` admin command: DMs a text message to the de-duplicated union of active users and pending/approved post authors (excluding the sender), reporting per-recipient delivery failures.
  - Removed the inline-button delay. A media group cannot carry buttons, which forced a second follow-up message everywhere buttons were needed; each of those surfaces is now a single Rich Message with the buttons attached. `sendMediaGroup` is no longer used anywhere.
  - Commands are now case-insensitive (`/newpost`, `/NewPost` and `/NEWPOST` all work).
  - Price validation accepts thousands separators (`2,000` and `2 000`).
  - Wizard text prompts now require text — sending a photo for the location step previously stored an empty value and silently advanced.
  - The `/newPost` wizard shows a "Step N of 5" indicator.
  - Completed localization: `en`/`he`/`ru` are key-consistent with no untranslated values, and several hardcoded user-facing strings (the `/lang` confirmation among them) were moved into the locale files.
  - Migrated the package manager from npm to pnpm, repairing a `package-lock.json` that had unresolved merge-conflict markers committed into it — which had been blocking Dependabot.
  - Fixed CI, which had been failing on every push since the pnpm migration (`pnpm/action-setup` needs a version, now pinned via `packageManager`). Missing FAQ node IDs now warn instead of failing the build. Fixed the Docker build for `node:26`, which no longer bundles Corepack, and added a `.dockerignore`.
  - Fixed the **production** Docker image, which was missing `src/locales`. The locale JSON is read from disk at runtime and `tsc` only emits `.js`, so every user-facing string would have fallen back to its raw key. Note that `config.json` is not baked into the image and must be mounted at `/app/config.json`.
  - Pinned pnpm to a single version across the project: both Docker stages now derive it from the `packageManager` field instead of installing whatever was latest, which had them building with a different pnpm than CI and local.
  - Removed dead code: `MediaService`, `formatPostText`, and dependency `overrides`/`auditConfig` entries pinning packages that are no longer in the tree.  

0.1.6 - Completed RBAC System
  - Replaced `isAdmin` boolean with `authLevel` (0: User, 1: Moderator, 2: Admin) in the user model.
  - Implemented automatic migration of existing users from `isAdmin` to `authLevel`.
  - Added `/promote` command for admins to increase a user's role by one level.
  - Added `/demote` command for admins to decrease role level with zero-admin safety warnings.
  - Added `/auth` command for moderators and admins to view role details.
  - Centralized authorization checks using a `hasAuthLevel` helper.
  - Updated `/help` command to display commands based on the user's role.
  - Added strict audit logging for role changes and failed authorization attempts.  

0.1.5 - Added Admin Broadcast Command.
  - New command `/broadcast` for admins to send messages to the approved channel, either by replying to an existing message or by typing a new message.
  - Admins can also use a test case to test a custom broadcast message, think of it as preview broadcast in the moderation group.  

0.1.4 - Added Admin Active Users monitoring.
  - New command `/activeUsers` for admins to monitor users currently in the middle of creating a post.
  - Displays User ID, Username, and Full Name for all non-idle sessions.  

0.1.3 - Enhanced user post management and moderation logging.
  - Refactored `/myposts` UI: Added a dashboard summary and full message previews for approved posts with dedicated Bump/Sold buttons.
  - Added bulk management: Users can now clear all "Rejected" or "Sold" posts from their history with a single click.
  - Improved API resilience: Added specific handling for Telegram "message not modified" and "message not found" errors to ensure database consistency during sync.
  - Enhanced Admin Auditing: Moderation actions now log detailed metadata including admin details, post content, and author information.
  - Admin Policy Update: Permitted admins to moderate their own posts (logged with a warning for transparency).  

0.1.2 - added Russian support, small fixes as well.  

0.1.1 - Added FAQ module (issue #20 Phase 1): `/faq` command with structured FAQ data in locales, supports user-specific language resolution, comprehensive validation of FAQ file structure in `checkLocals.ts`, and test cases for FAQ functionality.  

0.1.0 - Refactored locale system to support user-specific language preferences. Migrated from monolithic `locals.json` to structured `src/locales/<lang>/common.json` files, added `/lang` command for users to set their preferred language, and implemented automatic language detection from Telegram user settings.  

0.0.5 - Optimized Docker configuration for debugging, updated README documentation, and performed major dependency bumps (including TypeScript 6.0 and Mongoose 9.3).  

0.0.4 - Added admin pending post management (`/pending`, `/clearpending`), updated help menu, and improved admin moderation workflow.  

0.0.3 - Added donation system via Telegram Stars (`/donate`), implemented PaymentService, and added configuration options for enabling/disabling donations.  

0.0.2 - feature parity with GoSaleBot project, implemented /myposts with option to bump and "mark as sold", added ci tests  

0.0.1 - Initial Release in TypeScript after migration from Golang.


For details on each release, refer to the individual commits or release tags.
