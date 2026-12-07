// Adaptador: expõe a API do better-sqlite3 (usada pelo servidor) sobre o sql.js (SQLite compilado para JavaScript).
import initSqlJs from 'sql.js/dist/sql-asm.js';

function normalize(v) {
  if (v === undefined) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'bigint') return Number(v);
  return v;
}

function bindParams(args) {
  if (args.length === 1 && args[0] && typeof args[0] === 'object' && !Array.isArray(args[0]) && !(args[0] instanceof Uint8Array)) {
    const o = {};
    for (const [k, v] of Object.entries(args[0])) { o['@' + k] = normalize(v); o[':' + k] = normalize(v); o['$' + k] = normalize(v); }
    return o;
  }
  return args.flat().map(normalize);
}

function mapError(e) {
  const m = String(e?.message || e);
  const err = new Error(m);
  if (/UNIQUE constraint failed/.test(m)) err.code = 'SQLITE_CONSTRAINT_UNIQUE';
  else if (/constraint failed|não podem|não pode/i.test(m)) err.code = 'SQLITE_CONSTRAINT';
  return err;
}

class Statement {
  constructor(db, sql) { this.db = db; this.sql = sql; }
  _exec(args, fn) {
    let st;
    try {
      st = this.db.raw.prepare(this.sql);
      const p = bindParams(args);
      // sql.js rejeita chaves não usadas no SQL: mantém apenas as presentes.
      if (!Array.isArray(p)) for (const k of Object.keys(p)) if (!this.sql.includes(k)) delete p[k];
      st.bind(p);
      return fn(st);
    } catch (e) {
      throw mapError(e);
    } finally {
      st?.free();
    }
  }
  get(...args) { return this._exec(args, (st) => (st.step() ? st.getAsObject() : undefined)); }
  all(...args) {
    return this._exec(args, (st) => { const out = []; while (st.step()) out.push(st.getAsObject()); return out; });
  }
  run(...args) {
    return this._exec(args, (st) => {
      st.step();
      const changes = this.db.raw.getRowsModified();
      const r = this.db.raw.exec('SELECT last_insert_rowid() AS id');
      return { changes, lastInsertRowid: r[0]?.values[0][0] ?? 0 };
    });
  }
}

export class Database {
  constructor(raw) { this.raw = raw; this.depth = 0; this.onChange = null; }
  static async open(bytes) {
    const SQL = await initSqlJs();
    const db = new Database(bytes ? new SQL.Database(bytes) : new SQL.Database());
    db.exec('PRAGMA foreign_keys = ON');
    return db;
  }
  prepare(sql) { return new Statement(this, sql); }
  exec(sql) { try { this.raw.exec(sql); } catch (e) { throw mapError(e); } return this; }
  pragma(s, opts) {
    const r = this.raw.exec(`PRAGMA ${s}`);
    if (opts?.simple) return r[0]?.values[0][0];
    return r[0] ? r[0].values.map((v) => Object.fromEntries(r[0].columns.map((c, i) => [c, v[i]]))) : [];
  }
  transaction(fn) {
    return (...args) => {
      const sp = `sp${this.depth}`;
      this.raw.exec(this.depth === 0 ? 'BEGIN' : `SAVEPOINT ${sp}`);
      this.depth++;
      try {
        const r = fn(...args);
        this.depth--;
        this.raw.exec(this.depth === 0 ? 'COMMIT' : `RELEASE ${sp}`);
        return r;
      } catch (e) {
        this.depth--;
        this.raw.exec(this.depth === 0 ? 'ROLLBACK' : `ROLLBACK TO ${sp}; RELEASE ${sp}`);
        throw e;
      }
    };
  }
  exportBytes() {
    const b = this.raw.export();
    this.raw.exec('PRAGMA foreign_keys = ON');
    return b;
  }
  async backup() { return this.exportBytes(); }
}
