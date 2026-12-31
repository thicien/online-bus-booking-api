import mysql from 'mysql2/promise';
import { config } from './config';


export const pool = mysql.createPool({
  host: config.DB_HOST,
  port: config.DB_PORT,
  user: config.DB_USER,
  password: config.DB_PASSWORD,
  database: config.DB_NAME,
  waitForConnections: true,
  connectionLimit: 10,
  connectTimeout: 10000,
  enableKeepAlive: true,
  timezone: 'Z',
  decimalNumbers: true,
  ssl: config.DB_SSL ? { rejectUnauthorized: false } : undefined,
  allowPublicKeyRetrieval: !config.DB_SSL,
});

