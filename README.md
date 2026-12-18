# Online Bus Ticket Booking API

**Institution:** Rwanda Polytechnic – Kigali College  
**Module:** API Development (`ITLAD701`)  
**Assessment Type:** Practical Project (50 Marks)  
**Tech Stack:** Node.js 20+, TypeScript, Express, MySQL 8, Zod, JWT, Swagger/OpenAPI  
**Live API Base URL:** https://online-bus-booking-api-v423.onrender.com/api  
**Live Swagger Docs:** https://online-bus-booking-api-v423.onrender.com/api/docs  
**Live Health Check:** https://online-bus-booking-api-v423.onrender.com/api/health  

A production-ready, role-based RESTful backend API for online bus ticket booking, fleet/schedule management, seat reservation, simulated payment processing, and e-ticket issuance.

---

## Table of Contents

1. [Project Idea & Problem Statement (Task 1)](#1-project-idea--problem-statement-task-1)
2. [Database Design & ERD (Task 2)](#2-database-design--erd-task-2)
3. [API Design & Architecture (Task 3)](#3-api-design--architecture-task-3)
4. [API Security Implementation (Task 4)](#4-api-security-implementation-task-4)
5. [API Documentation & Sample Requests (Task 5)](#5-api-documentation--sample-requests-task-5)
6. [Local Setup & Railway Deployment (Task 7)](#6-local-setup--railway-deployment-task-7)
7. [Presentation & Demonstration Guide (Task 8)](#7-presentation--demonstration-guide-task-8)
8. [Assessment Requirements Mapping](#8-assessment-requirements-mapping)

---

## 1. Project Idea & Problem Statement (Task 1)

### Project Idea
The **Online Bus Ticket Booking API** is a centralized backend platform built for public bus transport operations (using `RWF` currency). It connects **passengers (clients)**, **transport operators (companies)**, and **platform administrators** through a single secure REST API—enabling passengers to search published trips and book specific seats online, companies to manage their buses, routes, and schedules, and administrators to vet and monitor operators.

### Problem Statement
In many local and inter-city bus transport networks:
- **Passengers** struggle to find accurate departure schedules, fares, and real-time seat availability without physically visiting bus terminals or calling operators.
- **Bus companies** often rely on manual or disconnected ticketing processes, leading to scheduling errors, poor visibility into revenue/bookings, and **double-booked seats**.
- **Platform operators/regulators** lack a centralized way to approve legitimate transport companies, suspend non-compliant operators, and audit platform-wide bookings and payments.

### Objectives of the Proposed Solution
1. Provide a fast, reliable REST API where passengers can register, search upcoming trips by origin/destination/date, inspect available seats, reserve a seat, and receive an e-ticket.
2. Enable approved bus companies to manage their own fleet (buses and auto-generated seats), routes, trips, fares, and booking/revenue reports.
3. Enforce an administrator approval workflow so only vetted companies can publish trips and sell tickets.
4. Prevent double-booking under concurrent requests using relational database transactions and unique seat-allocation constraints.
5. Secure all endpoints using JWT authentication, role-based access control (RBAC), record-ownership checks, input validation, and environment-based configuration.

### Intended Users (Roles)
| Role | Description |
|---|---|
| **`CLIENT`** | Passengers who register, search published trips, check seat maps, book seats, complete simulated payments, view/cancel bookings, and retrieve e-tickets. |
| **`COMPANY`** | Bus transport operators who apply for an account (`PENDING` until approved by an admin), then manage their own buses, routes, trips, bookings, and reports. |
| **`ADMIN`** | Platform administrators (seeded securely, never publicly registered) who approve/reject/suspend companies and monitor users, fleet, trips, bookings, and payments. |

### Functional Requirements
1. **Account & Approval Management:** Public registration for `CLIENT` and `COMPANY` accounts; `COMPANY` accounts remain `PENDING` until an `ADMIN` sets their status to `APPROVED`.
2. **Fleet & Route Management:** Approved companies create/update/delete their own buses (automatically generating seat records `S1..Sn`) and routes (`origin`, `destination`, `estimated_minutes`).
3. **Trip Scheduling:** Approved companies create, publish, update fares, or cancel trips tied to their own active buses and routes.
4. **Public Trip Search & Seat Availability:** Anyone can search `PUBLISHED` future trips from `APPROVED` companies and inspect per-seat availability.
5. **Transactional Booking & Seat Locking:** Authenticated clients reserve a specific seat on a published trip; the booking and seat lock are created atomically in a MySQL transaction.
6. **Simulated Payment & E-Ticket Issuance:** Clients complete a simulated payment (`POST /api/payments/:bookingId/complete`), which confirms the booking and generates a unique e-ticket. *(Note: Payment completion is a demonstration simulation and does not connect to an external bank or mobile-money gateway.)*
7. **Cancellation & Seat Release:** Cancelling a `PENDING_PAYMENT` or `CONFIRMED` booking deletes its seat allocation so another passenger can book that seat. Cancelling a trip cancels its active bookings and releases all seat locks.
8. **Reporting & Oversight:** Companies view their own bookings and revenue summaries; admins view platform-wide dashboards and records.

---

## 2. Database Design & ERD (Task 2)

### RDBMS Selection
- **Database:** MySQL 8.0+ (InnoDB engine for ACID transactions and foreign key enforcement).
- **Driver & Pooling:** `mysql2/promise` configured in [src/db.ts](src/db.ts) with UTC timestamps (`timezone: 'Z'`), decimal number parsing, and connection pooling (`connectionLimit: 10`).
- **Schema Files:** Defined in [sql/schema.sql](sql/schema.sql) and automatically initialized on application startup by [src/init-db.ts](src/init-db.ts) (`CREATE TABLE IF NOT EXISTS ...`) so fresh cloud databases (such as Railway MySQL) are ready immediately.

### Entity Relationship Diagram (ERD)

```mermaid
erDiagram
    USERS ||--o| COMPANIES : owns_account
    COMPANIES ||--o{ BUSES : owns
    BUSES ||--|{ SEATS : contains
    COMPANIES ||--o{ ROUTES : defines
    COMPANIES ||--o{ TRIPS : operates
    BUSES ||--o{ TRIPS : assigned_to
    ROUTES ||--o{ TRIPS : scheduled_as
    USERS ||--o{ BOOKINGS : makes
    TRIPS ||--o{ BOOKINGS : receives
    SEATS ||--o{ BOOKINGS : selects
    TRIPS ||--o{ SEAT_ALLOCATIONS : locks
    SEATS ||--o{ SEAT_ALLOCATIONS : allocated
    BOOKINGS ||--o| SEAT_ALLOCATIONS : holds
    BOOKINGS ||--o{ PAYMENTS : records
    BOOKINGS ||--o| TICKETS : issues

    USERS {
      bigint id PK
      varchar full_name
      varchar email UK
      varchar password_hash
      enum role
      boolean is_active
    }
    COMPANIES {
      bigint id PK
      bigint user_id FK_UK
      varchar name
      varchar registration_number UK
      enum status
    }
    BUSES {
      bigint id PK
      bigint company_id FK
      varchar plate_number UK
      smallint capacity
    }
    SEATS {
      bigint id PK
      bigint bus_id FK
      varchar seat_number
    }
    ROUTES {
      bigint id PK
      bigint company_id FK
      varchar origin
      varchar destination
    }
    TRIPS {
      bigint id PK
      bigint company_id FK
      bigint bus_id FK
      bigint route_id FK
      datetime departure_at
      decimal fare
      enum status
    }
    BOOKINGS {
      bigint id PK
      varchar booking_reference UK
      bigint client_id FK
      bigint trip_id FK
      bigint seat_id FK
      decimal amount
      enum status
    }
    SEAT_ALLOCATIONS {
      bigint trip_id PK_FK
      bigint seat_id PK_FK
      bigint booking_id UK_FK
    }
    PAYMENTS {
      bigint id PK
      bigint booking_id FK
      decimal amount
      enum status
    }
    TICKETS {
      bigint id PK
      bigint booking_id FK_UK
      varchar ticket_number UK
    }
```

### Database Tables & Integrity Constraints
1. **`users`**: Stores all user accounts (`ADMIN`, `COMPANY`, `CLIENT`), unique `email`, bcrypt `password_hash`, and `is_active`.
2. **`companies`**: 1-to-1 with `users` (`user_id` FK & `UNIQUE`), unique `registration_number`, and approval `status` (`PENDING`, `APPROVED`, `REJECTED`, `SUSPENDED`).
3. **`buses`**: Belongs to `companies` (`company_id` FK), unique `plate_number`, `CHECK (capacity BETWEEN 1 AND 120)`.
4. **`seats`**: Belongs to `buses` (`bus_id` FK with `ON DELETE CASCADE`), `UNIQUE (bus_id, seat_number)`.
5. **`routes`**: Belongs to `companies` (`company_id` FK), `CHECK (origin <> destination)`, indexed on `(origin, destination)`.
6. **`trips`**: Links `company_id`, `bus_id`, and `route_id`, `CHECK (arrival_at > departure_at)`, `CHECK (fare >= 0)`.
7. **`bookings`**: Links `client_id`, `trip_id`, and `seat_id`, unique `booking_reference`, status lifecycle (`PENDING_PAYMENT`, `CONFIRMED`, `CANCELLED`, `EXPIRED`).
8. **`seat_allocations`**: Composite `PRIMARY KEY (trip_id, seat_id)` + `UNIQUE (booking_id)`. Guarantees at the database level that two clients can never book the same seat on the same trip concurrently; cancelling a booking deletes its allocation row to free the seat.
9. **`payments`**: Linked to `bookings` (`booking_id` FK), tracks `amount`, `method`, `status` (`PENDING`, `SUCCEEDED`, `FAILED`, `REFUNDED`), and `provider_reference`.
10. **`tickets`**: 1-to-1 with `bookings` (`booking_id` FK & `UNIQUE`), unique `ticket_number`.

See [docs/ERD.md](docs/ERD.md) for additional database design notes.

---

## 3. API Design & Architecture (Task 3)

### Project Structure

```text
online-bus-booking-api/
├── docs/
│   ├── ASSESSMENT.md      # Assessment requirements mapping
│   ├── ERD.md             # Mermaid ERD and integrity notes
│   ├── TESTING.md         # Step-by-step API testing guide
│   └── openapi.json       # OpenAPI 3.0 specification
├── sql/
│   └── schema.sql         # MySQL DDL schema
├── src/
│   ├── auth.ts            # JWT verification, RBAC middleware (authenticate, allow)
│   ├── config.ts          # Zod-validated environment config (local + Railway)
│   ├── db.ts              # MySQL2 connection pool
│   ├── errors.ts          # HttpError, asyncHandler, centralized errorHandler
│   ├── init-db.ts         # Automatic idempotent schema & optional admin setup
│   ├── seed-admin.ts      # CLI script to seed/reset the ADMIN account
│   └── server.ts          # Express app, middleware, and all REST routes
├── .env.example           # Environment variable template
├── package.json           # Dependencies and build/start scripts
├── railway.json           # Railway build, start, and healthcheck configuration
└── tsconfig.json          # TypeScript compiler configuration
```

### RESTful Endpoints (Base URL: `/api`)

| Area | Method | Endpoint | Auth / Role | Description |
|---|---|---|---|---|
| **Health** | `GET` | `/api/health` | Public | API liveness check (does not require DB) |
| **Health** | `GET` | `/api/health/db` | Public | Database connectivity check (`SELECT 1`) |
| **Docs** | `GET` | `/api/docs` | Public | Interactive Swagger UI |
| **Auth** | `POST` | `/api/auth/register` | Public | Register a `CLIENT` account |
| **Auth** | `POST` | `/api/auth/company-register` | Public | Register a `COMPANY` account (`PENDING`) |
| **Auth** | `POST` | `/api/auth/login` | Public | Authenticate and receive a JWT |
| **Auth** | `GET` | `/api/auth/profile` | Authenticated | View current user profile |
| **Auth** | `PATCH` | `/api/auth/profile` | Authenticated | Update current user/company profile |
| **Admin** | `GET` | `/api/admin/dashboard` | `ADMIN` | Platform summary counts and revenue |
| **Admin** | `GET` | `/api/admin/companies` | `ADMIN` | List all companies |
| **Admin** | `PATCH` | `/api/admin/companies/:id/status` | `ADMIN` | Approve, reject, or suspend a company |
| **Admin** | `GET` | `/api/admin/users` | `ADMIN` | List all users |
| **Admin** | `GET` | `/api/admin/buses` | `ADMIN` | List all buses |
| **Admin** | `GET` | `/api/admin/routes` | `ADMIN` | List all routes |
| **Admin** | `GET` | `/api/admin/trips` | `ADMIN` | List all trips |
| **Admin** | `GET` | `/api/admin/bookings` | `ADMIN` | List all bookings |
| **Admin** | `GET` | `/api/admin/payments` | `ADMIN` | List all payments |
| **Company** | `POST` | `/api/companies/buses` | `COMPANY` | Create a bus and auto-generate seats |
| **Company** | `GET` | `/api/companies/buses` | `COMPANY` | List company's own buses |
| **Company** | `PATCH` | `/api/companies/buses/:id` | `COMPANY` | Update own bus name/active status |
| **Company** | `DELETE` | `/api/companies/buses/:id` | `COMPANY` | Delete own bus (if no trips exist) |
| **Company** | `POST` | `/api/companies/routes` | `COMPANY` | Create a route |
| **Company** | `GET` | `/api/companies/routes` | `COMPANY` | List company's own routes |
| **Company** | `DELETE` | `/api/companies/routes/:id` | `COMPANY` | Delete own route |
| **Company** | `POST` | `/api/companies/trips` | `COMPANY` | Create a trip (`DRAFT` or `PUBLISHED`) |
| **Company** | `GET` | `/api/companies/trips` | `COMPANY` | List company's own trips |
| **Company** | `PATCH` | `/api/companies/trips/:id` | `COMPANY` | Update fare or status (cancel releases seats) |
| **Company** | `GET` | `/api/companies/bookings` | `COMPANY` | List bookings for company's trips |
| **Company** | `GET` | `/api/companies/reports` | `COMPANY` | Revenue and booking summary for company |
| **Trips** | `GET` | `/api/trips/search` | Public | Search future published trips (`origin`, `destination`, `date`, `limit`) |
| **Trips** | `GET` | `/api/trips/:id` | Public | Get published trip details and available seat count |
| **Trips** | `GET` | `/api/trips/:id/seats` | Public | List all seats for a trip with `is_booked` flag |
| **Bookings** | `POST` | `/api/bookings` | `CLIENT` | Reserve a seat on a published trip (transactional) |
| **Bookings** | `GET` | `/api/bookings/my-bookings` | `CLIENT` | List authenticated client's bookings |
| **Bookings** | `GET` | `/api/bookings/:id` | `CLIENT` / `ADMIN` | Get booking details (scoped by ownership) |
| **Bookings** | `PATCH` | `/api/bookings/:id/cancel` | `CLIENT` / `ADMIN` | Cancel booking and release seat allocation |
| **Payments** | `POST` | `/api/payments/:bookingId/complete` | `CLIENT` | Complete simulated payment and issue e-ticket |
| **Payments** | `GET` | `/api/payments/:id` | `CLIENT` / `ADMIN` | Get payment details (scoped by ownership) |
| **Tickets** | `GET` | `/api/tickets/:id` | `CLIENT` / `ADMIN` | Get issued e-ticket details (scoped by ownership) |

### Validation, Error Handling & HTTP Status Codes
- **Response Envelope:**
  - Success: `{ "data": ... }` (`DELETE /api/companies/routes/:id` returns `204 No Content`).
  - Error: `{ "error": { "code": "...", "message": "...", "details"?: ... } }`.
- **HTTP Status Codes:** `200 OK`, `201 Created`, `204 No Content`, `400 Bad Request` (Zod validation / invalid JSON), `401 Unauthorized` (missing/invalid/expired JWT), `403 Forbidden` (insufficient role or unapproved company), `404 Not Found`, `409 Conflict` (duplicate email/plate/seat already booked), `500 Internal Server Error`.

---

## 4. API Security Implementation (Task 4)

1. **Authentication:** Stateless JWT (`jsonwebtoken`) signed with `JWT_SECRET` (enforced minimum 32 characters). Every protected route runs `authenticate` ([src/auth.ts](src/auth.ts)), which verifies the token signature, checks `users.is_active`, and blocks `COMPANY` accounts whose status is not `APPROVED`.
2. **Authorization & Ownership Control:** Role-based middleware `allow(...roles)` restricts endpoints by role, and `requireCompanyId(req)` / `client_id` SQL filters ensure companies and clients can only read or modify their own resources.
3. **Password Hashing:** All passwords are hashed with `bcryptjs` (cost factor `12`) before storage; plaintext passwords are never stored or returned.
4. **SQL Injection & Common Vulnerability Protection:**
   - Every database query uses parameterized `?` placeholders via `mysql2/promise`.
   - `helmet` sets secure HTTP headers.
   - `cors` is enabled and JSON body size is capped at `100kb`.
   - `express-rate-limit` limits `/api/auth` to 30 requests per 15 minutes (with `app.set('trust proxy', 1)` for reverse proxies).
   - No public endpoint exists to register `ADMIN` accounts.
5. **Secrets Management:** All sensitive configuration (`JWT_SECRET`, database credentials, `ADMIN_EMAIL`, `ADMIN_PASSWORD`) is loaded from environment variables and validated at startup via Zod in [src/config.ts](src/config.ts). `.env` is excluded from Git via `.gitignore`.

---

## 5. API Documentation & Sample Requests (Task 5)

- **Interactive Swagger UI:** Available at `/api/docs` (backed by [docs/openapi.json](docs/openapi.json)).
- **End-to-End Walkthrough:** See [docs/TESTING.md](docs/TESTING.md) for a complete sequential test script.

### Sample Requests & Responses

#### 1. Register a Client (`201 Created`)
```http
POST /api/auth/register
Content-Type: application/json

{
  "fullName": "Alice Uwimana",
  "email": "alice@example.com",
  "password": "StrongPassword123!"
}
```
Response:
```json
{
  "data": {
    "id": 2,
    "fullName": "Alice Uwimana",
    "email": "alice@example.com",
    "role": "CLIENT"
  }
}
```

#### 2. Login (`200 OK`)
```http
POST /api/auth/login
Content-Type: application/json

{
  "email": "alice@example.com",
  "password": "StrongPassword123!"
}
```
Response:
```json
{
  "data": {
    "token": "<jwt-token>",
    "user": {
      "id": 2,
      "fullName": "Alice Uwimana",
      "email": "alice@example.com",
      "role": "CLIENT"
    }
  }
}
```

#### 3. Search Published Trips (`200 OK`)
```http
GET /api/trips/search?origin=Kigali&destination=Musanze
```
Response:
```json
{
  "data": [
    {
      "id": 1,
      "departure_at": "2027-01-15T08:00:00.000Z",
      "arrival_at": "2027-01-15T10:00:00.000Z",
      "fare": 3500,
      "currency": "RWF",
      "company_name": "Volcano Express",
      "origin": "Kigali",
      "destination": "Musanze",
      "bus_name": "Yutong Coaster",
      "available_seats": 28
    }
  ]
}
```

#### 4. Book a Seat (`201 Created` / `409 Conflict` if already taken)
```http
POST /api/bookings
Authorization: Bearer <client-jwt>
Content-Type: application/json

{
  "tripId": 1,
  "seatId": 3,
  "paymentMethod": "MOBILE_MONEY"
}
```
Response:
```json
{
  "data": {
    "bookingId": 1,
    "bookingReference": "BK-A1B2C3D4E5",
    "paymentId": 1,
    "amount": 3500,
    "currency": "RWF",
    "status": "PENDING_PAYMENT"
  }
}
```

#### 5. Complete Simulated Payment (`200 OK`)
```http
POST /api/payments/1/complete
Authorization: Bearer <client-jwt>
Content-Type: application/json

{
  "outcome": "SUCCEEDED",
  "providerReference": "MOMO-123456"
}
```
Response:
```json
{
  "data": {
    "bookingId": 1,
    "status": "CONFIRMED",
    "ticketId": 1,
    "ticketNumber": "TK-9F8E7D6C5B"
  }
}
```

#### 6. Error Response Example (`409 Conflict`)
```json
{
  "error": {
    "code": "CONFLICT",
    "message": "A record with those details already exists or the seat is no longer available"
  }
}
```

---

## 6. Local Setup & Railway Deployment (Task 7)

### Live Deployment (Render)
- **Root Welcome:** https://online-bus-booking-api-v423.onrender.com/
- **API Base URL:** https://online-bus-booking-api-v423.onrender.com/api
- **Swagger UI:** https://online-bus-booking-api-v423.onrender.com/api/docs
- **Health Check:** https://online-bus-booking-api-v423.onrender.com/api/health
- **Database Health Check:** https://online-bus-booking-api-v423.onrender.com/api/health/db

### Prerequisites
- Node.js 20+ and npm
- MySQL 8.0+

### Run Locally
1. **Install dependencies:**
   ```sh
   npm install
   ```
2. **Configure environment variables:**
   Copy `.env.example` to `.env` and set your MySQL credentials and a `JWT_SECRET` of at least 32 characters (plus `ADMIN_EMAIL` and `ADMIN_PASSWORD` >= 12 chars if you want an admin seeded).
3. **Create database (or let `init-db` create tables in an existing DB):**
   ```sh
   mysql -u root -p < sql/schema.sql
   ```
4. **Seed the admin account:**
   ```sh
   npm run seed:admin
   ```
5. **Start the server:**
   ```sh
   npm run dev
   ```
   - API Base URL: `http://localhost:3000/api`
   - Swagger UI: `http://localhost:3000/api/docs`
   - Health Check: `http://localhost:3000/api/health` and `http://localhost:3000/api/health/db`

### Deploy to Railway (Production)
This repository is pre-configured for zero-config Railway deployment via [railway.json](railway.json):
1. Create a new project on [Railway](https://railway.app) from this GitHub repository.
2. Add a **MySQL** database service to the same Railway project.
3. In your API service **Variables**, reference the MySQL service variables (`MYSQL_URL` or `MYSQLHOST`, `MYSQLPORT`, `MYSQLUSER`, `MYSQLPASSWORD`, `MYSQLDATABASE`) and set:
   - `NODE_ENV=production`
   - `JWT_SECRET=<random-string-at-least-32-characters>`
   - *(Optional)* `ADMIN_EMAIL` and `ADMIN_PASSWORD` (min 12 chars) to automatically create the admin account on startup.
4. Railway will run `npm run build` (`tsc -p tsconfig.json`) and start the app with `npm start` (`node dist/server.js`).
5. On startup, [src/init-db.ts](src/init-db.ts) automatically creates all 10 MySQL tables if they do not exist, so every `POST` request persists data immediately.
6. Verify the live deployment using your Railway public URL:
   - `GET https://<your-app>.up.railway.app/api/health` → `{"data":{"status":"ok","database":"not_connected"}}`
   - `GET https://<your-app>.up.railway.app/api/health/db` → `{"data":{"status":"ok","database":"connected"}}`
   - `GET https://<your-app>.up.railway.app/api/docs` → Interactive Swagger UI

---

## 7. Presentation & Demonstration Guide (Task 8)

During the project presentation, you can demonstrate the system live using Swagger UI (`/api/docs`) or the sequential `curl` workflow in [docs/TESTING.md](docs/TESTING.md):
1. **Show Health & Docs:** Open `/api/health`, `/api/health/db`, and `/api/docs`.
2. **Company Onboarding & Approval:** Register a company (`POST /api/auth/company-register`), show it cannot log in while `PENDING` (`403`), log in as `ADMIN`, and approve it (`PATCH /api/admin/companies/:id/status`).
3. **Fleet, Routes & Trips:** Log in as the approved `COMPANY`, create a bus (auto-generating seats), create a route, and publish a trip.
4. **Search, Booking & Payment:** Search trips as a `CLIENT`, view seat availability, book a seat (`PENDING_PAYMENT`), complete the simulated payment (`CONFIRMED` + e-ticket issued), and verify the seat shows as booked (`409 Conflict` if another client tries to book the same seat).
5. **Explain Key Design & Security Decisions:** Explain the `(trip_id, seat_id)` unique lock in `seat_allocations`, MySQL ACID transactions, parameterized queries, `bcryptjs` hashing, JWT + `requireCompanyId` ownership guards, and environment-variable configuration.

---

## 8. Assessment Requirements Mapping

| Assessment Task | Marks | Where It Is Addressed |
|---|---|---|
| **Task 1:** Problem identification & requirements analysis | 4 | Section 1 above & [docs/ASSESSMENT.md](docs/ASSESSMENT.md) |
| **Task 2:** Database design & implementation | 7 | Section 2 above, [docs/ERD.md](docs/ERD.md), [sql/schema.sql](sql/schema.sql), [src/db.ts](src/db.ts), [src/init-db.ts](src/init-db.ts) |
| **Task 3:** API design & development (CRUD, validation, errors) | 12 | Section 3 above, [src/server.ts](src/server.ts), [src/errors.ts](src/errors.ts) |
| **Task 4:** API security implementation | 7 | Section 4 above, [src/auth.ts](src/auth.ts), [src/config.ts](src/config.ts), `helmet`, `rateLimit`, `bcryptjs` |
| **Task 5:** API documentation | 5 | Section 5 above, [docs/openapi.json](docs/openapi.json), `/api/docs`, [docs/TESTING.md](docs/TESTING.md) |
| **Task 7:** API deployment | 5 | Section 6 above, [railway.json](railway.json), [.env.example](.env.example), [src/init-db.ts](src/init-db.ts) |
| **Task 8:** Project presentation & demonstration | 10 | Section 7 above & [docs/TESTING.md](docs/TESTING.md) |
