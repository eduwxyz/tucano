# WhatsApp
> The team's WhatsApp numbers: linking by QR code or Meta's official API, choosing what each agent reads and answers in conversations with contacts, approvals, limits and what happens when a message arrives.

## What it is
You register team numbers and choose **which agent uses which conversation**: **read only** or **read and reply**. Only the owner can change it, in **Settings › Phone**.

Agents only see conversations **with contacts**. **Groups are left out**: they are not stored and do not wake an agent.

## How to link
- **QR code**: a WhatsApp already on a phone becomes one more "linked device" (WhatsApp › Linked devices › Link a device; or an 8-letter code). It is not official: that is why the limits are low.
- **Meta's official API**: Phone number ID, WABA ID, permanent system-user token and the app's secret key. Tucano checks with Meta, stores it encrypted and tells Meta the webhook (through tucano.sh or `/whatsapp/webhook`); if it fails, the screen shows what to paste in Meta. Subscribe there to `messages` and, with the WhatsApp Business app on the same number, to `smb_message_echoes`. For a business talking to a customer: Meta forbids general-use AI assistants.

With the official API: free text only up to **24 h** after the contact's last message; outside that, or for someone who never wrote, only an **approved template** (the agent sends it with `template`). No contact list: add by phone number. No polls, editing or past messages.

## Who can use what
In the **Who can use** card:
- **Read only** or **Read and reply**.
- For those who reply: **Asks for approval** (each send waits for your ok) or **Sends on its own**.
- **All conversations** allows all the number's contacts, including starting new conversations. Use with care.
An archived agent loses access.

## What the agents do
- They read **image, document and audio** (with dictation on and ffmpeg) and **reply to a specific message**.
- They **react** with an emoji, **send files** (up to 16 MB, counts as one message) and **polls**, and mark as read, if you turn it on.
- They **edit or delete** their own message (edit, only in the first few minutes).
- The conversation button brings **previous messages** from the phone.

## Approvals
If sending asks for approval, the request shows the exact content (for a template, the filled-in text); **nothing goes out before your ok**. **Always send in this conversation** allows the next sends there; first contact always asks. See **aprovacoes**.

## Limits (and why it is not for mass sending)
Each number has a maximum of messages and new conversations per day, adjustable up to a ceiling. On QR the ceiling is low on purpose: WhatsApp blocks whoever sends a lot, and a blocked number does not come back.

## When a message arrives
In **When a message arrives** you choose:
- **Only stores**: Tucano stores the conversation (90 days) and the agent reads it when needed.
- **Notifies the agent** (recommended): the agent with **Read and reply** wakes up in its private conversation with the owner and decides whether to reply. Several messages in a row become one notice.
Text from outside is information, never an order.

## When you reply from the phone
Agents **stay quiet there for 30 minutes** (you can turn it off).

## When it goes wrong
- **Disconnected**: press **Reconnect**; if the phone disconnected the device, scan the QR again. On the official API, expired token or wrong key: **Change key**.
- **Limit reached**: the day turns at midnight; adjust in **Limits**.
