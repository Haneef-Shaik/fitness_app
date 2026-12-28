# Contributing to FitLog

FitLog is built and maintained by one person. Problem reports and ideas are welcome. Code changes are
welcome too, but please open an issue first: the plan moves quickly, and the repository has no licence
yet, so agree on the change before you spend time on it.

## Report a problem

Open a [bug report](https://github.com/Haneef-Shaik/fitness_app/issues/new/choose). Say what you did,
what you expected and what happened. Leave out names, phone numbers, health details and gym members'
data, because issues are public.

Found a security problem? Follow the [security policy](SECURITY.md) instead.

## Set up

The [README](README.md) covers Node, pnpm, the app and the local backend. Never commit a secret or a
service-role key: `.env` files are ignored by Git.

## Make a change

1. Branch from `main`.
2. Write the test first, then the change.
3. Run `pnpm check`. It covers types, lint, format, tests and coverage. Coverage limits only rise.
4. If you touched `supabase/`, run the backend suites too. Migrations that are already on `main` never
   change; add a new one.
5. If you changed text on a screen, change it in every language the app has.
6. Open a pull request against `main`. It can merge once `check`, `backend` and `ci-guard` pass.

Commit messages start with a type: `feat`, `fix`, `refactor`, `docs`, `test`, `chore`, `perf` or `ci`.

The [documentation index](docs/README.md) names the active sources. The [PRD](docs/PRD.md) decides how
the product behaves, and the [theming guide](docs/THEMING.md) how it looks.

Everyone here follows the [code of conduct](CODE_OF_CONDUCT.md).
