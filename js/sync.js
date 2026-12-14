import { SUBJECTS } from './storage.js';

const SYNC_STORAGE_KEY = 'fokusz_ora_v1_sync';

export const DEFAULT_SUPABASE_URL = 'https://apckmuynuponvplkovmn.supabase.co';
export const DEFAULT_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_OYifeGf342aN12I_nsOJ8g_3EYquqml';

// Hordozható, tiszta JS SHA-256 implementáció (HTTP helyi Wi-Fi IP-n is működik, ahol a crypto.subtle nem elérhető)
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
]);

function rotr(n, x) {
  return (x >>> n) | (x << (32 - n));
}

export function sha256Hex(input) {
  const bytes = new TextEncoder().encode(String(input));
  const bitLen = bytes.length * 8;

  const totalLen = (((bytes.length + 9 + 63) >> 6) << 6);
  const padded = new Uint8Array(totalLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;

  const view = new DataView(padded.buffer);
  view.setUint32(totalLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(totalLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);

  for (let offset = 0; offset < totalLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(7, w[i - 15]) ^ rotr(18, w[i - 15]) ^ (w[i - 15] >>> 3);
      const s1 = rotr(17, w[i - 2]) ^ rotr(19, w[i - 2]) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((v) => v.toString(16).padStart(8, '0'))
    .join('');
}

export function deriveSyncKey(syncCode) {
  const clean = String(syncCode || '').trim();
  if (!clean) return '';
  return `fkz_${sha256Hex(`fokusz-ora-v1:${clean}`)}`;
}

export function normalizeSupabaseUrl(rawUrl) {
  let clean = String(rawUrl || '').trim();
  if (!clean) return '';
  clean = clean.replace(/\/+$/, '');
  clean = clean.replace(/\/rest\/v1$/i, '');
  return clean;
}

function createZeroTotals() {
  const obj = {};
  for (const s of SUBJECTS) {
    obj[s.id] = 0;
  }
  return obj;
}

function sanitizeTotalsMap(raw) {
  const out = createZeroTotals();
  if (!raw || typeof raw !== 'object') return out;
  for (const s of SUBJECTS) {
    const val = Number(raw[s.id]);
    out[s.id] = Number.isFinite(val) && val >= 0 ? Math.floor(val) : 0;
  }
  return out;
}

function sumTotals(totals) {
  return SUBJECTS.reduce((acc, s) => acc + (Number(totals?.[s.id]) || 0), 0);
}

function totalsEqual(a, b) {
  return SUBJECTS.every((s) => (Number(a?.[s.id]) || 0) === (Number(b?.[s.id]) || 0));
}

function encodeBase64UrlUtf8(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (const b of bytes) {
    binary += String.fromCharCode(b);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function decodeBase64UrlUtf8(b64url) {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(padLen));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function createPairingHash({ supabaseUrl, supabaseAnonKey, syncCode }) {
  const payload = JSON.stringify({
    u: normalizeSupabaseUrl(supabaseUrl),
    k: String(supabaseAnonKey || '').trim(),
    c: String(syncCode || '').trim()
  });
  return `#pair=${encodeBase64UrlUtf8(payload)}`;
}

export function parsePairingHash(hashStr) {
  if (!hashStr || typeof hashStr !== 'string' || !hashStr.startsWith('#pair=')) {
    return null;
  }
  try {
    const encoded = hashStr.slice('#pair='.length).trim();
    if (!encoded) return null;
    const decoded = JSON.parse(decodeBase64UrlUtf8(encoded));
    const supabaseUrl = normalizeSupabaseUrl(decoded?.u);
    const supabaseAnonKey = String(decoded?.k || '').trim();
    const syncCode = String(decoded?.c || '').trim();
    if (!supabaseUrl || !supabaseAnonKey || !syncCode) return null;
    return { supabaseUrl, supabaseAnonKey, syncCode };
  } catch {
    return null;
  }
}

function createDefaultSyncConfig() {
  return {
    enabled: false,
    supabaseUrl: DEFAULT_SUPABASE_URL,
    supabaseAnonKey: DEFAULT_SUPABASE_PUBLISHABLE_KEY,
    syncCode: '',
    lastSyncedKeyHash: '',
    lastSyncedAt: null,
    pendingDeltas: createZeroTotals(),
    pendingForceSet: null
  };
}

export class SubjectCloudSync {
  constructor({
    fetchFn = (...args) => fetch(...args),
    onStatusChange = () => {},
    onTotalsUpdated = () => {}
  } = {}) {
    this.fetchFn = fetchFn;
    this.onStatusChange = onStatusChange;
    this.onTotalsUpdated = onTotalsUpdated;
    this.config = this._loadConfig();
    this.status = this.isConfigured() ? 'idle' : 'disabled'; // 'disabled' | 'idle' | 'syncing' | 'synced' | 'offline_pending' | 'error'
    this.lastError = '';
    this._syncInFlight = null;
  }

  isConfigured() {
    return Boolean(
      this.config.enabled &&
        this.config.supabaseUrl &&
        this.config.supabaseAnonKey &&
        this.config.syncCode
    );
  }

  getPublicConfig() {
    return {
      enabled: this.config.enabled,
      supabaseUrl: this.config.supabaseUrl,
      supabaseAnonKey: this.config.supabaseAnonKey,
      syncCode: this.config.syncCode,
      lastSyncedAt: this.config.lastSyncedAt,
      pendingSecondsTotal: sumTotals(this.config.pendingDeltas),
      hasPendingForceSet: Boolean(this.config.pendingForceSet),
      status: this.status,
      lastError: this.lastError
    };
  }

  async configureAndConnect(
    { supabaseUrl, supabaseAnonKey, syncCode },
    currentLocalTotals,
    resolveConflictFn = async () => 'merge'
  ) {
    const cleanUrl = normalizeSupabaseUrl(supabaseUrl);
    const cleanKey = String(supabaseAnonKey || '').trim();
    const cleanCode = String(syncCode || '').trim();

    if (!cleanUrl || !/^https?:\/\//i.test(cleanUrl)) {
      throw new Error('Adj meg egy érvényes Supabase Project URL-t (pl. https://xyz.supabase.co)!');
    }
    if (!cleanKey || cleanKey.length < 15) {
      throw new Error('Adj meg egy érvényes Supabase Anon / Publishable kulcsot!');
    }
    if (cleanCode.length < 4) {
      throw new Error('A titkos szinkronkód legalább 4 karakter hosszú legyen!');
    }

    const keyHash = deriveSyncKey(cleanCode);
    const localTotals = sanitizeTotalsMap(currentLocalTotals);

    this._setStatus('syncing', '');

    let remote;
    try {
      remote = await this._callRpc(cleanUrl, cleanKey, 'get_study_totals', {
        p_sync_key: keyHash
      });
    } catch (err) {
      this._setStatus('error', err.message);
      throw err;
    }

    const isSameKeyAsBefore = this.config.lastSyncedKeyHash === keyHash;
    let finalTotals = sanitizeTotalsMap(remote);

    try {
      if (isSameKeyAsBefore) {
        // Már korábban csatlakoztatott kulcs: csak az esetleges függő deltákat küldjük fel
        this.config.supabaseUrl = cleanUrl;
        this.config.supabaseAnonKey = cleanKey;
        this.config.syncCode = cleanCode;
        this.config.enabled = true;
        this._saveConfig();
        return await this.syncNow();
      }

      if (!remote.exists) {
        // Még nem létezik sor a felhőben -> feltöltjük a jelenlegi helyi tantárgyi időket
        const created = await this._callRpc(cleanUrl, cleanKey, 'set_study_totals', {
          p_sync_key: keyHash,
          p_szoft: localTotals.szoftvertechnologia,
          p_mi: localTotals.mesterseges_intelligencia,
          p_adat: localTotals.adatbazisok,
          p_szam: localTotals.szamitaselmelet
        });
        finalTotals = sanitizeTotalsMap(created);
      } else {
        const remoteTotals = sanitizeTotalsMap(remote);
        const localSum = sumTotals(localTotals);

        if (localSum === 0 || totalsEqual(localTotals, remoteTotals)) {
          finalTotals = remoteTotals;
        } else {
          // Mindkét helyen van eltérő, nem nulla tanulási idő -> megkérdezzük a feloldási módot
          const decision = await resolveConflictFn({
            localTotals,
            remoteTotals
          });

          if (decision === 'merge') {
            const merged = await this._callRpc(cleanUrl, cleanKey, 'sync_study_deltas', {
              p_sync_key: keyHash,
              p_szoft: localTotals.szoftvertechnologia,
              p_mi: localTotals.mesterseges_intelligencia,
              p_adat: localTotals.adatbazisok,
              p_szam: localTotals.szamitaselmelet
            });
            finalTotals = sanitizeTotalsMap(merged);
          } else {
            finalTotals = remoteTotals;
          }
        }
      }

      this.config = {
        enabled: true,
        supabaseUrl: cleanUrl,
        supabaseAnonKey: cleanKey,
        syncCode: cleanCode,
        lastSyncedKeyHash: keyHash,
        lastSyncedAt: new Date().toISOString(),
        pendingDeltas: createZeroTotals(),
        pendingForceSet: null
      };
      this._saveConfig();
      this.onTotalsUpdated(finalTotals);
      this._setStatus('synced', '');
      return finalTotals;
    } catch (err) {
      this._setStatus('error', err.message);
      throw err;
    }
  }

  disconnect() {
    this.config = {
      ...createDefaultSyncConfig(),
      supabaseUrl: this.config.supabaseUrl || DEFAULT_SUPABASE_URL,
      supabaseAnonKey: this.config.supabaseAnonKey || DEFAULT_SUPABASE_PUBLISHABLE_KEY,
      syncCode: ''
    };
    this._saveConfig();
    this._setStatus('disabled', '');
  }

  async recordDeltaAndSync(subjectId, addedSeconds) {
    if (!this.isConfigured()) return null;
    const sec = Math.max(0, Math.floor(Number(addedSeconds) || 0));
    if (sec <= 0) return null;

    if (Object.prototype.hasOwnProperty.call(this.config.pendingDeltas, subjectId)) {
      this.config.pendingDeltas[subjectId] += sec;
    }
    this._saveConfig();
    return this.syncNow();
  }

  async pushExactTotals(exactTotals) {
    if (!this.isConfigured()) return null;
    const cleanTotals = sanitizeTotalsMap(exactTotals);
    this.config.pendingDeltas = createZeroTotals();
    this.config.pendingForceSet = cleanTotals;
    this._saveConfig();
    return this.syncNow();
  }

  async syncNow() {
    if (!this.isConfigured()) return null;
    if (this._syncInFlight) return this._syncInFlight;

    this._syncInFlight = this._performSyncInternal().finally(() => {
      this._syncInFlight = null;
    });
    return this._syncInFlight;
  }

  async _performSyncInternal() {
    const { supabaseUrl, supabaseAnonKey, syncCode } = this.config;
    const keyHash = deriveSyncKey(syncCode);
    this._setStatus('syncing', '');

    try {
      let remoteResult;

      if (this.config.pendingForceSet) {
        const target = sanitizeTotalsMap(this.config.pendingForceSet);
        remoteResult = await this._callRpc(supabaseUrl, supabaseAnonKey, 'set_study_totals', {
          p_sync_key: keyHash,
          p_szoft: target.szoftvertechnologia,
          p_mi: target.mesterseges_intelligencia,
          p_adat: target.adatbazisok,
          p_szam: target.szamitaselmelet
        });
        this.config.pendingForceSet = null;
      } else {
        const snapshotDeltas = { ...this.config.pendingDeltas };
        const deltaSum = sumTotals(snapshotDeltas);

        if (deltaSum > 0) {
          remoteResult = await this._callRpc(supabaseUrl, supabaseAnonKey, 'sync_study_deltas', {
            p_sync_key: keyHash,
            p_szoft: snapshotDeltas.szoftvertechnologia,
            p_mi: snapshotDeltas.mesterseges_intelligencia,
            p_adat: snapshotDeltas.adatbazisok,
            p_szam: snapshotDeltas.szamitaselmelet
          });

          // Csak a ténylegesen elküldött másodperceket vonjuk le (ha közben újabb idő adódott volna hozzá)
          for (const s of SUBJECTS) {
            this.config.pendingDeltas[s.id] = Math.max(
              0,
              (this.config.pendingDeltas[s.id] || 0) - (snapshotDeltas[s.id] || 0)
            );
          }
        } else {
          remoteResult = await this._callRpc(supabaseUrl, supabaseAnonKey, 'get_study_totals', {
            p_sync_key: keyHash
          });
        }
      }

      const authoritative = sanitizeTotalsMap(remoteResult);
      const effectiveLocal = createZeroTotals();
      for (const s of SUBJECTS) {
        effectiveLocal[s.id] = authoritative[s.id] + (this.config.pendingDeltas[s.id] || 0);
      }

      this.config.lastSyncedKeyHash = keyHash;
      this.config.lastSyncedAt = new Date().toISOString();
      this._saveConfig();

      this.onTotalsUpdated(effectiveLocal);
      this._setStatus('synced', '');
      return effectiveLocal;
    } catch (err) {
      const hasPending =
        sumTotals(this.config.pendingDeltas) > 0 || Boolean(this.config.pendingForceSet);
      this._setStatus(hasPending ? 'offline_pending' : 'error', err.message || 'Hálózati hiba');
      return null;
    }
  }

  async _callRpc(baseUrl, apiKey, fnName, bodyObj) {
    const endpoint = `${baseUrl}/rest/v1/rpc/${fnName}`;
    let res;
    try {
      res = await this.fetchFn(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: apiKey,
          Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify(bodyObj)
      });
    } catch {
      throw new Error('Nem sikerült elérni a Supabase szervert (ellenőrizd az internetkapcsolatot és az URL-t).');
    }

    if (!res.ok) {
      let errDetail = '';
      try {
        const errJson = await res.json();
        errDetail = errJson?.message || errJson?.error || '';
        if (errJson?.code === 'PGRST202' || /function .* does not exist/i.test(errDetail)) {
          throw new Error(
            'A Supabase projektben még nincs lefuttatva a supabase_setup.sql szkript! Futtasd le a Supabase SQL Editorban.'
          );
        }
      } catch (innerErr) {
        if (innerErr.message.includes('supabase_setup.sql')) {
          throw innerErr;
        }
      }
      if (res.status === 401 || res.status === 403) {
        throw new Error('Érvénytelen Supabase Anon / Publishable API kulcs (401/403).');
      }
      throw new Error(
        `Supabase hiba (${res.status})${errDetail ? `: ${errDetail}` : ''}`
      );
    }

    return res.json();
  }

  _setStatus(status, errorMsg) {
    this.status = status;
    this.lastError = errorMsg || '';
    this.onStatusChange(this.getPublicConfig());
  }

  _loadConfig() {
    try {
      const raw = localStorage.getItem(SYNC_STORAGE_KEY);
      if (!raw) return createDefaultSyncConfig();
      const parsed = JSON.parse(raw);
      return {
        enabled: Boolean(parsed?.enabled),
        supabaseUrl: normalizeSupabaseUrl(parsed?.supabaseUrl) || DEFAULT_SUPABASE_URL,
        supabaseAnonKey:
          String(parsed?.supabaseAnonKey || '').trim() || DEFAULT_SUPABASE_PUBLISHABLE_KEY,
        syncCode: String(parsed?.syncCode || '').trim(),
        lastSyncedKeyHash: String(parsed?.lastSyncedKeyHash || ''),
        lastSyncedAt: typeof parsed?.lastSyncedAt === 'string' ? parsed.lastSyncedAt : null,
        pendingDeltas: sanitizeTotalsMap(parsed?.pendingDeltas),
        pendingForceSet: parsed?.pendingForceSet
          ? sanitizeTotalsMap(parsed.pendingForceSet)
          : null
      };
    } catch {
      return createDefaultSyncConfig();
    }
  }

  _saveConfig() {
    try {
      localStorage.setItem(SYNC_STORAGE_KEY, JSON.stringify(this.config));
    } catch (err) {
      console.error('Nem sikerült menteni a szinkron konfigurációt:', err);
    }
  }
}
