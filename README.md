# Projects Tracker

One place to see what is being built, who it is for, how it is going, and how much time it takes to build and look after.

- **Overview:** hours committed against one full-time year, what needs attention, what is due soon, hours by department. Prints to a clean PDF.
- **Projects:** searchable list, grouped by department or as a drag-and-drop board, Excel import, CSV export.
- **Project page:** details, status updates, comments, milestones and a full change history.
- **Settings:** people and roles, departments, hours in a full-time year.

| Role | Can do |
|---|---|
| Viewer | See everything and comment |
| Editor | Also add, import and change projects |
| Admin | Also delete projects, manage people, departments and settings |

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

## Code layout

- `server/`: Express API (`routes.js`), sign-in (`auth.js`), validation (`schemas.js`)
- `migrations/`: SQL files, applied in name order on start. Add a new file to change the database; do not edit an old one.
- `shared/`: rules used by both the API and the app
- `web/src/`: React app
