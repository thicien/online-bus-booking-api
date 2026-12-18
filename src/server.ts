import express, { type Request } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import swaggerUi from 'swagger-ui-express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from './db';
import { config } from './config';
import { allow, authenticate } from './auth';
import { asyncHandler, errorHandler, HttpError } from './errors';
import { initDatabaseWithRetry } from './init-db';

const app = express();
app.set('trust proxy', 1);
const openApi = require('../docs/openapi.json');
app.use(helmet());
app.use(cors());
app.use(express.json({ limit: '100kb' }));
app.use('/api/auth', rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false }));
app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApi));

app.get('/', (_req, res) => {
  res.status(200).json({
    success: true,
    message: 'Online Bus Booking API is running!',
    version: '1.0.0',
    documentation: '/api/docs',
    health: '/api/health'
  });
});

const api = express.Router();
app.use('/api', api);
const idParam = z.coerce.number().int().positive();
const text = (max = 120) => z.string().trim().min(1).max(max);
const issueToken = (id: number, role: string) => jwt.sign({ role }, config.JWT_SECRET, { subject: String(id), expiresIn: config.JWT_EXPIRES_IN as jwt.SignOptions['expiresIn'] });
const failIfMissing = (row: unknown, label = 'Record') => { if (!row) throw new HttpError(404, `${label} not found`, 'NOT_FOUND'); };
const requireCompanyId = (req: Request): number => {
  const user = req.user;

  if (!user || user.role !== 'COMPANY' || user.companyId === undefined) {
    throw new HttpError(403, 'A valid company account is required', 'COMPANY_REQUIRED');
  }

  return user.companyId;
};

// API health check: does not require a database connection.
api.get('/health', (_req, res) => {
  res.status(200).json({
    data: {
      status: 'ok',
      database: 'not_connected'
    }
  });
});

// Optional database health check.
api.get('/health/db', asyncHandler(async (_req, res) => {
  await pool.query('SELECT 1');
  res.json({
    data: {
      status: 'ok',
      database: 'connected'
    }
  });
}));

api.post('/auth/register', asyncHandler(async (req, res) => {
  const body = z.object({ fullName: text(120), email: z.string().email().max(190), password: z.string().min(10).max(72) }).parse(req.body);
  const hash = await bcrypt.hash(body.password, 12);
  const [result] = await pool.execute<ResultSetHeader>(
    "INSERT INTO users (full_name,email,password_hash,role) VALUES (?,?,?,'CLIENT')", [body.fullName, body.email.toLowerCase(), hash]);
  res.status(201).json({ data: { id: result.insertId, fullName: body.fullName, email: body.email.toLowerCase(), role: 'CLIENT' } });
}));

api.post('/auth/company-register', asyncHandler(async (req, res) => {
  const body = z.object({ fullName: text(120), email: z.string().email().max(190), password: z.string().min(10).max(72), companyName: text(160), registrationNumber: text(100), phone: text(40) }).parse(req.body);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [user] = await connection.execute<ResultSetHeader>("INSERT INTO users (full_name,email,password_hash,role) VALUES (?,?,?,'COMPANY')", [body.fullName, body.email.toLowerCase(), await bcrypt.hash(body.password, 12)]);
    const [company] = await connection.execute<ResultSetHeader>('INSERT INTO companies (user_id,name,registration_number,phone) VALUES (?,?,?,?)', [user.insertId, body.companyName, body.registrationNumber, body.phone]);
    await connection.commit();
    res.status(201).json({ data: { userId: user.insertId, companyId: company.insertId, status: 'PENDING', message: 'Registration received; an administrator must approve the company.' } });
  } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
}));

