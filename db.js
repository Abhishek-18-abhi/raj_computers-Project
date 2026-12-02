const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const readline = require("readline");
const sql = require("mssql");

const DEFAULT_CONNECTION_STRING =
  process.env.SQLSERVER_CONNECTION_STRING ||
  "Server=(localdb)\\MSSQLLocalDB;Database=classesDB;Integrated Security=True;";

const CLOUD_HOST = process.env.DB_HOST || process.env.SQLSERVER_HOST || "";
const CLOUD_DB_NAME = process.env.DB_NAME || "classesDB";

class SqlWorkerClient {
  constructor(connectionString) {
    this.connectionString = connectionString;
    this.nextId = 1;
    this.pending = new Map();
    this.proc = null;
    this.rl = null;
  }

  ensureStarted() {
    if (this.proc && !this.proc.killed && this.proc.exitCode === null) {
      return;
    }

    const workerScript = path.join(__dirname, "sql-worker.ps1");
    this.proc = spawn(
      "powershell.exe",
      [
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        workerScript,
        "-ConnectionString",
        this.connectionString,
      ],
      {
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
      }
    );

    this.rl = readline.createInterface({ input: this.proc.stdout });

    this.rl.on("line", (line) => {
      if (!line.trim()) return;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        return;
      }

      const entry = this.pending.get(msg.id);
      if (!entry) return;
      this.pending.delete(msg.id);

      if (msg.error) {
        entry.reject(new Error(msg.error));
      } else {
        entry.resolve({
          recordset: Array.isArray(msg.rows) ? msg.rows : [],
          rowsAffected: msg.rowsAffected || 0,
        });
      }
    });

    this.proc.stderr.on("data", (chunk) => {
      const text = chunk.toString().trim();
      if (text) {
        console.error("[SQL Worker]", text);
      }
    });

    this.proc.on("exit", (code) => {
      for (const [, entry] of this.pending) {
        entry.reject(new Error(`SQL worker exited unexpectedly (code ${code})`));
      }
      this.pending.clear();
      this.proc = null;
      this.rl = null;
    });
  }

  query(sqlText, params = {}) {
    this.ensureStarted();
    const id = this.nextId++;

    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      const payload = JSON.stringify({ id, sql: sqlText, params });
      this.proc.stdin.write(payload + "\n", "utf8");
    });
  }
}

function getCloudConfig(database) {
  return {
    server: CLOUD_HOST,
    port: Number(process.env.DB_PORT) || 1433,
    database,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    connectionTimeout: 15000,
    requestTimeout: 30000,
    options: {
      encrypt: process.env.DB_ENCRYPT !== "false",
      trustServerCertificate: process.env.DB_TRUST_CERT !== "false",
    },
  };
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function initCloudSchemaWithRetry(maxAttempts = 12) {
  const schemaPath = path.join(__dirname, "database", "schema.sql");
  const rawSql = fs.readFileSync(schemaPath, "utf8");
  const batches = rawSql
    .split(/^\s*GO\s*$/im)
    .map((b) => b.trim())
    .filter((b) => b.length > 0 && !/^USE\s+/i.test(b));

  let lastErr;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let masterPool = null;
    try {
      masterPool = await new sql.ConnectionPool(getCloudConfig("master")).connect();
      const safeDb = CLOUD_DB_NAME.replace(/\]/g, "]]");
      await masterPool
        .request()
        .query(`IF DB_ID(N'${CLOUD_DB_NAME.replace(/'/g, "''")}') IS NULL CREATE DATABASE [${safeDb}];`);
      await masterPool.close();
      masterPool = null;

      const dbPool = await new sql.ConnectionPool(getCloudConfig(CLOUD_DB_NAME)).connect();
      for (const batch of batches) {
        if (/CREATE\s+DATABASE\s+/i.test(batch)) continue;
        await dbPool.request().query(batch);
      }
      console.log(`Connected to SQL Server (${CLOUD_HOST}) and verified ${CLOUD_DB_NAME} schema.`);
      return dbPool;
    } catch (err) {
      lastErr = err;
      if (masterPool) {
        try {
          await masterPool.close();
        } catch {}
      }
      console.warn(
        `SQL Server connection attempt ${attempt}/${maxAttempts} failed: ${err.message}`
      );
      if (attempt < maxAttempts) {
        await delay(5000);
      }
    }
  }
  throw lastErr;
}

let cloudPoolPromise = null;
function getCloudPool() {
  if (!cloudPoolPromise) {
    cloudPoolPromise = initCloudSchemaWithRetry().catch((err) => {
      cloudPoolPromise = null;
      throw err;
    });
  }
  return cloudPoolPromise;
}

const localWorker = new SqlWorkerClient(DEFAULT_CONNECTION_STRING);

async function query(sqlText, params = {}) {
  if (CLOUD_HOST) {
    const pool = await getCloudPool();
    const request = pool.request();
    for (const [key, value] of Object.entries(params || {})) {
      request.input(key, value === undefined ? null : value);
    }
    const result = await request.query(sqlText);
    return {
      recordset: result.recordset || [],
      rowsAffected: Array.isArray(result.rowsAffected)
        ? result.rowsAffected.reduce((a, b) => a + b, 0)
        : 0,
    };
  }

  return localWorker.query(sqlText, params);
}

function init() {
  if (CLOUD_HOST) {
    getCloudPool().catch((err) => {
      console.error("Initial SQL Server connection failed (will retry on request):", err.message);
    });
  }
}

module.exports = { query, init };
