# Prompts

This folder lets anyone continue the project with an AI coding agent (or without one) from a cold start.

| File | Use |
|---|---|
| `00-original-brief.md` | The owner's request, verbatim. The reference for intent. |
| `01-build-log.md` | What the first session built, in order, including the wrong turns and why they were wrong. Read it before redesigning anything in `src/core`. |
| `NEXT.md` | Paste this into a fresh agent session to do the next piece of work. Always kept current. |
| `REBUILD.md` | A prompt that would recreate v0.1 from an empty folder. Useful for ports (another language, mobile) and as a spec. |
| `tasks/*.md` | One paste-ready prompt per open roadmap item. |

## How to use

1. Open a fresh agent session in the repo root.
2. Paste `NEXT.md` (or a file from `tasks/`).
3. The prompt tells the agent what to read, what to build, how to verify, and which docs to update when done.

## How to keep it useful

Whoever finishes a task, person or agent, must: tick `docs/ROADMAP.md`, add to `docs/DECISIONS.md`, append to `01-build-log.md`, and rewrite `NEXT.md` for the following task. A prompt is good when someone with zero context can run it and you would accept the result.
