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

To list the action on GitHub's Marketplace, edit the release on GitHub and tick **Publish this Action**.
