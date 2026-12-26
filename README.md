# Dark Chocolate

A small dark factory for the apps you build. People say in the app what they want of it, one developer says go, and
the change is built, checked and put up to try. When it is right, a developer puts it live with one button.

The part that does this is called **AppLoop**. This is a first version, to try on your own machine.

1. **Ask.** A button in the app sends the idea along with the page, the browser, the last errors and, if you like, a
   picture.
2. **Talk.** Everybody sees it on a board, votes and comments.
3. **Go.** One developer says go. Claude builds it in a copy of its own.
4. **Check.** Tests, a build and a second agent look at it. What fails goes back to the builder.
5. **Try.** The copy runs at its own address. Point at a part, say what should be different and see it change.
6. **Agree.** Whoever asked says that this is it, and a developer has a last look.
7. **Live.** One button puts it live, and one takes it back. Whoever asked gets a mail at each step.

```sh
npm install
npm run apploop        # the app on http://localhost:4300, the board on http://localhost:4300/loop
npm run apploop:test   # the whole loop on a tiny app, without Claude
```

It needs git, Node 22 or later and a signed-in `claude`.

**Do not put it on the internet yet.** There is no login, and the code that was just made runs as you, on your
machine. Mails are kept as files until you set a mail command. See
[what is safe and what is not](apploop/README.md#what-is-safe-and-what-is-not).

| Path | What |
|---|---|
| [`apploop/`](apploop/README.md) | The engine, the checks and the API. How it works, and how to use it for another app |
| `apploop.config.json` | All that AppLoop knows of the app |
| `projects/showcase/src/app/loop/` | The side of the app: the button, the board and the bar in a copy you try |
| [`projects/`](projects/README.md) | The example app: the showcase of [ox](https://github.com/vis-iks/ox), a set of Angular components |