api.post('/auth/login', asyncHandler(async (req, res) => {
  const body = z.object({ email: z.string().email(), password: z.string().min(1).max(72) }).parse(req.body);
  const [rows] = await pool.execute<RowDataPacket[]>('SELECT id,full_name,email,password_hash,role,is_active FROM users WHERE email=? LIMIT 1', [body.email.toLowerCase()]);
  const user = rows[0];
  if (!user || !user.is_active || !(await bcrypt.compare(body.password, user.password_hash))) throw new HttpError(401, 'Email or password is incorrect', 'LOGIN_FAILED');
  if (user.role === 'COMPANY') {
    const [companyRows] = await pool.execute<RowDataPacket[]>('SELECT status FROM companies WHERE user_id=?', [user.id]);
    if (companyRows[0]?.status !== 'APPROVED') throw new HttpError(403, `Company is ${String(companyRows[0]?.status ?? 'unavailable').toLowerCase()}; approval is required`, 'COMPANY_NOT_APPROVED');
  }
  res.json({ data: { token: issueToken(Number(user.id), user.role), user: { id: Number(user.id), fullName: user.full_name, email: user.email, role: user.role } } });
}));

api.get('/auth/profile', authenticate, asyncHandler(async (req, res) => {
  const [rows] = await pool.execute<RowDataPacket[]>('SELECT id,full_name,email,role,created_at FROM users WHERE id=?', [req.user!.id]);
  res.json({ data: rows[0] });
}));
api.patch('/auth/profile', authenticate, asyncHandler(async (req, res) => {
  const body = z.object({ fullName: text(120).optional(), companyName: text(160).optional(), phone: text(40).optional() }).refine(v => Object.keys(v).length > 0).parse(req.body);
  await pool.execute('UPDATE users SET full_name=COALESCE(?,full_name) WHERE id=?', [body.fullName ?? null, req.user!.id]);
  if (req.user!.role === 'COMPANY') await pool.execute('UPDATE companies SET name=COALESCE(?,name),phone=COALESCE(?,phone) WHERE id=?', [body.companyName ?? null, body.phone ?? null, requireCompanyId(req)]);
  const [rows] = await pool.execute<RowDataPacket[]>('SELECT id,full_name,email,role FROM users WHERE id=?', [req.user!.id]);
  res.json({ data: { ...rows[0], ...(req.user!.role === 'COMPANY' ? { companyName: body.companyName, phone: body.phone } : {}) } });
}));

