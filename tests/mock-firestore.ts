/**
 * Transactional in-memory Cloud Firestore test double used strictly by tests/run-all.ts.
 * Implements optimistic-concurrency transactions (all concurrent runs serialize cleanly
 * and retry on conflicting reads/writes just like real Cloud Firestore), batch writes,
 * single-field equality queries, orderBy, and limit.
 *
 * Production code in src/ NEVER imports this file.
 */
import crypto from "node:crypto";
import type { Firestore } from "firebase-admin/firestore";

type DocMap = Map<string, Record<string, unknown>>;

function deepClone<T>(val: T): T {
  return structuredClone(val);
}

export function createInMemoryFirestore(): Firestore {
  const store: DocMap = new Map();
  let version = 0;

  // Mutex chain ensures true serializable optimistic commit behavior in unit/race tests
  let commitQueue: Promise<unknown> = Promise.resolve();

  const makeSnap = (path: string, data: Record<string, unknown> | undefined) => ({
    id: path.split("/").pop() || "",
    ref: makeDocRef(path),
    exists: data !== undefined,
    data: () => (data !== undefined ? deepClone(data) : undefined),
  });

  const makeDocRef = (path: string) => ({
    id: path.split("/").pop() || "",
    path,
    async get() {
      return makeSnap(path, store.get(path));
    },
    async set(data: Record<string, unknown>, opts?: { merge?: boolean }) {
      if (opts?.merge && store.has(path)) {
        store.set(path, { ...store.get(path)!, ...deepClone(data) });
      } else {
        store.set(path, deepClone(data));
      }
      version++;
    },
    async update(patch: Record<string, unknown>) {
      const existing = store.get(path);
      if (!existing) throw new Error(`NOT_FOUND: ${path}`);
      store.set(path, { ...existing, ...deepClone(patch) });
      version++;
    },
    async delete() {
      store.delete(path);
      version++;
    },
    collection(name: string) {
      return makeCollectionRef(`${path}/${name}`);
    },
  });

  const makeQuery = (
    colPath: string,
    filters: Array<{ field: string; value: unknown }> = [],
    order?: { field: string; dir: "asc" | "desc" },
    lim?: number
  ) => {
    const prefix = `${colPath}/`;
    const runQuery = () => {
      let entries: Array<{ path: string; data: Record<string, unknown> }> = [];
      for (const [k, v] of store.entries()) {
        if (!k.startsWith(prefix)) continue;
        const remainder = k.slice(prefix.length);
        if (remainder.includes("/")) continue; // direct children only
        if (filters.every((f) => v[f.field] === f.value)) {
          entries.push({ path: k, data: v });
        }
      }
      if (order) {
        entries.sort((a, b) => {
          const av = String(a.data[order.field] ?? "");
          const bv = String(b.data[order.field] ?? "");
          return order.dir === "desc" ? bv.localeCompare(av) : av.localeCompare(bv);
        });
      }
      if (typeof lim === "number") {
        entries = entries.slice(0, lim);
      }
      const docs = entries.map((e) => makeSnap(e.path, e.data));
      return {
        docs,
        size: docs.length,
        empty: docs.length === 0,
      };
    };

    return {
      _colPath: colPath,
      _run: runQuery,
      where(field: string, op: string, value: unknown) {
        if (op !== "==") throw new Error(`Unsupported test op: ${op}`);
        return makeQuery(colPath, [...filters, { field, value }], order, lim);
      },
      orderBy(field: string, dir: "asc" | "desc" = "asc") {
        return makeQuery(colPath, filters, { field, dir }, lim);
      },
      limit(n: number) {
        return makeQuery(colPath, filters, order, n);
      },
      async get() {
        return runQuery();
      },
    };
  };

  const makeCollectionRef = (colPath: string) => {
    const base = makeQuery(colPath);
    return {
      ...base,
      doc(id?: string) {
        const docId = id || crypto.randomBytes(10).toString("hex");
        return makeDocRef(`${colPath}/${docId}`);
      },
    };
  };

  const db = {
    collection(name: string) {
      return makeCollectionRef(name);
    },
    batch() {
      const ops: Array<() => void> = [];
      return {
        set(ref: { path: string }, data: Record<string, unknown>) {
          ops.push(() => {
            store.set(ref.path, deepClone(data));
          });
        },
        update(ref: { path: string }, patch: Record<string, unknown>) {
          ops.push(() => {
            const cur = store.get(ref.path);
            if (!cur) throw new Error(`NOT_FOUND: ${ref.path}`);
            store.set(ref.path, { ...cur, ...deepClone(patch) });
          });
        },
        delete(ref: { path: string }) {
          ops.push(() => {
            store.delete(ref.path);
          });
        },
        async commit() {
          for (const op of ops) op();
          version++;
        },
      };
    },
    async runTransaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
      const runAttempt = async (): Promise<T> => {
        const maxRetries = 25;
        for (let attempt = 0; attempt < maxRetries; attempt++) {
          const startVersion = version;
          const staged = new Map<string, Record<string, unknown> | null>();
          const tx = {
            async get(target: { path?: string; _run?: () => unknown }) {
              if (typeof target._run === "function") {
                return target._run();
              }
              const p = target.path!;
              const val = staged.has(p) ? staged.get(p) ?? undefined : store.get(p);
              return makeSnap(p, val);
            },
            set(ref: { path: string }, data: Record<string, unknown>) {
              staged.set(ref.path, deepClone(data));
            },
            update(ref: { path: string }, patch: Record<string, unknown>) {
              const cur = staged.has(ref.path)
                ? staged.get(ref.path) ?? undefined
                : store.get(ref.path);
              if (!cur) throw new Error(`NOT_FOUND: ${ref.path}`);
              staged.set(ref.path, { ...cur, ...deepClone(patch) });
            },
            delete(ref: { path: string }) {
              staged.set(ref.path, null);
            },
          };

          const result = await fn(tx);

          // Serialize commit check to mimic Firestore optimistic concurrency abort/retry
          let conflicted = false;
          const commitPromise = commitQueue.then(() => {
            if (version !== startVersion) {
              conflicted = true;
              return;
            }
            for (const [k, v] of staged.entries()) {
              if (v === null) store.delete(k);
              else store.set(k, v);
            }
            if (staged.size > 0) version++;
          });
          commitQueue = commitPromise.catch(() => undefined);
          await commitPromise;

          if (!conflicted) return result;
        }
        throw new Error("Transaction aborted after max retries");
      };

      return runAttempt();
    },
  };

  return db as unknown as Firestore;
}
