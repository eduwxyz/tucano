# Microsoft: Outlook, OneDrive, Teams and SharePoint
> Connecting a Microsoft account: Outlook.com (personal) or Microsoft 365 (work or school), the code sign-in, the Softeria app, what the company may require and what is left out.

In the **Connectors** store, **Microsoft** category:
- **Outlook.com**: a personal account. Email, calendar, OneDrive, Excel, To Do and contacts.
- **Microsoft 365**: a work or school account. The same, plus Teams chats and channels, SharePoint and free/busy times for meetings.

Microsoft's own MCP servers only accept apps registered in advance (and ask for the Copilot license), so both use Softeria's open-source server, which already comes inside Tucano: nothing to install. It runs on your computer and talks directly to Microsoft: the data goes through no one else.

## Sign-in
The first time an agent uses it, it gives you a Microsoft link and a code. Open the link, type the code and sign in to the account. Microsoft's screen shows the **Softeria** app asking for access to email, calendar, files and tasks: that is this server's app. An agent with read-only access can also do this sign-in. After that, the access stays saved on this computer, encrypted, with the key in Tucano's vault, and renews on its own. Each connector has its own: the personal and the work account do not mix, and removing the connector deletes its sign-in.

## At the company
Many companies only allow approved apps. If Microsoft says it needs an administrator's approval, an admin approves the Softeria app once in Entra ID, or registers the company's own app and you add the server by hand, with its Client ID (**MS365_MCP_CLIENT_ID**).

## What comes in, and what is left out
The server has more than 200 tools; the connector brings a short list of the useful ones, so it does not weigh on every agent reply. On the connector's page you can turn off the ones you do not want.
- **Send email** goes through a draft: the agent writes it, and sending the draft asks for your approval. Deleting too.
- **Teams channels**: the agent sees the teams and channels and can send a message, but cannot read what was said in the channels. Reading needs a permission only the company admin can grant, and it would block everyone's sign-in. It reads chats.

## If it does not work
- **Needs administrator approval**: see **At the company**, above.
- **Wrong account**: ask the agent to sign out (logout) and sign in again.
