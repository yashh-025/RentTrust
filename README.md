# RentTrust
RentTrust is a rental property platform designed to make renting safer, easier, and more transparent. It connects property owners and tenants, helps users discover rental properties, and builds trust through verified listings, transparent information, and a reliable rental process.

## Run locally

Install Docker Desktop (or Docker Engine with the Compose plugin), then from the repository root run:

```sh
docker compose up --build
```

This starts MySQL 8, initializes the schema, adds a sample owner and property, and starts the API. The database is stored in a Docker volume, so it remains between restarts. Stop the services with `Ctrl+C` or `docker compose down`; the data volume is preserved.

The API is available at `http://127.0.0.1:3000`. To check the sample data, open `http://127.0.0.1:3000/api/owners/1` or `http://127.0.0.1:3000/api/owners/1/properties`.

The local database uses development-only default passwords. To override them, create a root `.env` file with `MYSQL_ROOT_PASSWORD` and `MYSQL_PASSWORD` set before starting Compose. Do not reuse these local defaults for a deployed environment.

The standalone MySQL schema in `Backend/db/schema.sql` requires MySQL 8.0 or later. It creates the `renttrust` database, owner/property tables, and relationship tables checked by property deletion.

Available routes:

- `GET /api/owners/:ownerId` - fetch the owner's profile
- `PUT /api/owners/:ownerId` - update the owner's name, mobile number, or address
- `GET /api/owners/:ownerId/properties` - list the owner's properties
- `GET /api/owners/:ownerId/dashboard` - fetch property statistics

These endpoints currently have no authentication or authorization. The Compose setup binds the API to loopback only; do not expose it on a network until access control is added. For direct `npm start` use outside Compose, the server also binds to loopback by default.
