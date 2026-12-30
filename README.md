# Quillmark

Quillmark is a time and project tracker for small design studios: who worked on what, how each project stands against its hours budget, and what to invoice at the end of the month.

## Run it

You need Node 22 and Postgres 17. Set `DATABASE_URL` (for example `postgres://postgres:postgres@localhost:5432/quillmark`), `SECRET_KEY` and `PORT` (default 8194).

    npm ci
    npm run build
    npm start            # applies migrations, fills an empty database with the sample studio, serves web and API
    npm run worker       # separately: every 5 minutes, stops 12-hour timers, marks late invoices, writes the weekly mail

The sample studio has 6 people, 8 clients, 20 projects, about 2,500 entries over four months and 12 invoices. Sign in as the owner `mara@quillmark.example` or a member `theo@quillmark.example`; every seeded password is `SEED_PASSWORD` (default `letmein-please`). On a second start nothing is seeded again.

## Tests

`npm test` runs Vitest in both projects: `api/` needs Postgres at `DATABASE_URL` (tests reset the database), `web/` runs on its own.

## Deploy

`docker build --build-arg RELEASE=$(git rev-parse HEAD) -t cp-test-tracker .` builds one image that listens on `PORT` (8080), runs as uid 1000, applies migrations and seeds on start. Run `/app/worker` from the same image as the background process. Settings: `PORT`, `DATABASE_URL`, `SECRET_KEY`, optional `PUBLIC_URL`. Behind an https proxy it trusts `X-Forwarded-Proto` and `X-Forwarded-Host`. GitHub Actions runs the tests on every pull request and main, and pushes `ghcr.io/alexgvozden/cp-test-tracker` on main.
