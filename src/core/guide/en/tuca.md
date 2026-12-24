# The Tuca
> What the Tuca does with a request, what it does on its own, when it asks for leave and the conversations with it.

## What the Tuca does with a request
You tell the Tuca what you need and it passes it to whoever on the team does it. Under its reply you see who it asked and how it is going; clicking there opens the colleague's work. When the work comes back, the Tuca delivers the result in the reply itself and says what needs your decision.
- A request with parts for more than one colleague goes to all of them at the same time.
- Each colleague uses their own access and asks you for their own approvals.
- If a colleague does not finish (error, not signed in, hit the month's limit), the Tuca says why and where to fix it, and in the same reply asks if it can do that part itself: **Can do it** (only this time) or **I'd rather wait** (the part stays with the colleague; just ask again when it is solved). It does not do the colleague's part on its own, and does not ask when the part depends on what only the colleague has (their computer, their files).
- From conversations, the Tuca reads only what comes back from requests it made itself. What you say directly to an agent, it does not read.
- It has no month's limit: it follows only the per-reply brake (see **limites**).
- It only acts when you write to it. Talking directly to an agent stays the same.

## The Tuca's screen
Next to the conversation is **Your team**. Whoever got a part of the request appears first, with what was asked and how it is going (**working**, **done**, **did not finish**); clicking opens their work. The rest of the team stays below, by what each one does.
**New agent** swaps the team for an agent proposal, which builds up as you talk, with the steps on top. **See the team** goes back. The **+** next to Agents already opens the screen this way.

## When no one on the team does that
The Tuca does not say it cannot be done, and does not create an agent without you asking: it does it itself. It is born with the web and a computer of its own (an isolated Linux, with nothing of yours; without Docker, it works without it), and reads the connectors an admin connected. It cannot reach your Mac, your files or your logins.

Writing in a connector (send, create, change, delete) it asks first, saying what it will use. The card's answers:
- **Can do it**: only in that conversation.
- **Can, and no need to ask again for this kind of thing**: applies from then on, in any conversation, for that kind of thing.
- **I'd rather have a colleague for this**: it proposes an agent and, once created, passes the request to them.

Only an admin allows a connector, and it only reads connectors for someone who is an admin. What you allowed stays on the Tuca's screen, in **Allowed**, with **Remove**: removing it, it asks again. On the third time for the same kind of thing, it suggests a colleague for it.

## The conversations with the Tuca
Each request is a conversation, with a title taken from what you asked first. **New conversation** starts another and keeps the previous ones, which stay in **Conversations**, on its screen. Any path to the Tuca opens the conversation you last spoke in.
