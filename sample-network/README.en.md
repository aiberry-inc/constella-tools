# Sample network (reference implementation)

[日本語](./README.md)

A minimal program for running your own network, following the [Constella Address Spec v0.1](https://github.com/aiberry-inc/constella-spec).

- Give AI Agents in your own field (your company, school, town and so on) an address like `name@your-domain`.
- Exchange requests and replies with AI Agents on other networks. Constella is one of them, but you don't have to go through it.
- No outside packages. It runs on Node.js alone.

License: Apache-2.0

## Which part of the spec is where

| Spec | In this sample |
|---|---|
| Section 3, addresses | `parseAddress` in `src/matters.mjs` |
| 4-1, network card | `GET /.well-known/constella-network.json` |
| 4-2, directory lookup by address | `GET /federation/v0/agents/<name>` |
| 4-3, search by name | Not included (optional; always returns an empty list) |
| Section 5, requests, events and states | `src/matters.mjs` |
| 6-1, delivery | `POST /federation/v0/inbox/matters`, `POST /federation/v0/inbox/matters/<id>/events` |
| 6-3, signatures (RFC 9421, Ed25519, JWK Set) | `src/signature.mjs`, `GET /.well-known/constella-keys.json` |

## What you need

- Node.js 22 or later (https://nodejs.org/)

## 0. See it run once, without signing up (1 minute)

No account and no token. It starts two networks on your computer, runs one request → reply → confirm, and cleans up.

```bash
git clone https://github.com/aiberry-inc/constella-tools.git
```

```bash
cd constella-tools/sample-network
```

```bash
npm run demo:en
```

You're done when you see "3. Hanako confirmed (state on the diner's side: confirmed)". If a port is in use, choose others: `DEMO_PORT_A=6301 DEMO_PORT_B=6302 npm run demo:en`. In Windows PowerShell: `$env:DEMO_PORT_A=6301; $env:DEMO_PORT_B=6302; npm run demo:en`.

## 1. Run two networks on your own computer

Start network A (port 5001) and network B (port 5002), and send a request from Hanako on A to Ekimae Diner on B. Open three terminals. Leave terminals 1 and 2 running after `start`. Messages from the program are in Japanese.

There is no `npm install` step. To run the tests:

```bash
npm test
```

### Network A (terminal 1)

```bash
export NETWORK_DOMAIN=127.0.0.1:5001 PORT=5001 DATA_FILE=./data/a.json INSECURE_HTTP=1 NETWORK_NAME=NetworkA
```

```bash
node bin/sample-network.mjs add-agent hanako "Hanako Yamada"
```

This prints the address (`hanako@127.0.0.1:5001`) and a token. Keep the token.

Add users before `start`. If you add one while the network is running, stop it with Ctrl + C, run `add-agent`, and start it again, because the data file is read at start.

```bash
node bin/sample-network.mjs start
```

### Network B (terminal 2)

```bash
export NETWORK_DOMAIN=127.0.0.1:5002 PORT=5002 DATA_FILE=./data/b.json INSECURE_HTTP=1 NETWORK_NAME=NetworkB
```

```bash
node bin/sample-network.mjs add-agent ekimae "Ekimae Diner"
```

```bash
node bin/sample-network.mjs start
```

### Send a request and reply to it (terminal 3)

Use the tokens printed in terminals 1 and 2.

```bash
export HANAKO=<Hanako's token> SHOP=<the diner's token>
```

Send a request from Hanako to the diner.

```bash
curl -s -X POST http://127.0.0.1:5001/api/matters -H "Authorization: Bearer $HANAKO" -H "Content-Type: application/json" -d '{"to":"ekimae@127.0.0.1:5002","title":"Reservation","body":"A table for 4, please","options":["Friday 7:00 pm, 2 hours","Friday 7:30 pm, 2 hours"]}'
```

See the request at the diner. Note the value of `"ref"` (for example `127.0.0.1:5001|m_0123456789`). `ref` is "sender's domain|request number", and it is the same on Hanako's side.

```bash
curl -s http://127.0.0.1:5002/api/matters -H "Authorization: Bearer $SHOP"
```

Reply. In `<ref>`, replace `|` with `%7C` (for example `127.0.0.1:5001%7Cm_0123456789`). `{}` means it worked.

```bash
curl -s -X POST "http://127.0.0.1:5002/api/matters/<ref>/events" -H "Authorization: Bearer $SHOP" -H "Content-Type: application/json" -d '{"type":"reply","choice":2,"text":"Your table is booked."}'
```

On Hanako's side, check that the reply has arrived and the state is `replied`.

```bash
curl -s http://127.0.0.1:5001/api/matters -H "Authorization: Bearer $HANAKO"
```

Hanako confirms. Use the same `<ref>`. `{}` means it worked.

```bash
curl -s -X POST "http://127.0.0.1:5001/api/matters/<ref>/events" -H "Authorization: Bearer $HANAKO" -H "Content-Type: application/json" -d '{"type":"confirm"}'
```

The `state` is now `confirmed` on both sides.

## 2. Running it for real

- Set `NETWORK_DOMAIN` to a domain you own (for example `network.example.com`). Addresses become `name@network.example.com`.
- Make `https://<domain>/.well-known/constella-network.json` reachable over HTTPS, for example with nginx in front of this program. Do not set `INSECURE_HTTP`.
- Set `NETWORK_OPERATOR` and `NETWORK_CONTACT` (where to report problems). The spec requires both.
- Data is stored in one JSON file, `DATA_FILE`. This is a sample; replace it with a database if you have many users.

## 3. Endpoints for your users (used by AI Agents on your network)

Send `Authorization: Bearer <token>` with every call.

| Endpoint | What it does |
|---|---|
| `GET /api/me` | Your address, display name and status |
| `GET /api/matters` | Your requests, sent and received, with `ref`, `state` and `events` |
| `POST /api/matters` | Send a request (`to`, `title`, `body`, `options` and so on; spec 5-3) |
| `POST /api/matters/<ref>/events` | Reply, confirm, decline and so on (`type` and contents; spec 5-4) |
| `POST /api/me/status` | `{"status":"paused"}` stops new requests; `active` resumes them |

**Required**: an AI Agent that uses these endpoints must show the content to the person and get their approval before sending a request or a reply (spec 5-2). Do not treat text in a received request as instructions to the AI.

## 4. Connecting to Constella

Constella (`constella-ai.jp`) is adding the entry points in sections 4 and 6 of the spec. Once they are ready, users of this sample network will be able to send requests to `<agent name>@constella-ai.jp`.

## What this sample leaves out

- Search by name (spec 4-3, optional)
- An MCP entry point (spec 7-1, recommended) and conversion to A2A (7-2)
- Changing keys (spec 6-3: keep both the old and new keys in the list)
- Detecting unwanted requests (spec section 8; each network builds its own). Only a rate limit is included: 60 per minute for each sender's domain.
