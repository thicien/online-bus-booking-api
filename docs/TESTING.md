# Manual API testing and demonstration guide

This is a repeatable manual walkthrough for Postman, Insomnia, or `curl`. It assumes the API is running at `http://localhost:3000/api`, the SQL schema has been loaded, and the admin account has been seeded as described in the README. Import `docs/openapi.json` into Postman if you prefer a generated collection. No real payment is taken.

## 1. Check the service and create test accounts

```sh
curl -i http://localhost:3000/api/health
```

Expected: `200 OK` with `{"data":{"status":"ok","database":"connected"}}`.

Register a client:

```sh
curl -i -X POST http://localhost:3000/api/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"fullName":"Alex Passenger","email":"alex@example.com","password":"ClientPass123!"}'
```

Expected: `201 Created`; save the email/password for login.

Register a company user:

```sh
curl -i -X POST http://localhost:3000/api/auth/company-register \
  -H 'Content-Type: application/json' \
  -d '{"fullName":"Morgan Operator","email":"operator@example.com","password":"CompanyPass123!","companyName":"Kigali Express Demo","registrationNumber":"DEMO-KE-001","phone":"+250700000001"}'
```

Expected: `201 Created` and `status: PENDING`. Attempt company login now; expected `403` until approval.

## 2. Approve a company and set up its service

Log in with the `ADMIN_EMAIL` and `ADMIN_PASSWORD` configured for seeding:

```sh
curl -i -X POST http://localhost:3000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"admin@example.com","password":"<your-admin-password>"}'
```

Copy `data.token` and use it in the Bearer header below. Find the pending `companyId` in `GET /api/admin/companies`, then approve it:

```sh
curl -i -X PATCH http://localhost:3000/api/admin/companies/1/status \
  -H 'Authorization: Bearer <ADMIN_TOKEN>' -H 'Content-Type: application/json' \
  -d '{"status":"APPROVED"}'
```

Expected: `200 OK`. Replace `1` with the actual company ID. Login as the company user and save its JWT as `COMPANY_TOKEN`.

Create a bus with generated seats, then a route:

```sh
curl -i -X POST http://localhost:3000/api/companies/buses \
  -H 'Authorization: Bearer <COMPANY_TOKEN>' -H 'Content-Type: application/json' \
  -d '{"plateNumber":"RAB-DEMO-01","name":"Demo Coach","capacity":24}'

curl -i -X POST http://localhost:3000/api/companies/routes \
  -H 'Authorization: Bearer <COMPANY_TOKEN>' -H 'Content-Type: application/json' \
  -d '{"origin":"Kigali","destination":"Huye","estimatedMinutes":180}'
```

Expected: `201 Created` for each. Save returned bus and route IDs. Create a future published trip, replacing IDs and date if needed:

```sh
curl -i -X POST http://localhost:3000/api/companies/trips \
  -H 'Authorization: Bearer <COMPANY_TOKEN>' -H 'Content-Type: application/json' \
  -d '{"busId":1,"routeId":1,"departureAt":"2027-06-15T08:00:00Z","arrivalAt":"2027-06-15T11:00:00Z","fare":5000,"status":"PUBLISHED"}'
```

Expected: `201 Created` and currency `RWF`. If the example date has passed by the time you demo it, use a later UTC date.

## 3. Search, reserve, and get an e-ticket

Search by route/date, then inspect seats:

```sh
curl -i 'http://localhost:3000/api/trips/search?origin=Kigali&destination=Huye&date=2027-06-15'
curl -i http://localhost:3000/api/trips/1/seats
```

Login as the client and save the returned token as `CLIENT_TOKEN`. Select one seat with status `AVAILABLE` and reserve it, replacing IDs:

```sh
curl -i -X POST http://localhost:3000/api/bookings \
  -H 'Authorization: Bearer <CLIENT_TOKEN>' -H 'Content-Type: application/json' \
  -d '{"tripId":1,"seatId":1}'
```