api.get('/admin/companies', authenticate, allow('ADMIN'), asyncHandler(async (_req, res) => {
  const [rows] = await pool.query<RowDataPacket[]>('SELECT c.*,u.email,u.full_name FROM companies c JOIN users u ON u.id=c.user_id ORDER BY c.created_at DESC');
  res.json({ data: rows });
}));
api.patch('/admin/companies/:id/status', authenticate, allow('ADMIN'), asyncHandler(async (req, res) => {
  const id = idParam.parse(req.params.id);
  const { status } = z.object({ status: z.enum(['APPROVED','REJECTED','SUSPENDED']) }).parse(req.body);
  const [result] = await pool.execute<ResultSetHeader>('UPDATE companies SET status=? WHERE id=?', [status, id]);
  if (!result.affectedRows) throw new HttpError(404, 'Company not found', 'NOT_FOUND');
  res.json({ data: { companyId: id, status } });
}));
api.get('/admin/users', authenticate, allow('ADMIN'), asyncHandler(async (_req, res) => {
  const [rows] = await pool.query<RowDataPacket[]>('SELECT id,full_name,email,role,is_active,created_at FROM users ORDER BY id DESC');
  res.json({ data: rows });
}));
api.get('/admin/buses', authenticate, allow('ADMIN'), asyncHandler(async (_req, res) => {
  const [rows] = await pool.query<RowDataPacket[]>('SELECT b.*,c.name AS company_name FROM buses b JOIN companies c ON c.id=b.company_id ORDER BY b.id DESC');
  res.json({ data: rows });
}));
api.get('/admin/routes', authenticate, allow('ADMIN'), asyncHandler(async (_req, res) => {
  const [rows] = await pool.query<RowDataPacket[]>('SELECT r.*,c.name AS company_name FROM routes r JOIN companies c ON c.id=r.company_id ORDER BY r.id DESC');
  res.json({ data: rows });
}));
api.get('/admin/trips', authenticate, allow('ADMIN'), asyncHandler(async (_req, res) => {
  const [rows] = await pool.query<RowDataPacket[]>('SELECT t.*,c.name AS company_name,r.origin,r.destination,b.plate_number FROM trips t JOIN companies c ON c.id=t.company_id JOIN routes r ON r.id=t.route_id JOIN buses b ON b.id=t.bus_id ORDER BY t.departure_at DESC');
  res.json({ data: rows });
}));
api.get('/admin/bookings', authenticate, allow('ADMIN'), asyncHandler(async (_req, res) => {
  const [rows] = await pool.query<RowDataPacket[]>(`SELECT b.id,b.booking_reference,b.status,b.amount,b.currency,b.created_at,u.email AS client_email,
    t.departure_at,r.origin,r.destination,s.seat_number,c.name AS company_name FROM bookings b JOIN users u ON u.id=b.client_id
    JOIN trips t ON t.id=b.trip_id JOIN routes r ON r.id=t.route_id JOIN seats s ON s.id=b.seat_id JOIN companies c ON c.id=t.company_id ORDER BY b.created_at DESC`);
  res.json({ data: rows });
}));
api.get('/admin/payments', authenticate, allow('ADMIN'), asyncHandler(async (_req, res) => {
  const [rows] = await pool.query<RowDataPacket[]>('SELECT p.*,b.booking_reference FROM payments p JOIN bookings b ON b.id=p.booking_id ORDER BY p.created_at DESC');
  res.json({ data: rows });
}));
api.get('/admin/dashboard', authenticate, allow('ADMIN'), asyncHandler(async (_req, res) => {
  const [[users]] = await pool.query<RowDataPacket[]>('SELECT COUNT(*) AS total FROM users');
  const [[companies]] = await pool.query<RowDataPacket[]>('SELECT COUNT(*) AS total, SUM(status="PENDING") AS pending FROM companies');
  const [[bookings]] = await pool.query<RowDataPacket[]>('SELECT COUNT(*) AS total, SUM(status="CONFIRMED") AS confirmed FROM bookings');
  const [[revenue]] = await pool.query<RowDataPacket[]>('SELECT COALESCE(SUM(amount),0) AS total FROM payments WHERE status="SUCCEEDED"');
  res.json({ data: { users, companies, bookings, revenue } });
}));

