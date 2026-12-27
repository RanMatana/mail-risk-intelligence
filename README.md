# Mail Risk Intelligence

Reads email, extracts who asks whom for what, rates the risk, and shows the proof behind each rating.

## Run it

Needs Node 22.18 or newer. Everything works without a key.

```bash
npm install
```

```bash
ollama pull qwen2.5:7b
```

```bash
npm run dev
```

Open http://localhost:5173. The ten sample emails are analyzed on the first run, about a minute each on a laptop.
Without [Ollama](https://ollama.com) the app still runs: simple rules replace the model, and the UI says so.

| Command | What it does |
|---|---|
| `npm run dev` | UI on 5173 (or `PORT`), API on 3001 (or `API_PORT`), both reload on change |
| `npm start` | Builds the UI and serves everything from http://localhost:3001 |
| `npm test` | Unit, API and UI tests |
| `npm run eval` | Rates the model against 18 labelled emails |

To use another model, copy `.env.example` to `.env` and edit it.

More: [design](docs/DESIGN.md), [how it was built](PROCESS.md).
