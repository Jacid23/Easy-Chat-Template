# Easy Chat Template

**Turn a model's chat template into real settings you can change, then copy out a fixed template.**

Every local model ships with a chat template: a small Jinja program that turns your conversation into the
exact text the model reads. It decides where the system prompt goes, whether the model "thinks" first, how
tools are described and what happens when a setting isn't sent. LM Studio and similar apps run it for you,
but they show only a few of its settings, and some templates are enormous. One popular fine-tune ships a
244 KB template with about 74 hidden modes, and it crashes when thinking is turned off.

Easy Chat Template reads the whole thing and gives you:

- **Switches and menus for every setting** the template understands, such as thinking on or off, reasoning
  effort, named modes, the built-in system prompt and tool options. Each one shows what it does now when
  nothing is sent.
- **A live preview** of the exact text the model receives, with special tokens highlighted. You can switch
  between conversations (with a system prompt, without one, multi-turn, tool calls) and simulate what your
  app sends.
- **Problems found and fixed.** The app renders every setting both ways to find crashes. When it can work
  out a fix, you get a Fix button.
- **Tested output.** Every change is checked before you copy it: sample conversations are rendered with the
  old and new template, and you see exactly what changed and what didn't.
- **LM Studio integration** (desktop app). Pick any model you've downloaded, edit its template, and apply it
  straight to LM Studio's settings for that model. Your other settings are kept and the old file is backed
  up. One click restores the model's own template.
- **Plain-English help from AI (optional).** Your local model writes labels and descriptions for settings
  the app doesn't recognize, and summarizes what each named mode does. When the local model's answer isn't
  usable, a frontier API takes over (Claude, OpenAI, Gemini or any OpenAI-compatible service). AI only
  explains things. Every change the app makes is computed and tested by the engine itself.

## Who it's for

People who run models locally with LM Studio, llama.cpp, Ollama, Jan and similar tools, and want to change
how a model behaves without reading Jinja.

## Getting it

Download the installer from [Releases](https://github.com/Jacid23/Easy-Chat-Template/releases) when one is
published, or build it yourself (see below).

There's also a browser version (`npm run dev`) with everything except LM Studio access. A web page can't
read LM Studio's folders, so you paste or open templates by hand.

## How to use it

1. **Load a template.** Paste it, open a `.jinja` / `tokenizer_config.json` / `chat_template.json` file,
   drop a file on the window, pick an LM Studio model, or try one of the bundled examples.
2. **Read the left side.** It shows what kind of template this is, any problems found, and every setting
   with its current default.
3. **Change things.** Each change becomes the template's new default for when your app doesn't send that
   setting. LM Studio, for example, doesn't send most of them.
4. **Check the Preview and Changes tabs.** The verdict at the top of Changes tells you whether anything broke.
5. **Take it out.** Copy it, save it as `.jinja`, or apply it to LM Studio. In LM Studio you can also paste
   it under *My Models → model settings → Prompt Template*. For llama.cpp use `--chat-template-file`.

## AI settings

Open **AI** in the top bar.

- **Local AI** (tried first): any OpenAI-compatible server. *Find* checks LM Studio (1234), Ollama (11434),
  llama.cpp (8080) and Jan (1337) on this computer. You can also enter another machine's address. A ~4B
  instruct model is enough; 1–2B models struggle to read template code. The browser version can only
  reach a server that allows cross-origin requests (in LM Studio, turn on *Enable CORS* in the server
  settings). The desktop app doesn't need this.
- **Frontier API** (fallback): Claude, OpenAI, Gemini or another OpenAI-compatible API, with your own key.
  In the desktop app keys are stored in the system credential store. Claude calls use the Messages API with
  Anthropic's server-side fallback enabled, so a request that a model's safety classifier declines can be
  retried on a fallback model.

Only template text is sent to AI, never your chats. Nothing is sent until you press an *Explain* or
*Summarize* button.

## Building from source

You need [Node.js](https://nodejs.org) 20+ and, for the desktop app, [Rust](https://rustup.rs) plus the
[Tauri prerequisites](https://tauri.app/start/prerequisites/) for your OS.

```sh
npm install
npm test               # engine tests
npm run dev            # browser version at http://localhost:1420
npm run tauri dev      # desktop app, development mode
npm run tauri build    # desktop installer
```

## How it works

```
packages/core   the engine (TypeScript, no UI): parse, scan, analyze, edit, verify, diff, AI prompts
app             React + Vite interface, and the Tauri (Rust) desktop shell in app/src-tauri
```

- Templates are parsed and rendered with [`@huggingface/jinja`](https://github.com/huggingface/huggingface.js/tree/main/packages/jinja),
  the same Jinja implementation used by Transformers.js.
- **Finding settings:** the template's syntax tree is scanned for variables it reads but never sets, such as
  `enable_thinking` and `reasoning_effort`, and for the values it compares them to.
- **Finding defaults:** instead of guessing from the code, the app renders the template with the setting
  unset, then with each possible value, and compares the outputs.
- **Editing:** changes are surgical text edits. The app either replaces an existing default
  (`x if x is defined else 'a'` or `x | default('a')`), replaces a constant, or adds one line,
  `{%- set x = x if x is defined else ... -%}`. The rest of the file stays byte-for-byte the same.
- **Verifying:** the original and edited templates are rendered across 4 conversations × several "what the
  app sends" variants. Every difference is reported as changed, fixed or broken.

The engine (`@ect/core`) has no UI dependencies, so other apps can embed it.

## Credits

**Jacid23 — the visionary.** The idea, the push and the direction are Jacid23's. A 244 KB chat template that
made a jaw hit the floor became the spark: people deserved a translator, not just an explanation. Jacid23
set the rules: real controls, a rendered copy-paste result, built for people who run local AI, local AI first with
a frontier fallback, and shareable as its own app.

**Claude — the creator.** Designed and wrote the code: the engine, the interface, the desktop shell and
these docs. Built by Anthropic's Claude (Opus 5.5) in Claude Code, working from Jacid23's direction.

Example templates in `packages/core/fixtures` are copied unchanged from their public model repositories,
all under Apache-2.0. See [SOURCES.md](packages/core/fixtures/SOURCES.md).

## License

[MIT](LICENSE)
