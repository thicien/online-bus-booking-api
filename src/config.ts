import 'dotenv/config';
import { z } from 'zod';

function nonEmpty(value: string | number | undefined): string | number | undefined {
  if (value === undefined) return undefined;
  const str = String(value).trim();
  return str.length > 0 ? str : undefined;
}

function parseMysqlUrl(rawUrl: string | undefined) {
  if (!rawUrl) return {};
  try {
    const parsed = new URL(rawUrl);
    if (!parsed.protocol.startsWith('mysql')) return {};
    const sslParam = parsed.searchParams.get('ssl') ?? parsed.searchParams.get('ssl-mode');
    return {
      host: parsed.hostname || undefined,
      port: parsed.port ? Number(parsed.port) : undefined,
      user: parsed.username ? decodeURIComponent(parsed.username) : undefined,
      password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
      database: parsed.pathname.replace(/^\//, '') || undefined,
      ssl: sslParam ? ['true', '1', 'required', 'verify_ca', 'verify_identity'].includes(sslParam.toLowerCase()) : undefined,
    };
  } catch {
    return {};
  }
}

const urlDb = parseMysqlUrl(process.env.MYSQL_URL ?? process.env.DATABASE_URL);

const mergedEnv = {
  ...process.env,
  PORT: nonEmpty(process.env.PORT),
  DB_HOST: nonEmpty(process.env.DB_HOST) ?? nonEmpty(process.env.MYSQLHOST) ?? urlDb.host,
  DB_PORT: nonEmpty(process.env.DB_PORT) ?? nonEmpty(process.env.MYSQLPORT) ?? urlDb.port,
  DB_USER: nonEmpty(process.env.DB_USER) ?? nonEmpty(process.env.MYSQLUSER) ?? urlDb.user,
  DB_PASSWORD: process.env.DB_PASSWORD ?? process.env.MYSQLPASSWORD ?? urlDb.password,
  DB_NAME: nonEmpty(process.env.DB_NAME) ?? nonEmpty(process.env.MYSQLDATABASE) ?? urlDb.database,
  DB_SSL: nonEmpty(process.env.DB_SSL) ?? (urlDb.ssl !== undefined ? String(urlDb.ssl) : undefined),
};

const configSchema = z.object({
  NODE_ENV: z.string().default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  DB_HOST: z.string().default('localhost'),
  DB_PORT: z.coerce.number().int().positive().default(3306),
  DB_USER: z.string().default('root'),
  DB_PASSWORD: z.string().default(''),
  DB_NAME: z.string().default('bus_booking'),
  DB_SSL: z
    .enum(['true', 'false', '1', '0'])
    .optional()
    .transform((v) => v === 'true' || v === '1'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must contain at least 32 characters'),
  JWT_EXPIRES_IN: z.string().default('8h'),
});

export const config = configSchema.parse(mergedEnv);
