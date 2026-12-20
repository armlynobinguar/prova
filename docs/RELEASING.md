# Releasing

`packages/useprova` is what people install. Its build bundles the runner, the mock anchor and their pages into
`packages/useprova/dist`, which has a `package.json` of its own. Every other package is private and stays here.

## A release

1. Change `version` in `packages/useprova/package.json`, in a pull request.
2. Once it is merged, tag it and push the tag:

   ```bash
   git switch main && git pull
   git tag v0.2.0 && git push origin v0.2.0
   ```

The Release workflow checks that the tag and the version agree, runs the tests, installs the package in an empty
project and uses it, publishes it, makes the GitHub release and moves `v0`, the tag people use the action by.

Before 1.0, a change that breaks someone's app file or their CI goes in a new minor version (0.2.0), anything else in a
patch (0.1.1).

## The first time

npm only lets a workflow publish a package that already exists, so the first version is published by hand:

```bash
pnpm install && pnpm build:package && pnpm try:package
npm login
npm publish ./packages/useprova/dist
```

Then, on npmjs.com, open the package's settings and add a **trusted publisher**: GitHub Actions, `armlynobinguar/prova`,
workflow `release.yml`. From then on the workflow proves who it is, and there is no npm token to store or leak.

Push the tag for that version too (`v0.1.0`). The workflow sees it is on npm already, and makes the release and `v0`.

## Before telling people

The landing page and the guides tell everyone to type two things, and both come from a release. Check that they work:

```bash
npm view useprova version                                             # npx useprova
git ls-remote --tags https://github.com/armlynobinguar/prova v0       # uses: armlynobinguar/prova@v0
pnpm check:site https://useprova.dev                                  # the pages, as visitors get them
```

The first answers with a version, the second with a line, and the third with "nothing broken". If `v0` is missing, no
release has gone through: the workflow only starts for a tag that is exactly `v` and three numbers, such as `v0.1.0`. A
tag with anything after it, even a comma, makes a release on GitHub and nothing else. Push the right one, and delete the
other with its release.

Then show someone: [a three-minute walk](DEMO.md).

To list the action on GitHub's Marketplace, edit the release on GitHub and tick **Publish this Action**.
