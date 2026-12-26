# The example app

AppLoop is tried on the showcase of [ox](https://github.com/vis-iks/ox): `optimus-ext`, a set of Angular components
Optimus UI does not have, and a website that shows them next to Optimus UI's own. Run the commands from the root of the
repository; the paths start there too.

```sh
npm install
npm start            # the showcase on http://localhost:4200
npm run check        # docs up to date, all tests, library and showcase build
npm run ext:docs     # regenerate the component docs after changing a component
npm run ext:eject -- calendar projects/showcase/src/app/shared   # copy one component to change it
npm run lib          # build the package into dist/optimus-ext
```

The tests run in headless Chromium (`npx playwright install chromium` on a new machine).

| Path | What |
|---|---|
| `projects/optimus-ext/` | The library. Start with its [`AGENTS.md`](optimus-ext/AGENTS.md) |
| `projects/optimus-ext/src/docs/` | Generated docs: `llms.txt`, a Markdown page per component, `manifest.json` |
| `projects/optimus-ext/demos/`, `templates/` | The examples and whole pages the showcase runs |
| `projects/showcase/` | The website: every component by what it is for, recipes and foundations |
| `tools/` | The doc generator, the eject tool and the pages for GitHub |

## Adding to the showcase

- **A component** needs a demo, a `FEATURE-REQUEST.md` with an Accessibility section, a line in `purposes.ts` (its group)
  and one in `taxonomy.ts` (atom, molecule or organism). A test fails when a line is missing.
- **A posed example** is a file in `scenes/` named after the component, with a line in `scenes.ts`. Without one, the
  first example of its docs is shown, at the size in `tiles.ts`.
- **A recipe** is a whole page: a component in `recipes/` or `projects/optimus-ext/templates/`, listed in
  `recipes/index.ts`.
- **Optimus UI's own components** are the `p-…` files in `scenes/`, listed in `basics.ts`.
- **Style with classes only.** A rule on a bare element (`table`, `h2`) wins from the kit's own styles.

## Publishing

Start `.github/workflows/pages.yml` by hand on `main`; a push does not start it. It checks the docs, runs all tests, makes
both builds and puts the showcase on GitHub Pages.

The map demos load tiles from public servers (OpenFreeMap, OpenStreetMap, ArcGIS, NASA GIBS). Check their usage terms
before you publish.
