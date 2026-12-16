# Entity Relationship Diagram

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

## Integrity and reservation rules

- `users.email`, `companies.user_id`, company registration number, bus plate, booking reference, and ticket number are unique.
- Foreign keys keep company, fleet, schedule, booking, payment, and ticket references valid. Capacity, fare, route endpoints, and trip times have checks.
- The same physical bus seat can be sold on different trips. The active reservation key is `(trip_id, seat_id)` in `seat_allocations`, so a cancelled booking can release its allocation and permit a later booking.
- Booking creation runs in a MySQL transaction and inserts into the unique seat-allocation key. If two clients race for one seat, one insert succeeds and the other gets a conflict; no duplicate active seat can be committed.
- Company ownership is checked in each management query; role checks alone are not used as an ownership substitute.
- A booking's own seat/bus relationship is checked when creating the booking. The trip's bus and selected seat must match.

Table definitions and constraints are implemented in `sql/schema.sql`.
