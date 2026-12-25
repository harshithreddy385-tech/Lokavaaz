# PostgreSQL setup

Lokavaaz is configured locally to use the `lokavaaz` database at `localhost` on port `6015`, with the PostgreSQL user `postgres`. pgAdmin can browse this database. The application connects directly to PostgreSQL.

## Local connection

1. Open the project’s `.env` file and enter your PostgreSQL password after `PGPASSWORD=`. Keep this file on your computer. It is excluded from Git.
2. Confirm that the host, port, database and username in `DATABASE_URL` match your pgAdmin connection.
3. With Node.js 24 or newer installed, install the project dependencies using `npm install` when you are ready.
4. Start Lokavaaz with `npm start`. The application creates its tables on startup and leaves an empty database empty.
5. Open the web address printed by Lokavaaz. The `PORT` setting in `.env` controls this address.
6. In pgAdmin, refresh **Databases → lokavaaz → Schemas → public → Tables** to see the tables.

The existing SQLite files remain in `data/`. This setup does not copy their contents to PostgreSQL. If they contain records you need, arrange a separate data migration before using PostgreSQL.

## Git and hosting

Commit the source files, `postgres.sql`, `package.json` and this guide. The `.env` file, local database files and installed dependencies are excluded by `.gitignore`. `.env.example` shows the connection format without a real password.

For hosting, provision PostgreSQL with the chosen provider and set `DATABASE_URL` to the provider’s connection string in the hosting dashboard. Set `NODE_ENV=production` and use `npm start` as the start command. A hosted application cannot reach your laptop using `localhost`.

The app is still a pilot. Public hosting needs a review of its existing HTTP assumptions and production requirements before real users are invited. The local SQLite viewer continues to read SQLite only. Use pgAdmin to browse PostgreSQL tables.
