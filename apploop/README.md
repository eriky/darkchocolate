# AppLoop

People say in the app what they want of it. Others vote and comment. One developer says go: it is built, checked and
put up at an address of its own. Whoever asked tries it, points at what should be different and sees it change. When
they say that this is it, a developer has a last look and puts it live with one button. Everybody who asked for it gets
a mail at each step.

```sh
npm install
npm run apploop        # the app on http://localhost:4300, the board on http://localhost:4300/loop
npm run apploop:test   # the whole loop on a tiny app, without Claude
```

It needs git, Node 22 or later and a signed-in `claude`. The first start builds the app once. `Ctrl C` stops
everything; what was ready to try starts up again the next time.

Your own branch is never touched. The live app is the branch `apploop/live`, which begins at the commit you start
from; each number has `apploop/<number>`. What it keeps is in `.apploop/` (issues, pictures, mails, releases).

Work of your own goes live too: stop AppLoop, `git push . HEAD:apploop/live` (or merge it there), and start it again.

## The loop

```
new ─go→ building → checking → ready ─this is it→ agreed ─put it live→ publishing → live ─take it back→ stopped
           ↑  ↓         │        │                  │                       │
        question    what fails   a change        a change            something else went live first:
      (mail, answer) goes back   (point, say)    (agree again)       both are checked together
```

Two people have to say yes before something goes live: whoever asked says that this is it, and after that a developer
puts it live. What they said yes to is one commit. Any change after it, also one that solves a conflict, has to be tried
and agreed to again. When something else went live first and the two fit together and pass the checks, it goes on by
itself.

| Part | What |
|---|---|
| `lib/engine.mjs` | Which step comes next. Plain code: no model decides what runs |
| `lib/claude.mjs` | The builder. Any function `({ cwd, prompt, session }) → { status, text }` can take its place |
| `checks/review.mjs` | A test agent: reads what was asked and what changed, not what the builder says of itself |
| `lib/prompts.mjs` | All the words the agents get |
| `server.mjs` | The API, and the live app |
| `projects/showcase/src/app/loop/` | The side of the app: button, board, and the bar in a copy you try |
| `../apploop.config.json` | All it knows of this app |

## Another app

The engine knows no Angular. An app needs an `apploop.config.json`:

| Setting | What |
|---|---|
| `preview` | The command that serves a copy with hot reload on `{port}`, and the ports there are. `done` is what it prints after each change, so that nobody is asked to try an old copy. One port is one copy at a time: a copy of the showcase takes about 3.5 GB of memory. Leave out what the checks do anyway: with type checking on, the showcase runs out of memory at the first change |
| `checks` | Commands that have to pass. `when`: only if files there changed. `agent`: it may use Claude, so it gets the keys. The one called `build` also makes the live version |
| `protect` | What AppLoop may never change: the checks, their settings, and its own buttons |
| `tidy` | Runs after each change, before the checks |
| `link` | Folders to share with each copy, such as `node_modules` |
| `live.folder` | Where the build puts the app. `live.push`: `{ "remote": "origin", "branch": "main" }` also pushes each release, for the hosting you have. It is off |
| `mail.command` | Gets each mail on its input, such as `msmtp -t`. Without one they are only kept in `.apploop/mail/` |

The app side is Angular with Optimus UI. An app in something else needs the button and the bar as a web component; the API is the same.

## What is safe and what is not

What a visitor types ends in a prompt. So the builder can read and edit files in its own copy and nothing else: no
shell, no network. The checks run without your keys. Files under `protect` are compared by code, with the settings
AppLoop started with. Nothing is made without a developer's go, and nothing goes live without a developer's last look.

**Not there yet, and needed before anybody else uses it:**

- **A login.** You choose who you are from a list, so anybody can be the developer. It listens on this machine only.
- **Walls around the copies.** Preview and checks run code that was just made, as you, on your machine. That is the
  first reason for containers.

## Where the ideas come from

- [Right-Click Select](https://blender.community/c/rightclickselect/): everybody sees, votes and comments.
- [dark-factory-experiment](https://github.com/coleam00/dark-factory-experiment): the check does not read the builder's story, the factory cannot change its own rules, plain code decides what runs.
- [lights-out](https://github.com/nicolaguglielmi/lights-out): one human go, and a way back that is always there.
- [pr-goblin](https://github.com/Solo-Pr3neur/pr-goblin): from a button to a pull request, with a good threat model.
- [dark-factory](https://github.com/DUBSOpenHub/dark-factory): tests written by another agent, before the code, that the builder never sees. A next step here.
