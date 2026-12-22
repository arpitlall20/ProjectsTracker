# Projects Tracker

One place to see what is being built, who it is for, how it is going, and how much time it takes to build and look after.

- **Overview:** hours committed against one full-time year, what needs attention, what is due soon, hours by department. Prints to a clean PDF.
- **Projects:** searchable list, ranked by priority, grouped by department or as a drag-and-drop board, Excel import, CSV export.
- **Request form:** anyone can suggest a project at `/request`, with or without an account. It arrives as an *Idea*, listed under *Requests to review* on the Overview.
- **Issues:** a log of what is getting in the way, across all projects, by type. Mark each one resolved when it is fixed.
- **Project page:** details, status updates, comments, issues, milestones and a full change history.
- **Settings:** people and roles, departments, hours in a full-time year.

| Role | Can do |
|---|---|
| Viewer | See everything, comment, request projects, and add issues (and change the ones they added) |
| Editor | Also add, import and change projects, review requests, and change any issue |
| Admin | Also delete projects and any issue, manage people, departments and settings |

## Put it online

1. **Neon:** create a project in the **Singapore** region (it matches the Render region in `render.yaml`). Click **Connect** and copy the connection string.
2. **Render:** choose **New > Blueprint** and select this repository. Render reads `render.yaml` and asks for:
   - `DATABASE_URL`: the Neon connection string
   - `ADMIN_EMAIL`, `ADMIN_NAME`, `ADMIN_PASSWORD` (12 or more characters): your first sign-in
3. Open the Render URL and sign in. Tables are created on first start.
4. Delete `ADMIN_PASSWORD` in Render. It is only used while there are no users.
5. **Projects > Import from Excel** to load a spreadsheet, then **Settings > People** to create an invite link for each person.

Pushes to `main` deploy automatically. This repository is public, so never commit spreadsheets or `.env` (both are in `.gitignore`).

## Run it locally

Needs Node 22+ and a Postgres database.

```bash
cp .env.example .env   # then fill it in
npm install
npm run dev            # API on port 3000
npm run dev:web        # in a second terminal, open the address it prints
```

Tests need an **empty, disposable** database, which they wipe afterwards. Without one, only the unit tests run.

```bash
TEST_DATABASE_URL=postgresql://localhost/tracker_test npm test
```

## Rebrand it

Colours and font are in `web/src/theme.css`, the names in `web/src/brand.js`, and the icon in `web/public/icon.svg`. The red is a close match and should be replaced with the value in the official brand guide.

## How hours are counted

- **Committed** = build hours of *Current* projects + a year of maintenance for *Current* and *Live* projects.
- *Planned* projects are shown separately. *Idea*, *On hold* and *Retired* are not counted.
- A blank estimate means "not estimated" and is flagged. It is not treated as a real 0.

## Health

- *Not started*, *On track*, *At risk* or *Off track*. Ideas begin as *Not started*.
- Moving a *Not started* project to *Current* or *Live* makes it *On track*. Moving an *On track* project back to *Idea* makes it *Not started*. *At risk* and *Off track* are never changed for you.
- Only *At risk* and *Off track* are flagged under Needs attention.

## Priority ranking

- *Idea*, *Planned* and *Current* projects are ranked. Finished and paused ones are not.
- Projects that bring in money come first, then projects that save money, then projects with no dollar value.
- In the first two groups, the order is dollars a year for each build hour. Hours count for 0.75 when complexity is low and 1.5 when it is high. A project that does both is ranked on the two amounts together.
- Projects with no dollar value go by the *High*, *Medium* or *Low* priority set by hand, then by time saved for each build hour. Time saved is not turned into dollars.
- A project without build hours goes after the estimated ones in its group, or in its priority level when it has no dollar value.
- A **quick win** is ranked work with under 8 build hours. An editor can override this on the project.
- The rules are in `web/src/lib.js` (`rankProjects`, `QUICK_WIN_HOURS`).

## Requests

- A request is a project in the *Idea* stage with a requester. Idea hours are not counted, so requests never change the committed hours.
- It stays under *Requests to review* until an editor marks it as reviewed or moves it to another stage.
- People without an account give their name and email. They see only the form. Only editors and admins can see their email.
- To limit spam, the public form has a hidden box that catches bots, and accepts 20 requests an hour from one network and 50 a day in total. An admin can close it in **Settings > Request form**.
- If a public request uses the name of an existing project, a number is added to it, so the form does not reveal which projects exist.
- Signed-in requesters see their own requests, and the stage each has reached, on the request page.

## Issues

- Types are *Access*, *Communication*, *Technical*, *Data* and *Other*. To add one, change `ISSUE_TYPES` in `web/src/lib.js`, `issuePatch` in `server/schemas.js`, and the check on `issues.type` with a new migration.
- An issue can belong to a project or to none. Deleting a project deletes its issues.
- Issues do not change a project's health.

## Code layout

- `server/`: Express API (`routes.js`), sign-in (`auth.js`), validation (`schemas.js`)
- `migrations/`: SQL files, applied in name order on start. Add a new file to change the database; do not edit an old one.
- `shared/`: rules used by both the API and the app
- `web/src/`: React app
