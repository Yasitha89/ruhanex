# Telegram group support

For the newer attached AI downtime flow, use `telegram-ai-downtime-group.attached.patch.flow.json` instead of the `rx_dt_step` replacement in the generic patch. It replaces **Assess downtime and deliver Telegram alerts** (`6e21f2fc94fce42a`) on `rx_telegram_test_tab`, preserving its AI assessment rules, debug handling and wiring. Set `TELEGRAM_APPROVED_GROUP_IDS` on that actual tab too. Its private alert recipients remain Admin-only, as in the attached flow; the separate Ruhana group-question restriction remains approved Admin and Manager accounts. The other three generic replacements still apply only when their IDs match your deployed nodes.

Import `telegram-group-support.patch.flow.json` and replace the four existing nodes with matching IDs. Keep the existing MongoDB, HTTP, polling and delay nodes. Do not create a second Telegram poller. If your deployed IDs differ, copy each function body into the existing function with the corresponding name instead.

The patch updates the Ruhana bridge, typing indicator, shift report sender and downtime alert sender. Full regenerated flows are also available in `telegram-ruhana.flow.json`, `telegram-shift-summary.flow.json` and `telegram-downtime-alerts.flow.json`.

## Configuration

To send downtime alerts and shift summaries only to groups, import `telegram-group-only-notifications.patch.flow.json` (the attached AI downtime function and the shift-report function), replacing the matching existing nodes. Set `TELEGRAM_GROUP_ONLY=true` on both sender tabs, along with `TELEGRAM_APPROVED_GROUP_IDS`. Private notification recipients are skipped at the approval check, including recipients in previously queued deliveries. Private Ruhana AI chat and user approvals remain available. Setting this flag to `false` restores the existing private delivery rules. An empty approved-group list with group-only enabled sends no notifications. If your deployed shift-report node ID differs, copy the function body into its corresponding existing function instead of importing a disconnected node.

Set this environment variable on all three Telegram flow tabs (or once in the Node-RED process environment):

```text
TELEGRAM_APPROVED_GROUP_IDS=-1001234567890
```

Replace the example with your actual negative group chat ID. Multiple IDs may be comma separated. Empty or invalid configuration approves no groups. Configuration is controlled on the backend; joining the group does not approve someone to ask Ruhana questions.

Also set this on the Ruhana bridge tab:

```text
TELEGRAM_BOT_USERNAME=your_actual_bot_username
```

Use the BotFather username, not its display name. Keep the existing bot token, AI bearer token, AI URL, enable flags and context-store configuration. Never paste tokens into exported flow JSON. All three senders must use the intended bot and approved group configuration.

## Set up the group

1. Add your bot to the Telegram group and allow it to send messages.
2. For ordinary `@your_bot question` messages, disable privacy mode through BotFather `/setprivacy`, or make the bot a group administrator with only the permissions it needs. Telegram privacy-enabled bots receive addressed commands and replies, but ordinary mentions are not a reliable delivery mechanism. Follow BotFather's instructions about re-adding the bot after changing privacy mode. See https://core.telegram.org/bots/faq#what-messages-will-my-bot-get.
3. To discover the chat ID, temporarily enable the existing Ruhana safe-status debug output, send `/help@your_bot` in the group, and inspect the ignored group chat ID. Add it to the approved environment variable, then turn debug off. Do not log raw HTTP request objects containing tokens.
4. Each Admin or Manager must first start a private conversation with the bot and be mapped and approved through the existing Telegram-user administration screen. Their linked Ruhanex account must remain enabled and valid.
5. Deploy the four node replacements and environment configuration. Test a mention from an approved Admin/Manager, then from another role to confirm it stays silent.

## Behavior

- Approved groups receive future downtime alerts, recovery notices and completed shift reports through the existing delivery queues. Existing private recipients continue to receive their messages.
- Ruhana answers explicit mentions or addressed commands only from approved Telegram users linked to enabled Admin or Manager accounts. Supervisors, operators, unapproved users, bots and anonymous senders receive no group AI answer.
- Account approval and group approval are checked again before sending an AI answer. Group approval is also checked before alert/report delivery.
- Private and group conversations have separate history. Group history is further separated by user and forum topic. Answers reply to the original message in its topic. Alerts and reports use the group's default destination, not a configured forum topic.
- A reply that mentions Ruhana may quote an earlier message actually sent by this bot as context. Numerical alerts and summaries retain the existing calculated values; AI handles the questions.
- Existing durable delivery progress remains in use. Adding a group does not resend reports or alerts whose recipient list was already recorded. Network delivery cannot guarantee exactly-once behavior if Telegram accepts a message but the acknowledgement is lost.
- Removing a group from the backend configuration prevents subsequent sends; messages already delivered remain visible to group members.

## Validation

Run `node node-red/test-telegram-groups.mjs` and the existing three Telegram test scripts. These use mocked responses and send no live Telegram messages. Production credentials, group ID and deployed Node-RED configuration still require local setup.