api.post('/companies/buses', authenticate, allow('COMPANY'), asyncHandler(async (req, res) => {
  const body = z.object({ plateNumber: text(32), name: text(100), capacity: z.number().int().min(1).max(120) }).parse(req.body);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [bus] = await connection.execute<ResultSetHeader>('INSERT INTO buses (company_id,plate_number,name,capacity) VALUES (?,?,?,?)', [requireCompanyId(req), body.plateNumber, body.name, body.capacity]);
    const seats = Array.from({ length: body.capacity }, (_, i) => [bus.insertId, `S${String(i + 1).padStart(2, '0')}`]);
    await connection.query('INSERT INTO seats (bus_id,seat_number) VALUES ?', [seats]);
    await connection.commit();
    res.status(201).json({ data: { id: bus.insertId, ...body, seatsCreated: body.capacity } });
  } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
}));
api.get('/companies/buses', authenticate, allow('COMPANY'), asyncHandler(async (req, res) => {
  const [rows] = await pool.execute<RowDataPacket[]>('SELECT * FROM buses WHERE company_id=? ORDER BY id DESC', [requireCompanyId(req)]); res.json({ data: rows });
}));
api.patch('/companies/buses/:id', authenticate, allow('COMPANY'), asyncHandler(async (req, res) => {
  const id = idParam.parse(req.params.id); const body = z.object({ name: text(100).optional(), isActive: z.boolean().optional() }).refine(v => Object.keys(v).length > 0).parse(req.body);
  const [owned] = await pool.execute<RowDataPacket[]>('SELECT id FROM buses WHERE id=? AND company_id=?', [id, requireCompanyId(req)]);
  if (!owned.length) throw new HttpError(404, 'Bus not found', 'NOT_FOUND');
  await pool.execute('UPDATE buses SET name=COALESCE(?,name),is_active=COALESCE(?,is_active) WHERE id=? AND company_id=?', [body.name ?? null, body.isActive ?? null, id, requireCompanyId(req)]);

  const [rows] = await pool.execute<RowDataPacket[]>('SELECT id,company_id,plate_number,name,capacity,is_active FROM buses WHERE id=? AND company_id=?', [id, requireCompanyId(req)]);
  res.json({ data: rows[0] });
}));
api.delete('/companies/buses/:id', authenticate, allow('COMPANY'), asyncHandler(async (req, res) => {
  const id = idParam.parse(req.params.id);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [owned] = await connection.execute<RowDataPacket[]>('SELECT id FROM buses WHERE id=? AND company_id=? FOR UPDATE', [id, requireCompanyId(req)]);
    if (!owned.length) throw new HttpError(404, 'Bus not found', 'NOT_FOUND');
    const [trips] = await connection.execute<RowDataPacket[]>('SELECT id FROM trips WHERE bus_id=? LIMIT 1', [id]);
    if (trips.length) throw new HttpError(409, 'Bus has trip history and cannot be deleted; deactivate it instead', 'BUS_IN_USE');
    await connection.execute('DELETE FROM buses WHERE id=? AND company_id=?', [id, requireCompanyId(req)]);
    await connection.commit();
    res.json({ data: { id, deleted: true } });
  } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
}));
api.post('/companies/routes', authenticate, allow('COMPANY'), asyncHandler(async (req, res) => {
  const body = z.object({ origin: text(), destination: text(), estimatedMinutes: z.number().int().positive().optional() }).refine(v => v.origin.toLowerCase() !== v.destination.toLowerCase(), 'Origin and destination must differ').parse(req.body);
  const [result] = await pool.execute<ResultSetHeader>('INSERT INTO routes (company_id,origin,destination,estimated_minutes) VALUES (?,?,?,?)', [requireCompanyId(req), body.origin, body.destination, body.estimatedMinutes ?? null]);
  res.status(201).json({ data: { id: result.insertId, ...body } });
}));
api.get('/companies/routes', authenticate, allow('COMPANY'), asyncHandler(async (req, res) => {
  const [rows] = await pool.execute<RowDataPacket[]>('SELECT * FROM routes WHERE company_id=? ORDER BY id DESC', [requireCompanyId(req)]); res.json({ data: rows });
}));
api.delete('/companies/routes/:id', authenticate, allow('COMPANY'), asyncHandler(async (req, res) => {
  const id = idParam.parse(req.params.id);
  const [used] = await pool.execute<RowDataPacket[]>('SELECT id FROM trips WHERE route_id=? LIMIT 1', [id]);
  if (used.length) throw new HttpError(409, 'Route has trip history and cannot be deleted', 'ROUTE_IN_USE');
  const [result] = await pool.execute<ResultSetHeader>('DELETE FROM routes WHERE id=? AND company_id=?', [id, requireCompanyId(req)]);
  if (!result.affectedRows) throw new HttpError(404, 'Route not found or already used by a trip', 'NOT_FOUND'); res.status(204).send();
}));

