import type { Api } from "node-telegram-bot-api";
import type { Message } from "node-telegram-bot-api/types";
import * as fs from "fs";
import * as path from "path";
import { BotConfig, SendMessageOptions } from "../types";
import userRepository from "../repositories/userRepository";
import { AuthLevel, User } from "../types";
import { userService } from "./userService";
import { localeService } from "./localeService";
import { CONFIG_SCHEMA, parseConfigValue } from "./configSchema";

const configPath = path.join(__dirname, "../../config.json");

// forward_from was removed from the Bot API in favor of forward_origin; only
// MessageOriginUser carries the original sender's id (others are anonymous).
function getForwardSenderId(msg: Message): number | undefined {
    const origin = msg.forward_origin;
    return origin && "sender_user" in origin ? origin.sender_user.id : undefined;
}

export class AdminService {
    constructor(
        private api: Api,
        private config: BotConfig
    ) {
    }

    private get lang() {
        return this.config.lang;
    }

    /**
     * Handle /config command.
     * Access: ADMIN (Level 2)
     */
    async handleConfig(msg: Message, args: string): Promise<void> {
        const user = await this._getUser(msg.from!.id);
        const locale = localeService.resolveUserLocale(user);

        const isAuthorized = await userService.hasAuthLevel(String(msg.from!.id), AuthLevel.ADMIN);
        if (!isAuthorized) {
            await this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(locale, 'notAdmin') });
            return;
        }

        const parts = args.trim().split(/\s+/);

        // /config — show all settings
        if (!args.trim()) {
            await this.showConfig(msg.chat.id, locale);
            return;
        }

        // /config key value — update a setting
        if (parts.length >= 2) {
            const key = parts[0];
            const rawValue = parts.slice(1).join(" ");
            await this.updateConfig(msg.chat.id, key, rawValue, locale);
            return;
        }

        await this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(locale, 'configUsage'), parse_mode: "HTML" });
    }

    private async showConfig(chatId: number, locale: string): Promise<void> {
        const lines = Object.entries(this.config).map(
            ([key, value]) => `<b>${key}</b>: <code>${value !== null && typeof value === "object" ? JSON.stringify(value) : value}</code>`
        );
        // Keys an older config.json predates are still settable, so show them.
        for (const key of Object.keys(CONFIG_SCHEMA)) {
            if (!(key in this.config)) lines.push(`<b>${key}</b>: <code>(unset)</code>`);
        }
        const text = `${localeService.t(locale, 'configTitle')}\n\n${lines.join("\n")}`;
        await this.api.sendMessage({ chat_id: chatId, text, parse_mode: "HTML" });
    }

    private async updateConfig(chatId: number, key: string, rawValue: string, locale: string): Promise<void> {
        if (!Object.hasOwn(CONFIG_SCHEMA, key)) {
            await this.api.sendMessage({ chat_id: chatId, text: localeService.t(locale, 'configKeyNotFound') });
            return;
        }

        const result = parseConfigValue(key, rawValue);
        if (!result.ok) {
            await this.api.sendMessage({ chat_id: chatId, text: `${localeService.t(locale, 'configInvalidValue')}\n${localeService.t(locale, 'configExpected', { key, expected: result.expected })}`, parse_mode: "HTML" });
            return;
        }

        const parsed = result.value;
        (this.config as unknown as Record<string, unknown>)[key] = parsed;

        // Persist to config.json
        fs.writeFileSync(configPath, JSON.stringify(this.config, null, 4), "utf-8");

        await this.api.sendMessage({ chat_id: chatId, text: `${localeService.t(locale, 'configUpdated')}\n<b>${key}</b>: <code>${parsed}</code>`, parse_mode: "HTML" });
    }

    /**
     * Handle /broadcast command.
     * Access: ADMIN (Level 2)
     */
    async handleBroadcast(msg: Message, args: string): Promise<void> {
        const user = await this._getUser(msg.from!.id);
        const locale = localeService.resolveUserLocale(user);

        const isAuthorized = await userService.hasAuthLevel(String(msg.from!.id), AuthLevel.ADMIN);
        if (!isAuthorized) {
            await this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(locale, 'notAdmin') });
            return;
        }

        const approvedGroupId = this.config.approvedGroupId;
        const broadcastTopicId = this.config.broadcastTopicId;

        const options: SendMessageOptions = {
            parse_mode: "HTML"
        };

        // If broadcastTopicId is null or undefined, it will go to the General topic
        if (broadcastTopicId !== null && broadcastTopicId !== undefined) {
            options.message_thread_id = Number(broadcastTopicId);
        }

        try {
            // Scenario 1: Admin replied to a message
            if (msg.reply_to_message) {
                if (msg.reply_to_message.text) {
                    // For text messages, sendMessage ensures the text is parsed as HTML
                    await this.api.sendMessage({ chat_id: approvedGroupId, text: msg.reply_to_message.text, ...options });
                } else {
                    // For media, copyMessage supports parse_mode for the caption
                    await this.api.copyMessage({ chat_id: approvedGroupId, from_chat_id: msg.chat.id, message_id: msg.reply_to_message.message_id, ...options });
                }
            }
            // Scenario 2: Admin typed a message after /broadcast
            else if (args.trim()) {
                await this.api.sendMessage({ chat_id: approvedGroupId, text: args.trim(), ...options });
            }
            // Scenario 3: No message to broadcast
            else {
                await this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(locale, 'broadcastUsage') });
                return;
            }

            // Common success handling
            await this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(locale, 'broadcastSuccess') });
            console.info('[INFO - AdminService.handleBroadcast] Broadcast successful', {
                adminId: msg.from?.id,
                type: msg.reply_to_message ? 'copy' : 'text'
            });
        } catch (err) {
            console.error("[ERROR - AdminService.handleBroadcast]", {
                error: (err as Error).message,
                stack: (err as Error).stack,
                sentParams: {
                    approvedGroupId: `${approvedGroupId} (${typeof approvedGroupId})`,
                    broadcastTopicId: `${broadcastTopicId} (${typeof broadcastTopicId})`,
                    optionsThreadId: `${options.message_thread_id} (${typeof options.message_thread_id})`
                }
            });
            await this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(locale, 'generalError') });
        }
    }

    /**
     * Handle /promote command.
     * Access: ADMIN (Level 2)
     */
    async handlePromote(msg: Message, args: string): Promise<void> {
        const actorId = String(msg.from!.id);
        const actor = await this._getUser(msg.from!.id);
        const locale = localeService.resolveUserLocale(actor);

        const isAuthorized = await userService.hasAuthLevel(actorId, AuthLevel.ADMIN);
        if (!isAuthorized) {
            console.warn(`[WARN - AdminService.handlePromote] Unauthorized attempt by user ${actorId}`);
            await this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(locale, 'notAdmin') });
            return;
        }

        const targetUser = await this._resolveTargetUser(msg, args);

        if (!targetUser) {
            console.warn(`[WARN - AdminService.handlePromote] Target user not found for actor ${actorId} with args: ${args}`);
            await this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(locale, 'userNotFound') });
            return;
        }

        const targetId = String(targetUser.userId);

        if (targetId === actorId) {
            console.warn(`[WARN - AdminService.handlePromote] Admin ${actorId} attempted to promote themselves.`);
            await this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(locale, 'promoteAlreadyAtLevel') });
            return;
        }

        const currentAuthLevel = targetUser.authLevel;
        if (currentAuthLevel >= AuthLevel.ADMIN) {
            console.warn(`[WARN - handlePromote] Target user ${targetId} is already ADMIN. Actor: ${actorId}`);
            await this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(locale, 'promoteLimitReached') });
            return;
        }

        const newAuthLevel = currentAuthLevel + 1;
        await userRepository.updateUser(targetId, { authLevel: newAuthLevel });

        const timestamp = new Date().toISOString();
        console.info(`[INFO - handlePromote] Action: PROMOTE | Actor: ${actorId} | Target: ${targetId} | Old Level: ${currentAuthLevel} | New Level: ${newAuthLevel} | Time: ${timestamp}`);

        await this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(locale, 'promoteSuccess', { userId: targetId, level: newAuthLevel }), parse_mode: "HTML" });
    }

    /**
     * Handle /verify and /unverify: the hand-picked verified mark (spec 17.1).
     * Access: ADMIN (Level 2)
     */
    async handleVerify(msg: Message, args: string, verify: boolean): Promise<void> {
        const actorId = String(msg.from!.id);
        const actor = await this._getUser(msg.from!.id);
        const locale = localeService.resolveUserLocale(actor);

        if (!(await userService.hasAuthLevel(actorId, AuthLevel.MOD))) {
            await this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(locale, 'notAdmin') });
            return;
        }

        const targetUser = await this._resolveTargetUser(msg, args);
        if (!targetUser) {
            await this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(locale, 'userNotFound') });
            return;
        }

        const targetId = String(targetUser.userId);
        await userRepository.setVerified(targetId, verify ? actorId : null);
        console.info(`[INFO - handleVerify] Action: ${verify ? "VERIFY" : "UNVERIFY"} | Actor: ${actorId} | Target: ${targetId}`);
        await this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(locale, verify ? 'verifySuccess' : 'unverifySuccess', { userId: targetId }), parse_mode: "HTML" });
    }

    /**
     * Handle /demote command.
     * Access: ADMIN (Level 2)
     */
    async handleDemote(msg: Message, args: string): Promise<void> {
        const actorId = String(msg.from!.id);
        const actor = await this._getUser(msg.from!.id);
        const locale = localeService.resolveUserLocale(actor);

        const isAuthorized = await userService.hasAuthLevel(actorId, AuthLevel.ADMIN);
        if (!isAuthorized) {
            await this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(locale, 'notAdmin') });
            return;
        }

        const targetUser = await this._resolveTargetUser(msg, args);
        if (!targetUser) {
            await this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(locale, 'userNotFound') });
            return;
        }

        const targetId = String(targetUser.userId);
        if (targetUser.authLevel <= AuthLevel.USER) {
            await this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(locale, 'demoteAlreadyAtLevel') });
            return;
        }

        const oldLevel = targetUser.authLevel;
        const newLevel = oldLevel - 1;
        await userRepository.updateUser(targetId, { authLevel: newLevel });

        const timestamp = new Date().toISOString();
        console.info(`[INFO - handleDemote] Action: DEMOTE | Actor: ${actorId} | Target: ${targetId} | Old Level: ${oldLevel} | New Level: ${newLevel} | Time: ${timestamp}`);

        await this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(locale, 'demoteSuccess', { userId: targetId, level: newLevel }), parse_mode: "HTML" });

        if (oldLevel === AuthLevel.ADMIN) {
            const adminCount = await userRepository.countByAuthLevel(AuthLevel.ADMIN);
            if (adminCount === 0) {
                await this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(locale, 'demoteAdminWarning'), parse_mode: "HTML" });
            }
        }
    }

    /**
     * Handle /auth command.
     * Access: MOD (Level 1) or ADMIN (Level 2)
     */
    async handleAuth(msg: Message, args: string): Promise<void> {
        const actorId = String(msg.from!.id);
        const actor = await this._getUser(msg.from!.id);
        const locale = localeService.resolveUserLocale(actor);

        // Auth command available to MOD and ADMIN
        const isAuthorized = await userService.hasAuthLevel(actorId, AuthLevel.MOD);
        if (!isAuthorized) {
            console.warn(`[WARN - handleAuth] Unauthorized attempt by user ${actorId}`);
            await this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(locale, 'notAdmin') });
            return;
        }

        const targetUser: User | null = (!args.trim() && !msg.reply_to_message && !getForwardSenderId(msg))
            ? actor
            : await this._resolveTargetUser(msg, args);

        if (!targetUser) {
            await this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(locale, 'userNotFound') });
            return;
        }

        const roleLabelKey = targetUser.authLevel === AuthLevel.ADMIN ? 'authLevelAdmin' :
            targetUser.authLevel === AuthLevel.MOD ? 'authLevelMod' : 'authLevelUser';
        const roleLabel = localeService.t(locale, roleLabelKey);

        await this.api.sendMessage({ chat_id: msg.chat.id, text: localeService.t(locale, 'authCurrentLevel', { userId: targetUser.userId, role: roleLabel, level: targetUser.authLevel }), parse_mode: "HTML" });
    }

    private async _resolveTargetUser(msg: Message, args: string): Promise<User | null> {
        let targetUserId: string | undefined;

        // 1. Check for replied-to message
        if (msg.reply_to_message) {
            const forwardSenderId = getForwardSenderId(msg.reply_to_message);
            if (forwardSenderId) {
                targetUserId = String(forwardSenderId);
            } else if (msg.reply_to_message.from?.id) {
                targetUserId = String(msg.reply_to_message.from.id);
            }
        }
        // 2. Check for forwarded message (if Telegram provides sender metadata)
        else if (getForwardSenderId(msg)) {
            targetUserId = String(getForwardSenderId(msg));
        }
        // 3. Check for arguments (numeric ID or @username)
        else if (args.trim()) {
            const arg = args.trim();
            // Numeric ID
            if (!isNaN(Number(arg))) {
                targetUserId = arg;
            }
            // @username
            else if (arg.startsWith('@')) {
                const username = arg.substring(1);
                const userByUsername = await userRepository.findByUsername(username);
                if (userByUsername) {
                    return userByUsername;
                }
                console.warn(`[WARN - _resolveTargetUser] User not found by username: ${username}`);
                return null;
            }
        }

        if (targetUserId) {
            return userRepository.findByUserId(targetUserId);
        }

        return null;
    }

    /**
     * Helper to get user data, ensuring it exists in DB.
     * @param userId
     * @returns
     */
    private async _getUser(userId: number): Promise<User | null> {
        const existing = await userRepository.findByUserId(String(userId));
        if (!existing) {
            await userService.ensureUser({ id: userId, first_name: 'Unknown', username: 'unknown' });
            return userRepository.findByUserId(String(userId));
        }
        return existing;
    }
}
