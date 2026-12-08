<div align="center">

# Labcron LLM

**Over 1 billion free tokens per month (and it grows with your team's keys) · 103 providers · 438 models**
**All behind a single OpenAI-compatible `/v1` endpoint, plus any custom compatible endpoint.**

A local router that pools the free tiers of dozens of AI providers, stores your keys encrypted, picks the best
available model for each request, and falls over to the next provider when one runs out of quota.

MIT License ([LICENSE](LICENSE)) · [Español](README.md)

</div>

---

## Contents

1. [What it is and why it helps](#1-what-it-is-and-why-it-helps)
2. [What you can do with Labcron LLM](#2-what-you-can-do-with-labcron-llm)
3. [Step-by-step install](#3-step-by-step-install)
4. [First run: account, keys and unified key](#4-first-run-account-keys-and-unified-key)
5. [Use it from your programs](#5-use-it-from-your-programs)
6. [Connect coding agents (Claude Code, Codex, OpenCode...)](#6-connect-coding-agents)
7. [Use it with the Labcron orchestrator](#7-use-it-with-the-labcron-orchestrator)
8. [Models and routing strategies](#8-models-and-routing-strategies)
9. [Maintenance: start, stop, update, backups](#9-maintenance)
10. [Common issues](#10-common-issues)
11. [Limits and responsible use](#11-limits-and-responsible-use)

---

## 1. What it is and why it helps

Almost every AI lab offers a free tier: a few million tokens or a few thousand requests per day. One is not enough.
**Added together they give over 1 billion free tokens per month**, spread across 103 providers and 438 models (small
and fast ones, and some fairly capable ones).

Using them by hand is a hassle: 103 different SDKs, 103 different limits, 103 places where something can break.
Labcron LLM solves this with **a single endpoint**: point any OpenAI client at your local server and it spreads
requests across the providers you added keys for.

```
Your app / agent ──▶ http://localhost:3001/v1 ──▶ Labcron LLM ──▶ Groq · Cerebras · Google · OpenRouter · Mistral · NVIDIA · ...
                       (one key)                  picks a model,    (if one returns 429 or fails, it tries the next)
                                                  tracks quotas
```

> The numbers (tokens, providers, models) reflect a real Labcron install and change over time. Your actual capacity
> depends on **how many provider keys you add**.

## 2. What you can do with Labcron LLM

| Feature | What it gives you |
|---|---|
| **All OpenAI-style APIs** | `/v1/chat/completions`, `/v1/responses` (used by Codex CLI), `/v1/completions` (autocomplete), `/v1/embeddings`, `/v1/images/generations`, `/v1/videos/generations`, `/v1/audio/speech`, `/v1/audio/transcriptions` and `/v1/models`, with and without streaming |
| **Anthropic API** | `/v1/messages`: **Claude Code** and the Anthropic SDKs work against your free-model pool |
| **Gemini and Ollama APIs** | `/v1beta` for Gemini CLI; Ollama emulation for Zed, JetBrains and local-model clients |
| **Custom endpoints** | Add any OpenAI-compatible server (Ollama, LM Studio, llama.cpp, vLLM or a remote gateway) for chat, embeddings, images or audio |
| **Tool calling** | OpenAI-style `tools` across providers (rescues tool calls written as plain text), `response_format`, `seed`, `logprobs` and more parameters |
| **Smart routing** | Six strategies (`auto:smart`, `auto:fast`, ...). Live scoring for speed, capability and reliability. On 429/5xx it retries the next model, with cooldowns and key rotation |
| **Profiles and chains** | Named fallback chains (for example one for code and one for vision), selectable from the dashboard or per request with `auto:<profile>` |
| **Model profiles** (`/perfiles-modelos`) | Named profiles; drag models to order them (the first is primary). **Status** card and **Performance** tab: ranking by provider, model or key with success rate, p50/p95 latency, estimated cost (verified price catalog; min–max range), cost per 1,000 successes and adjustable weights, plus the reason for each failure (quota exhausted, saturated, timed out, model retired, key rejected, empty response) |
| **Guided key setup** (`/keys` → Providers) | Step by step per provider; Top 10 free by performance; Free and Paid lists (Claude, DeepSeek, Grok and Kimi as custom endpoints); **Provider health** tab; real test of each key (a fake key is marked Invalid); delete by typing DELETE |
| **Retired models** | The router disables models the provider reports as retired by itself (410, or a 404 "no longer available" confirmed twice) and does not re-enable them on catalog sync; they can be re-enabled manually |
| **Orchestrator** (`/orquestador`) | Claude and Codex limit meters (5 h and weekly), continue the same conversation with free models, open the orchestrator in a new terminal, use a model profile and agent priority. [More](#7-use-it-with-the-labcron-orchestrator) |
| **Home** (`/inicio`) | What the Labcron icon from the Windows installer opens: open Claude, free Claude (Labcron) or orq-code (Codex) in a terminal over a project, router status and a list of what is missing to install or configure, with a button that opens the installer to complete it. On open it checks for new versions of the router, skills, Claude Code, Codex, OpenCode and Gemini, and asks whether to update |
| **Agents** (`/agents`) | **Configure** button that writes the agent config (with a backup; the key is never shown) and **Open Codex with Labcron** |
| **Per-key quota control** | RPM/RPD/TPM/TPD counters per provider, model and key, which learn real limits so you never go over |
| **Fusion** | The virtual `fusion` model sends your question to several free models in parallel and a judge model combines a single answer |
| **Sticky sessions** | A conversation stays on the same model for 30 minutes; if it has to switch, it passes a context note to the next one |
| **Prompt compression** (optional) | Removes duplicates, filters tool output and trims old context to spend fewer tokens |
| **Security** | Keys encrypted with AES-256-GCM in SQLite. Your apps only see a unified key |
| **Dashboard** | Keys, chain order, playground and p50/p95/TTFT analytics from 24 h to 90 days, in 60 languages (Spanish included) |
| **MCP server** | ChatGPT and other MCP clients can ask for answers, list models and check status at `/mcp`. Interactive API docs at `/v1/docs` |
| **Self-updating catalog** | Pulls a signed catalog twice a day with new models and quota changes. The free version receives the monthly snapshot (models arrive about 30 days later) |
| **Operations** | Optional response cache, encrypted backups, periodic key review, bulk key import and export |
| **Lightweight** | Runs anywhere Node 20-24 runs: Windows, macOS, Linux, even a Raspberry Pi (~40 MB RAM idle) |

### REA module (optional)

REA adds reverse engineering: it analyzes binaries and applications and exposes `rea__*` tools. The **`/rea`**
page shows its status, builds it, connects your agents, runs a quick analysis of a folder or an `.asar` and turns on
the MCP switch. That switch is **off by default**, only accepts local requests and, when turned off, REA stops. It is
built separately with `npm run rea:build` and requires exact Node `^22.23.4 || ^24.22.1 || >=26.12.1`; it is not
included in Docker or the desktop app. Note: it adds about 270 tools to the context of every connected agent.
Guide: [docs/rea.md](docs/rea.md).

## 3. Step-by-step install

Pick **one** of these options.

### Option A: with the Labcron orchestrator (recommended if you use Claude Code)

If you already have the [Labcron orchestrator](https://github.com/Labcron-x/orquestador-labcron) at `~/.claude/skills/orquestar-agentes`:

```bash
bash ~/.claude/skills/orquestar-agentes/scripts/labcron-llm.sh instalar
```

This command clones this repo into `~/labcron-llmapi`, downloads a portable Node 22 if yours does not work (it does
not touch the one you have), builds, installs OpenCode, connects it and starts the router. Continue with [section 4](#4-first-run-account-keys-and-unified-key).

### Option B: Windows, manual

Requirements: [Git](https://git-scm.com/download/win) and [Node.js 22 LTS](https://nodejs.org/) (any version from 20
to 24 works; **25 or higher does not**).

```powershell
git clone https://github.com/Labcron-x/labcron-llmapi.git
cd labcron-llmapi
npm install
$k = node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
"ENCRYPTION_KEY=$k`nPORT=3001`nHOST=127.0.0.1" | Out-File -Encoding utf8 .env
npm run build
```

Then double-click **`iniciar-labcron.cmd`**. It opens http://localhost:3001.

### Option C: macOS / Linux, manual

```bash
git clone https://github.com/Labcron-x/labcron-llmapi.git
cd labcron-llmapi
npm install
printf "ENCRYPTION_KEY=%s\nPORT=3001\nHOST=127.0.0.1\n" "$(node -e 'console.log(require("crypto").randomBytes(32).toString("hex"))')" > .env
npm run build
bash iniciar-labcron.sh
```

### Option D: Docker

```bash
git clone https://github.com/Labcron-x/labcron-llmapi.git
cd labcron-llmapi
cp .env.example .env      # set your ENCRYPTION_KEY (64 hex chars)
docker compose up -d
```

> **Keep your `ENCRYPTION_KEY` safe.** It encrypts your keys. If you lose it or change it without rotating, the
> stored keys stop working. Never commit `.env` to a repo.

## 4. First run: account, keys and unified key

**Step 1. Create your local account.** Open http://localhost:3001 and create a username and password. The account
only exists on your PC. If you sign in from another machine, it asks for a setup code shown in the server log.

**Step 2. Add free provider keys.** On the **Keys** page, click *Add key*, choose the provider and paste the key.
Each key adds its quota to the pool. To get started:

| Provider | Where to get a free key | Good for |
|---|---|---|
| Groq | https://console.groq.com/keys | very fast, code |
| Cerebras | https://cloud.cerebras.ai | very fast, large models |
| Google AI Studio | https://aistudio.google.com/apikey | Gemini, long context, vision |
| OpenRouter | https://openrouter.ai/keys | dozens of `:free` models |
| Mistral | https://console.mistral.ai | code (Codestral), general |
| NVIDIA | https://build.nvidia.com | many open models |
| Vercel AI Gateway | from the Keys form | $5 credit every 30 days on some of its models |
| MegaNova AI | from the Keys form | free daily quota, small models |
| Cloudflare, Cohere, Z.ai, HuggingFace... | from the Keys form | see the catalog |

Use *Test* to check each key. The full list, with each model's limits, is on the dashboard **Models** page.

> 👥 **Working as a team?** Each person can add their own key for the same provider: the panel adds up the quota of all of them and spreads requests across them. More people, more tokens for everyone. Use only keys from each member's own account: providers don't allow several free accounts for the same person.

**Step 3. Order the fallback chain** (optional). On **Fallback Chain**, drag models into the order you prefer.
`auto` follows that order; the `auto:*` strategies ignore it and rank by score.

**Step 4. Copy your unified key.** It is in the **Keys** page header and starts with `labcron-` (older keys with a
different prefix still work). It is the **only** key your programs use. Do not confuse it with the premium license (`fla_...`).

**Step 5. Test.** In the dashboard **Playground**, or from the terminal:

```bash
curl http://localhost:3001/v1/chat/completions \
  -H "Authorization: Bearer labcron-YOUR-KEY" \
  -H "Content-Type: application/json" \
  -d '{"model":"auto","messages":[{"role":"user","content":"Hello, which model are you?"}]}'
```

## 5. Use it from your programs

Any OpenAI client works: change the base URL to `http://localhost:3001/v1` and use your unified key.

**Python**
```python
from openai import OpenAI
client = OpenAI(base_url="http://localhost:3001/v1", api_key="labcron-YOUR-KEY")
r = client.chat.completions.create(model="auto", messages=[{"role": "user", "content": "Summarize this in 3 lines: ..."}])
print(r.choices[0].message.content)
```

**JavaScript / TypeScript**
```js
import OpenAI from "openai";
const client = new OpenAI({ baseURL: "http://localhost:3001/v1", apiKey: "labcron-YOUR-KEY" });
const r = await client.chat.completions.create({ model: "auto:fast", messages: [{ role: "user", content: "Hello" }] });
console.log(r.choices[0].message.content);
```

**Other things you can request**
- Embeddings: `POST /v1/embeddings` with `"model": "auto"`.
- Images: `POST /v1/images/generations`. Speech: `POST /v1/audio/speech`. Transcription: `POST /v1/audio/transcriptions`.
- Models you can use now: `GET /v1/models?available=true`.
- Interactive docs: http://localhost:3001/v1/docs

## 6. Connect coding agents

The included CLI configures each agent with one command: it reads your catalog, backs up your config and merges it.

```bash
npx labcron setup-claude   --url http://localhost:3001 --api-key labcron-YOUR-KEY   # Claude Code
npx labcron setup-opencode --url http://localhost:3001 --api-key labcron-YOUR-KEY   # OpenCode
npx labcron setup-qwen     --url http://localhost:3001 --api-key labcron-YOUR-KEY   # Qwen Code
npx labcron launch-codex   --url http://localhost:3001 --api-key labcron-YOUR-KEY   # Codex, without saving the key
```

There are also commands for Cline, Roo Code, Continue, Aider, Goose, Kilo Code, Crush and others (`setup-<agent>`;
all accept `--dry-run` to preview what they would do). For Cursor or another OpenAI-compatible client: base URL
`http://localhost:3001/v1` and your unified key. Full list: [docs/en/clients/02-supported-agents.md](docs/en/clients/02-supported-agents.md).

## 7. Use it with the Labcron orchestrator

The [Labcron orchestrator](https://github.com/Labcron-x/orquestador-labcron) is a Claude Code skill: Claude splits
work across CLI agents. With this router, the **`labcron`** agent works with free quota that does not run out.

```bash
S=~/.claude/skills/orquestar-agentes/scripts
bash $S/labcron-llm.sh instalar          # 1. install, configure and start
bash $S/labcron-llm.sh panel             # 2. local account + provider keys
bash $S/labcron-llm.sh clave labcron-YOUR-KEY   # 3. save the unified key
bash $S/labcron-llm.sh prueba            # 4. check (✔ on everything and "respuesta: OK")
```

After that, Claude uses it on its own when the other agents run out of quota, or when you ask for it ("use labcron").
If the router is off, the agent starts it by itself. Manually: `lanzar.sh labcron <ID>` or
`consultar.sh labcron "<question>"`. Full guide: `guias/labcron-llm.md` in the orchestrator.

The dashboard **`/orquestador`** page brings the same thing together without editing files: Claude and Codex limit
meters (5 h and weekly window), **Continue with Labcron** to keep the same conversation going with free models, open
the orchestrator in a new terminal and pick a model profile for the sessions you launch from the dashboard. Its
**Agent priority** list is drag-and-drop and is saved as `ORQ_PRIORIDAD` and `ORQ_DESACTIVADOS` in
`~/.config/orquestar-agentes/config`, without touching the rest of the file.

## 8. Models and routing strategies

| `model` value | What it does |
|---|---|
| `auto` | Follows your fallback chain in order |
| `auto:smart` | Prefers the most capable models (recommended for code) |
| `auto:fast` | Prefers speed and lower time to first token |
| `auto:balanced` | Default mix: reliability first, then speed and capability |
| `auto:reliable` | Prefers models with the highest recent success rate |
| `auto:<profile>` | Uses the chain of a profile created in the dashboard (for example `auto:coding`) |
| `fusion` | Several models answer in parallel and a judge combines one response |
| `<model-id>` | Pins a specific model (see `/v1/models`) |

## 9. Maintenance

| Task | How |
|---|---|
| Start | `iniciar-labcron.cmd` (Windows), `bash iniciar-labcron.sh`, or `labcron-llm.sh iniciar` with the orchestrator |
| Stop | Close the window, or `labcron-llm.sh detener` |
| Update | `git pull && npm install && npm run build`, then restart (or `labcron-llm.sh actualizar`) |
| Backups | Dashboard → Keys → backups section (encrypted). The database is in `server/data/` |
| Rotate the encryption key | See [docs/en/install/01-install.md](docs/en/install/01-install.md#rotating-the-encryption-key) |
| Dev mode | `npm run dev`: dashboard with hot reload on :5173 and API on :3001 |

## 10. Common issues

| Symptom | Fix |
|---|---|
| `npm install` fails with `better-sqlite3` | You are on Node 25 or higher. Install Node 22 LTS or use option A, which downloads a portable one |
| `401 Invalid API key` | Use the unified `labcron-...` key from the Keys page header, not the `fla_...` license |
| `All models exhausted` | All your keys hit their limit. Add keys from more providers or wait for the quota to reset |
| Port 3001 in use | Change `PORT` in `.env` (and `LABCRON_URL` in the orchestrator config) |
| On Windows "ERROR: The system was unable to find the specified registry key..." appears | This is Windows proxy detection; it does not affect the router |
| I cannot access it from another machine | By default it listens only on `127.0.0.1`. For your local network use `HOST=0.0.0.0`, only on a trusted network |

## 11. Limits and responsible use

- It is **local and single-user**: your keys stay encrypted on your PC and requests go straight to the providers
  you enabled.
- Respect each provider's terms. Free tiers can change or disappear without notice, and some use your data for
  training: do not send sensitive information to providers that do not protect it.
- Free models are good, but they do not replace the most capable ones for critical tasks. Review what they generate.

---

MIT License, see [LICENSE](LICENSE).
