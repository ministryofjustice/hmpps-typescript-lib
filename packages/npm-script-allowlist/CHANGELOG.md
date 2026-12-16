# Change log

## 0.2.0

- Update `@npmcli/run-script` to `^11` (brings in `node-gyp@13` → `tar@^8`, and `@npmcli/package-json@8` → `glob@^14`)
- Node engine range narrowed to `^22.22.2 || ^24.15.0 || ^26` to match `@npmcli/run-script@11`

## 0.1.0

Move to node 26

## 0.0.6

No functional change - moved to publish as `latest` version

## 0.0.5

- **Environment verification feature**: New `environmentVerifier` function validates project configuration for secure npm script execution
  - Ensures `.npmrc` file exists with `ignore-scripts=true` configuration
  - Validates Dockerfile properly references both `.npmrc` and `.allowed-scripts.mjs` files for container environments (when Dockerfile exists)
  - Validates `.dockerignore` file contains exceptions for both `!.npmrc` and `!.allowed-scripts.mjs` (when .dockerignore exists)
  - Can be disabled via `NPM_SCRIPT_ALLOWLIST_VERIFICATION_DISABLED` environment variable for testing
- Drops support for node engine 20 (no longer maintained) and adds 26 (will be LTS later this year).

### Reference

For a complete example of proper project configuration, see [hmpps-template-typescript PR #719](https://github.com/ministryofjustice/hmpps-template-typescript/pull/719).

## 0.0.4

Add support for allowing/forbidding all versions, or a range of versions, for a package.

For example,

```js
export default configureAllowedScripts({
  allowlist: {
    'package-a': 'FORBID', // forbid all versions of package-a
    'package-b@^1.0.0': 'ALLOW', // allow 1.x versions of package-b
    'package-c@1.2.3': 'ALLOW', // allow specific version of package-c (same as before)
  },
})
```

## 0.0.3

Fixing issue where it errored when trying to retrieve info for nested packages

## 0.0.2

Adding prepare script to default allowed scripts - this required locally for husky precommit hooks

## 0.0.1

Initial release

## 0.0.1-alpha.5

Move to node 24

@npmcli/run-script ^10.0.0 → ^10.0.2

## 0.0.1-alpha.1

Pre-releases which should not be used in projects.
