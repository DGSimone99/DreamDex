# DreamDex server

Accounts, online saving, Trainer pages and the Community. Cloudflare Workers with Hono, a D1 database, R2 for images and Better Auth for sign-in.

```sh
npm install
cp .dev.vars.example .dev.vars   # then fill in the values
npm run db:local                 # creates the local database
npm run dev                      # http://localhost:8788; the site's dev server sends /api here
npm test
npm run typecheck                # also generates the Env type from cloudflare.config.ts
```

Bindings, routes and the scheduled job are declared in `cloudflare.config.ts`. A push to `master` deploys the server together with the site.

## Community

- `src/community/check.ts` checks a team before publishing it: complete, legal in the format, within the limits in `../shared/community.ts`.
- `src/community/engine.ts` computes the grade with the site's own engine (`../src/engine`) and the data in `../data`, so run `npm run fetch-data` in the main folder first.
- `src/community/picture.ts` draws the link picture and stores it in R2.
- `src/community/jobs.ts` runs every 10 minutes: it redoes grades made with older rules or data, and missing pictures.
- `src/community/notices.ts`: the "For you" notifications, read from likes and from the last decision on each reported team.
- `src/community/moderation.ts`: three reports hide a team and send an email to the admins, who open its link to restore or remove it. `ADMIN_IDS` is the list of their user ids, separated by commas.
