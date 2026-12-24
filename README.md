# RentTrust
RentTrust is a rental property platform designed to make renting safer, easier, and more transparent. It connects property owners and tenants, helps users discover rental properties, and builds trust through verified listings, transparent information, and a reliable rental process.

## Owner API

The owner API is in `Backend/`. From that directory, install its dependencies and start the server:

```sh
npm ci
mysql --host=localhost --port=3307 --user=root --password < db/schema.sql
DB_HOST=localhost DB_USER=root DB_PASSWORD=your-local-db-password DB_NAME=renttrust DB_PORT=3307 npm start
```

The server listens on `127.0.0.1:3000` by default. Configure `HOST` and `PORT` to change the bind address and port. The MySQL connection uses the `DB_HOST`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, and `DB_PORT` environment variables; defaults are `localhost`, `root`, an empty password, `renttrust`, and `3307`.

The schema requires MySQL 8.0 or later and creates the `renttrust` database, owner/property tables, and relationship tables checked by property deletion. Use the same connection details for schema import and API startup.

Available routes:

- `GET /api/owners/:ownerId` - fetch the owner's profile
- `PUT /api/owners/:ownerId` - update the owner's name, mobile number, or address
- `GET /api/owners/:ownerId/properties` - list the owner's properties
- `GET /api/owners/:ownerId/dashboard` - fetch property statistics

These endpoints currently have no authentication or authorization. The server therefore binds to loopback by default; do not expose it on a network until access control is added.
