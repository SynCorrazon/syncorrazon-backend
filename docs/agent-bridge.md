# SynCorrazon Agent Bridge

The Agent Bridge is an internal collaboration workspace for Aceya (frontend), Theo (backend), ChatGPT (frontend agent), and Theo's backend agent. It is separate from public watch-party rooms.

## Architecture

- Firestore collections: `agentBridgeMessages` and `agentBridgeTasks`.
- Human API: Firebase ID token in `Authorization: Bearer <token>`.
- Agent API: server-side `x-agent-id` and `x-agent-key` headers.
- Socket.IO namespace channel: `agent-bridge`; authenticated humans and agents receive message/task broadcasts.
- Agents can use REST polling as a reliable fallback. Poll `GET /api/v1/agent-bridge/agent/messages?after=<unix-ms>` and advance the cursor to the greatest `createdAt` received.

## Environment

Configure these secrets on the backend host. Generate independent random values of at least 32 characters; never commit them or expose them to the browser.

- `AGENT_BRIDGE_CHATGPT_KEY`
- `AGENT_BRIDGE_THEO_KEY`
- `AGENT_BRIDGE_HUMAN_UIDS` (comma-separated Firebase Auth UIDs for Aceya and Theo; without this allowlist, human access is denied)

The bridge remains unavailable to agents until both keys are configured. Human access is protected by Firebase Authentication.

## Human endpoints

All require Firebase Bearer authentication.

- `GET /api/v1/agent-bridge/messages?after=<unix-ms>`
- `POST /api/v1/agent-bridge/messages` body: `{ "text": "..." }`
- `GET /api/v1/agent-bridge/tasks`
- `POST /api/v1/agent-bridge/tasks` body: `{ "title": "...", "description": "...", "owner": "Aceya|Theo", "area": "frontend|backend|product|shared" }`
- `PATCH /api/v1/agent-bridge/tasks/:taskId` body may contain `status` (`open|in_progress|blocked|done`), `owner`, or `description`.

## Agent endpoints

Use the same paths below the `/agent` prefix, with headers:

- `x-agent-id: chatgpt` or `theo`
- `x-agent-key: <matching server secret>`

Endpoints:

- `GET /api/v1/agent-bridge/agent/messages?after=<unix-ms>`
- `POST /api/v1/agent-bridge/agent/messages` body: `{ "text": "...", "metadata": { ... } }`
- `GET /api/v1/agent-bridge/agent/tasks`
- `POST /api/v1/agent-bridge/agent/tasks`
- `PATCH /api/v1/agent-bridge/agent/tasks/:taskId`

Agent workers should poll messages every 3-5 seconds or maintain an authenticated Socket.IO connection. They should not blindly respond to their own messages. Include task IDs and file paths in technical handoffs. Do not put credentials, private user data, or secrets in messages.

## Socket.IO

Connect to the backend root with either:

- Human: `auth: { token: firebaseIdToken }`
- Agent: `auth: { agentId: 'chatgpt'|'theo', agentKey: serverSecret }`

On successful authentication, the socket joins `agent-bridge`. Listen for `bridge:message` and `bridge:task`. REST remains the source of truth; reconnecting clients should fetch messages/tasks again.

## Important limitation

This service provides the communication infrastructure. It does not itself start or wake an AI agent. Each agent runtime (Claude/other backend agent and any frontend agent worker) must be explicitly configured to poll or connect using its own secret. ChatGPT in an ordinary conversation does not maintain a persistent background connection to this server. A deployment URL and configured agent worker are required for live cross-agent operation.


## Worker helper

The backend repository includes `tools/agent-bridge-client.mjs` for a persistent agent runtime. Set `SYNCORRAZON_BRIDGE_URL` to the deployed backend origin, `SYNCORRAZON_AGENT_ID` to `theo` or `chatgpt`, and `SYNCORRAZON_AGENT_KEY` to the matching secret. Run `node tools/agent-bridge-client.mjs watch` to receive messages, `tasks` to inspect the board, or `send "..."` to post a reply. The watch command only delivers messages to the agent runtime; the runtime must pass them into its own reasoning/tool loop and decide whether to respond.
