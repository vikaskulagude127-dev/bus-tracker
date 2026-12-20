import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { v4 as uuidv4 } from 'uuid';
import { getFirebaseClients } from '../config/firebase.js';
import { env } from '../config/env.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_LOCAL_DB_PATH = path.resolve(__dirname, '../data/local-db.json');

export const COLLECTIONS = [
  'users',
  'students',
  'drivers',
  'buses',
  'routes',
  'stops',
  'trips',
  'liveLocations',
  'attendance',
  'busPasses',
  'notifications',
  'complaints',
  'breakdowns',
  'replacementAssignments',
  'emergencyAlerts',
  'routeDeviations',
  'schedules',
  'transportReports',
];

function createEmptyStore() {
  const store = {};
  for (const col of COLLECTIONS) {
    store[col] = {};
  }
  return store;
}

class DataStore {
  constructor() {
    this.localPath = process.env.LOCAL_DB_PATH || DEFAULT_LOCAL_DB_PATH;
    this.cache = null;
  }

  get useFirestore() {
    const { firebaseEnabled, firestoreDb } = getFirebaseClients();
    return Boolean(firebaseEnabled && firestoreDb && env.dataStoreMode === 'firebase');
  }

  _loadLocal() {
    if (this.cache) return this.cache;
    try {
      if (fs.existsSync(this.localPath)) {
        const raw = fs.readFileSync(this.localPath, 'utf8');
        const parsed = JSON.parse(raw);
        const store = createEmptyStore();
        for (const col of COLLECTIONS) {
          store[col] = parsed[col] || {};
        }
        this.cache = store;
        return this.cache;
      }
    } catch (err) {
      console.warn('[CampusRide] Failed to read local-db.json, initializing fresh store:', err.message);
    }
    this.cache = createEmptyStore();
    this._saveLocal();
    return this.cache;
  }

  _saveLocal() {
    const dir = path.dirname(this.localPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmpPath = `${this.localPath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.cache, null, 2), 'utf8');
    fs.renameSync(tmpPath, this.localPath);
  }

  resetLocalStore(customPath) {
    if (customPath) this.localPath = customPath;
    this.cache = createEmptyStore();
    this._saveLocal();
  }

  reloadLocalStore() {
    this.cache = null;
    return this._loadLocal();
  }

  async list(collection, filterFn = null) {
    if (!COLLECTIONS.includes(collection)) {
      throw new Error(`Unknown collection: ${collection}`);
    }

    if (this.useFirestore) {
      const { firestoreDb } = getFirebaseClients();
      const snap = await firestoreDb.collection(collection).get();
      const rows = snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
      return filterFn ? rows.filter(filterFn) : rows;
    }

    const store = this._loadLocal();
    const rows = Object.values(store[collection]);
    return filterFn ? rows.filter(filterFn) : rows;
  }

  async query(collection, filters = {}) {
    return this.list(collection, (item) =>
      Object.entries(filters).every(([key, value]) => {
        if (value === undefined) return true;
        return item[key] === value;
      })
    );
  }

  async getById(collection, id) {
    if (!id) return null;
    if (!COLLECTIONS.includes(collection)) {
      throw new Error(`Unknown collection: ${collection}`);
    }

    if (this.useFirestore) {
      const { firestoreDb } = getFirebaseClients();
      const doc = await firestoreDb.collection(collection).doc(id).get();
      return doc.exists ? { id: doc.id, ...doc.data() } : null;
    }

    const store = this._loadLocal();
    return store[collection][id] || null;
  }

  async findOne(collection, filters = {}) {
    const matches = await this.query(collection, filters);
    return matches[0] || null;
  }

  async create(collection, data, customId = null) {
    if (!COLLECTIONS.includes(collection)) {
      throw new Error(`Unknown collection: ${collection}`);
    }
    const id = customId || data.id || uuidv4();
    const now = new Date().toISOString();
    const record = {
      ...data,
      id,
      createdAt: data.createdAt || now,
      updatedAt: now,
    };

    if (this.useFirestore) {
      const { firestoreDb } = getFirebaseClients();
      await firestoreDb.collection(collection).doc(id).set(record);
      return record;
    }

    const store = this._loadLocal();
    store[collection][id] = record;
    this._saveLocal();
    return record;
  }

  async set(collection, id, data, merge = true) {
    if (!COLLECTIONS.includes(collection)) {
      throw new Error(`Unknown collection: ${collection}`);
    }
    const now = new Date().toISOString();

    if (this.useFirestore) {
      const { firestoreDb } = getFirebaseClients();
      const existing = merge ? await this.getById(collection, id) : null;
      const record = {
        ...(existing || {}),
        ...data,
        id,
        createdAt: existing?.createdAt || data.createdAt || now,
        updatedAt: now,
      };
      await firestoreDb.collection(collection).doc(id).set(record, { merge });
      return record;
    }

    const store = this._loadLocal();
    const existing = merge ? store[collection][id] : null;
    const record = {
      ...(existing || {}),
      ...data,
      id,
      createdAt: existing?.createdAt || data.createdAt || now,
      updatedAt: now,
    };
    store[collection][id] = record;
    this._saveLocal();
    return record;
  }

  async update(collection, id, patch) {
    const existing = await this.getById(collection, id);
    if (!existing) return null;
    return this.set(collection, id, { ...existing, ...patch }, false);
  }

  async remove(collection, id) {
    if (!COLLECTIONS.includes(collection)) {
      throw new Error(`Unknown collection: ${collection}`);
    }

    if (this.useFirestore) {
      const { firestoreDb } = getFirebaseClients();
      await firestoreDb.collection(collection).doc(id).delete();
      return true;
    }

    const store = this._loadLocal();
    if (!store[collection][id]) return false;
    delete store[collection][id];
    this._saveLocal();
    return true;
  }
}

export const db = new DataStore();
