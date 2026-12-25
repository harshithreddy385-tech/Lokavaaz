# Render private pilot
This branch is for fictional-data testing only. Its Render Blueprint provisions a free Node.js web service and a separate free PostgreSQL database in Singapore. The database uses the private network and expires after 30 days; do not use it as a permanent archive or enter real resident data.

Deploy **render-pilot**, not main. In Render, create the Blueprint from this branch. The platform supplies the database URL, HTTPS origin and generated LOKAVAAZ_PILOT_PASSWORD. Never copy the local .env file or database to Render. The public URL is protected by HTTP Basic authentication except for a minimal health check. The generated pilot password stays in Render Environment settings.

To test: open the hosted URL, enter username pilot and the generated password at the access prompt. At the actual Lokavaaz sign-in screen use pilot@example.test and the same password. Create a fictional community and test issue, voting, decision, completion and record search workflows. Google sign-in is intentionally not configured on this pilot; the real production OAuth configuration and security review are separate work.

The app refuses to start in production mode without a PostgreSQL URL, HTTPS origin and strong pilot password. Don't disable the gate or expose real data.