api.post('/companies/trips', authenticate, allow('COMPANY'), asyncHandler(async (req, res) => {
  const body = z.object({ busId: z.number().int().positive(), routeId: z.number().int().positive(), departureAt: z.string().datetime(), arrivalAt: z.string().datetime(), fare: z.number().nonnegative(), status: z.enum(['DRAFT','PUBLISHED']).default('DRAFT') }).parse(req.body);
  if (new Date(body.arrivalAt) <= new Date(body.departureAt)) throw new HttpError(400, 'Arrival must be after departure', 'INVALID_TRIP_TIME');
  const [[bus]] = await pool.execute<RowDataPacket[]>('SELECT id FROM buses WHERE id=? AND company_id=? AND is_active=TRUE', [body.busId, requireCompanyId(req)]);
  const [[route]] = await pool.execute<RowDataPacket[]>('SELECT id FROM routes WHERE id=? AND company_id=?', [body.routeId, requireCompanyId(req)]);
  failIfMissing(bus, 'Owned active bus'); failIfMissing(route, 'Owned route');
  const [result] = await pool.execute<ResultSetHeader>('INSERT INTO trips (company_id,bus_id,route_id,departure_at,arrival_at,fare,status) VALUES (?,?,?,?,?,?,?)', [requireCompanyId(req), body.busId, body.routeId, body.departureAt.slice(0,19).replace('T',' '), body.arrivalAt.slice(0,19).replace('T',' '), body.fare, body.status]);
  res.status(201).json({ data: { id: result.insertId, ...body, currency: 'RWF' } });
}));
api.get('/companies/trips', authenticate, allow('COMPANY'), asyncHandler(async (req, res) => {
  const [rows] = await pool.execute<RowDataPacket[]>('SELECT t.*,r.origin,r.destination,b.plate_number,b.name AS bus_name FROM trips t JOIN routes r ON r.id=t.route_id JOIN buses b ON b.id=t.bus_id WHERE t.company_id=? ORDER BY departure_at DESC', [requireCompanyId(req)]); res.json({ data: rows });
}));
api.patch('/companies/trips/:id', authenticate, allow('COMPANY'), asyncHandler(async (req, res) => {
  const id = idParam.parse(req.params.id); const body = z.object({ fare: z.number().nonnegative().optional(), status: z.enum(['DRAFT','PUBLISHED','CANCELLED']).optional() }).refine(v => Object.keys(v).length > 0).parse(req.body);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [owned] = await connection.execute<RowDataPacket[]>('SELECT id FROM trips WHERE id=? AND company_id=? FOR UPDATE', [id, requireCompanyId(req)]);
    failIfMissing(owned[0], 'Trip');
    if (body.status === 'CANCELLED') {
      await connection.execute("UPDATE bookings SET status='CANCELLED' WHERE trip_id=? AND status IN ('PENDING_PAYMENT','CONFIRMED')", [id]);
      await connection.execute("UPDATE payments SET status='REFUNDED' WHERE booking_id IN (SELECT id FROM bookings WHERE trip_id=?) AND status='SUCCEEDED'", [id]);
      await connection.execute('DELETE FROM seat_allocations WHERE trip_id=?', [id]);
    }
    await connection.execute('UPDATE trips SET fare=COALESCE(?,fare),status=COALESCE(?,status) WHERE id=? AND company_id=?', [body.fare ?? null, body.status ?? null, id, requireCompanyId(req)]);
    await connection.commit(); res.json({ data: { id, ...body } });
  } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
}));
api.get('/companies/bookings', authenticate, allow('COMPANY'), asyncHandler(async (req, res) => {
  const [rows] = await pool.execute<RowDataPacket[]>(`SELECT b.id,b.booking_reference,b.status,b.amount,b.currency,b.created_at,u.email AS client_email,t.id AS trip_id,s.seat_number
    FROM bookings b JOIN users u ON u.id=b.client_id JOIN trips t ON t.id=b.trip_id JOIN seats s ON s.id=b.seat_id WHERE t.company_id=? ORDER BY b.created_at DESC`, [requireCompanyId(req)]); res.json({ data: rows });
}));
api.get('/companies/reports', authenticate, allow('COMPANY'), asyncHandler(async (req, res) => {
  const [[summary]] = await pool.execute<RowDataPacket[]>(`SELECT COUNT(b.id) AS bookings,SUM(b.status='CONFIRMED') AS confirmed,COALESCE(SUM(CASE WHEN p.status='SUCCEEDED' THEN p.amount ELSE 0 END),0) AS revenue
    FROM trips t LEFT JOIN bookings b ON b.trip_id=t.id LEFT JOIN payments p ON p.booking_id=b.id WHERE t.company_id=?`, [requireCompanyId(req)]); res.json({ data: summary });
}));

