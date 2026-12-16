# Online Bus Ticket Booking API

Practical assessment backend built with **Node.js, Express, TypeScript, and MySQL**. It supports three roles: `ADMIN`, `COMPANY`, and `CLIENT`. The API includes approval-controlled company registration, company-owned buses and routes, published trips, seat reservation, simulated payment completion, and e-tickets.

## Scope and assessment mapping

The assessment asks for a real-world problem, requirements, an ERD and relational database, CRUD REST endpoints, security, endpoint documentation, deployment guidance, and a presentation/demo. This project addresses passengers' difficulty finding schedules and reserving seats, and operators' need to manage fleet schedules and bookings. See [the assessment and design notes](docs/ASSESSMENT.md), [the ERD](docs/ERD.md), and [the guided API exercise](docs/TESTING.md).

The supplied project guidance recommends NestJS and PostgreSQL, while your project choice is Express with TypeScript and MySQL. This implementation follows your choice and retains the guidance's three roles and core workflows. Currency is RWF, following the Rwanda examples in the guidance. Payment completion is a **simulation for demonstration**; it does not contact a bank, mobile-money provider, or payment gateway.

## Requirements

- Node.js 20 or newer and npm
- MySQL 8.0 or newer

## Run locally

1. Create a MySQL database and tables:

   ```sh
   mysql -u root -p < sql/schema.sql
   ```

2. Copy `.env.example` to `.env`, then set the MySQL credentials and a random `JWT_SECRET` with at least 32 characters. The example uses a `bus_api` database user; create that user and grant it access to `bus_booking`, or change `DB_USER`/`DB_PASSWORD` to a local MySQL account that has those privileges.

3. Install dependencies and create the first administrator account:

   ```sh
   npm install
   npm run seed:admin
   ```

   Set `ADMIN_EMAIL` and a unique `ADMIN_PASSWORD` in `.env` first. Use a password of at least 12 characters. Seeding can be run again to reset that account's password.

4. Start the development server:

   ```sh
   npm run dev
   ```

   The API is at `http://localhost:3000/api`. OpenAPI/Swagger UI is at [`http://localhost:3000/api/docs`](http://localhost:3000/api/docs).

5. For a production build, run `npm run build`, then `npm start`. Set `NODE_ENV=production`, provide production secrets outside source control, use TLS at the hosting layer, and configure a production MySQL account with least-privilege access.

## Main behavior

- Client registration is public; administrator registration is not. The first admin is created by the local seed command.
- Company registration creates a `PENDING` company. An admin changes its status to `APPROVED` before the company can log in and use management endpoints.
- A company can only manage its own buses, routes, trips, and trip bookings. A client can only read or change their own bookings, payments, and tickets.
- Adding a bus creates its seat records. Fare is stored as a decimal amount with currency `RWF`.
- Creating a booking reserves the seat and records a pending demo payment in one database transaction. A unique `(trip_id, seat_id)` allocation prevents two clients from booking the same active seat.
- Completing the simulated payment confirms the booking and issues one ticket. Cancelling a pending or confirmed booking releases the seat; cancelling a trip cancels its bookings and releases allocations.
- A pending booking has no automatic expiry. An operator may cancel it through the client account; a scheduled expiry worker is outside this assessment implementation.
- Times submitted to the API must be ISO-8601 with a timezone (for example `2027-01-15T08:00:00Z`). Search `date` uses the MySQL server's date interpretation; keep the MySQL host timezone configured consistently with the UTC timestamps used by the API.

## Endpoint map

Base path: `/api`. Authenticated routes take `Authorization: Bearer <token>`.

| Area | Endpoints |
|---|---|
| Health | `GET /health` |
| Auth | `POST /auth/register`, `POST /auth/company-register`, `POST /auth/login`, `GET/PATCH /auth/profile` |
| Admin | `GET /admin/dashboard`, `/admin/companies`, `/admin/users`, `/admin/buses`, `/admin/routes`, `/admin/trips`, `/admin/bookings`, `/admin/payments`; `PATCH /admin/companies/:id/status` |
| Company | `GET/POST /companies/buses`, `PATCH/DELETE /companies/buses/:id`, `GET/POST /companies/routes`, `DELETE /companies/routes/:id`, `GET/POST /companies/trips`, `PATCH /companies/trips/:id`, `GET /companies/bookings`, `GET /companies/reports` |
| Trips | `GET /trips/search`, `GET /trips/:id`, `GET /trips/:id/seats` |
| Bookings | `POST /bookings`, `GET /bookings/my-bookings`, `GET /bookings/:id`, `PATCH /bookings/:id/cancel` |
| Payments/tickets | `POST /payments/:bookingId/complete`, `GET /payments/:id`, `GET /tickets/:id` |

Full parameter, authorization, response, and error documentation is available in Swagger UI and [docs/openapi.json](docs/openapi.json). A sequential hands-on API exercise with example requests is in [docs/TESTING.md](docs/TESTING.md).

## HTTP response conventions

Successful responses use `{ "data": ... }` (route deletion returns `204 No Content`). Errors use `{ "error": { "code": "...", "message": "..." } }`. Validation errors return `400`; missing/invalid authentication returns `401`; insufficient role or ownership returns `403`/`404`; duplicate/conflicting operations return `409`. All SQL uses parameterized values, passwords use bcrypt hashes, and security headers and login rate limiting are enabled.

## Database model

The schema is in [sql/schema.sql](sql/schema.sql). It has users, companies, buses, seats, routes, trips, bookings, seat allocations, payments, and tickets, joined by foreign keys. See [docs/ERD.md](docs/ERD.md) for the diagram and design notes.
