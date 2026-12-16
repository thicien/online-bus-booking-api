# Assessment requirements and implementation notes

The attached assessment is a 50-mark practical for designing, developing, securing, documenting, testing, deploying, and presenting a REST API that addresses a real-world problem. It permits the developer to choose a language, framework, and relational database. The pasted project guidance proposes three roles and workflows, and recommends NestJS/PostgreSQL; the project owner's explicit choices are Express/TypeScript/MySQL, which this implementation uses.

## Problem and proposed solution

Passengers can have difficulty finding accurate bus schedules and seat availability without visiting terminals or contacting operators. Operators can also struggle to keep vehicle schedules and reservations coordinated. This API gives passengers one place to search published trips and reserve a seat, while operators maintain their own fleet, routes, and trips and an administrator approves operators.

## Objectives and users

- Let clients create accounts, search trips, check seats, reserve, pay in a simulated flow, and access booking history and tickets.
- Let approved companies manage only their own buses, routes, schedules, fares, and booking reports.
- Let administrators approve or suspend companies and monitor platform users, bookings, and payment records.
- Protect personal and company data using authentication, role checks, and record ownership checks.

## Functional requirements

1. Register/login clients and submit company applications. Do not expose public admin registration.
2. Approve, reject, or suspend companies before they can manage transportation services.
3. Create buses and seats, routes, and trips; publish or cancel trips.
4. Search future published trips and show seat availability.
5. Reserve a seat, record a payment, confirm successful demo payments, and issue a ticket.
6. Allow clients to view/cancel their own bookings; allow companies and admins to view bookings only within their allowed scope.
7. Provide role-specific lists and reports.

## Assessment mapping

| Assessment area | Project artifact |
|---|---|
| Problem, objectives, users (4) | This document and README |
| Database/ERD and constraints (7) | `docs/ERD.md`, `sql/schema.sql`, MySQL pool in `src/db.ts` |
| REST CRUD design/development (12) | Routes in `src/server.ts`; endpoint map in README and OpenAPI |
| API security (7) | `src/auth.ts`, validation in routes, bcrypt, parameterized queries, `.env` configuration, Helmet and auth rate limit |
| API documentation (5) | `docs/openapi.json`, `/api/docs`, `docs/TESTING.md` |
| Deployment (5) | Local/production build guidance in README; hosting-specific URL/database still depends on the chosen deployment account |
| Presentation/demo (10) | Walkthrough in `docs/TESTING.md`; explain roles, ownership, transactions, schema, and security |

The SQL schema and API are implementation materials. The actual API demo requires a reachable MySQL instance and configured environment. No public deployment URL is supplied by the project owner, so this repo documents how to run it without claiming it is already hosted.