api.get('/trips/search', asyncHandler(async (req, res) => {
  const query = z.object({ origin: text().optional(), destination: text().optional(), date: z.string().date().optional(), limit: z.coerce.number().int().min(1).max(100).default(50) }).parse(req.query);
  const conditions = ["t.status='PUBLISHED'", "c.status='APPROVED'", 't.departure_at > NOW()']; const params: (string | number)[] = [];
  if (query.origin) { conditions.push('LOWER(r.origin)=LOWER(?)'); params.push(query.origin); }
  if (query.destination) { conditions.push('LOWER(r.destination)=LOWER(?)'); params.push(query.destination); }
  if (query.date) { conditions.push('DATE(t.departure_at)=?'); params.push(query.date); }
  params.push(query.limit);
  const [rows] = await pool.execute<RowDataPacket[]>(`SELECT t.id,t.departure_at,t.arrival_at,t.fare,t.currency,c.name AS company_name,r.origin,r.destination,b.name AS bus_name,
    (SELECT COUNT(*) FROM seats s WHERE s.bus_id=t.bus_id)-(SELECT COUNT(*) FROM seat_allocations a WHERE a.trip_id=t.id) AS available_seats
    FROM trips t JOIN companies c ON c.id=t.company_id JOIN routes r ON r.id=t.route_id JOIN buses b ON b.id=t.bus_id WHERE ${conditions.join(' AND ')} ORDER BY t.departure_at LIMIT ?`, params);
  res.json({ data: rows });
}));
api.get('/trips/:id', asyncHandler(async (req, res) => {
  const id = idParam.parse(req.params.id);
  const [rows] = await pool.execute<RowDataPacket[]>(`SELECT t.id,t.departure_at,t.arrival_at,t.fare,t.currency,c.name AS company_name,r.origin,r.destination,b.name AS bus_name
    FROM trips t JOIN companies c ON c.id=t.company_id JOIN routes r ON r.id=t.route_id JOIN buses b ON b.id=t.bus_id WHERE t.id=? AND t.status='PUBLISHED' AND c.status='APPROVED'`, [id]);
  failIfMissing(rows[0], 'Published trip'); res.json({ data: rows[0] });
}));
api.get('/trips/:id/seats', asyncHandler(async (req, res) => {
  const id = idParam.parse(req.params.id);
  const [rows] = await pool.execute<RowDataPacket[]>(`SELECT s.id,s.seat_number,IF(a.seat_id IS NULL,'AVAILABLE','TAKEN') AS status FROM trips t
    JOIN companies c ON c.id=t.company_id JOIN seats s ON s.bus_id=t.bus_id LEFT JOIN seat_allocations a ON a.trip_id=t.id AND a.seat_id=s.id WHERE t.id=? AND t.status='PUBLISHED' AND c.status='APPROVED' ORDER BY s.seat_number`, [id]);
  if (!rows.length) throw new HttpError(404, 'Published trip not found', 'NOT_FOUND'); res.json({ data: rows });
}));

