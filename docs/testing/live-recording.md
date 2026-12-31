# Record a live demo

A tape marked `# live` shows a real Claude Code session, so CI cannot render it: the maintainer records it. The tape runs in a real shell with the real home folder, because Claude Code needs its login there. So two things protect you: a machine with nothing on it to lose, and a review of what will run.

## Set up the machine

Use a virtual machine that you can throw away, not your daily computer. A new user account on your computer is second best: it protects your files, but not the machine.

1. Install Git, Node.js 24, [VHS 0.12.1](https://github.com/charmbracelet/vhs/releases/tag/v0.12.1) with `ttyd` and `ffmpeg`, the font JetBrains Mono, and Claude Code. The script refuses any other VHS version, and Homebrew has only 2.x, so take it from that page. For `format.tape` and `stop-check.tape`, also install `ruff` and `pytest`.
2. Run `claude` once and sign in. A key in an environment variable does not work: the script passes the tape no such variable. If you sign in with an API key, use one made for this, with a low spending limit, and delete it afterwards.
3. Put nothing else there: no SSH key, no GitHub or npm login, no cloud credentials.
4. Clone this repository over HTTPS, without signing in, then run `npm ci --ignore-scripts` and `npm run build`.

## Record

```sh
node scripts/render-tapes.mjs --live guard
```

The first time, the script refuses. It lists the files that will run or be shown (the tape, `_settings.tape` and the example project) and prints a hash of them. Read those files. If you would run them yourself, start it again with the hash:

```sh
node scripts/render-tapes.mjs --live guard --reviewed <hash>
```

It remembers the review of each file. Then it opens Claude Code in a new copy of the example project: choose Yes when it asks whether you trust the folder, and type `/exit`. The recording starts after that. This question comes at every recording, since each one gets a new copy.

The review holds for later recordings. From then on `--live guard` is enough, whoever committed the files, until one of them is added, changed or removed. Then it refuses again and lists only what is different. A second tape asks only for the files you have not read yet.

Good to know:

- **The review does not cover the code of the checkout, which also runs:** the scripts in `scripts/`, the build in `dist/`, the instructions and hooks in `modules/`, and `src/core/brand.ts`, whose values end up in the lines the tape types. So record only from `main` or from a commit whose code was reviewed.
- Use only a hash that your own clone printed. It accepts no other.
- The review is kept in the clone's `.git` folder, so no pull request can bring its own approval. A new clone starts without one.
- The files on disk count, not only what is committed. A stray file in an example project therefore asks for a new review.
- Copy the GIF from `docs/media/` to your computer, watch it once for anything private, and commit it from there.
