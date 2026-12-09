# Test fixtures

Chat templates copied unchanged from their public model repositories on Hugging Face. They are used
only as test input for the engine. Every source model is licensed Apache-2.0.

| File | Source | License |
| --- | --- | --- |
| `qwen3.6-35b-a3b.jinja` | [Qwen/Qwen3.6-35B-A3B](https://huggingface.co/Qwen/Qwen3.6-35B-A3B) `chat_template.jinja` | Apache-2.0 |
| `qwen4-35b-a3b.jinja` | [lmstudio-community/Qwen4-35B-A3B-GGUF](https://huggingface.co/lmstudio-community/Qwen4-35B-A3B-GGUF), embedded in the GGUF ([Qwen/Qwen4-35B-A3B](https://huggingface.co/Qwen/Qwen4-35B-A3B)) | Apache-2.0 |
| `qwen3-8b.jinja` | [Qwen/Qwen3-8B](https://huggingface.co/Qwen/Qwen3-8B) `tokenizer_config.json` | Apache-2.0 |
| `qwen3-coder-next.jinja` | [Qwen/Qwen3-Coder-Next](https://huggingface.co/Qwen/Qwen3-Coder-Next) `chat_template.jinja` | Apache-2.0 |
| `gpt-oss-20b.jinja` | [openai/gpt-oss-20b](https://huggingface.co/openai/gpt-oss-20b) `chat_template.jinja` | Apache-2.0 |
| `gemma-4-31b-it.jinja` | [google/gemma-4-31B-it](https://huggingface.co/google/gemma-4-31B-it) `chat_template.jinja` | Apache-2.0 |
| `dolphin-mistral-24b-venice.jinja` | [dphn/Dolphin-Mistral-24B-Venice-Edition](https://huggingface.co/dphn/Dolphin-Mistral-24B-Venice-Edition) `chat_template.jinja` | Apache-2.0 |
| `inkling-2-mini.jinja` | [thinkingmachines/Inkling-2-Mini](https://huggingface.co/thinkingmachines/Inkling-2-Mini) `chat_template.jinja` | Apache-2.0 |
| `davidau-inkling-heretic-50x.jinja` | [DavidAU/Inkling-2-Mini-26B-Heretic-Uncensored-Turbo-Brilliance-v2.0-50X](https://huggingface.co/DavidAU/Inkling-2-Mini-26B-Heretic-Uncensored-Turbo-Brilliance-v2.0-50X) `chat_template.jinja` | Apache-2.0 |

The DavidAU template is the stress test: about 244 KB, ~74 named modes, and a real crash when
thinking is turned off (its fallback mode `minimal` is missing from its own list of modes).