api.post('/bookings', authenticate, allow('CLIENT'), asyncHandler(async (req, res) => {
  const body = z.object({ tripId: z.number().int().positive(), seatId: z.number().int().positive() }).parse(req.body);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [trips] = await connection.execute<RowDataPacket[]>(`SELECT t.id,t.bus_id,t.fare,t.currency FROM trips t JOIN companies c ON c.id=t.company_id
      WHERE t.id=? AND t.status='PUBLISHED' AND c.status='APPROVED' AND t.departure_at>NOW() FOR UPDATE`, [body.tripId]);
    const trip = trips[0]; if (!trip) throw new HttpError(404, 'Available published trip not found', 'TRIP_UNAVAILABLE');
    const [seats] = await connection.execute<RowDataPacket[]>('SELECT id FROM seats WHERE id=? AND bus_id=?', [body.seatId, trip.bus_id]);
    if (!seats.length) throw new HttpError(400, 'Seat does not belong to the selected trip bus', 'INVALID_SEAT');
    const ref = `BK-${Date.now().toString(36).toUpperCase()}-${randomUUID().slice(0,6).toUpperCase()}`;
    const [booking] = await connection.execute<ResultSetHeader>("INSERT INTO bookings (booking_reference,client_id,trip_id,seat_id,amount,currency,status) VALUES (?,?,?,?,?,?,'PENDING_PAYMENT')", [ref, req.user!.id, body.tripId, body.seatId, trip.fare, trip.currency]);
    await connection.execute('INSERT INTO seat_allocations (trip_id,seat_id,booking_id) VALUES (?,?,?)', [body.tripId, body.seatId, booking.insertId]);
    const [payment] = await connection.execute<ResultSetHeader>("INSERT INTO payments (booking_id,amount,currency,method,status) VALUES (?,?,?,'DEMO','PENDING')", [booking.insertId, trip.fare, trip.currency]);
    await connection.commit(); res.status(201).json({ data: { id: booking.insertId, reference: ref, status: 'PENDING_PAYMENT', amount: trip.fare, currency: trip.currency, paymentId: payment.insertId } });
  } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
}));

api.get('/bookings/my-bookings', authenticate, allow('CLIENT'), asyncHandler(async (req, res) => {
  const [rows] = await pool.execute<RowDataPacket[]>(`SELECT b.id,b.booking_reference,b.status,b.amount,b.currency,b.created_at,t.departure_at,r.origin,r.destination,s.seat_number,c.name AS company_name
    FROM bookings b JOIN trips t ON t.id=b.trip_id JOIN routes r ON r.id=t.route_id JOIN seats s ON s.id=b.seat_id JOIN companies c ON c.id=t.company_id WHERE b.client_id=? ORDER BY b.created_at DESC`, [req.user!.id]); res.json({ data: rows });
}));

api.get('/bookings/:id', authenticate, asyncHandler(async (req, res) => {
  const id = idParam.parse(req.params.id); const owner = req.user!.role === 'ADMIN' ? '' : 'AND b.client_id=?'; const params = req.user!.role === 'ADMIN' ? [id] : [id, req.user!.id];
  const [rows] = await pool.execute<RowDataPacket[]>(`SELECT b.*,t.departure_at,r.origin,r.destination,s.seat_number,c.name AS company_name,p.status AS payment_status,k.id AS ticket_id,k.ticket_number
    FROM bookings b JOIN trips t ON t.id=b.trip_id JOIN routes r ON r.id=t.route_id JOIN seats s ON s.id=b.seat_id JOIN companies c ON c.id=t.company_id
    LEFT JOIN payments p ON p.booking_id=b.id LEFT JOIN tickets k ON k.booking_id=b.id WHERE b.id=? ${owner}`, params);
  failIfMissing(rows[0], 'Booking'); res.json({ data: rows[0] });
}));

api.patch('/bookings/:id/cancel', authenticate, allow('CLIENT'), asyncHandler(async (req, res) => {
  const id = idParam.parse(req.params.id); const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute<RowDataPacket[]>('SELECT id,status FROM bookings WHERE id=? AND client_id=? FOR UPDATE', [id, req.user!.id]);
    const booking = rows[0]; failIfMissing(booking, 'Booking');
    if (!['PENDING_PAYMENT','CONFIRMED'].includes(booking.status)) throw new HttpError(409, 'Booking cannot be cancelled in its current state', 'BOOKING_NOT_CANCELLABLE');
    await connection.execute("UPDATE bookings SET status='CANCELLED' WHERE id=?", [id]);
    await connection.execute("UPDATE payments SET status='REFUNDED' WHERE booking_id=? AND status='SUCCEEDED'", [id]);
    await connection.execute('DELETE FROM seat_allocations WHERE booking_id=?', [id]);
    await connection.commit(); res.json({ data: { id, status: 'CANCELLED' } });
  } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
}));

