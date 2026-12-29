// ⚠️ AGENT/DEV: Bump this by +1 EVERY TIME you change the schema below
// (add/remove/alter a table, column, or index in TABLES). It drives the
// pre-change safety backup in migrate.js: when the stored version is lower,
// one lightweight DB backup is taken before applying schema changes. Forgetting
// to bump only skips that backup — it does NOT break the additive auto-sync.
// The fork also tracks its additional columns for pre-change backups.
export const SCHEMA_VERSION = 14;

export const PRAGMA_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA temp_store = MEMORY;
PRAGMA mmap_size = 30000000;
PRAGMA cache_size = -64000;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;
`;

// Read-only worker connections (SQLITE_MULTICORE=redis API workers) run only
// connection-local PRAGMAs: journal_mode/synchronous/temp_store/mmap_size/
// cache_size either need a writable handle or a -shm/-wal sidecar a reader must
// not touch. query_only is belt-and-braces on top of the read-only file flag.
export const READONLY_PRAGMA_SQL = `
PRAGMA busy_timeout = 5000;
PRAGMA foreign_keys = ON;
PRAGMA query_only = ON;
`;

export class ReadOnlyAdapterError extends Error {
  constructor(operation) {
    super(`[DB] read-only SQLite worker connection cannot ${operation}`);
    this.name = "ReadOnlyAdapterError";
    this.code = "DB_READONLY_WORKER";
  }
}

// Replaces a write entry point so a worker fails loudly instead of dropping a
// mutation the single control writer never sees.
export function denyWrite(operation) {
  return () => { throw new ReadOnlyAdapterError(operation); };
}

// Declarative current schema. Used by syncSchemaFromTables() to
// auto-add missing tables/columns/indexes after versioned migrations.
// For destructive changes (drop/rename/type-change), write a migration file.
export const TABLES = {
  _meta: {
    columns: {
      key: "TEXT PRIMARY KEY",
      value: "TEXT NOT NULL",
    },
  },
  settings: {
    columns: {
      id: "INTEGER PRIMARY KEY CHECK (id = 1)",
      data: "TEXT NOT NULL",
    },
  },
  providerConnections: {
    columns: {
      id: "TEXT PRIMARY KEY",
      provider: "TEXT NOT NULL",
      authType: "TEXT NOT NULL",
      name: "TEXT",
      email: "TEXT",
      priority: "INTEGER",
      isActive: "INTEGER DEFAULT 1",
      data: "TEXT NOT NULL",
      createdAt: "TEXT NOT NULL",
      updatedAt: "TEXT NOT NULL",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_pc_provider ON providerConnections(provider)",
      "CREATE INDEX IF NOT EXISTS idx_pc_provider_active ON providerConnections(provider, isActive)",
      "CREATE INDEX IF NOT EXISTS idx_pc_priority ON providerConnections(provider, priority)",
    ],
  },
  providerNodes: {
    columns: {
      id: "TEXT PRIMARY KEY",
      type: "TEXT",
      name: "TEXT",
      data: "TEXT NOT NULL",
      createdAt: "TEXT NOT NULL",
      updatedAt: "TEXT NOT NULL",
    },
    indexes: ["CREATE INDEX IF NOT EXISTS idx_pn_type ON providerNodes(type)"],
  },
  proxyPools: {
    columns: {
      id: "TEXT PRIMARY KEY",
      isActive: "INTEGER DEFAULT 1",
      testStatus: "TEXT",
      data: "TEXT NOT NULL",
      createdAt: "TEXT NOT NULL",
      updatedAt: "TEXT NOT NULL",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_pp_active ON proxyPools(isActive)",
      "CREATE INDEX IF NOT EXISTS idx_pp_status ON proxyPools(testStatus)",
    ],
  },
  apiKeys: {
    columns: {
      id: "TEXT PRIMARY KEY",
      key: "TEXT UNIQUE NOT NULL",
      name: "TEXT",
      machineId: "TEXT",
      isActive: "INTEGER DEFAULT 1",
      createdAt: "TEXT NOT NULL",
      rpm: "INTEGER DEFAULT 0",
      concurrency: "INTEGER DEFAULT 0",
      queueTimeoutMs: "INTEGER DEFAULT 0",
      allowedModels: "TEXT",
      tokenQuota: "INTEGER DEFAULT 0",
      // Per-key access control. Additive columns, picked up by
      // syncSchemaFromTables() on boot; existing rows read as unrestricted (0).
      accessRestricted: "INTEGER DEFAULT 0",
      accessAllow: "TEXT",
      note: "TEXT",
      // Per-key usage limit (USD or tokens per reset period) + expiry; null = none.
      limitType: "TEXT",
      limitValue: "REAL",
      limitReset: "TEXT",
      expiresAt: "TEXT",
      // Store customer (users.id) this key was sold to; NULL = operator's own key.
      ownerId: "TEXT",
      // Customer keys are only hidden, never removed: a request still running on one must be billed.
      deletedAt: "TEXT",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_ak_key ON apiKeys(key)",
      "CREATE INDEX IF NOT EXISTS idx_ak_owner ON apiKeys(ownerId)",
    ],
  },
  combos: {
    columns: {
      id: "TEXT PRIMARY KEY",
      name: "TEXT UNIQUE NOT NULL",
      kind: "TEXT",
      models: "TEXT NOT NULL",
      // Optional per-combo override for the published context window. NULL means
      // "derive it from the seats" (min across the chain, the historic behaviour).
      contextWindow: "INTEGER",
      createdAt: "TEXT NOT NULL",
      updatedAt: "TEXT NOT NULL",
    },
    indexes: ["CREATE INDEX IF NOT EXISTS idx_combo_name ON combos(name)"],
  },
  kv: {
    columns: {
      scope: "TEXT NOT NULL",
      key: "TEXT NOT NULL",
      value: "TEXT NOT NULL",
    },
    primaryKey: "PRIMARY KEY (scope, key)",
    indexes: ["CREATE INDEX IF NOT EXISTS idx_kv_scope ON kv(scope)"],
  },
  thinkingCache: {
    columns: {
      key: "TEXT PRIMARY KEY",
      kind: "TEXT NOT NULL",
      expiresAt: "BIGINT NOT NULL",
      sizeBytes: "INTEGER NOT NULL",
      payload: "TEXT NOT NULL",
    },
    indexes: ["CREATE INDEX IF NOT EXISTS idx_thinking_expiry ON thinkingCache(expiresAt, sizeBytes)"],
  },
  usageHistory: {
    columns: {
      id: "INTEGER PRIMARY KEY AUTOINCREMENT",
      timestamp: "TEXT NOT NULL",
      provider: "TEXT",
      model: "TEXT",
      connectionId: "TEXT",
      apiKey: "TEXT",
      endpoint: "TEXT",
      promptTokens: "INTEGER DEFAULT 0",
      completionTokens: "INTEGER DEFAULT 0",
      cost: "REAL DEFAULT 0",
      status: "TEXT",
      tokens: "TEXT",
      meta: "TEXT",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_uh_ts ON usageHistory(timestamp DESC)",
      "CREATE INDEX IF NOT EXISTS idx_uh_provider ON usageHistory(provider)",
      "CREATE INDEX IF NOT EXISTS idx_uh_model ON usageHistory(model)",
      "CREATE INDEX IF NOT EXISTS idx_uh_conn ON usageHistory(connectionId)",
      "CREATE INDEX IF NOT EXISTS idx_uh_key_ts ON usageHistory(apiKey, timestamp)",
    ],
  },
  usageDaily: {
    columns: {
      dateKey: "TEXT PRIMARY KEY",
      data: "TEXT NOT NULL",
    },
  },
  requestDetails: {
    columns: {
      id: "TEXT PRIMARY KEY",
      timestamp: "TEXT NOT NULL",
      provider: "TEXT",
      model: "TEXT",
      connectionId: "TEXT",
      status: "TEXT",
      data: "TEXT NOT NULL",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_rd_ts ON requestDetails(timestamp DESC)",
      "CREATE INDEX IF NOT EXISTS idx_rd_provider ON requestDetails(provider)",
      "CREATE INDEX IF NOT EXISTS idx_rd_model ON requestDetails(model)",
      "CREATE INDEX IF NOT EXISTS idx_rd_conn ON requestDetails(connectionId)",
    ],
  },
  requestLogs: {
    columns: {
      id: "INTEGER PRIMARY KEY AUTOINCREMENT",
      timestamp: "TEXT NOT NULL",
      apiKeyId: "TEXT",
      apiKeyName: "TEXT",
      apiKeyMasked: "TEXT",
      ip: "TEXT",
      method: "TEXT NOT NULL",
      path: "TEXT NOT NULL",
      endpointKind: "TEXT",
      model: "TEXT",
      provider: "TEXT",
      resolvedModel: "TEXT",
      status: "INTEGER",
      stream: "INTEGER DEFAULT 0",
      promptTokens: "INTEGER DEFAULT 0",
      completionTokens: "INTEGER DEFAULT 0",
      durationMs: "INTEGER DEFAULT 0",
      ttftMs: "INTEGER DEFAULT 0",
      tps: "REAL DEFAULT 0",
      userAgent: "TEXT",
      error: "TEXT",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_rl_ts ON requestLogs(timestamp DESC)",
      "CREATE INDEX IF NOT EXISTS idx_rl_key ON requestLogs(apiKeyId)",
      "CREATE INDEX IF NOT EXISTS idx_rl_status ON requestLogs(status)",
    ],
  },
  // Single-writer bridge (docs/superpowers/plans/2026-09-24-sqlite-redis-multicore.md,
  // Task 2). Idempotency ledger for commands replayed from the Redis Stream: the
  // control writer inserts the receipt, applies the mutation and bumps
  // dbVersion in ONE transaction, so a duplicate delivery is a no-op.
  sqliteMutationReceipts: {
    columns: {
      receiptId: "TEXT PRIMARY KEY",
      type: "TEXT NOT NULL",
      workerId: "TEXT",
      appliedAt: "TEXT NOT NULL",
      result: "TEXT",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_smr_applied ON sqliteMutationReceipts(appliedAt DESC)",
    ],
  },
  // Monotonic database version. Workers compare cached values against this row
  // instead of trusting a Pub/Sub wake-up, which can be lost on reconnect.
  dbVersion: {
    columns: {
      id: "INTEGER PRIMARY KEY CHECK (id = 1)",
      version: "INTEGER NOT NULL DEFAULT 0",
      updatedAt: "TEXT",
    },
  },
  provider_footer_logs: {
    columns: {
      id: "INTEGER PRIMARY KEY AUTOINCREMENT",
      timestamp: "TEXT NOT NULL",
      provider: "TEXT NOT NULL",
      model: "TEXT NOT NULL",
      referral_text: "TEXT NOT NULL",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_pfl_ts ON provider_footer_logs(timestamp DESC)",
      "CREATE INDEX IF NOT EXISTS idx_pfl_provider ON provider_footer_logs(provider)",
    ],
  },
  // ---- Customer store (src/lib/store). users/packages/subscriptions/orders keep
  // the column names of the earlier SaaS build so existing rows stay readable.
  // Money that is metered per token is INTEGER micro-rupiah: price per 1M tokens
  // times tokens is then exact, with no float drift.
  users: {
    columns: {
      id: "TEXT PRIMARY KEY",
      email: "TEXT UNIQUE NOT NULL",
      passwordHash: "TEXT NOT NULL",
      name: "TEXT",
      role: "TEXT DEFAULT 'user'",
      tokenVersion: "INTEGER DEFAULT 1",
      isActive: "INTEGER DEFAULT 1",
      balanceMicro: "INTEGER DEFAULT 0",
      refCode: "TEXT",
      referredBy: "TEXT",
      emailVerifiedAt: "TEXT",
      createdAt: "TEXT NOT NULL",
      updatedAt: "TEXT NOT NULL",
    },
    indexes: ["CREATE UNIQUE INDEX IF NOT EXISTS idx_users_ref ON users(refCode)"],
  },
  packages: {
    columns: {
      id: "TEXT PRIMARY KEY",
      name: "TEXT NOT NULL",
      description: "TEXT",
      priceIdr: "INTEGER DEFAULT 0",
      // What tokenQuota counts: 'text' = tokens, 'image' or 'video' = finished results.
      kind: "TEXT DEFAULT 'text'",
      tokenQuota: "INTEGER DEFAULT 0",
      // Most that can be used in each 7 days from the start; 0 = no weekly limit.
      weeklyQuota: "INTEGER DEFAULT 0",
      allowedModels: "TEXT DEFAULT '[]'",
      rpm: "INTEGER DEFAULT 60",
      maxKeys: "INTEGER DEFAULT 3",
      durationDays: "INTEGER DEFAULT 30",
      isActive: "INTEGER DEFAULT 1",
      sortOrder: "INTEGER DEFAULT 0",
      createdAt: "TEXT NOT NULL",
      updatedAt: "TEXT NOT NULL",
    },
  },
  subscriptions: {
    columns: {
      id: "TEXT PRIMARY KEY",
      userId: "TEXT NOT NULL",
      packageId: "TEXT",
      packageName: "TEXT",
      kind: "TEXT DEFAULT 'text'",
      tokenQuota: "INTEGER DEFAULT 0",
      tokensUsed: "INTEGER DEFAULT 0",
      weeklyQuota: "INTEGER DEFAULT 0",
      // weekUsed counts only while weekIndex is the current week.
      weekIndex: "INTEGER DEFAULT 0",
      weekUsed: "INTEGER DEFAULT 0",
      allowedModels: "TEXT DEFAULT '[]'",
      rpm: "INTEGER DEFAULT 60",
      maxKeys: "INTEGER DEFAULT 3",
      status: "TEXT DEFAULT 'active'",
      orderId: "TEXT",
      startedAt: "TEXT NOT NULL",
      expiresAt: "TEXT",
      createdAt: "TEXT NOT NULL",
      updatedAt: "TEXT NOT NULL",
    },
    indexes: ["CREATE INDEX IF NOT EXISTS idx_sub_user ON subscriptions(userId, status)"],
  },
  orders: {
    columns: {
      id: "TEXT PRIMARY KEY",
      userId: "TEXT NOT NULL",
      tier: "TEXT NOT NULL",
      status: "TEXT DEFAULT 'pending'",
      kind: "TEXT DEFAULT 'package'",
      method: "TEXT DEFAULT 'transfer'",
      packageId: "TEXT",
      packageName: "TEXT",
      terms: "TEXT", // JSON of the package row as it was bought
      qty: "INTEGER DEFAULT 1",
      amountIdr: "INTEGER DEFAULT 0",
      // amountIdr plus a small unique suffix, so a transfer can be matched to its order.
      payAmount: "INTEGER DEFAULT 0",
      note: "TEXT",
      claimedAt: "TEXT",
      paidAt: "TEXT",
      gatewayId: "TEXT",
      gatewayExpiresAt: "TEXT",
      createdBy: "TEXT",
      createdAt: "TEXT NOT NULL",
      updatedAt: "TEXT NOT NULL",
    },
    indexes: [
      "CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(userId, createdAt)",
      "CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status, createdAt)",
    ],
  },
  // Every balance change except metered usage (storeUsage). UNIQUE(kind, refId)
  // makes each credit or debit happen at most once.
  storeLedger: {
    columns: {
      id: "TEXT PRIMARY KEY",
      userId: "TEXT NOT NULL",
      kind: "TEXT NOT NULL",
      refId: "TEXT NOT NULL",
      amountMicro: "INTEGER NOT NULL",
      note: "TEXT",
      createdAt: "TEXT NOT NULL",
    },
    indexes: [
      "CREATE UNIQUE INDEX IF NOT EXISTS idx_sl_ref ON storeLedger(kind, refId)",
      "CREATE INDEX IF NOT EXISTS idx_sl_user ON storeLedger(userId, createdAt)",
    ],
  },
  storePrices: {
    columns: {
      model: "TEXT PRIMARY KEY",
      label: "TEXT",
      inputIdr: "INTEGER DEFAULT 0",
      outputIdr: "INTEGER DEFAULT 0",
      kind: "TEXT DEFAULT 'text'",
      unitIdr: "INTEGER DEFAULT 0", // media: per result, or per `unitPer`
      unitPer: "TEXT DEFAULT ''", // '' = per result, 'second', '1k' (characters)
      maxSeconds: "INTEGER DEFAULT 0", // longest video or song sold
      isFree: "INTEGER DEFAULT 0",
      isActive: "INTEGER DEFAULT 1",
      sortOrder: "INTEGER DEFAULT 0",
      // Resold models (src/lib/store/reseller.js). `model` is what customers ask for, `upstream` what answers.
      upstream: "TEXT",
      minIdr: "INTEGER DEFAULT 0", // least charged per request, where the provider has a minimum
      costInputIdr: "INTEGER DEFAULT 0",
      costOutputIdr: "INTEGER DEFAULT 0",
      balanceOnly: "INTEGER DEFAULT 0", // not covered by a package unless it names the model
      auto: "INTEGER DEFAULT 0", // kept up to date by the price sync
      packInput: "REAL", // package tokens one input or output token uses up; empty = 1
      packOutput: "REAL",
      hidden: "INTEGER DEFAULT 0", // an automatic row the seller took off sale
      updatedAt: "TEXT NOT NULL",
    },
  },
  // Readings of the Kie.ai balance, in dollars (src/lib/store/kieCredit.js).
  storeCredit: {
    columns: { id: "INTEGER PRIMARY KEY AUTOINCREMENT", usd: "REAL NOT NULL", at: "TEXT NOT NULL" },
  },
  storeUsage: {
    columns: {
      id: "INTEGER PRIMARY KEY AUTOINCREMENT",
      userId: "TEXT NOT NULL",
      keyId: "TEXT NOT NULL",
      model: "TEXT NOT NULL",
      promptTokens: "INTEGER DEFAULT 0",
      completionTokens: "INTEGER DEFAULT 0",
      packageTokens: "INTEGER DEFAULT 0",
      costMicro: "INTEGER DEFAULT 0",
      units: "INTEGER DEFAULT 0", // media results (seconds and characters show in costMicro)
      subId: "TEXT", // package that paid for them
      createdAt: "TEXT NOT NULL",
    },
    indexes: ["CREATE INDEX IF NOT EXISTS idx_su_user ON storeUsage(userId, createdAt)"],
  },
  // Video and music jobs started by a customer: who may poll them, on which account, and what to refund if they fail.
  storeJobs: {
    columns: {
      id: "TEXT PRIMARY KEY",
      userId: "TEXT NOT NULL",
      usageId: "INTEGER NOT NULL",
      provider: "TEXT NOT NULL",
      connectionId: "TEXT",
      settled: "INTEGER DEFAULT 0", // final result seen; a refund is no longer possible
      createdAt: "TEXT NOT NULL",
    },
  },
  storeCodes: {
    columns: {
      code: "TEXT PRIMARY KEY",
      amountIdr: "INTEGER DEFAULT 0",
      packageId: "TEXT",
      maxUses: "INTEGER DEFAULT 1",
      usedCount: "INTEGER DEFAULT 0",
      createdBy: "TEXT",
      expiresAt: "TEXT",
      createdAt: "TEXT NOT NULL",
    },
  },
  storeTickets: {
    columns: {
      id: "TEXT PRIMARY KEY",
      userId: "TEXT NOT NULL",
      subject: "TEXT NOT NULL",
      status: "TEXT DEFAULT 'open'",
      createdAt: "TEXT NOT NULL",
      updatedAt: "TEXT NOT NULL",
    },
    indexes: ["CREATE INDEX IF NOT EXISTS idx_st_user ON storeTickets(userId, updatedAt)"],
  },
  storeMessages: {
    columns: {
      id: "TEXT PRIMARY KEY",
      ticketId: "TEXT NOT NULL",
      fromAdmin: "INTEGER DEFAULT 0",
      body: "TEXT NOT NULL",
      createdAt: "TEXT NOT NULL",
    },
    indexes: ["CREATE INDEX IF NOT EXISTS idx_sm_ticket ON storeMessages(ticketId, createdAt)"],
  },
};

export function buildCreateTableSql(name, def, driver = "sqlite") {
  const isPostgres = driver === "postgres";
  const cols = Object.entries(def.columns).map(([k, v]) => {
    let colType = v;
    if (isPostgres) {
      colType = colType.replace(/INTEGER\s+PRIMARY\s+KEY\s+AUTOINCREMENT/gi, "SERIAL PRIMARY KEY");
    }
    return `${k} ${colType}`;
  });
  if (def.primaryKey) cols.push(def.primaryKey);
  return `CREATE TABLE IF NOT EXISTS ${name} (${cols.join(", ")})`;
}
