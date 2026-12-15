import { test } from "node:test";
import assert from "node:assert/strict";
import { poolConfig } from "./prismaClient";

const HOSTED = "postgresql://u:p@aws-0-ap-southeast-2.pooler.supabase.com:6543/postgres?pgbouncer=true";

test("hosted database without sslmode: TLS on, certificate not checked", () => {
  const c = poolConfig(HOSTED);
  assert.equal(c.connectionString, HOSTED);
  assert.deepEqual(c.ssl, { rejectUnauthorized: false });
  assert.equal(c.connectionTimeoutMillis, 10_000);
});

test("hosted database with a CA certificate: the certificate is checked", () => {
  const pem = "-----BEGIN CERTIFICATE-----\\nABC\\n-----END CERTIFICATE-----";
  assert.deepEqual(poolConfig(HOSTED, pem).ssl, { ca: "-----BEGIN CERTIFICATE-----\nABC\n-----END CERTIFICATE-----", rejectUnauthorized: true });
  assert.deepEqual(poolConfig(HOSTED, "   ").ssl, { rejectUnauthorized: false });
});

test("an sslmode in the URL keeps its libpq meaning (require = encrypted, certificate not checked)", async () => {
  const { parse } = await import("pg-connection-string");
  const c = poolConfig("postgresql://u:p%40ss@db.example.com:5432/x?sslmode=require");
  assert.equal(c.connectionString, "postgresql://u:p%40ss@db.example.com:5432/x?sslmode=require&uselibpqcompat=true");
  assert.equal(c.ssl, undefined);
  const parsed = parse(c.connectionString!);
  assert.equal(parsed.password, "p@ss");
  assert.equal((parsed.ssl as { rejectUnauthorized?: boolean }).rejectUnauthorized, false);
  assert.equal(parse(poolConfig("postgresql://u:p@h/x?sslmode=disable").connectionString!).ssl, false);
  // Already chosen: left alone.
  assert.equal(poolConfig("postgresql://u:p@h/x?sslmode=require&uselibpqcompat=false").connectionString, "postgresql://u:p@h/x?sslmode=require&uselibpqcompat=false");
  assert.equal(poolConfig("postgresql://u:p@db.example.com:5432/x?ssl=false").ssl, undefined);
});

test("local databases get no TLS", () => {
  for (const host of ["localhost", "127.0.0.1", "[::1]", "db", "pg.localhost"]) {
    assert.equal(poolConfig(`postgresql://u:p@${host}:5432/x`).ssl, undefined, host);
  }
});

test("an unparsable URL is passed through", () => {
  assert.deepEqual(poolConfig("not a url"), { connectionString: "not a url", connectionTimeoutMillis: 10_000 });
});
