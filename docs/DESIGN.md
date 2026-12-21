# Design rules

These rules come from Jacid23's direction for the app. They decide what the app shows and how it behaves.
When a change conflicts with one of them, the rule wins.

## Who it's for

People who run models locally and want to change how a model behaves **without reading template code**.
Most of them have never seen a chat template. The app has to look and feel like any other settings screen
people already use. Nice UI is a requirement: if it looks like a developer tool, people won't use it.

## 1. Code only at the two ends

The only template code anyone sees is the **original** (what came in) and the **new** template (what
goes out), on the *Templates* page. Everything in between uses plain words and normal controls:

- no variable names in Easy mode
- no rendered prompts, special tokens, diffs or test tables
- no raw error messages in Easy mode ("Cannot apply filter join…" becomes "Turning thinking off breaks
  this model")

## 2. Categories with normal controls

Settings are sorted into fixed categories, so every model looks familiar:

| Category | Holds |
| --- | --- |
| Thinking | thinking on/off, how hard it thinks |
| Personality & modes | built-in modes and personas (e.g. DavidAU's 74 modes) |
| Instructions | built-in system prompt, identity line, date, knowledge cutoff, mode instruction texts |
| Tools | tool-calling options, built-in tools, history limits for tools |
| Pictures & video | image and video labelling |
| Conversation memory | keeping earlier thinking, continuing the last message |
| Other settings | everything else the template lets you change |

A category the template doesn't use doesn't appear. Each setting gets the control that fits it:

| What it is | Control |
| --- | --- |
| on / off | toggle |
| ordered levels (low → high, none → max) | slider with labelled stops |
| a few choices | segmented buttons |
| many choices | cards with a name and a one-line description, grouped, with search |
| a number | number field, or a slider when the template states a range |
| text | text box |
| a list (e.g. built-in tools) | checkboxes |

**Every editable point is shown**:

- settings your chat app can send, including choices that only matter with tools
- values set inside the template ("constants")
- tables of numbers, one row per entry (e.g. the "Reasoning strength" for each effort level)
- every sentence the model reads that's written into the template: the identity line, built-in
  instructions, tool instructions, whether written as quoted text or as plain template text
- the built-in system prompt

Dates and other values the template prints as they are get a text field, never another setting's
choices. A date the template fills in itself shows "Filled in automatically" until you type one.

## 3. Easy and Advanced

- One switch in the top bar. **Both modes show every setting**, with the same layout and controls.
- **Easy** explains each setting so anyone can understand it: what it is, and how changing it *should*
  change the model ("Off: faster replies that use fewer tokens, but weaker on hard problems"). The wording
  stays honest ("should", "usually") because fine-tunes don't always follow their template.
- **Advanced** uses the correct terminology: variable names, types and what the template does.
- Every setting has an **ⓘ info icon**. Hover or focus shows the explanation for the current mode, and a
  link flips to the other mode's explanation.
- **Each mode has its own color**: Easy is spicy paprika and Advanced is dust grey. Every button, toggle,
  slider, selected choice and the current category's tile takes the mode's color, so you can tell the mode
  at a glance.
- Switching modes never loses anything you've set. Both modes edit the same settings. The app remembers
  the last mode.
- Common settings are written by hand in both voices (`packages/core/src/known.ts`). Everything else is
  described from **what testing shows it does**, never with filler like "changing it changes it". The
  engine plants a marker in each value and renders sample chats with every mode and switch, so it can
  say "The text added to the model's instructions when Mode is set to Medium", "Text placed at the
  start of the model's reply", or "Part of a code the template looks for in your messages". Settings
  are switched on and off and the difference is quoted. Values the template overwrites while it runs are
  internal scratch, not settings, and are hidden. AI can add richer wording once per template on top of
  this.

## 4. Look and feel

**Dark only, five colors, always solid.** There is no light theme, no other colors (no blues, pinks or
greens) and no faded or see-through versions of the five. The palette is Jacid23's:

| Color | Used for |
| --- | --- |
| carbon black `#252422` | page background, and anything sitting inside a card (fields, choices) |
| charcoal brown `#403d39` | cards, sidebar tiles, disabled buttons |
| floral white `#fffcf2` | text, and the *Changed* marks |
| dust grey `#ccc5b9` | secondary text, the *Tested* mark, and the Advanced color |
| spicy paprika `#eb5e28` | the Easy color, and problems |

The app icon uses the same palette.

The flash comes from **shape, type and motion, not extra colors**:

- **Hard offset shadows** instead of soft glows: buttons, cards, chips, the search box and pop-ups cast a
  solid shadow (paprika, floral white or charcoal) that grows on hover and presses in on click.
- **Things move under the cursor**: cards, choices, chips and setting rows tilt toward the pointer in 3D
  and lift; a paprika ring follows the pointer across cards; main buttons and the mode switch drift
  toward it (magnetic); icon tiles, info icons and reset buttons spin a little.
- **Heavy type**: big, bold page titles with a small uppercase count above them, and a thick paprika
  underline on the start screen headline.
- **A dot grid** of solid charcoal dots behind the pages, a hard paprika line under the top bar, and a
  bold geometric badge on the start screen.
- Pages, rows and tiles animate in. Motion is short, and all of it turns off when the system asks for
  reduced motion.

## 5. Model default: a note, not a setting

Under every option is a small note with **the model's own value** ("Model default: High"). It's there
for you to see, nothing more: no Default badges on the controls, and nothing is ever applied from it.
"Default" means the template built into the model file, which is what LM Studio runs when nothing is
changed. A row is marked *Changed* when it differs from **what LM Studio uses now**, and its reset button
goes back to that.

## 6. Where templates come from: LM Studio first

Most people download a model first, so the app starts from **the models installed in LM Studio**, on this
computer and on linked machines, and always from what LM Studio uses for them now:

- the search box searches your installed models (name, publisher, file, machine)
- the model's default is the template built into the model file (no internet needed)
- what LM Studio uses now is its custom template for that model, if one is set; the controls start there
- the app reads its own templates back exactly: every template it writes carries a short comment at the
  end (`{# easy-chat-template:v1:… #}`) recording the original and the changes. Jinja skips comments, so
  the model sees nothing, and the output is identical with or without it
- a custom template made elsewhere is matched by setting name; when that can't explain all of it, the
  app says so, and applying replaces it
- changes, *Undo all* and **Apply** work against what LM Studio has now. Setting everything back to the
  model's defaults and applying removes the custom template, so LM Studio is back to stock
- when copies on different machines use different templates, the app says which has what

**Hugging Face is secondary**: for models you haven't downloaded ("Not downloaded yet? Search Hugging
Face"), and in the browser version, which can't reach LM Studio. Opening a Hugging Face model you already
have installed opens the installed one. From Hugging Face:

- GGUF repos: the template comes from the GGUF header (via the Hugging Face API, no model download)
- other repos: `chat_template.jinja`, `chat_template.json` or `tokenizer_config.json`
- pinned to the exact commit, which is recorded with the backup
- gated models (Llama, Gemma…) need a free Hugging Face token, set in Settings
- Pasting a template is the last fallback, for models that aren't on Hugging Face.

## 7. Files: original, backup, new

1. The **original** stays where it is and is never written to (the Hugging Face repo, or the model file).
2. The moment a template loads, the app saves a **backup** to its AppData folder, before any change:
   `%APPDATA%\io.github.jacid23.easychattemplate\backups\` on Windows, the app-data folder on Mac and
   Linux. It's named after the model plus the date and time, with a `.source.json` beside it recording
   the repo, commit and file. *Menu → Open backups folder* opens it.
3. **Save** writes the **new** template wherever you choose. The suggested name is short and says what
   changed: the number of changes, and the thinking setting when it's one of them, since almost every
   model has that option. `<model> 3c_think_low.jinja` = thinking set to Low plus 2 other changes;
   `think_off` / `think_on` for the on/off switch; `<model> 2c.jinja` = 2 changes, thinking untouched.

4. Every save is listed under **Your saved templates**: in the bottom half of the sidebar (that model's
   saves) and on the start page (all of them). Clicking one reopens it on the same original with every
   change in place, so you can keep editing. The app keeps the original text and the list of changes in
   its settings; removing a save from the list never deletes the file. The Save dialog opens in the
   folder you saved to last.

Template files are small (the largest seen is 244 KB), so keeping every backup costs nothing.

**Leaving.** The icon and name at the top left go back to the start page. With changes that aren't saved,
it asks first ("Leave without saving?").

## 7a. LM Studio, here and on other machines

**Apply to LM Studio** writes the new template into LM Studio's own per-model settings file
(`.internal/user-concrete-model-default-config/<model file>.json`, under `llm.load.promptTemplate`), the
same place LM Studio's *Prompt Template* setting saves to. The file it replaces is copied next to it first
(`….ect-backup-<time>`). It's a load setting, so a model that's already loaded needs a reload in LM Studio:
the app says so instead of reloading anything itself.

**Linked machines** (Settings) are other computers running LM Studio, reached with the computer's own
`ssh` and keys (`user@address` or a Host from `~/.ssh/config`). Nothing is stored or installed: the app
runs two fixed shell scripts there, one that reads LM Studio's model list and settings and one that writes
a single settings file. The start page lists models from every machine (only models whose files are
really there: LM Studio's cache keeps deleted ones), and Apply lists every copy of the model, all ticked.

## 8. Testing is silent

Every change is tested in the background: sample conversations are rendered with the original and the new
template, with thinking sent on, off and not at all. The result is **one line** next to Save: "Tested:
everything still works", "Tested: works, and fixes 4 problems", or a plain warning naming what breaks.

When the engine can work out a fix for a problem (like DavidAU's crash when thinking is off), the problem
appears at the top of the page with a **Fix it** button and an Undo.

**Templates LM Studio can't read.** LM Studio and this app read templates with the same engine
(`@huggingface/jinja`). Some templates are written for Python's Jinja and use syntax that engine
doesn't know, so LM Studio refuses to load them. When the app knows an exact equivalent (for example
`x is sameas false` → `x is false`), it reads the template anyway, says "LM Studio can't read this
template", and **Fix it** writes the equivalent into the new template; until then the line next to
Save warns that LM Studio still can't read it. Swaps are only made inside template code, never in text
or quoted strings, and only where both forms mean exactly the same thing. Anything without a safe swap
(like the `unique` filter) is named plainly, with when it will fail ("when tools are used").

## 9. AI

Local AI first (any OpenAI-compatible server), with a frontier API as the fallback (Claude, OpenAI, Gemini
or any compatible service). AI only writes descriptions; every change is made and tested by the engine.

- With a local model, descriptions are written automatically when a template loads.
- With only a paid API, the app asks first ("Describe unusual settings with Claude").
- Only template text is sent, never chats.
