import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import {
  initialSiteSettings,
  initialProfile,
  initialDivisions,
  initialPeriods,
  initialMembers,
  initialWorkPrograms,
  initialActivities,
  initialActivityRegistrations,
  initialMemberRegistrations,
  initialNews,
  initialGallery,
  initialDiklatsarEvents,
  initialAchievements,
  initialAlumni,
  initialAuditLogs,
  initialNotifications
} from '../data/initialData';
import { stripPrototypeKeys } from '../utils/sanitize';

// Lightweight IndexedDB helper for unlimited client-side persistence
const IDB_NAME = 'mapakti_db';
const IDB_STORE = 'collections';
const SYNC_CHANNEL_NAME = 'mapakti_data_sync';
const SYNC_PING_KEY = 'mapakti_sync_ping';

const COLLECTION_DEFAULTS = {
  settings: initialSiteSettings,
  profile: initialProfile,
  divisions: initialDivisions,
  periods: initialPeriods,
  members: initialMembers,
  programs: initialWorkPrograms,
  activities: initialActivities,
  act_regs: initialActivityRegistrations,
  mem_regs: initialMemberRegistrations,
  news: initialNews,
  gallery: initialGallery,
  diklatsar: initialDiklatsarEvents,
  achievements: initialAchievements,
  alumni: initialAlumni,
  audit_logs: initialAuditLogs,
  notifications: initialNotifications
};

const COLLECTION_KEYS = Object.keys(COLLECTION_DEFAULTS);
const SEED_MEMBER_PHOTO_MAP = new Map(initialMembers.map((m) => [m.id, m.photoUrl]));
const DEFAULT_FALLBACK_PHOTO =
  'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=600&q=80';

let idbPromise = null;
function getDb() {
  if (!idbPromise) {
    idbPromise = new Promise((resolve) => {
      if (typeof window === 'undefined' || !window.indexedDB) return resolve(null);
      try {
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) {
            db.createObjectStore(IDB_STORE);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch (e) {
        resolve(null);
      }
    });
  }
  return idbPromise;
}

const idbGet = async (key) => {
  try {
    const db = await getDb();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const store = tx.objectStore(IDB_STORE);
        const req = store.get(key);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (e) {
        resolve(null);
      }
    });
  } catch (e) {
    return null;
  }
};

const idbSet = async (key, val) => {
  try {
    const db = await getDb();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        const store = tx.objectStore(IDB_STORE);
        store.put(val, key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (e) {
        resolve(false);
      }
    });
  } catch (e) {
    return false;
  }
};

const idbDelete = async (key) => {
  try {
    const db = await getDb();
    if (!db) return false;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        const store = tx.objectStore(IDB_STORE);
        store.delete(key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => resolve(false);
      } catch (e) {
        resolve(false);
      }
    });
  } catch (e) {
    return false;
  }
};

const getPendingSyncFlag = (key) => {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(`mapakti_${key}_pending_sync`) === 'true';
  } catch (e) {
    return false;
  }
};

const setPendingSyncFlag = (key, updatedAt) => {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(`mapakti_${key}_pending_sync`, 'true');
    localStorage.setItem(`mapakti_${key}_updated_at`, String(updatedAt || Date.now()));
  } catch (e) {}
};

const clearPendingSyncFlag = (key) => {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(`mapakti_${key}_pending_sync`);
  } catch (e) {}
};

// Normalize collections non-destructively so missing schema keys get safe defaults
// without discarding valid user additions/deletions (e.g. heroSlides or divisions count != 3)
const normalizeCollection = (key, raw, fallback) => {
  if (raw === null || raw === undefined) return fallback;

  if (key === 'divisions') {
    if (!Array.isArray(raw) || raw.length === 0) return fallback;
    return raw;
  }

  if (key === 'settings') {
    if (typeof raw !== 'object' || Array.isArray(raw)) return fallback;
    const next = {
      ...fallback,
      ...raw,
      socialMedia: {
        ...(fallback.socialMedia || {}),
        ...(raw.socialMedia || {})
      },
      stats: {
        ...(fallback.stats || {}),
        ...(raw.stats || {})
      }
    };

    if (!Array.isArray(raw.heroSlides) || raw.heroSlides.length === 0) {
      next.heroSlides = fallback.heroSlides;
    }

    if (!next.adminAccount || typeof next.adminAccount !== 'object') {
      next.adminAccount = fallback.adminAccount;
    } else {
      // Never retain plaintext password or hash in client state/storage
      next.adminAccount = {
        email: next.adminAccount.email || '',
        isCustom: Boolean(next.adminAccount.isCustom),
        updatedAt: next.adminAccount.updatedAt || 'Bawaan Sistem'
      };
    }
    return next;
  }

  if (key === 'profile') {
    if (typeof raw !== 'object' || Array.isArray(raw)) return fallback;
    const next = { ...fallback, ...raw };
    if (!Array.isArray(raw.codeOfEthics) || raw.codeOfEthics.length === 0) {
      next.codeOfEthics = fallback.codeOfEthics;
    }
    if (!raw.ethicsPreamble) next.ethicsPreamble = fallback.ethicsPreamble;
    if (!raw.ethicsTitle) next.ethicsTitle = fallback.ethicsTitle;
    if (!raw.ethicsRatification) next.ethicsRatification = fallback.ethicsRatification;
    if (!raw.headerBadge) next.headerBadge = fallback.headerBadge;
    if (!raw.title) next.title = fallback.title;
    if (!raw.subtitle) next.subtitle = fallback.subtitle;
    if (!raw.historyBadge) next.historyBadge = fallback.historyBadge;
    if (!raw.historyHeadline) next.historyHeadline = fallback.historyHeadline;
    if (!raw.historyShortDesc) next.historyShortDesc = fallback.historyShortDesc;
    if (!raw.establishedYear) next.establishedYear = fallback.establishedYear;
    if (!raw.campusBase) next.campusBase = fallback.campusBase;
    return next;
  }

  if (key === 'members' && Array.isArray(raw)) {
    return raw.map((m) => {
      let status = m.membershipStatus || 'Anggota Tetap';
      if (status.includes('Muda') || status.includes('AM')) status = 'Anggota Muda';
      else if (status.includes('Luar') || status.includes('ALB')) status = 'Anggota Luar Biasa';
      else status = 'Anggota Tetap';

      let photo = m.photoUrl;
      if (m.id && SEED_MEMBER_PHOTO_MAP.has(m.id) && m.id !== 'mem-1') {
        const seedPhoto = SEED_MEMBER_PHOTO_MAP.get(m.id);
        if (!photo || photo === DEFAULT_FALLBACK_PHOTO) {
          photo = seedPhoto;
        }
      }

      return {
        ...m,
        membershipStatus: status,
        photoUrl: photo || DEFAULT_FALLBACK_PHOTO
      };
    });
  }

  return raw;
};

