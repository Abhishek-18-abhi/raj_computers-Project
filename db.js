const { spawn } = require("child_process");
const path = require("path");
const readline = require("readline");
const sql = require("mssql");

const DEFAULT_CONNECTION_STRING =
  process.env.SQLSERVER_CONNECTION_STRING ||
  "Server=(localdb)\\MSSQLLocalDB;Database=classesDB;Integrated Security=True;";

const CLOUD_HOST = process.env.DB_HOST || process.env.SQLSERVER_HOST || "";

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

let cloudPoolPromise = null;
function getCloudPool() {
  if (!cloudPoolPromise) {
    const config = {
      server: CLOUD_HOST,
      port: Number(process.env.DB_PORT) || 1433,
      database: process.env.DB_NAME || "classesDB",
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      options: {
        encrypt: process.env.DB_ENCRYPT !== "false",
        trustServerCertificate: process.env.DB_TRUST_CERT === "true",
      },
    };
    cloudPoolPromise = new sql.ConnectionPool(config).connect().catch((err) => {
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

module.exports = { query };