api.post('/payments/:bookingId/complete', authenticate, allow('CLIENT'), asyncHandler(async (req, res) => {
  const id = idParam.parse(req.params.bookingId); const method = z.object({ method: z.enum(['DEMO','CASH','MOBILE_MONEY','CARD']) }).parse(req.body).method;
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute<RowDataPacket[]>(`SELECT b.id,b.status,b.amount,b.currency FROM bookings b WHERE b.id=? AND b.client_id=? FOR UPDATE`, [id, req.user!.id]);
    const booking = rows[0]; failIfMissing(booking, 'Booking');
    if (booking.status !== 'PENDING_PAYMENT') throw new HttpError(409, 'Booking is not awaiting payment', 'BOOKING_NOT_PAYABLE');
    await connection.execute("UPDATE payments SET status='SUCCEEDED',method=?,provider_reference=? WHERE booking_id=? AND status='PENDING'", [method, `DEMO-${randomUUID().slice(0,12)}`, id]);
    await connection.execute("UPDATE bookings SET status='CONFIRMED' WHERE id=?", [id]);
    await connection.execute('INSERT INTO tickets (booking_id,ticket_number) VALUES (?,?)', [id, `TK-${randomUUID().replaceAll('-','').slice(0,16).toUpperCase()}`]);
    const [ticket] = await connection.execute<RowDataPacket[]>('SELECT ticket_number FROM tickets WHERE booking_id=?', [id]);
    await connection.commit(); res.json({ data: { bookingId: id, status: 'CONFIRMED', amount: booking.amount, currency: booking.currency, ticketNumber: ticket[0].ticket_number, payment: 'SUCCEEDED (simulated)' } });
  } catch (error) { await connection.rollback(); throw error; } finally { connection.release(); }
}));
api.get('/payments/:id', authenticate, asyncHandler(async (req, res) => {
  const id = idParam.parse(req.params.id); const admin = req.user!.role === 'ADMIN';
  const [rows] = await pool.execute<RowDataPacket[]>(`SELECT p.* FROM payments p JOIN bookings b ON b.id=p.booking_id WHERE p.id=? ${admin ? '' : 'AND b.client_id=?'}`, admin ? [id] : [id, req.user!.id]);
  failIfMissing(rows[0], 'Payment'); res.json({ data: rows[0] });
}));
api.get('/tickets/:id', authenticate, asyncHandler(async (req, res) => {
  const id = idParam.parse(req.params.id); const admin = req.user!.role === 'ADMIN';
  const [rows] = await pool.execute<RowDataPacket[]>(`SELECT k.ticket_number,k.issued_at,b.booking_reference,b.status,t.departure_at,r.origin,r.destination,s.seat_number,c.name AS company_name
    FROM tickets k JOIN bookings b ON b.id=k.booking_id JOIN trips t ON t.id=b.trip_id JOIN routes r ON r.id=t.route_id JOIN seats s ON s.id=b.seat_id JOIN companies c ON c.id=t.company_id
    WHERE k.id=? ${admin ? '' : 'AND b.client_id=?'}`, admin ? [id] : [id, req.user!.id]);
  failIfMissing(rows[0], 'Ticket'); res.json({ data: rows[0] });
}));

app.use((_req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Endpoint not found' } }));
app.use(errorHandler);

function start() {
  app.listen(config.PORT, '0.0.0.0', () => {
    console.log(`Bus booking API listening on port ${config.PORT}`);
    console.log('Database connection will be checked when required by an endpoint.');
    void initDatabaseWithRetry();
  });
}

start();