const DataContext = createContext(null);

export const DataProvider = ({ children }) => {
  const tabIdRef = useRef(`tab-${Math.random().toString(36).slice(2, 8)}-${Date.now()}`);
  const broadcastChannelRef = useRef(null);
  const localUpdatedAtRef = useRef({});
  const inFlightSyncsRef = useRef({});
  const serverHydratedRef = useRef(false);
  const lastRefreshAtRef = useRef(0);
  const serverTimestampsRef = useRef({});
  const lastIsAdminRef = useRef(null);
  const inFlightRefreshRef = useRef(false);

  // Storage Helper yang kebal terhadap QuotaExceededError & menjaga seluruh data dan foto tetap aman
  const safeSetStorage = useCallback((key, data) => {
    if (typeof window === 'undefined') return;

    const storageKey = key.startsWith('mapakti_') ? key : `mapakti_${key}`;

    // Cadangkan ke IndexedDB tanpa batas kuota
    idbSet(storageKey, data);

    // Log & notifikasi tidak boleh membebani kuota atau mengorbankan data utama
    if (key === 'audit_logs' || key === 'notifications') {
      try {
        const truncated = Array.isArray(data) ? data.slice(0, 15) : data;
        localStorage.setItem(storageKey, JSON.stringify(truncated));
      } catch (e) {}
      return;
    }

    let serialized = '';
    try {
      serialized = typeof data === 'string' ? data : JSON.stringify(data);
    } catch (err) {
      console.warn(`[MAPAKTI Storage] Serialisasi gagal untuk ${storageKey}:`, err);
      return;
    }

    try {
      localStorage.setItem(storageKey, serialized);
    } catch (err) {
      console.warn(`[MAPAKTI Storage] LocalStorage penuh pada ${storageKey}. Mengosongkan log riwayat lama...`);
      try {
        localStorage.removeItem('mapakti_audit_logs');
        localStorage.removeItem('mapakti_notifications');
        localStorage.setItem(storageKey, serialized);
      } catch (retryErr) {
        try {
          // Hapus salinan lama di localStorage agar tidak menimpa data terbaru di IndexedDB
          localStorage.removeItem(storageKey);
        } catch (rmErr) {}
        console.info(`[MAPAKTI Storage] Data ${storageKey} tetap aman tersimpan di IndexedDB.`);
      }
    }
  }, []);

  const loadStored = useCallback((key, fallback) => {
    if (typeof window === 'undefined') return fallback;
    try {
      const stored = localStorage.getItem(`mapakti_${key}`);
      if (!stored) return fallback;
      const parsed = JSON.parse(stored);
      return normalizeCollection(key, parsed, fallback);
    } catch (e) {
      console.warn(`Failed to read ${key} from storage:`, e);
      return fallback;
    }
  }, []);

  const getInitial = useCallback(
    (key, fallback) => {
      // Jika ada perubahan lokal yang belum berhasil tersinkron ke server, prioritaskan data lokal
      if (getPendingSyncFlag(key)) {
        const storedVal = loadStored(key, null);
        if (storedVal !== null && storedVal !== undefined) {
          return storedVal;
        }
      }

      // Gunakan data server terbaru yang diinjeksi via window.__INITIAL_DATA__ jika tersedia
      if (typeof window !== 'undefined' && window.__INITIAL_DATA__ && window.__INITIAL_DATA__[key] !== undefined) {
        const val = window.__INITIAL_DATA__[key];
        if (val !== null && val !== undefined) {
          return normalizeCollection(key, val, fallback);
        }
      }

      // Fallback ke cache localStorage untuk tampilan instan sebelum fetch /api/data selesai
      const storedVal = loadStored(key, null);
      if (storedVal !== null && storedVal !== undefined) {
        return storedVal;
      }

      return fallback;
    },
    [loadStored]
  );

  // State initialization
  const [settings, rawSetSettings] = useState(() => getInitial('settings', initialSiteSettings));
  const [profile, rawSetProfile] = useState(() => getInitial('profile', initialProfile));
  const [divisions, rawSetDivisions] = useState(() => getInitial('divisions', initialDivisions));
  const [periods, rawSetPeriods] = useState(() => getInitial('periods', initialPeriods));
  const [members, rawSetMembers] = useState(() => getInitial('members', initialMembers));
  const [programs, rawSetPrograms] = useState(() => getInitial('programs', initialWorkPrograms));
  const [activities, rawSetActivities] = useState(() => getInitial('activities', initialActivities));
  const [activityRegistrations, rawSetActivityRegistrations] = useState(() =>
    getInitial('act_regs', initialActivityRegistrations)
  );
  const [memberRegistrations, rawSetMemberRegistrations] = useState(() =>
    getInitial('mem_regs', initialMemberRegistrations)
  );
  const [news, rawSetNews] = useState(() => getInitial('news', initialNews));
  const [gallery, rawSetGallery] = useState(() => getInitial('gallery', initialGallery));
  const [diklatsarEvents, rawSetDiklatsarEvents] = useState(() => getInitial('diklatsar', initialDiklatsarEvents));
  const [achievements, rawSetAchievements] = useState(() => getInitial('achievements', initialAchievements));
  const [alumni, rawSetAlumni] = useState(() => getInitial('alumni', initialAlumni));
  const [auditLogs, rawSetAuditLogs] = useState(() => getInitial('audit_logs', initialAuditLogs));
  const [notifications, rawSetNotifications] = useState(() => getInitial('notifications', initialNotifications));

  const rawSettersRef = useRef({
    settings: rawSetSettings,
    profile: rawSetProfile,
    divisions: rawSetDivisions,
    periods: rawSetPeriods,
    members: rawSetMembers,
    programs: rawSetPrograms,
    activities: rawSetActivities,
    act_regs: rawSetActivityRegistrations,
    mem_regs: rawSetMemberRegistrations,
    news: rawSetNews,
    gallery: rawSetGallery,
    diklatsar: rawSetDiklatsarEvents,
    achievements: rawSetAchievements,
    alumni: rawSetAlumni,
    audit_logs: rawSetAuditLogs,
    notifications: rawSetNotifications
  });

  const stateRefs = useRef({
    settings,
    profile,
    divisions,
    periods,
    members,
    programs,
    activities,
    act_regs: activityRegistrations,
    mem_regs: memberRegistrations,
    news,
    gallery,
    diklatsar: diklatsarEvents,
    achievements,
    alumni,
    audit_logs: auditLogs,
    notifications
  });

  stateRefs.current = {
    settings,
    profile,
    divisions,
    periods,
    members,
    programs,
    activities,
    act_regs: activityRegistrations,
    mem_regs: memberRegistrations,
    news,
    gallery,
    diklatsar: diklatsarEvents,
    achievements,
    alumni,
    audit_logs: auditLogs,
    notifications
  };

  // Navigation State
  const [currentSection, setCurrentSection] = useState(() => {
    if (typeof window !== 'undefined' && window.location.hash) {
      const cleanHash = window.location.hash.replace('#', '').trim();
      if (cleanHash) return cleanHash;
    }
    return 'home';
  });
  const [isAdminMode, setIsAdminMode] = useState(false);
  const [adminCurrentTab, setAdminCurrentTab] = useState('dashboard');

  // Sync hash changes (e.g. browser back/forward buttons)
  useEffect(() => {
    const handleHashChange = () => {
      if (typeof window !== 'undefined') {
        const hash = window.location.hash.replace('#', '').trim();
        setCurrentSection(hash || 'home');
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  // Admin Authentication State (always verified via server HttpOnly cookie, never trusted from localStorage)
  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState(false);
  const isAdminAuthRef = useRef(false);
  isAdminAuthRef.current = isAdminAuthenticated;
  const [showLoginModal, setShowLoginModal] = useState(false);

  // Modals & Detail Viewers
  const [selectedNews, setSelectedNews] = useState(null);
  const [selectedActivity, setSelectedActivity] = useState(null);
  const [selectedMember, setSelectedMember] = useState(null);
  const [selectedDiklatsar, setSelectedDiklatsar] = useState(null);
  const [lightboxImage, setLightboxImage] = useState(null);
  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const [toasts, setToasts] = useState([]);

  // Database Sync State
  const [isDbConnected, setIsDbConnected] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncError, setLastSyncError] = useState('');

  // Keep document title and SEO meta tags synced with settings
  useEffect(() => {
    if (typeof document === 'undefined' || !settings) return;
    if (settings.metaTitle) {
      document.title = settings.metaTitle;
    }
    const descMeta = document.querySelector('meta[name="description"]');
    if (descMeta && settings.metaDescription) {
      descMeta.setAttribute('content', settings.metaDescription);
    }
    const keyMeta = document.querySelector('meta[name="keywords"]');
    if (keyMeta && settings.metaKeywords) {
      keyMeta.setAttribute('content', settings.metaKeywords);
    }
  }, [settings?.metaTitle, settings?.metaDescription, settings?.metaKeywords]);

  // Toast Notification System
  const addToast = useCallback(({ type = 'info', title, message }) => {
    const id = Date.now() + Math.random().toString(36).substring(2, 6);
    setToasts((prev) => [...prev, { id, type, title, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const removeToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Broadcast update to all other open tabs in the same browser immediately
  const broadcastUpdate = useCallback((key, data, updatedAt) => {
    if (typeof window === 'undefined') return;
    const payload = {
      type: 'COLLECTION_UPDATED',
      key,
      data,
      updatedAt,
      senderId: tabIdRef.current
    };
    try {
      if (broadcastChannelRef.current) {
        broadcastChannelRef.current.postMessage(payload);
      }
    } catch (e) {}

    // Fallback ping via localStorage for browsers without BroadcastChannel
    try {
      localStorage.setItem(
        SYNC_PING_KEY,
        JSON.stringify({
          key,
          updatedAt,
          senderId: tabIdRef.current,
          nonce: Math.random().toString(36).slice(2, 7)
        })
      );
    } catch (e) {}
  }, []);

  // Send collection update to backend API (/api/data) and track sync status
  const syncToApi = useCallback(
    async (key, data, requestUpdatedAt) => {
      inFlightSyncsRef.current[key] = (inFlightSyncsRef.current[key] || 0) + 1;
      setIsSyncing(true);

      try {
        const res = await fetch('/api/data', {
          method: 'POST',
          cache: 'no-store',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json'
          },
          body: JSON.stringify({ key, data })
        });

        let resData = null;
        try {
          resData = await res.json();
        } catch (parseErr) {}

        if (res.ok && resData?.ok === true) {
          setIsDbConnected(true);
          setLastSyncError('');
          if (!requestUpdatedAt || (localUpdatedAtRef.current[key] || 0) <= requestUpdatedAt) {
            clearPendingSyncFlag(key);
          }
          return true;
        }

        if (res.status === 401) {
          clearPendingSyncFlag(key);
          setIsAdminAuthenticated(false);
          setIsAdminMode(false);
          if (key !== 'audit_logs' && key !== 'notifications') {
            addToast({
              type: 'error',
              title: 'Sesi Berakhir / Tidak Terotorisasi',
              message: 'Silakan login kembali sebagai administrator untuk menyimpan perubahan.'
            });
          }
          return false;
        }

        const errMsg =
          res.status === 413
            ? 'Ukuran data/foto melebihi batas kirim server (maks ~4.5 MB). Kurangi jumlah atau ukuran foto.'
            : resData?.message || resData?.error || `HTTP ${res.status}`;

        setIsDbConnected(false);
        setLastSyncError(errMsg);

        if (key !== 'audit_logs' && key !== 'notifications' && (res.status >= 400 || resData?.offline === false)) {
          addToast({
            type: 'error',
            title: 'Sinkronisasi Server Gagal',
            message: `Perubahan tersimpan di browser ini, tetapi gagal dikirim ke server: ${errMsg}`
          });
        }
        return false;
      } catch (e) {
        setIsDbConnected(false);
        setLastSyncError(e.message || 'Gagal menghubungi server');
        return false;
      } finally {
        inFlightSyncsRef.current[key] = Math.max(0, (inFlightSyncsRef.current[key] || 1) - 1);
        const anyInFlight = Object.values(inFlightSyncsRef.current).some((count) => count > 0);
        if (!anyInFlight) {
          setIsSyncing(false);
        }
      }
    },
    [addToast]
  );

  // Unified state updater: updates React state + localStorage/IDB + other tabs + backend API immediately
  const applyCollectionUpdate = useCallback(
    (key, updater) => {
      const prev = stateRefs.current[key];
      const rawNext = typeof updater === 'function' ? updater(prev) : updater;
      const nextValue = normalizeCollection(key, rawNext, COLLECTION_DEFAULTS[key]);
      const updatedAt = Date.now();

      stateRefs.current[key] = nextValue;
      rawSettersRef.current[key](nextValue);

      localUpdatedAtRef.current[key] = updatedAt;
      setPendingSyncFlag(key, updatedAt);
      safeSetStorage(key, nextValue);
      broadcastUpdate(key, nextValue, updatedAt);
      syncToApi(key, nextValue, updatedAt);

      return nextValue;
    },
    [broadcastUpdate, safeSetStorage, syncToApi]
  );

  // Exposed collection setters & update* helpers (all guarantee immediate persistence & sync)
  const setSettings = useCallback((u) => applyCollectionUpdate('settings', u), [applyCollectionUpdate]);
  const updateSettings = setSettings;
  const setProfile = useCallback((u) => applyCollectionUpdate('profile', u), [applyCollectionUpdate]);
  const updateProfile = setProfile;
  const setDivisions = useCallback((u) => applyCollectionUpdate('divisions', u), [applyCollectionUpdate]);
  const setPeriods = useCallback((u) => applyCollectionUpdate('periods', u), [applyCollectionUpdate]);
  const updatePeriods = setPeriods;
  const setMembers = useCallback((u) => applyCollectionUpdate('members', u), [applyCollectionUpdate]);
  const updateMembers = setMembers;
  const setPrograms = useCallback((u) => applyCollectionUpdate('programs', u), [applyCollectionUpdate]);
  const setActivities = useCallback((u) => applyCollectionUpdate('activities', u), [applyCollectionUpdate]);
  const setActivityRegistrations = useCallback((u) => applyCollectionUpdate('act_regs', u), [applyCollectionUpdate]);
  const setMemberRegistrations = useCallback((u) => applyCollectionUpdate('mem_regs', u), [applyCollectionUpdate]);
  const setNews = useCallback((u) => applyCollectionUpdate('news', u), [applyCollectionUpdate]);
  const setGallery = useCallback((u) => applyCollectionUpdate('gallery', u), [applyCollectionUpdate]);
  const updateGallery = setGallery;
  const setDiklatsarEvents = useCallback((u) => applyCollectionUpdate('diklatsar', u), [applyCollectionUpdate]);
  const updateDiklatsar = setDiklatsarEvents;
  const setAchievements = useCallback((u) => applyCollectionUpdate('achievements', u), [applyCollectionUpdate]);
  const setAlumni = useCallback((u) => applyCollectionUpdate('alumni', u), [applyCollectionUpdate]);
  const setAuditLogs = useCallback((u) => applyCollectionUpdate('audit_logs', u), [applyCollectionUpdate]);
  const setNotifications = useCallback((u) => applyCollectionUpdate('notifications', u), [applyCollectionUpdate]);

  // Fetch latest data from Database (/api/data) using lightweight metadata check when possible
  const refreshFromDb = useCallback(
    async ({ force = false } = {}) => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return false;
      }

      const now = Date.now();
      if (!force && (inFlightRefreshRef.current || now - lastRefreshAtRef.current < 15000)) {
        return false;
      }
      lastRefreshAtRef.current = now;
      inFlightRefreshRef.current = true;

      const fetchOptions = {
        method: 'GET',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: {
          'Accept': 'application/json',
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          'Pragma': 'no-cache'
        }
      };

      try {
        let resData = null;
        const hasKnownTimestamps =
          serverHydratedRef.current && Object.keys(serverTimestampsRef.current).length > 0;

        // Background/focus refreshes check lightweight timestamps (~400B) before downloading full data/Base64 images
        if (!force && hasKnownTimestamps) {
          const metaRes = await fetch(`/api/data?meta=1&_t=${now}`, fetchOptions);
          if (!metaRes.ok) {
            console.warn('[MAPAKTI] /api/data?meta=1 returned', metaRes.status);
            return false;
          }

          const metaJson = await metaRes.json();
          if (!metaJson || !metaJson.ok) {
            setIsDbConnected(false);
            return false;
          }

          if (metaJson.metaOnly && metaJson.timestamps) {
            setIsDbConnected(true);
            setLastSyncError('');

            if (typeof metaJson.isAdmin === 'boolean') {
              setIsAdminAuthenticated(metaJson.isAdmin);
              if (!metaJson.isAdmin) {
                setIsAdminMode(false);
              }
            }

            // Retry any pending local admin writes even if nothing changed on server
            for (const key of COLLECTION_KEYS) {
              if (
                getPendingSyncFlag(key) &&
                (inFlightSyncsRef.current[key] || 0) === 0 &&
                isAdminAuthRef.current
              ) {
                syncToApi(key, stateRefs.current[key], localUpdatedAtRef.current[key] || Date.now());
              }
            }

            const roleChanged =
              typeof metaJson.isAdmin === 'boolean' &&
              lastIsAdminRef.current !== null &&
              metaJson.isAdmin !== lastIsAdminRef.current;

            const changedKeys = Object.keys(metaJson.timestamps).filter(
              (k) =>
                COLLECTION_KEYS.includes(k) &&
                metaJson.timestamps[k] !== serverTimestampsRef.current[k]
            );

            if (!roleChanged && changedKeys.length === 0) {
              return true;
            }

            const targetUrl =
              !roleChanged && changedKeys.length > 0 && changedKeys.length < COLLECTION_KEYS.length
                ? `/api/data?keys=${encodeURIComponent(changedKeys.join(','))}&_t=${now}`
                : `/api/data?_t=${now}`;

            const dataRes = await fetch(targetUrl, fetchOptions);
            if (!dataRes.ok) {
              console.warn('[MAPAKTI] /api/data returned', dataRes.status);
              return false;
            }
            resData = await dataRes.json();
          } else {
            // Fallback if server returned full payload directly
            resData = metaJson;
          }
        } else {
          const res = await fetch(`/api/data?_t=${now}`, fetchOptions);
          if (!res.ok) {
            console.warn('[MAPAKTI] /api/data returned', res.status);
            return false;
          }
          resData = await res.json();
        }

        if (!resData || !resData.ok || !resData.data) {
          setIsDbConnected(false);
          return false;
        }

        if (typeof resData.isAdmin === 'boolean') {
          lastIsAdminRef.current = resData.isAdmin;
          setIsAdminAuthenticated(resData.isAdmin);
          if (!resData.isAdmin) {
            setIsAdminMode(false);
          }
        }

        if (resData.timestamps && typeof resData.timestamps === 'object') {
          serverTimestampsRef.current = resData.partial
            ? { ...serverTimestampsRef.current, ...resData.timestamps }
            : { ...resData.timestamps };
        }

        const d = resData.data;
        serverHydratedRef.current = true;
        setIsDbConnected(true);
        setLastSyncError('');

        for (const key of COLLECTION_KEYS) {
          const isPending = getPendingSyncFlag(key);
          const inFlight = (inFlightSyncsRef.current[key] || 0) > 0;

          if (isPending || inFlight) {
            if (isPending && !inFlight && isAdminAuthRef.current) {
              syncToApi(key, stateRefs.current[key], localUpdatedAtRef.current[key] || Date.now());
            }
            continue;
          }

          const serverVal = d[key];
          if (serverVal === undefined || serverVal === null) continue;
          if (key === 'settings' && (typeof serverVal !== 'object' || Object.keys(serverVal).length === 0)) continue;

          const nextVal = normalizeCollection(key, serverVal, COLLECTION_DEFAULTS[key]);

          // Skip React state update if data is unchanged
          let isSame = false;
          try {
            isSame = JSON.stringify(stateRefs.current[key]) === JSON.stringify(nextVal);
          } catch (e) {}

          if (!isSame) {
            stateRefs.current[key] = nextVal;
            rawSettersRef.current[key](nextVal);
            safeSetStorage(key, nextVal);
          }
        }

        return true;
      } catch (err) {
        return false;
      } finally {
        inFlightRefreshRef.current = false;
      }
    },
    [safeSetStorage, syncToApi]
  );

  // Verify server admin session & purge legacy plaintext credentials from browser storage on mount
  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem('mapakti_admin_auth');
        localStorage.removeItem('mapakti_admin_account');
      } catch (e) {}
    }
    let active = true;
    async function checkSession() {
      try {
        const res = await fetch(`/api/auth?_t=${Date.now()}`, {
          method: 'GET',
          cache: 'no-store',
          credentials: 'same-origin',
          headers: { Accept: 'application/json' }
        });
        if (!res.ok) return;
        const data = await res.json();
        if (active && data?.ok) {
          const authed = Boolean(data.authenticated);
          setIsAdminAuthenticated(authed);
          if (authed && data.adminAccount) {
            rawSetSettings((prev) => ({
              ...prev,
              adminAccount: data.adminAccount
            }));
          }
        }
      } catch (e) {}
    }
    checkSession();
    refreshFromDb({ force: true });
    return () => {
      active = false;
    };
  }, [refreshFromDb]);

  // Recover from IndexedDB only for pending unsynced edits or empty localStorage cache
  useEffect(() => {
    let active = true;
    async function restoreFromIdbIfNeeded() {
      const idbKeys = ['members', 'diklatsar', 'periods', 'gallery', 'profile', 'settings'];
      for (const key of idbKeys) {
        if (!active) return;
        const isPending = getPendingSyncFlag(key);
        let hasLocalStorage = false;
        try {
          hasLocalStorage = localStorage.getItem(`mapakti_${key}`) !== null;
        } catch (e) {}

        // Only restore from IDB if localStorage missed it (quota) or there is an unsynced local edit
        if (!isPending && (hasLocalStorage || serverHydratedRef.current)) {
          continue;
        }

        const idbVal = await idbGet(`mapakti_${key}`);
        if (!active || idbVal === null || idbVal === undefined) continue;
        if (Array.isArray(idbVal) && idbVal.length === 0 && !isPending) continue;
        if (!isPending && serverHydratedRef.current) continue;

        const normalized = normalizeCollection(key, idbVal, COLLECTION_DEFAULTS[key]);
        let isSame = false;
        try {
          isSame = JSON.stringify(stateRefs.current[key]) === JSON.stringify(normalized);
        } catch (e) {}

        if (!isSame) {
          stateRefs.current[key] = normalized;
          rawSettersRef.current[key](normalized);
        }

        if (isPending && (inFlightSyncsRef.current[key] || 0) === 0) {
          syncToApi(key, normalized, localUpdatedAtRef.current[key] || Date.now());
        }
      }
    }
    restoreFromIdbIfNeeded();
    return () => {
      active = false;
    };
  }, [syncToApi]);

  // Cross-tab instant synchronization (BroadcastChannel + localStorage storage event)
  useEffect(() => {
    if (typeof window === 'undefined') return;

    let channel = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel(SYNC_CHANNEL_NAME);
        broadcastChannelRef.current = channel;
        channel.onmessage = (event) => {
          const msg = event?.data;
          if (!msg || msg.senderId === tabIdRef.current) return;

          if (msg.type === 'FULL_RESET') {
            refreshFromDb({ force: true });
            return;
          }

          if (msg.type === 'COLLECTION_UPDATED' && msg.key && COLLECTION_DEFAULTS[msg.key]) {
            const normalized = normalizeCollection(msg.key, msg.data, COLLECTION_DEFAULTS[msg.key]);
            localUpdatedAtRef.current[msg.key] = msg.updatedAt || Date.now();
            stateRefs.current[msg.key] = normalized;
            rawSettersRef.current[msg.key](normalized);
          }
        };
      }
    } catch (e) {}

    const handleStorageEvent = async (e) => {
      if (e.key !== SYNC_PING_KEY || !e.newValue) return;
      try {
        const ping = JSON.parse(e.newValue);
        if (!ping || ping.senderId === tabIdRef.current || !ping.key || !COLLECTION_DEFAULTS[ping.key]) return;

        let freshData = loadStored(ping.key, null);
        if (freshData === null) {
          const fromIdb = await idbGet(`mapakti_${ping.key}`);
          if (fromIdb !== null && fromIdb !== undefined) {
            freshData = normalizeCollection(ping.key, fromIdb, COLLECTION_DEFAULTS[ping.key]);
          }
        }
        if (freshData !== null && freshData !== undefined) {
          localUpdatedAtRef.current[ping.key] = ping.updatedAt || Date.now();
          stateRefs.current[ping.key] = freshData;
          rawSettersRef.current[ping.key](freshData);
        }
      } catch (err) {}
    };

    window.addEventListener('storage', handleStorageEvent);

    return () => {
      window.removeEventListener('storage', handleStorageEvent);
      if (channel) {
        try {
          channel.close();
        } catch (e) {}
        broadcastChannelRef.current = null;
      }
    };
  }, [loadStored, refreshFromDb]);

  // Refresh from DB when tab gains focus / becomes visible, or periodically on public view
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        refreshFromDb({ force: false });
      }
    };

    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    const intervalId = setInterval(() => {
      if (document.visibilityState === 'visible' && !isAdminMode) {
        refreshFromDb({ force: false });
      }
    }, 60000);

    return () => {
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      clearInterval(intervalId);
    };
  }, [isAdminMode, refreshFromDb]);

  // Refresh when exiting Admin mode to Public view so all displayed data is verified fresh
  const prevAdminModeRef = useRef(isAdminMode);
  useEffect(() => {
    if (prevAdminModeRef.current && !isAdminMode) {
      refreshFromDb({ force: true });
    }
    prevAdminModeRef.current = isAdminMode;
  }, [isAdminMode, refreshFromDb]);

  // Pembersihan proaktif localStorage saat startup (HANYA log audit lama)
  useEffect(() => {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
      let totalUsage = 0;
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k) totalUsage += (localStorage.getItem(k) || '').length;
      }
      if (totalUsage > 2500000) {
        console.warn(
          `[MAPAKTI Storage] Cache localStorage cukup besar (${(totalUsage / 1024 / 1024).toFixed(2)} MB). Mengosongkan riwayat log audit lama...`
        );
        localStorage.removeItem('mapakti_audit_logs');
        localStorage.removeItem('mapakti_notifications');
      }
    } catch (e) {}
  }, []);

  // Audit Logging (FR-20) — hanya sync ke server bila sesi admin aktif
  const addAuditLog = useCallback(
    (action, module, details) => {
      const currentSettings = stateRefs.current.settings;
      const newLog = {
        id: `log-${Date.now()}`,
        timestamp: new Date().toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' }),
        user: currentSettings?.adminAccount?.email || 'admin@mapakti.tegal',
        action,
        module,
        details
      };
      if (isAdminAuthRef.current) {
        setAuditLogs((prev) => [newLog, ...prev].slice(0, 50));
      } else {
        const nextLogs = [newLog, ...stateRefs.current.audit_logs].slice(0, 50);
        stateRefs.current.audit_logs = nextLogs;
        rawSetAuditLogs(nextLogs);
      }
    },
    [setAuditLogs]
  );

  // Admin Authentication handlers (Server-Verified HttpOnly Session Cookie)
  const loginAdmin = async (email, password) => {
    const cleanEmail = email?.trim().toLowerCase() || '';
    const cleanPass = password?.trim() || '';

    try {
      const res = await fetch('/api/auth', {
        method: 'POST',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        body: JSON.stringify({
          action: 'login',
          email: cleanEmail,
          password: cleanPass
        })
      });

      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok && data?.authenticated) {
        isAdminAuthRef.current = true;
        setIsAdminAuthenticated(true);
        if (data.adminAccount) {
          const updatedSettings = {
            ...stateRefs.current.settings,
            adminAccount: data.adminAccount
          };
          stateRefs.current.settings = updatedSettings;
          rawSetSettings(updatedSettings);
        }
        setIsAdminMode(true);
        setShowLoginModal(false);
        await refreshFromDb({ force: true });
        addAuditLog('LOGIN', 'Keamanan', `Administrator (${cleanEmail}) berhasil login ke Control Panel`);
        addToast({
          type: 'success',
          title: 'Login Berhasil',
          message: 'Selamat datang di Panel Administrator MAPAKTI UPS Tegal.'
        });
        return { success: true };
      }

      const message = data?.message || 'Email atau kata sandi tidak sesuai.';
      addToast({
        type: 'error',
        title: 'Login Gagal',
        message
      });
      return { success: false, message };
    } catch (err) {
      const message = 'Tidak dapat terhubung ke layanan autentikasi server.';
      addToast({
        type: 'error',
        title: 'Kesalahan Koneksi',
        message
      });
      return { success: false, message };
    }
  };

  // Update Admin Credentials (Server-Verified Hash Rotation & Session Renewal)
  const updateAdminCredentials = async ({ currentPassword, newEmail, newPassword }) => {
    const cleanEmail = newEmail?.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { success: false, message: 'Format alamat email tidak valid.' };
    }

    const cleanNewPass = newPassword?.trim();
    if (!cleanNewPass || cleanNewPass.length < 8) {
      return { success: false, message: 'Kata sandi baru minimal harus 8 karakter.' };
    }

    try {
      const res = await fetch('/api/auth', {
        method: 'POST',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        body: JSON.stringify({
          action: 'change_credentials',
          currentPassword: currentPassword?.trim() || '',
          newEmail: cleanEmail,
          newPassword: cleanNewPass
        })
      });

      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) {
        const updatedSettings = {
          ...stateRefs.current.settings,
          adminAccount: data.adminAccount || {
            email: cleanEmail,
            isCustom: true,
            updatedAt: new Date().toLocaleString('id-ID')
          }
        };
        stateRefs.current.settings = updatedSettings;
        rawSetSettings(updatedSettings);
        safeSetStorage('settings', updatedSettings);

        addAuditLog(
          'UPDATE',
          'Keamanan Akun',
          `Kata sandi administrator diperbarui (Email: ${cleanEmail}). Sesi dan sandi lama dinonaktifkan.`
        );
        addToast({
          type: 'success',
          title: 'Kata Sandi Diperbarui',
          message: 'Kata sandi baru berhasil aktif. Kata sandi lama sudah dinonaktifkan permanen.'
        });
        return { success: true };
      }

      return { success: false, message: data?.message || 'Gagal memperbarui kredensial administrator.' };
    } catch (err) {
      return { success: false, message: 'Gagal menghubungi server autentikasi.' };
    }
  };

  const logoutAdmin = async () => {
    addAuditLog('LOGOUT', 'Keamanan', 'Administrator mengakhiri sesi kerja');

    try {
      await fetch('/api/auth', {
        method: 'POST',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'logout' })
      });
    } catch (e) {}

    isAdminAuthRef.current = false;
    setIsAdminAuthenticated(false);
    setIsAdminMode(false);

    // Purge cached sensitive/admin-only collections from browser storage upon logout
    const sensitiveKeys = [
      'admin_auth',
      'admin_account',
      'members',
      'alumni',
      'news',
      'act_regs',
      'mem_regs',
      'audit_logs',
      'notifications'
    ];
    for (const k of sensitiveKeys) {
      try {
        localStorage.removeItem(`mapakti_${k}`);
        clearPendingSyncFlag(k);
      } catch (e) {}
      idbDelete(`mapakti_${k}`);
    }

    await refreshFromDb({ force: true });

    addToast({
      type: 'info',
      title: 'Sesi Berakhir',
      message: 'Anda telah keluar dari Panel Administrator.'
    });
  };

  // Member Registration (FR-14)
  const registerNewMember = (data) => {
    const newReg = {
      id: `reg-${Date.now()}`,
      fullName: data.fullName,
      nim: data.nim,
      faculty: data.faculty,
      phone: data.phone,
      reason: data.reason,
      createdAt: new Date().toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' }),
      status: 'Menunggu Tinjauan'
    };

    setMemberRegistrations((prev) => [newReg, ...prev]);

    const newNotif = {
      id: `notif-${Date.now()}`,
      title: 'Pendaftaran Anggota Baru',
      message: `${data.fullName} (${data.faculty}) mendaftar sebagai calon anggota baru.`,
      type: 'registration',
      createdAt: 'Baru saja',
      isRead: false
    };
    setNotifications((prev) => [newNotif, ...prev].slice(0, 40));

    addAuditLog('REGISTER_MEMBER', 'Pendaftaran Calon Anggota', `Pendaftar baru: ${data.fullName} (NIM: ${data.nim})`);

    addToast({
      type: 'success',
      title: 'Pendaftaran Terkirim!',
      message: `Terima kasih, ${data.fullName}. Formulir pendaftaran calon anggota MAPAKTI telah kami terima dan masuk dalam antrean verifikasi.`
    });

    return true;
  };

  // Activity Registration (FR-08) — via strictly validated public endpoint action
  const registerForActivity = async (activityId, data) => {
    const targetActivity = activities.find((a) => a.id === activityId);
    if (!targetActivity || !targetActivity.isRegistrationOpen) {
      addToast({
        type: 'error',
        title: 'Pendaftaran Ditutup',
        message: 'Pendaftaran untuk kegiatan ini saat ini tidak dibuka.'
      });
      return false;
    }

    try {
      const res = await fetch('/api/data', {
        method: 'POST',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        body: JSON.stringify({
          action: 'public_activity_register',
          activityId,
          participant: data
        })
      });

      const resData = await res.json().catch(() => null);
      if (res.ok && resData?.ok) {
        const nextActs = stateRefs.current.activities.map((act) =>
          act.id === activityId
            ? { ...act, registeredCount: resData.registeredCount ?? (act.registeredCount || 0) + 1 }
            : act
        );
        stateRefs.current.activities = nextActs;
        rawSetActivities(nextActs);

        addToast({
          type: 'success',
          title: 'Pendaftaran Kegiatan Berhasil!',
          message: `Data Anda telah tersimpan untuk kegiatan "${targetActivity.name}". Silakan cek informasi jadwal dan perlengkapan.`
        });
        return true;
      }

      addToast({
        type: 'error',
        title: 'Pendaftaran Gagal',
        message: resData?.message || 'Gagal mengirim formulir pendaftaran kegiatan.'
      });
      return false;
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Kesalahan Koneksi',
        message: 'Gagal mengirim data pendaftaran kegiatan ke server.'
      });
      return false;
    }
  };

  // Privacy toggles (FR-04, FR-13)
  const toggleMemberPublish = (memberId) => {
    const target = stateRefs.current.members.find((m) => m.id === memberId);
    if (!target) return;
    const nextVal = !target.isPublished;
    updateMembers((prev) =>
      prev.map((m) => (m.id === memberId ? { ...m, isPublished: nextVal } : m))
    );
    addAuditLog(
      'PRIVACY_TOGGLE',
      'Data Anggota',
      `Mengubah status publikasi ${target.name} menjadi ${nextVal ? 'PUBLIK' : 'PRIVAT'}`
    );
    addToast({
      type: 'info',
      title: 'Status Diperbarui',
      message: `Data ${target.name} kini berstatus: ${nextVal ? 'Tampil di Publik' : 'Privat (Admin Saja)'}`
    });
  };

  const toggleAlumniPublish = (alumniId) => {
    const target = stateRefs.current.alumni.find((a) => a.id === alumniId);
    if (!target) return;
    const nextVal = !target.isPublished;
    setAlumni((prev) =>
      prev.map((a) => (a.id === alumniId ? { ...a, isPublished: nextVal } : a))
    );
    addAuditLog(
      'PRIVACY_TOGGLE',
      'Data Alumni',
      `Mengubah status publikasi alumni ${target.name} menjadi ${nextVal ? 'PUBLIK' : 'PRIVAT'}`
    );
    addToast({
      type: 'info',
      title: 'Status Diperbarui',
      message: `Alumni ${target.name} kini berstatus: ${nextVal ? 'Tampil di Publik' : 'Privat'}`
    });
  };

  // Activity open/close toggle (FR-08)
  const toggleActivityRegistration = (activityId) => {
    const target = stateRefs.current.activities.find((act) => act.id === activityId);
    if (!target) return;
    const nextState = !target.isRegistrationOpen;
    setActivities((prev) =>
      prev.map((act) => (act.id === activityId ? { ...act, isRegistrationOpen: nextState } : act))
    );
    addAuditLog(
      'UPDATE',
      'Kegiatan & Ekspedisi',
      `Status pendaftaran ${target.name} diubah menjadi ${nextState ? 'DIBUKA' : 'DITUTUP'}`
    );
    addToast({
      type: 'info',
      title: 'Pendaftaran Diperbarui',
      message: `Pendaftaran untuk "${target.name}" kini ${nextState ? 'DIBUKA' : 'DITUTUP'}`
    });
  };

  // News draft toggle (FR-09)
  const toggleNewsDraft = (newsId) => {
    const target = stateRefs.current.news.find((item) => item.id === newsId);
    if (!target) return;
    const nextDraft = !target.isDraft;
    setNews((prev) =>
      prev.map((item) => (item.id === newsId ? { ...item, isDraft: nextDraft } : item))
    );
    addAuditLog(
      'UPDATE',
      'Berita & Publikasi',
      `Mengubah berita "${target.title}" menjadi ${nextDraft ? 'DRAFT' : 'PUBLISHED'}`
    );
    addToast({
      type: 'info',
      title: 'Status Berita Diperbarui',
      message: `Berita "${target.title}" kini berstatus: ${nextDraft ? 'Draft (Belum Publik)' : 'Published (Tayang Publik)'}`
    });
  };

  // Notification read marker (FR-19)
  const markNotificationAsRead = (id) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, isRead: true } : n))
    );
  };

  const markAllNotificationsAsRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    addToast({ type: 'info', title: 'Notifikasi', message: 'Semua notifikasi ditandai telah dibaca.' });
  };

  // Backup & Restore Database (FR-21)
  const exportBackupJson = () => {
    const backupData = {
      exportDate: new Date().toISOString(),
      organization: 'MAPAKTI UPS Tegal',
      version: '1.0',
      payload: {
        settings,
        profile,
        divisions,
        periods,
        members,
        programs,
        activities,
        activityRegistrations,
        memberRegistrations,
        news,
        gallery,
        diklatsarEvents,
        achievements,
        alumni,
        auditLogs
      }
    };

    const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `MAPAKTI_Backup_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    addAuditLog('BACKUP', 'Sistem & Backup', 'Mengekspor file cadangan database (JSON format)');
    addToast({
      type: 'success',
      title: 'Pencadangan Selesai',
      message: 'File cadangan basis data MAPAKTI telah berhasil diunduh.'
    });
  };

  const restoreBackupJson = (jsonString) => {
    try {
      const parsedRaw = JSON.parse(jsonString);
      const data = stripPrototypeKeys(parsedRaw);
      if (!data || !data.payload || typeof data.payload !== 'object') {
        throw new Error('Format file backup tidak valid');
      }
      const p = data.payload;
      const backupMap = [
        ['profile', p.profile],
        ['divisions', p.divisions],
        ['members', p.members],
        ['periods', p.periods],
        ['programs', p.programs],
        ['activities', p.activities],
        ['act_regs', p.activityRegistrations],
        ['mem_regs', p.memberRegistrations],
        ['news', p.news],
        ['gallery', p.gallery],
        ['diklatsar', p.diklatsarEvents],
        ['achievements', p.achievements],
        ['alumni', p.alumni]
      ];

      const restoredUpdates = {};
      const updatedAt = Date.now();

      if (p.settings && typeof p.settings === 'object') {
        // Never allow backup files to overwrite admin credentials
        const { adminAccount: _ignoredAcc, ...safeSettings } = p.settings;
        const mergedSettings = normalizeCollection(
          'settings',
          { ...(stateRefs.current.settings || {}), ...safeSettings },
          COLLECTION_DEFAULTS.settings
        );
        restoredUpdates.settings = mergedSettings;
      }

      for (const [key, val] of backupMap) {
        if (val !== undefined && val !== null) {
          restoredUpdates[key] = normalizeCollection(key, val, COLLECTION_DEFAULTS[key]);
        }
      }

      for (const [key, nextVal] of Object.entries(restoredUpdates)) {
        stateRefs.current[key] = nextVal;
        rawSettersRef.current[key](nextVal);
        localUpdatedAtRef.current[key] = updatedAt;
        setPendingSyncFlag(key, updatedAt);
        safeSetStorage(key, nextVal);
        broadcastUpdate(key, nextVal, updatedAt);
      }

      if (Object.keys(restoredUpdates).length > 0) {
        setIsSyncing(true);
        fetch('/api/data', {
          method: 'POST',
          cache: 'no-store',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ updates: restoredUpdates })
        })
          .then((res) => res.json().then((body) => ({ ok: res.ok && body?.ok, body })).catch(() => ({ ok: false })))
          .then(({ ok }) => {
            if (ok) {
              setIsDbConnected(true);
              setLastSyncError('');
              for (const k of Object.keys(restoredUpdates)) {
                if ((localUpdatedAtRef.current[k] || 0) <= updatedAt) {
                  clearPendingSyncFlag(k);
                }
              }
            }
          })
          .catch(() => {})
          .finally(() => setIsSyncing(false));
      }

      addAuditLog('RESTORE', 'Sistem & Backup', 'Memulihkan data sistem dari file cadangan');
      addToast({
        type: 'success',
        title: 'Pemulihan Berhasil',
        message: 'Data organisasi berhasil dipulihkan dan disinkronkan ke database.'
      });
      return true;
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Pemulihan Gagal',
        message: 'Gagal memproses file cadangan: ' + err.message
      });
      return false;
    }
  };

  const resetToFactoryDefaults = async () => {
    if (window.confirm('Apakah Anda yakin ingin mereset seluruh data kembali ke setelan default awal?')) {
      localStorage.clear();

      for (const key of COLLECTION_KEYS) {
        const defVal =
          key === 'settings' && stateRefs.current.settings?.adminAccount
            ? { ...COLLECTION_DEFAULTS[key], adminAccount: stateRefs.current.settings.adminAccount }
            : COLLECTION_DEFAULTS[key];
        stateRefs.current[key] = defVal;
        rawSettersRef.current[key](defVal);
        safeSetStorage(key, defVal);
      }

      try {
        const res = await fetch('/api/data', {
          method: 'POST',
          cache: 'no-store',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ updates: COLLECTION_DEFAULTS })
        });
        const resJson = await res.json().catch(() => null);
        if (res.ok && resJson?.ok) {
          setIsDbConnected(true);
        }
      } catch (e) {
        console.warn('Failed to reset backend database:', e);
      }

      try {
        if (broadcastChannelRef.current) {
          broadcastChannelRef.current.postMessage({ type: 'FULL_RESET', senderId: tabIdRef.current });
        }
      } catch (e) {}

      addToast({
        type: 'info',
        title: 'Reset Selesai',
        message: 'Seluruh data telah dikembalikan ke kondisi bawaan awal.'
      });
    }
  };

  return (
    <DataContext.Provider
      value={{
        // Data Entities & Direct Updaters
        settings, setSettings, updateSettings,
        profile, setProfile, updateProfile,
        divisions, setDivisions,
        periods, setPeriods, updatePeriods,
        members, setMembers, updateMembers,
        programs, setPrograms,
        activities, setActivities,
        activityRegistrations, setActivityRegistrations,
        memberRegistrations, setMemberRegistrations,
        news, setNews,
        gallery, setGallery, updateGallery,
        diklatsarEvents, setDiklatsarEvents, updateDiklatsar,
        achievements, setAchievements,
        alumni, setAlumni,
        auditLogs, setAuditLogs,
        notifications, setNotifications,

        // Database status & sync helpers
        isDbConnected,
        isSyncing,
        lastSyncError,
        refreshFromDb,

        // Navigation
        currentSection, setCurrentSection,
        isAdminMode, setIsAdminMode,
        adminCurrentTab, setAdminCurrentTab,

        // Admin Auth
        isAdminAuthenticated, setIsAdminAuthenticated,
        showLoginModal, setShowLoginModal,
        loginAdmin, logoutAdmin,
        updateAdminCredentials,
        adminAccount: settings.adminAccount || { email: 'admin@mapakti.tegal' },

        // Modal Views
        selectedNews, setSelectedNews,
        selectedActivity, setSelectedActivity,
        selectedMember, setSelectedMember,
        selectedDiklatsar, setSelectedDiklatsar,
        lightboxImage, setLightboxImage,
        searchModalOpen, setSearchModalOpen,

        // Operations
        toasts, addToast, removeToast,
        addAuditLog,
        registerNewMember,
        registerForActivity,
        toggleMemberPublish,
        toggleAlumniPublish,
        toggleActivityRegistration,
        toggleNewsDraft,
        markNotificationAsRead,
        markAllNotificationsAsRead,
        exportBackupJson,
        restoreBackupJson,
        resetToFactoryDefaults
      }}
    >
      {children}
    </DataContext.Provider>
  );
};

export const useData = () => {
  const context = useContext(DataContext);
  if (!context) {
    throw new Error('useData must be used within a DataProvider');
  }
  return context;
};
