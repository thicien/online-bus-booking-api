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
  timezone: 'Z',
  decimalNumbers: true,
  // MySQL 8 commonly uses caching_sha2_password. Permit its RSA key exchange
  // only for local development connections; never enable it for remote hosts
  // or production, where TLS or a trusted server public key should be used.
  allowPublicKeyRetrieval:
    config.NODE_ENV !== 'production' &&
    ['localhost', '127.0.0.1'].includes(config.DB_HOST.toLowerCase()),
});