Expected: `201 Created` with `PENDING_PAYMENT`, booking `id`, and `reference`. Complete the simulated payment using that booking ID:

```sh
curl -i -X POST http://localhost:3000/api/payments/1/complete \
  -H 'Authorization: Bearer <CLIENT_TOKEN>' -H 'Content-Type: application/json' \
  -d '{"method":"DEMO"}'
```

Expected: `200 OK`, `CONFIRMED`, and a `ticketNumber`. Verify the booking and client history:

```sh
curl -i http://localhost:3000/api/bookings/1 -H 'Authorization: Bearer <CLIENT_TOKEN>'
curl -i http://localhost:3000/api/bookings/my-bookings -H 'Authorization: Bearer <CLIENT_TOKEN>'
```

The booking response includes `ticket_id` and `ticket_number`. Use the numeric `ticket_id` with `GET /api/tickets/:id`; it is not the ticket-number path.

## 4. Verify access control and conflict behavior

- Call `GET /api/auth/profile` without a token: expect `401`.
- Call `POST /api/companies/buses` with a client token: expect `403`.
- Call `GET /api/admin/users` with a company or client token: expect `403`.
- Login with the second client account and request the first client's booking: expect `404` (ownership is concealed).
- Try to reserve the same `(tripId, seatId)` from another client: expect `409` conflict; the seat map should say `TAKEN`.
- Submit a bus with `capacity: 0`, a malformed email, or a trip with arrival before departure: expect `400` and a validation/error response.
- Try to register a user with `role: ADMIN`: the client registration schema does not accept a role; public signup cannot grant admin access.
- As the company owner, cancel the trip with `PATCH /api/companies/trips/:id` and `{"status":"CANCELLED"}`. Existing bookings should become cancelled and their seat allocations should be released.
- Cancel a client's own pending or confirmed booking with `PATCH /api/bookings/:id/cancel`; the freed seat should return to `AVAILABLE`.

## 5. Other endpoints to demonstrate

Use the role-appropriate token to show:

- Admin: `GET /api/admin/dashboard`, `/api/admin/companies`, `/api/admin/users`, `/api/admin/buses`, `/api/admin/routes`, `/api/admin/trips`, `/api/admin/bookings`, and `/api/admin/payments`.
- Company: `GET /api/companies/buses`, `/api/companies/routes`, `/api/companies/trips`, `/api/companies/bookings`, and `/api/companies/reports`; update a bus with `PATCH /api/companies/buses/:id`.
- Client: `GET /api/trips/:id`, `GET /api/payments/:id`, and `GET /api/tickets/:id` after payment. Both client and company can update their own name with `PATCH /api/auth/profile`; company accounts may also send `companyName` and `phone`.
- CRUD: create/read/update/delete buses and routes; create/read/update trips. Bus or route records already used by trips are intentionally protected from deletion.

## Expected status codes

| Code | Example |
|---|---|
| `200` | Successful read or update |
| `201` | Account, bus, route, trip, or booking created |
| `200` | Bus deleted; response includes its ID and `deleted: true` |
| `204` | Route deleted successfully |
| `400` | Invalid body, query, path ID, or date |
| `401` | Missing, invalid, or expired JWT |
| `403` | Wrong role or unapproved company |
| `404` | Missing record or record outside caller's ownership |
| `409` | Duplicate email/plate, occupied seat, or invalid state transition |
| `500` | Unexpected server/database error; details are logged server-side |

## Presentation outline

1. Describe passenger booking friction and the central search/seat-reservation solution.
2. Explain `ADMIN`, `COMPANY`, and `CLIENT` and show approval plus a company ownership restriction.
3. Show the ERD and why the separate seat-allocation key prevents duplicate booking under concurrency.
4. Demonstrate the sequence above and point out the `PENDING_PAYMENT -> CONFIRMED -> ticket` state changes.
5. Explain bcrypt, JWT, role/ownership checks, validation, parameterized SQL, environment secrets, and the simulated payment boundary.
