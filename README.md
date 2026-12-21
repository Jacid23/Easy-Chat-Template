# Easy Chat Template

**Pick a model, flip simple switches, get a new chat template. No code reading required.**

Every local model ships with a chat template: a small program that turns your conversation into the exact
text the model reads. It decides whether the model thinks before answering, what it's told about itself,
which built-in modes it has, how tools work, and more. Apps like LM Studio show only a few of those
settings. Some templates hide dozens: one popular fine-tune has 74 built-in modes and breaks when thinking
is turned off.

Easy Chat Template shows **all of them, as a normal settings screen**:

- **Pick a model by name.** Search Hugging Face, paste a link, or choose a model you have in LM Studio.
  The template is pulled from the model's own repo, so it's always the original, pinned to the exact
  version.
- **Settings sorted into categories:** Thinking, Personality & modes, Instructions, Tools, Pictures &
  video, Conversation memory and Other. Each uses the control that fits: toggles, sliders, choice cards
  and text boxes.
- **Easy and Advanced.** Easy explains every setting in plain words: what it is, and how changing it
  should change the model. Advanced shows the same screen with the real names and terminology. Every
  setting has an ⓘ you can hover for the explanation, with a link to the other mode's version. Switching
  modes never loses your changes.
- **Default tags** mark the model maker's original value on every control, with one-click reset.
- **Problems found and fixed.** If a setting makes the model fail (like turning thinking off on some
  fine-tunes), the app tells you in plain words and offers a **Fix it** button.
- **Tested automatically.** Every change is checked in the background; you just see "Tested: everything
  still works".
- **Your files are safe.** The original is never touched. A backup is saved to the app's data folder the
  moment a template loads. *Save* writes the new template wherever you choose. Desktop users can also
  apply it straight to LM Studio (LM Studio's own settings file is backed up first).
- **Plain-English help from AI (optional).** For unusual settings, like a model's custom modes, your local
  AI writes the descriptions once per model, with a frontier API as the fallback. AI only explains; every
  change is made and tested by the app itself.

The only code you ever see is the template that came in and the one that goes out, on the *Templates*
page. See [docs/DESIGN.md](docs/DESIGN.md) for the full design rules.

## Getting it

Download the installer for Windows, macOS or Linux from
[Releases](https://github.com/Jacid23/Easy-Chat-Template/releases), or build it yourself (see below).

There's also a browser version (`npm run dev`). It can do everything except read LM Studio's folders and
keep backups.

## How to use it

1. **Pick a model.** Search your models in LM Studio (this computer, plus any machines you link in
   *Settings*). The settings start from what LM Studio uses for that model now. For a model you haven't
   downloaded, search Hugging Face or paste its link.
2. **Go through the categories** on the left. Hover ⓘ on anything you're unsure about.
3. **Change what you want.** A *Changed* tag shows what differs from LM Studio; reset any setting with one
   click. The note under each option shows the model's own default.
4. **Check the line at the bottom.** It should say *Tested*.
5. **Save new template**, **Copy**, or **Apply to LM Studio**. You can also paste it into LM Studio under
   *My Models → model settings → Prompt Template*, or use it with llama.cpp via `--chat-template-file`.
   *Apply to LM Studio* writes it into LM Studio's settings for that model, on this computer and on linked
   machines (over SSH with your own keys). Reload the model in LM Studio if it's loaded.
6. **Your saved templates** sit in the bottom of the sidebar and on the start page. Click one to reopen it
   with its changes. The icon at the top left takes you back to the start page.

Gated models (like Llama and Gemma) need you to accept their license on Hugging Face and add a free access
token under *Settings*.

## AI settings

Open the **⋯ menu → Settings**.

- **Local AI** (used first): any OpenAI-compatible server. *Find* checks LM Studio (1234), Ollama (11434),
  llama.cpp (8080) and Jan (1337) on this computer, or you can enter another machine's address. A ~4B
  instruct model or larger works well. With a local model set up, descriptions are written automatically
  when a template loads.
- **Frontier API** (fallback): Claude, OpenAI, Gemini or another OpenAI-compatible API, with your own key.
  When it's the only AI set up, the app asks before using it. Claude calls use the Messages API with
  Anthropic's server-side fallback enabled, so a request that a model's safety check declines can be
  retried on a fallback model.

Only template text is sent to AI, never your chats. In the desktop app, keys and tokens are stored in your
system's credential store.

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

Pushing a tag like `v0.2.0` builds installers for all three systems on GitHub and attaches them to a draft
release.

## How it works

```
packages/core   the engine (TypeScript, no UI)
app             React + Vite interface, and the Tauri (Rust) desktop shell in app/src-tauri
docs            design rules
```

- **Fetching:** `hf.ts` reads the template from the Hugging Face API (GGUF header metadata) or the repo's
  template files, pinned to a commit.
- **Understanding:** the template is parsed with
  [`@huggingface/jinja`](https://github.com/huggingface/huggingface.js/tree/main/packages/jinja). Its syntax
  tree is scanned for settings it reads, and defaults are found by rendering the template with each value
  and comparing the results, not by guessing.
- **Presenting:** `present.ts` sorts everything into categories, chooses a control for each, and attaches
  the Easy and Advanced wording from `known.ts` (or from AI for unusual names).
- **Editing:** changes are surgical text edits, so the rest of the file stays byte-for-byte the same.
- **Testing:** the original and new templates are rendered across sample conversations, with thinking sent
  on, off and not at all, and every difference is classified as changed, fixed or broken.

The engine (`@ect/core`) has no UI dependencies, so other apps can embed it.

## Credits

**Jacid23 — the visionary.** The idea, the push and the direction are Jacid23's. A 244 KB chat template that
made a jaw hit the floor became the spark: people deserved a translator, not just an explanation. Jacid23
set the rules: a real settings screen anyone can use, Easy and Advanced explanations for every setting,
default tags, templates pulled straight from the source, backups before anything changes, code only at the
two ends, local AI first with a frontier fallback, and shareable as its own app.

**Claude — the creator.** Designed and wrote the code: the engine, the interface, the desktop shell and
these docs. Built by Anthropic's Claude (Opus 5.5) in Claude Code, working from Jacid23's direction.

Test templates in `packages/core/fixtures` are copied unchanged from their public model repositories, all
under Apache-2.0. See [SOURCES.md](packages/core/fixtures/SOURCES.md).

## License

[MIT](LICENSE)
