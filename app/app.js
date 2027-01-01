import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  query,
  where,
  limit,
  onSnapshot,
  addDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  getDoc,
  increment,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

// Public browser Firebase configuration for CIRCLE (same project & named DB as Android + TV)
const FIREBASE_CONFIG = {
  apiKey: "AIzaSyBswpMU4VXwJondIRLZlJLcdaCFjufcR5c",
  authDomain: "circle-kenya-money-2026.firebaseapp.com",
  projectId: "circle-kenya-money-2026",
  storageBucket: "circle-kenya-money-2026.firebasestorage.app",
  messagingSenderId: "167202013608",
  appId: "1:167202013608:web:circlepwa2026"
};

const FIRESTORE_DB_ID = "ai-studio-android-circle-98ca9ba7-817f-4081-a858-8ed4983d80e5";
const FUNCTIONS_BASE_URL = "https://us-central1-circle-kenya-money-2026.cloudfunctions.net";
const ADMIN_EMAILS = new Set(["eddyisrael998@gmail.com"]);
const PREVIEW_LIMIT_SEC = 180; // 3-minute free preview for locked Movies & Series

const app = initializeApp(FIREBASE_CONFIG);
const auth = getAuth(app);
const db = getFirestore(app, FIRESTORE_DB_ID);
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });

const APP_WEB_DEFAULT_VERSION = "1.0";
const UNIVERSAL_FALLBACK_ORIGIN = "https://circle-kenya-money-2026.web.app";

// Global App State
const state = {
  user: null,
  profile: null,
  isAdmin: false,
  activeTab: "play",
  playCategory: "ALL",
  playSearch: "",
  mediaItems: [],
  entitlements: [],
  playPremium: null,
  publicRelease: null,
  myReferralCode: "",
  incomingRefCode: "",
  incomingRefBy: "",
  swRegistration: null,
  swUpdateReady: false,
  postsPublic: [],
  postsMine: [],
  posts: [],
  reelsPublic: [],
  reelsMine: [],
  reels: [],
  conversations: [],
  activeConvId: null,
  activeMessages: [],
  activePlayerMedia: null,
  previewWatchedSec: 0,
  previewLastTickMs: 0,
  activeSeriesEpisodes: [],
  mpesaTargetMedia: null,
  mpesaPremiumOnly: false,
  mpesaSelectedPremium: false,
  mpesaPollingTimer: null,
  commentsPostId: null,
  deferredInstallPrompt: null,
  unsubs: [],
  chatUnsub: null,
  seriesUnsub: null,
  commentsUnsub: null
};

// DOM Helpers (strictly safe textContent — never raw HTML injection for user data)
const $ = (id) => document.getElementById(id);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function clearNode(node) {
  while (node && node.firstChild) node.removeChild(node.firstChild);
}

let toastTimer = null;
function showToast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add("hidden"), 3200);
}

function tsToMs(val) {
  if (!val) return 0;
  if (typeof val === "number") return val;
  if (typeof val.toMillis === "function") return val.toMillis();
  if (typeof val.seconds === "number") return val.seconds * 1000;
  return 0;
}

function formatTimeAgo(ms) {
  if (!ms) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return "Just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

function normalizeKenyaPhone(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length === 12 && (digits.startsWith("2547") || digits.startsWith("2541"))) return digits;
  if (digits.length === 10 && (digits.startsWith("07") || digits.startsWith("01"))) return `254${digits.slice(1)}`;
  if (digits.length === 9 && (digits.startsWith("7") || digits.startsWith("1"))) return `254${digits}`;
  return "";
}

function isIosDevice() {
  const ua = navigator.userAgent || "";
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function isStandaloneMode() {
  return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
}

function isIosNonSafari() {
  const ua = navigator.userAgent || "";
  return isIosDevice() && /CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
}

function isMovieOrSeries(media) {
  const cat = String(media?.category || "").toUpperCase();
  return cat === "MOVIES" || cat === "SERIES";
}

function isPaidMedia(media) {
  if (!media) return false;
  const cat = String(media.category || "").toUpperCase();
  if (cat === "MOVIES") return true;
  if (cat === "SERIES" && !media.isSeriesContainer) return true;
  return Boolean(media.paid && Number(media.priceKsh || 0) > 0);
}

function effectivePriceKsh(media) {
  const cat = String(media?.category || "").toUpperCase();
  if (cat === "MOVIES") return 5;
  if (cat === "SERIES" && !media.isSeriesContainer) return 5;
  return 0;
}

function isPlayPremiumActive() {
  const sub = state.playPremium;
  if (!sub) return false;
  const status = String(sub.status || "").toUpperCase();
  return Boolean(sub.active && status === "ACTIVE" && Number(sub.expiresAtMs || 0) > Date.now());
}

function isMediaUnlocked(media) {
  if (!media) return false;
  if (!isPaidMedia(media)) return true;
  if (state.isAdmin) return true;
  if (state.user && media.creatorId === state.user.uid) return true;
  const cat = String(media.category || "").toUpperCase();
  if ((cat === "MOVIES" || cat === "SERIES") && isPlayPremiumActive()) return true;
  const now = Date.now();
  return state.entitlements.some((ent) => {
    const matches = ent.mediaId === media.id || (Array.isArray(ent.bundleEpisodeIds) && ent.bundleEpisodeIds.includes(media.id));
    const st = String(ent.paymentStatus || "").toUpperCase();
    const verified = st === "VERIFIED" || st === "PAID_VERIFIED";
    return matches && verified && Number(ent.expiresAtMs || 0) > now;
  });
}

function canDownloadFreePlayMedia(media) {
  if (!media || !media.mediaUrl) return false;
  const cat = String(media.category || "").toUpperCase();
  if (!["CASUAL_VIDEOS", "SONGS", "PODCASTS"].includes(cat)) return false;
  if (state.user && media.creatorId === state.user.uid) return true;
  return media.allowDownload !== false;
}

function isAudioOnlyMedia(media) {
  const cat = String(media?.category || "").toUpperCase();
  const fmt = String(media?.mediaFormat || "").toUpperCase();
  const url = String(media?.mediaUrl || "").toLowerCase().split("?")[0];
  const audioExt = [".mp3", ".m4a", ".aac", ".ogg", ".wav"].some((ext) => url.endsWith(ext));
  return (cat === "SONGS" || cat === "PODCASTS") && (fmt.startsWith("AUDIO") || audioExt);
}

async function callAuthedFunction(endpoint, payload) {
  if (!state.user) throw new Error("Please sign in first.");
  const token = await state.user.getIdToken(false);
  const res = await fetch(`${FUNCTIONS_BASE_URL}/${endpoint}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Accept": "application/json",
      "Authorization": `Bearer ${token}`
    },
    body: JSON.stringify(payload || {})
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || data.message || `Request failed (${res.status})`);
  }
  return data;
}

function normalizeVersionStr(raw) {
  return String(raw || "")
    .trim()
    .replace(/^v/i, "")
    .split("-")[0]
    .split("+")[0]
    .trim();
}

function compareVersions(a, b) {
  const pa = normalizeVersionStr(a).split(".").map((n) => parseInt(n.replace(/\D/g, ""), 10) || 0);
  const pb = normalizeVersionStr(b).split(".").map((n) => parseInt(n.replace(/\D/g, ""), 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const va = pa[i] || 0;
    const vb = pb[i] || 0;
    if (va !== vb) return va - vb;
  }
  return 0;
}

function resolveUniversalSiteOrigin() {
  const configured = String(state.publicRelease?.websiteUrl || "").trim().replace(/\/+$/, "");
  if (
    configured.startsWith("https://") &&
    !configured.includes("github.io") &&
    !configured.includes("netlify.app") &&
    !configured.includes("github.com")
  ) {
    return configured;
  }
  if (window.location.origin && window.location.origin.startsWith("https://")) {
    return window.location.origin.replace(/\/+$/, "");
  }
  return UNIVERSAL_FALLBACK_ORIGIN;
}

function buildUniversalReferralLink() {
  const base = resolveUniversalSiteOrigin();
  const code = String(state.myReferralCode || "").trim().toUpperCase();
  if (!code) return `${base}/`;
  const handle = String(state.profile?.username || "")
    .trim()
    .replace(/^@+/, "")
    .replace(/[^a-zA-Z0-9._]/g, "")
    .slice(0, 30);
  return handle ? `${base}/?ref=${code}&by=${encodeURIComponent(handle)}` : `${base}/?ref=${code}`;
}

function captureIncomingReferralFromUrl() {
  try {
    const params = new URLSearchParams(window.location.search || "");
    const rawRef = (params.get("ref") || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    const rawBy = (params.get("by") || "").trim().replace(/[^a-zA-Z0-9._]/g, "").slice(0, 30);
    if (/^[A-Z0-9]{6,20}$/.test(rawRef)) {
      localStorage.setItem("circle_pending_ref_code", rawRef);
      if (rawBy) localStorage.setItem("circle_pending_ref_by", rawBy);
    }
    state.incomingRefCode = localStorage.getItem("circle_pending_ref_code") || "";
    state.incomingRefBy = localStorage.getItem("circle_pending_ref_by") || "";
  } catch (_) {}
}

async function performWebAppUpdate() {
  try {
    showToast("Updating CIRCLE to the latest version…");
    const liveVer = normalizeVersionStr(state.publicRelease?.versionName || "");
    if (liveVer) {
      localStorage.setItem("circle_web_ack_version", liveVer);
    }
    if ("caches" in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
    if (state.swRegistration) {
      await state.swRegistration.update().catch(() => {});
      if (state.swRegistration.waiting) {
        state.swRegistration.waiting.postMessage({ type: "SKIP_WAITING" });
      }
    }
  } catch (_) {}
  window.location.reload();
}

function refreshUniversalUpdateUi() {
  const rel = state.publicRelease;
  const liveVer = normalizeVersionStr(rel?.versionName || "") || APP_WEB_DEFAULT_VERSION;
  const ackVer = normalizeVersionStr(localStorage.getItem("circle_web_ack_version") || "") || APP_WEB_DEFAULT_VERSION;
  if (!localStorage.getItem("circle_web_ack_version") && liveVer) {
    localStorage.setItem("circle_web_ack_version", liveVer);
  }
  const hasNewRelease = compareVersions(liveVer, ackVer) > 0;
  const updateReady = state.swUpdateReady || hasNewRelease;

  const versionEl = $("profile-app-version");
  if (versionEl) {
    versionEl.textContent = updateReady
      ? `Update v${liveVer} available (current v${ackVer}) • Universal sync`
      : `Up to date (v${liveVer}) • Universal Phone, TV, PC & iPhone`;
  }
  const portalLink = $("profile-universal-portal-link");
  if (portalLink) {
    portalLink.href = `${resolveUniversalSiteOrigin()}/`;
  }

  const banner = $("update-banner");
  if (!banner) return;
  if (updateReady && !sessionStorage.getItem("circle_update_dismissed_" + liveVer)) {
    $("update-banner-title").textContent = `CIRCLE v${liveVer} Update Available`;
    $("update-banner-desc").textContent = rel?.releaseNotes
      ? String(rel.releaseNotes).slice(0, 120)
      : "Tap Update Now to refresh CIRCLE on PC & iPhone to the latest release.";
    banner.classList.remove("hidden");
  } else {
    banner.classList.add("hidden");
  }
}

function subscribePublicRelease() {
  onSnapshot(doc(db, "public_app_release", "latest"), (snap) => {
    state.publicRelease = snap.exists() ? snap.data() : null;
    refreshUniversalUpdateUi();
    renderProfileAndSidebar();
  }, () => {
    refreshUniversalUpdateUi();
  });
}

// ============================================================
// 1. PWA INSTALL & LIVE UPDATE HANDLING (PC Chrome/Edge + iPhone Safari)
// ============================================================
function setupPwaInstall() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/app/sw.js", { scope: "/app/" }).then((reg) => {
      state.swRegistration = reg;
      if (reg.waiting) {
        state.swUpdateReady = true;
        refreshUniversalUpdateUi();
      }
      reg.addEventListener("updatefound", () => {
        const nextWorker = reg.installing;
        if (!nextWorker) return;
        nextWorker.addEventListener("statechange", () => {
          if (nextWorker.state === "installed" && navigator.serviceWorker.controller) {
            state.swUpdateReady = true;
            refreshUniversalUpdateUi();
          }
        });
      });
    }).catch(() => {});
  }

  $("update-banner-cta").addEventListener("click", performWebAppUpdate);
  $("update-banner-close").addEventListener("click", () => {
    const liveVer = normalizeVersionStr(state.publicRelease?.versionName || "") || APP_WEB_DEFAULT_VERSION;
    sessionStorage.setItem("circle_update_dismissed_" + liveVer, "1");
    $("update-banner").classList.add("hidden");
  });
  $("profile-check-update-btn").addEventListener("click", async () => {
    if (state.swRegistration) {
      await state.swRegistration.update().catch(() => {});
    }
    const rel = state.publicRelease;
    const liveVer = normalizeVersionStr(rel?.versionName || "") || APP_WEB_DEFAULT_VERSION;
    const ackVer = normalizeVersionStr(localStorage.getItem("circle_web_ack_version") || "") || APP_WEB_DEFAULT_VERSION;
    if (state.swUpdateReady || compareVersions(liveVer, ackVer) > 0) {
      performWebAppUpdate();
    } else {
      showToast(`CIRCLE is up to date (v${liveVer}). Refreshing latest cache…`);
      performWebAppUpdate();
    }
  });

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    state.deferredInstallPrompt = e;
    $("sidebar-install-btn").classList.remove("hidden");
    $("mobile-install-btn").classList.remove("hidden");
    if (!isStandaloneMode() && !sessionStorage.getItem("circle_install_dismissed")) {
      $("install-banner-title").textContent = "Install CIRCLE Desktop App";
      $("install-banner-desc").textContent = "Launch CIRCLE straight from your PC taskbar or Mac Dock.";
      $("install-banner-cta").textContent = "Install App";
      $("install-banner").classList.remove("hidden");
    }
  });

  if (isIosDevice() && !isStandaloneMode()) {
    $("mobile-install-btn").classList.remove("hidden");
    $("mobile-install-btn").textContent = "Add App";
    if (isIosNonSafari()) {
      $("ios-chrome-notice").classList.remove("hidden");
    }
    if (!sessionStorage.getItem("circle_install_dismissed")) {
      $("install-banner-title").textContent = "Use CIRCLE as an iPhone App";
      $("install-banner-desc").textContent = "Tap Share ⬆️ in Safari → Add to Home Screen for full-screen app mode.";
      $("install-banner-cta").textContent = "Add to Home Screen";
      $("install-banner").classList.remove("hidden");
    }
  }

  const triggerInstall = async () => {
    if (state.deferredInstallPrompt) {
      state.deferredInstallPrompt.prompt();
      const choice = await state.deferredInstallPrompt.userChoice.catch(() => null);
      if (choice && choice.outcome === "accepted") {
        $("install-banner").classList.add("hidden");
        showToast("CIRCLE installed!");
      }
      state.deferredInstallPrompt = null;
    } else if (isIosDevice()) {
      $("ios-modal").classList.remove("hidden");
    } else {
      showToast("In Chrome or Edge, click the Install icon in the address bar to install CIRCLE.");
    }
  };

  $("install-banner-cta").addEventListener("click", triggerInstall);
  $("sidebar-install-btn").addEventListener("click", triggerInstall);
  $("mobile-install-btn").addEventListener("click", triggerInstall);
  $("profile-install-pc-btn").addEventListener("click", triggerInstall);
  $("profile-ios-guide-btn").addEventListener("click", () => $("ios-modal").classList.remove("hidden"));
  $("ios-close-btn").addEventListener("click", () => $("ios-modal").classList.add("hidden"));
  $("ios-done-btn").addEventListener("click", () => $("ios-modal").classList.add("hidden"));
  $("install-banner-close").addEventListener("click", () => {
    sessionStorage.setItem("circle_install_dismissed", "1");
    $("install-banner").classList.add("hidden");
  });
}

// ============================================================
// 2. AUTHENTICATION (Google Sign-In with iOS Safari fallback)
// ============================================================
async function handleGoogleSignIn() {
  const errEl = $("auth-error");
  const btn = $("btn-google-signin");
  errEl.classList.add("hidden");
  btn.disabled = true;
  btn.textContent = "Signing in with Google…";

  try {
    await signInWithPopup(auth, googleProvider);
  } catch (err) {
    const code = String(err?.code || "");
    if (
      code === "auth/popup-blocked" ||
      code === "auth/operation-not-supported-in-this-environment"
    ) {
      try {
        await signInWithRedirect(auth, googleProvider);
        return;
      } catch (redirErr) {
        errEl.textContent = redirErr?.message || "Could not start Google Sign-In.";
        errEl.classList.remove("hidden");
      }
    } else if (code !== "auth/popup-closed-by-user" && code !== "auth/cancelled-popup-request") {
      errEl.textContent = err?.message || "Google Sign-In failed. Please try again.";
      errEl.classList.remove("hidden");
    }
  } finally {
    btn.disabled = false;
    btn.textContent = "Continue with Google";
  }
}

function clearSubscriptions() {
  state.unsubs.forEach((fn) => { try { fn(); } catch (_) {} });
  state.unsubs = [];
  if (state.chatUnsub) { try { state.chatUnsub(); } catch (_) {} state.chatUnsub = null; }
  if (state.seriesUnsub) { try { state.seriesUnsub(); } catch (_) {} state.seriesUnsub = null; }
  if (state.commentsUnsub) { try { state.commentsUnsub(); } catch (_) {} state.commentsUnsub = null; }
}

function subscribeUserData(user) {
  clearSubscriptions();
  const uid = user.uid;

  // 1. Public profile
  state.unsubs.push(
    onSnapshot(doc(db, "publicProfiles", uid), (snap) => {
      state.profile = snap.exists() ? { id: snap.id, ...snap.data() } : null;
      renderProfileAndSidebar();
    }, () => {})
  );

  // 1b. User's referral code for universal all-devices invite sharing
  state.unsubs.push(
    onSnapshot(query(collection(db, "referralCodes"), where("ownerId", "==", uid), limit(1)), (snap) => {
      state.myReferralCode = snap.empty ? "" : snap.docs[0].id;
      renderProfileAndSidebar();
    }, () => {})
  );

  // 2. CIRCLE Play Media Catalog
  state.unsubs.push(
    onSnapshot(query(collection(db, "playMedia"), limit(150)), (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      list.sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt));
      state.mediaItems = list;
      renderPlayCatalog();
      refreshActivePlayerUnlockState();
    }, () => {})
  );

  // 3. Play Entitlements (live unlock across Phone / PC / iPhone / TV!)
  state.unsubs.push(
    onSnapshot(query(collection(db, "playEntitlements"), where("userId", "==", uid)), (snap) => {
      state.entitlements = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      renderPlayCatalog();
      renderProfileAndSidebar();
      refreshActivePlayerUnlockState();
      checkMpesaModalAutoUnlock();
    }, () => {})
  );

  // 4. Play Premium 30-day Subscription
  state.unsubs.push(
    onSnapshot(doc(db, "playPremiumSubscriptions", uid), (snap) => {
      state.playPremium = snap.exists() ? { id: snap.id, ...snap.data() } : null;
      renderPlayCatalog();
      renderProfileAndSidebar();
      refreshActivePlayerUnlockState();
      checkMpesaModalAutoUnlock();
    }, () => {})
  );

  // 5. Posts Feed (PUBLIC + signed-in user's own posts — matches firestore.rules)
  const mergePosts = () => {
    const byId = new Map();
    state.postsPublic.forEach((p) => byId.set(p.id, p));
    state.postsMine.forEach((p) => byId.set(p.id, p));
    const merged = Array.from(byId.values());
    merged.sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt));
    state.posts = merged;
    renderPosts();
  };
  state.unsubs.push(
    onSnapshot(query(collection(db, "posts"), where("audience", "==", "PUBLIC"), limit(60)), (snap) => {
      state.postsPublic = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      mergePosts();
    }, () => {})
  );
  state.unsubs.push(
    onSnapshot(query(collection(db, "posts"), where("authorId", "==", uid), limit(30)), (snap) => {
      state.postsMine = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      mergePosts();
    }, () => {})
  );

  // 6. Reels Feed (privacy == PUBLIC + own reels — matches firestore.rules)
  const mergeReels = () => {
    const byId = new Map();
    state.reelsPublic.forEach((r) => byId.set(r.id, r));
    state.reelsMine.forEach((r) => byId.set(r.id, r));
    const merged = Array.from(byId.values());
    merged.sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt));
    state.reels = merged;
    renderReels();
  };
  state.unsubs.push(
    onSnapshot(query(collection(db, "playReels"), where("privacy", "==", "PUBLIC"), limit(40)), (snap) => {
      state.reelsPublic = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      mergeReels();
    }, () => {})
  );
  state.unsubs.push(
    onSnapshot(query(collection(db, "playReels"), where("authorId", "==", uid), limit(20)), (snap) => {
      state.reelsMine = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      mergeReels();
    }, () => {})
  );

  // 7. Real-Time Conversations
  state.unsubs.push(
    onSnapshot(query(collection(db, "conversations"), where("memberUids", "array-contains", uid)), (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      list.sort((a, b) => tsToMs(b.lastMessageAt || b.updatedAt || b.createdAt) - tsToMs(a.lastMessageAt || a.updatedAt || a.createdAt));
      state.conversations = list;
      renderConversations();
      if (state.activeConvId) {
        const active = list.find((c) => c.id === state.activeConvId);
        if (active) renderActiveChatHeaderAndAccess(active);
      }
    }, () => {})
  );
}

// ============================================================
// 3. NAVIGATION TABS
// ============================================================
const TAB_TITLES = {
  play: "CIRCLE Play",
  posts: "Posts",
  reels: "Reels",
  messages: "Messages",
  profile: "Profile & TV"
};

function pauseInlineFeedMedia() {
  document.querySelectorAll("#reels-grid video, #posts-list video, #chat-messages video, #chat-messages audio").forEach((m) => {
    try { m.pause(); } catch (_) {}
  });
}

function switchTab(tabId) {
  pauseInlineFeedMedia();
  state.activeTab = tabId;
  document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${tabId}`));
  document.querySelectorAll(".nav-item, .bottom-nav-item").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tabId);
  });
  $("mobile-page-title").textContent = TAB_TITLES[tabId] || "CIRCLE";
}

// ============================================================
// 4. CIRCLE PLAY CATALOG + PLAYER + LIVE M-PESA UNLOCK
// ============================================================
function getVisiblePlayCatalog() {
  const uid = state.user?.uid || "";
  const q = state.playSearch.trim().toLowerCase();
  return state.mediaItems.filter((item) => {
    const cat = String(item.category || "").toUpperCase();
    if (!["MOVIES", "SERIES", "CASUAL_VIDEOS", "SONGS", "PODCASTS"].includes(cat)) return false;
    // Hide child series episodes from top-level cards (shown inside their parent Series)
    if (cat === "SERIES" && !item.isSeriesContainer && item.seriesId) return false;
    const vis = String(item.visibility || "PUBLIC").toUpperCase();
    const canSee = vis === "PUBLIC" || state.isAdmin || item.creatorId === uid ||
      (Array.isArray(item.privateViewerIds) && item.privateViewerIds.includes(uid));
    if (!canSee) return false;
    if (state.playCategory !== "ALL" && cat !== state.playCategory) return false;
    if (q) {
      const creatorSearch = isMovieOrSeries(item) ? "" : (item.creatorName || "");
      const hay = `${item.title || ""} ${creatorSearch} ${item.genre || ""} ${item.description || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderPlayCatalog() {
  const items = getVisiblePlayCatalog();
  const heroSlot = $("play-hero-slot");
  const grid = $("play-grid");
  const empty = $("play-empty");
  clearNode(heroSlot);
  clearNode(grid);

  if (items.length === 0) {
    empty.classList.remove("hidden");
    return;
  }
  empty.classList.add("hidden");

  // Featured Hero when viewing ALL without search
  if (state.playCategory === "ALL" && !state.playSearch.trim()) {
    const feat = items.find((i) => i.featured) || items.find((i) => i.category === "MOVIES") || items[0];
    if (feat) {
      const hero = el("div", "play-hero");
      if (feat.coverUrl) {
        const bg = el("img", "play-hero-bg");
        bg.src = feat.coverUrl;
        bg.alt = feat.title || "Featured";
        hero.appendChild(bg);
      }
      hero.appendChild(el("div", "play-hero-scrim"));
      const body = el("div", "play-hero-body");
      const unlocked = isMediaUnlocked(feat);
      const paid = isPaidMedia(feat);
      body.appendChild(el("span", unlocked || !paid ? "chip chip-green" : "chip chip-gold",
        feat.isSeriesContainer ? "SERIES" : (!paid ? "FREE" : (unlocked ? "UNLOCKED" : `KSh ${effectivePriceKsh(feat)}`))
      ));
      body.appendChild(el("h3", "", feat.title || "Featured on CIRCLE Play"));
      if (feat.description) body.appendChild(el("p", "small muted", feat.description.slice(0, 150)));
      const actions = el("div", "play-hero-actions");
      const watchBtn = el("button", "btn btn-primary",
        feat.isSeriesContainer ? "Browse Episodes" : (unlocked || !paid ? "▶ Watch Now" : "▶ 3-Min Free Preview")
      );
      watchBtn.type = "button";
      watchBtn.addEventListener("click", () => openMediaPlayer(feat));
      actions.appendChild(watchBtn);
      if (paid && !unlocked && !feat.isSeriesContainer) {
        const unlockBtn = el("button", "btn btn-gold", `Unlock KSh ${effectivePriceKsh(feat)} (M-PESA)`);
        unlockBtn.type = "button";
        unlockBtn.addEventListener("click", () => openMpesaModal(feat, false));
        actions.appendChild(unlockBtn);
      }
      if (feat.trailerYoutubeId) {
        const trailerBtn = el("button", "btn btn-red", "▶ Watch Official Trailer");
        trailerBtn.type = "button";
        trailerBtn.addEventListener("click", () => openTrailerModal(feat));
        actions.appendChild(trailerBtn);
      }
      body.appendChild(actions);
      hero.appendChild(body);
      heroSlot.appendChild(hero);
    }
  }

  items.forEach((media) => {
    const card = el("article", "media-card");
    const thumbWrap = el("div", "media-thumb-wrap");
    if (media.coverUrl) {
      const img = el("img", "media-thumb");
      img.src = media.coverUrl;
      img.alt = media.title || "";
      img.loading = "lazy";
      thumbWrap.appendChild(img);
    } else {
      const icon = media.category === "SONGS" ? "🎵" : (media.category === "PODCASTS" ? "🎙️" : "🎬");
      thumbWrap.appendChild(el("div", "media-thumb-fallback", icon));
    }

    const paid = isPaidMedia(media);
    const unlocked = isMediaUnlocked(media);
    const badgeLabel = media.isSeriesContainer
      ? (media.episodeCount > 0 ? `${media.episodeCount} EPS` : "SERIES")
      : (!paid ? "FREE" : (unlocked ? "UNLOCKED" : `KSh ${effectivePriceKsh(media)}`));
    const badgeClass = !paid || unlocked ? "chip chip-green media-badge"
      : (media.isSeriesContainer ? "chip chip-violet media-badge" : "chip chip-gold media-badge");
    thumbWrap.appendChild(el("span", badgeClass, badgeLabel));
    card.appendChild(thumbWrap);

    const body = el("div", "media-card-body");
    body.appendChild(el("div", "media-title truncate", media.title || "Untitled"));
    const meta = isMovieOrSeries(media)
      ? ([media.genre, media.releaseYear, media.trailerYoutubeId ? "Official Trailer" : ""].filter(Boolean).join(" • ") || media.category)
      : ([media.creatorName, media.genre].filter(Boolean).join(" • ") || media.category);
    body.appendChild(el("div", "media-meta truncate", meta));
    card.appendChild(body);

    card.addEventListener("click", () => openMediaPlayer(media));
    grid.appendChild(card);
  });
}

function openTrailerModal(media) {
  const ytId = String(media?.trailerYoutubeId || "").trim();
  if (!ytId) return;
  try { $("player-video").pause(); } catch (_) {}
  try { $("player-audio").pause(); } catch (_) {}
  $("trailer-modal-title").textContent = `${media.title || "Movie"} — Official Trailer`;
  $("trailer-modal-sub").textContent = media.trailerTitle || "Free Official Trailer • Watch before unlocking";
  $("trailer-synopsis").textContent = media.description || "";
  $("trailer-iframe").src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(ytId)}?autoplay=1&rel=0&modestbranding=1&playsinline=1`;
  $("trailer-modal").classList.remove("hidden");
}

function closeTrailerModal() {
  $("trailer-iframe").src = "about:blank";
  $("trailer-modal").classList.add("hidden");
}

function openMediaPlayer(media) {
  pauseInlineFeedMedia();
  state.activePlayerMedia = media;
  state.previewWatchedSec = 0;
  state.previewLastTickMs = 0;
  if (state.seriesUnsub) { try { state.seriesUnsub(); } catch (_) {} state.seriesUnsub = null; }

  const modal = $("player-modal");
  const videoEl = $("player-video");
  const audioWrap = $("player-audio-wrap");
  const audioEl = $("player-audio");
  const lockOverlay = $("player-lock-overlay");
  const previewPill = $("player-preview-pill");
  const unlockBtn = $("player-unlock-btn");
  const trailerBtn = $("player-trailer-btn");
  const dlBtn = $("player-download-btn");
  const epSection = $("series-episodes-section");

  $("player-title").textContent = media.title || "CIRCLE Play";
  $("player-meta").textContent = isMovieOrSeries(media)
    ? [media.genre, media.releaseYear, media.category].filter(Boolean).join(" • ")
    : [media.creatorName, media.genre, media.category].filter(Boolean).join(" • ");
  $("player-description").textContent = media.description || "";
  lockOverlay.classList.add("hidden");

  if (media.trailerYoutubeId) {
    trailerBtn.classList.remove("hidden");
  } else {
    trailerBtn.classList.add("hidden");
  }

  // Reset active media elements
  videoEl.pause();
  videoEl.removeAttribute("src");
  audioEl.pause();
  audioEl.removeAttribute("src");

  if (media.isSeriesContainer) {
    videoEl.classList.add("hidden");
    audioWrap.classList.add("hidden");
    previewPill.classList.add("hidden");
    unlockBtn.classList.add("hidden");
    dlBtn.classList.add("hidden");
    epSection.classList.remove("hidden");
    loadSeriesEpisodes(media.id);
    modal.classList.remove("hidden");
    return;
  }

  epSection.classList.add("hidden");
  const paid = isPaidMedia(media);
  const unlocked = isMediaUnlocked(media);
  const enforcePreview = paid && !unlocked;
  const streamUrl = (enforcePreview && media.previewUrl) ? media.previewUrl : (media.mediaUrl || media.previewUrl || "");

  if (enforcePreview) {
    previewPill.classList.remove("hidden");
    previewPill.textContent = "Free Preview • 3:00 left";
    unlockBtn.classList.remove("hidden");
    unlockBtn.textContent = `Unlock KSh ${effectivePriceKsh(media)}`;
  } else {
    previewPill.classList.add("hidden");
    unlockBtn.classList.add("hidden");
  }

  if (canDownloadFreePlayMedia(media)) {
    dlBtn.href = media.mediaUrl;
    dlBtn.classList.remove("hidden");
  } else {
    dlBtn.classList.add("hidden");
  }

  if (isAudioOnlyMedia(media)) {
    videoEl.classList.add("hidden");
    audioWrap.classList.remove("hidden");
    $("player-audio-cover").src = media.coverUrl || "/assets/circle-logo.png";
    $("player-audio-title").textContent = media.title || "Audio Track";
    audioEl.src = streamUrl;
    audioEl.play().catch(() => {});
  } else {
    audioWrap.classList.add("hidden");
    videoEl.classList.remove("hidden");
    videoEl.poster = media.coverUrl || "";
    videoEl.src = streamUrl;
    videoEl.play().catch(() => {});
  }

  // Record view non-blocking
  updateDoc(doc(db, "playMedia", media.id), {
    viewsCount: increment(1),
    updatedAt: serverTimestamp()
  }).catch(() => {});

  modal.classList.remove("hidden");
}

function loadSeriesEpisodes(seriesId) {
  const listEl = $("series-episodes-list");
  clearNode(listEl);
  listEl.appendChild(el("div", "tiny muted", "Loading episodes…"));

  state.seriesUnsub = onSnapshot(
    query(collection(db, "playMedia"), where("seriesId", "==", seriesId)),
    (snap) => {
      const eps = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((e) => !e.isSeriesContainer)
        .sort((a, b) => (Number(a.seasonNumber || 1) - Number(b.seasonNumber || 1)) || (Number(a.episodeNumber || 1) - Number(b.episodeNumber || 1)));
      state.activeSeriesEpisodes = eps;
      clearNode(listEl);
      if (eps.length === 0) {
        listEl.appendChild(el("div", "tiny muted", "No episodes uploaded yet."));
        return;
      }
      eps.forEach((ep) => {
        const epUnlocked = isMediaUnlocked(ep);
        const card = el("div", "episode-card");
        const top = el("div", "modal-header");
        top.appendChild(el("strong", "tiny", `S${ep.seasonNumber || 1} • E${ep.episodeNumber || 1}`));
        top.appendChild(el("span", epUnlocked ? "chip chip-green" : "chip chip-gold", epUnlocked ? "WATCH" : `KSh ${effectivePriceKsh(ep)}`));
        card.appendChild(top);
        card.appendChild(el("div", "strong small truncate", ep.title || `Episode ${ep.episodeNumber || 1}`));
        card.appendChild(el("div", "tiny muted", epUnlocked ? "Click to play full episode" : "3-min preview or unlock with M-PESA"));
        card.addEventListener("click", () => openMediaPlayer(ep));
        listEl.appendChild(card);
      });
    },
    () => {
      clearNode(listEl);
      listEl.appendChild(el("div", "tiny muted", "Could not load episodes right now."));
    }
  );
}

function refreshActivePlayerUnlockState() {
  const media = state.activePlayerMedia;
  if (!media || media.isSeriesContainer) return;
  if (isMediaUnlocked(media)) {
    const wasLockedOrPreview = !$("player-lock-overlay").classList.contains("hidden") ||
      !$("player-preview-pill").classList.contains("hidden");
    $("player-lock-overlay").classList.add("hidden");
    $("player-preview-pill").classList.add("hidden");
    $("player-unlock-btn").classList.add("hidden");
    if (wasLockedOrPreview && media.mediaUrl) {
      const targetEl = isAudioOnlyMedia(media) ? $("player-audio") : $("player-video");
      if (targetEl.src !== media.mediaUrl) {
        const resumeAt = Number.isFinite(targetEl.currentTime) ? targetEl.currentTime : 0;
        targetEl.src = media.mediaUrl;
        targetEl.addEventListener("loadedmetadata", () => {
          if (resumeAt > 1 && Number.isFinite(targetEl.duration) && resumeAt < targetEl.duration) {
            try { targetEl.currentTime = resumeAt; } catch (_) {}
          }
          targetEl.play().catch(() => {});
        }, { once: true });
      } else if (targetEl.paused) {
        targetEl.play().catch(() => {});
      }
      showToast("Unlocked! Full video ready.");
    }
  }
}

function closeMediaPlayer() {
  $("player-video").pause();
  $("player-video").removeAttribute("src");
  $("player-audio").pause();
  $("player-audio").removeAttribute("src");
  $("player-modal").classList.add("hidden");
  state.activePlayerMedia = null;
  if (state.seriesUnsub) { try { state.seriesUnsub(); } catch (_) {} state.seriesUnsub = null; }
}

function setupPlayerPreviewGuard() {
  const videoEl = $("player-video");
  const audioEl = $("player-audio");

  const tickGuard = (mediaEl) => {
    const media = state.activePlayerMedia;
    if (!media || media.isSeriesContainer) return;
    if (!isPaidMedia(media) || isMediaUnlocked(media)) return;

    const now = performance.now();
    if (!mediaEl.paused && !mediaEl.ended) {
      if (state.previewLastTickMs > 0) {
        const dtSec = Math.min(1.5, Math.max(0, (now - state.previewLastTickMs) / 1000));
        state.previewWatchedSec += dtSec;
      }
      state.previewLastTickMs = now;
    } else {
      state.previewLastTickMs = 0;
    }

    const dur = Number.isFinite(mediaEl.duration) && mediaEl.duration > 0 ? mediaEl.duration : 0;
    const limitSec = dur > 0 && dur < PREVIEW_LIMIT_SEC ? Math.max(30, dur / 2) : PREVIEW_LIMIT_SEC;
    const leftSec = Math.max(0, Math.ceil(limitSec - state.previewWatchedSec));
    const mins = Math.floor(leftSec / 60);
    const secs = String(leftSec % 60).padStart(2, "0");
    $("player-preview-pill").textContent = `Free Preview • ${mins}:${secs} left`;

    if (state.previewWatchedSec >= limitSec) {
      mediaEl.pause();
      $("player-lock-overlay").classList.remove("hidden");
    }
  };

  [videoEl, audioEl].forEach((m) => {
    m.addEventListener("timeupdate", () => tickGuard(m));
    m.addEventListener("play", () => {
      const media = state.activePlayerMedia;
      if (media && isPaidMedia(media) && !isMediaUnlocked(media)) {
        const dur = Number.isFinite(m.duration) && m.duration > 0 ? m.duration : 0;
        const limitSec = dur > 0 && dur < PREVIEW_LIMIT_SEC ? Math.max(30, dur / 2) : PREVIEW_LIMIT_SEC;
        if (state.previewWatchedSec >= limitSec) {
          m.pause();
          $("player-lock-overlay").classList.remove("hidden");
          return;
        }
      }
      state.previewLastTickMs = performance.now();
    });
    m.addEventListener("pause", () => { state.previewLastTickMs = 0; });
    m.addEventListener("seeking", () => { state.previewLastTickMs = 0; });
  });
}

// ============================================================
// 5. LIVE M-PESA STK PUSH UNLOCK (PC & iPhone)
// ============================================================
function openMpesaModal(media, premiumOnly) {
  state.mpesaTargetMedia = media || null;
  state.mpesaPremiumOnly = Boolean(premiumOnly || !media);
  state.mpesaSelectedPremium = state.mpesaPremiumOnly;
  clearInterval(state.mpesaPollingTimer);

  const savedPhone = localStorage.getItem("circle_mpesa_phone") || "";
  $("mpesa-phone-input").value = savedPhone;
  $("mpesa-status").classList.add("hidden");
  $("mpesa-submit-btn").disabled = false;

  const toggle = $("mpesa-plan-toggle");
  if (state.mpesaPremiumOnly) {
    toggle.classList.add("hidden");
    $("mpesa-modal-title").textContent = "CIRCLE Play Premium (KSh 150)";
  } else {
    toggle.classList.remove("hidden");
    $("mpesa-modal-title").textContent = `Unlock "${media.title || "Title"}"`;
    $("plan-single-price").textContent = `KSh ${effectivePriceKsh(media)} • 10 hrs`;
  }
  updateMpesaPlanButtons();
  $("mpesa-modal").classList.remove("hidden");
}

function updateMpesaPlanButtons() {
  $("plan-single-btn").classList.toggle("active", !state.mpesaSelectedPremium);
  $("plan-premium-btn").classList.toggle("active", state.mpesaSelectedPremium);
  const amount = state.mpesaSelectedPremium ? 150 : effectivePriceKsh(state.mpesaTargetMedia || { category: "MOVIES" });
  $("mpesa-submit-btn").textContent = `Send M-PESA Prompt (KSh ${amount})`;
}

function closeMpesaModal() {
  clearInterval(state.mpesaPollingTimer);
  $("mpesa-modal").classList.add("hidden");
}

function checkMpesaModalAutoUnlock() {
  if ($("mpesa-modal").classList.contains("hidden")) return;
  const unlocked = state.mpesaSelectedPremium
    ? isPlayPremiumActive()
    : (state.mpesaTargetMedia && isMediaUnlocked(state.mpesaTargetMedia));
  if (unlocked) {
    clearInterval(state.mpesaPollingTimer);
    const st = $("mpesa-status");
    st.className = "alert alert-success";
    st.textContent = "Unlocked! You can now watch full length on PC, iPhone, Android & TV.";
    st.classList.remove("hidden");
    setTimeout(() => {
      closeMpesaModal();
      if (state.activePlayerMedia && !state.activePlayerMedia.isSeriesContainer) {
        openMediaPlayer(state.activePlayerMedia);
      }
    }, 1000);
  }
}

async function handleMpesaSubmit(e) {
  e.preventDefault();
  const phoneRaw = $("mpesa-phone-input").value.trim();
  const normalized = normalizeKenyaPhone(phoneRaw);
  const statusEl = $("mpesa-status");
  const submitBtn = $("mpesa-submit-btn");

  if (!normalized) {
    statusEl.className = "alert alert-error";
    statusEl.textContent = "Enter a valid Kenyan M-PESA number (07XXXXXXXX or 01XXXXXXXX).";
    statusEl.classList.remove("hidden");
    return;
  }

  localStorage.setItem("circle_mpesa_phone", phoneRaw);
  submitBtn.disabled = true;
  statusEl.className = "alert alert-info";
  statusEl.textContent = "Sending Safaricom M-PESA prompt to your phone…";
  statusEl.classList.remove("hidden");

  const isPrem = state.mpesaSelectedPremium || !state.mpesaTargetMedia;
  const media = state.mpesaTargetMedia;
  const idemp = `web_${isPrem ? "prem" : media.id}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const payload = isPrem ? {
    idempotencyKey: idemp,
    purpose: "PLAY_PREMIUM",
    title: "CIRCLE Play Premium (30 Days)",
    targetId: state.user.uid,
    totalAmountKsh: 150,
    paymentMethod: "CHOICE_A_FULL_EXTERNAL",
    mpesaPhone: normalized,
    metadata: { planType: "PLAY_MONTHLY_150", source: "WEB_PC_IOS" }
  } : {
    idempotencyKey: idemp,
    purpose: "PLAY_MEDIA",
    title: `Unlock ${media.title || "Title"}`.slice(0, 60),
    targetId: media.id,
    totalAmountKsh: effectivePriceKsh(media),
    paymentMethod: "CHOICE_A_FULL_EXTERNAL",
    mpesaPhone: normalized,
    metadata: {
      mediaId: media.id,
      mediaTitle: media.title || "",
      category: media.category || "MOVIES",
      seriesId: media.seriesId || "",
      creatorId: media.creatorId || "",
      accessMode: "STREAMING_10H",
      source: "WEB_PC_IOS"
    }
  };

  try {
    const resp = await callAuthedFunction("initiateDarajaStkPush", payload);
    statusEl.className = "alert alert-info";
    statusEl.textContent = "M-PESA prompt sent! Enter your M-PESA PIN on your phone — unlocking automatically…";

    const paymentRequestId = resp.paymentRequestId || "";
    const checkoutRequestId = resp.checkoutRequestId || "";
    let attempts = 0;
    clearInterval(state.mpesaPollingTimer);
    state.mpesaPollingTimer = setInterval(async () => {
      attempts += 1;
      if (attempts > 25) {
        clearInterval(state.mpesaPollingTimer);
        submitBtn.disabled = false;
        statusEl.textContent = "Still waiting for confirmation. Once paid, your access unlocks automatically.";
        return;
      }
      try {
        const q = await callAuthedFunction("queryDarajaStkStatus", { paymentRequestId, checkoutRequestId });
        const st = String(q.status || "").toUpperCase();
        if (q.settled || st === "PAYMENT_SUCCESSFUL" || st === "COMPLETED") {
          clearInterval(state.mpesaPollingTimer);
          statusEl.className = "alert alert-success";
          statusEl.textContent = "Payment confirmed! Unlocking now…";
        } else if (!q.pending && (st === "PAYMENT_FAILED" || st === "PAYMENT_CANCELLED" || st === "FAILED" || st === "CANCELLED")) {
          const desc = String(q.resultDesc || "").toLowerCase();
          if (!desc.includes("under processing") && !desc.includes("being processed")) {
            clearInterval(state.mpesaPollingTimer);
            submitBtn.disabled = false;
            statusEl.className = "alert alert-error";
            statusEl.textContent = q.resultDesc || "M-PESA payment was cancelled. Try again.";
          }
        }
      } catch (_) {}
    }, 3000);
  } catch (err) {
    submitBtn.disabled = false;
    statusEl.className = "alert alert-error";
    statusEl.textContent = err.message || "Could not initiate M-PESA payment.";
  }
}

// ============================================================
// 6. POSTS FEED + COMPOSER + LIKES + COMMENTS
// ============================================================
function renderPosts() {
  const list = $("posts-list");
  const empty = $("posts-empty");
  clearNode(list);

  if (state.posts.length === 0) {
    empty.classList.remove("hidden");
    return;
  }
  empty.classList.add("hidden");

  state.posts.forEach((post) => {
    const card = el("article", "post-card");
    const head = el("div", "post-head");
    const av = el("img", "avatar-sm");
    av.src = post.authorAvatarUrl || "/assets/circle-logo.png";
    av.alt = post.authorUsername || "Member";
    head.appendChild(av);

    const meta = el("div");
    meta.appendChild(el("div", "strong small", `@${post.authorUsername || "member"}${post.authorVerified ? " ✓" : ""}`));
    meta.appendChild(el("div", "tiny muted", formatTimeAgo(tsToMs(post.createdAt))));
    head.appendChild(meta);
    card.appendChild(head);

    const bodyText = post.textBody || post.caption || "";
    if (bodyText) card.appendChild(el("div", "post-text", bodyText));

    const urls = Array.isArray(post.mediaUrls) ? post.mediaUrls : [];
    if (urls.length > 0) {
      if (String(post.postType || "").toUpperCase() === "VIDEO") {
        const vid = el("video", "post-media");
        vid.src = urls[0];
        vid.controls = true;
        vid.playsInline = true;
        vid.setAttribute("webkit-playsinline", "");
        vid.preload = "metadata";
        card.appendChild(vid);
      } else {
        const img = el("img", "post-media");
        img.src = urls[0];
        img.alt = post.caption || "Post photo";
        img.loading = "lazy";
        card.appendChild(img);
      }
    }

    const actions = el("div", "post-actions");
    const likeBtn = el("button", "btn btn-ghost btn-xs", `❤️ ${Number(post.likesCount || 0)}`);
    likeBtn.type = "button";
    likeBtn.addEventListener("click", () => togglePostLike(post));

    const commentBtn = el("button", "btn btn-ghost btn-xs", `💬 ${Number(post.commentsCount || 0)} Comments`);
    commentBtn.type = "button";
    commentBtn.addEventListener("click", () => openCommentsModal(post));

    actions.appendChild(likeBtn);
    actions.appendChild(commentBtn);
    card.appendChild(actions);
    list.appendChild(card);
  });
}

async function handleCreatePost(e) {
  e.preventDefault();
  const textInput = $("post-composer-text");
  const status = $("post-composer-status");
  const submitBtn = $("post-composer-submit");
  const body = textInput.value.trim();
  if (!body) return;

  submitBtn.disabled = true;
  status.textContent = "Publishing post…";
  const username = (state.profile?.username || state.user.displayName || "circle_member").replace(/\s+/g, "_").slice(0, 36);
  const avatarUrl = state.profile?.avatarUrl || state.user.photoURL || "";
  const hashtags = (body.match(/#[A-Za-z0-9_]+/g) || []).slice(0, 10);

  try {
    await addDoc(collection(db, "posts"), {
      authorId: state.user.uid,
      authorUsername: username,
      authorAvatarUrl: avatarUrl,
      authorVerified: Boolean(state.profile?.verified),
      postType: "TEXT",
      caption: body.slice(0, 950),
      textBody: body.slice(0, 1950),
      mediaUrls: [],
      hashtags,
      audience: $("post-composer-audience").value || "PUBLIC",
      likesCount: 0,
      commentsCount: 0,
      goldenLikesCount: 0,
      goldenLikesTotalKsh: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    textInput.value = "";
    status.textContent = "";
    showToast("Post published!");
  } catch (err) {
    status.textContent = err.message || "Could not publish post.";
  } finally {
    submitBtn.disabled = false;
  }
}

async function togglePostLike(post) {
  const uid = state.user.uid;
  const likeRef = doc(db, "posts", post.id, "likes", uid);
  const postRef = doc(db, "posts", post.id);
  try {
    const existing = await getDoc(likeRef);
    if (existing.exists()) {
      await deleteDoc(likeRef);
      await updateDoc(postRef, { likesCount: increment(-1), updatedAt: serverTimestamp() });
    } else {
      await setDoc(likeRef, { userId: uid, postId: post.id, createdAt: serverTimestamp() });
      await updateDoc(postRef, { likesCount: increment(1), updatedAt: serverTimestamp() });
    }
  } catch (_) {
    showToast("Could not update like right now.");
  }
}

function openCommentsModal(post) {
  state.commentsPostId = post.id;
  if (state.commentsUnsub) { try { state.commentsUnsub(); } catch (_) {} }
  const listEl = $("comments-list");
  clearNode(listEl);
  listEl.appendChild(el("div", "tiny muted", "Loading comments…"));
  $("comments-modal").classList.remove("hidden");

  state.commentsUnsub = onSnapshot(collection(db, "posts", post.id, "comments"), (snap) => {
    const comments = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => tsToMs(a.createdAt) - tsToMs(b.createdAt));
    clearNode(listEl);
    if (comments.length === 0) {
      listEl.appendChild(el("div", "tiny muted", "No comments yet. Be the first!"));
      return;
    }
    comments.forEach((c) => {
      const row = el("div", "comment-item");
      row.appendChild(el("div", "strong tiny", `@${c.authorUsername || "member"}`));
      row.appendChild(el("div", "", c.text || ""));
      listEl.appendChild(row);
    });
  });
}

async function handleSubmitComment(e) {
  e.preventDefault();
  const postId = state.commentsPostId;
  const input = $("comments-input");
  const text = input.value.trim();
  if (!postId || !text) return;

  const username = (state.profile?.username || state.user.displayName || "circle_member").replace(/\s+/g, "_").slice(0, 36);
  try {
    await addDoc(collection(db, "posts", postId, "comments"), {
      postId,
      authorId: state.user.uid,
      authorUsername: username,
      authorAvatarUrl: state.profile?.avatarUrl || state.user.photoURL || "",
      commentType: "TEXT",
      text: text.slice(0, 580),
      parentCommentId: "",
      audioUrl: "",
      audioDurationSec: 0,
      uploadStatus: "UPLOADED",
      likesCount: 0,
      createdAt: serverTimestamp()
    });
    await updateDoc(doc(db, "posts", postId), { commentsCount: increment(1), updatedAt: serverTimestamp() }).catch(() => {});
    input.value = "";
  } catch (err) {
    showToast(err.message || "Could not post comment.");
  }
}

// ============================================================
// 7. REELS (Video, Multi-Photo manual swipe, and Text Reels)
// ============================================================
function renderReels() {
  const grid = $("reels-grid");
  const empty = $("reels-empty");
  clearNode(grid);
  if (state.reels.length === 0) {
    empty.classList.remove("hidden");
    return;
  }
  empty.classList.add("hidden");

  state.reels.forEach((reel) => {
    const card = el("article", "reel-card");
    const box = el("div", "reel-media-box");
    const rType = String(reel.reelType || "VIDEO").toUpperCase();
    const urls = Array.isArray(reel.mediaUrls) ? reel.mediaUrls.filter(Boolean) : [];
    const fallbackVideo = reel.videoUrl || urls[0] || "";
    const photoList = urls.length > 0 ? urls : (Array.isArray(reel.photoUrls) ? reel.photoUrls.filter(Boolean) : []);

    if (rType === "VIDEO" && fallbackVideo) {
      const vid = el("video");
      vid.src = fallbackVideo;
      if (reel.coverUrl) vid.poster = reel.coverUrl;
      vid.controls = true;
      vid.playsInline = true;
      vid.setAttribute("webkit-playsinline", "");
      vid.preload = "metadata";
      box.appendChild(vid);
    } else if (rType === "PHOTO" && photoList.length > 0) {
      let idx = 0;
      const img = el("img");
      img.src = photoList[0];
      img.alt = reel.caption || "Photo reel";
      img.loading = "lazy";
      box.appendChild(img);
      if (photoList.length > 1) {
        const counter = el("span", "chip chip-violet reel-photo-counter", `1 / ${photoList.length}`);
        const prevBtn = el("button", "reel-nav-btn reel-nav-prev", "‹");
        const nextBtn = el("button", "reel-nav-btn reel-nav-next", "›");
        prevBtn.type = "button";
        nextBtn.type = "button";
        prevBtn.setAttribute("aria-label", "Previous photo");
        nextBtn.setAttribute("aria-label", "Next photo");
        const updateSlide = () => {
          img.src = photoList[idx];
          counter.textContent = `${idx + 1} / ${photoList.length}`;
        };
        prevBtn.addEventListener("click", () => { idx = (idx - 1 + photoList.length) % photoList.length; updateSlide(); });
        nextBtn.addEventListener("click", () => { idx = (idx + 1) % photoList.length; updateSlide(); });
        box.appendChild(counter);
        box.appendChild(prevBtn);
        box.appendChild(nextBtn);
      }
    } else {
      const slide = el("div", "reel-text-slide", reel.textContent || reel.caption || "CIRCLE Reel");
      if (reel.textBgStartHex && reel.textBgEndHex) {
        slide.style.background = `linear-gradient(135deg, ${reel.textBgStartHex}, ${reel.textBgEndHex})`;
      }
      if (reel.textColorHex) slide.style.color = reel.textColorHex;
      box.appendChild(slide);
    }
    card.appendChild(box);
    const foot = el("div", "reel-footer");
    const topRow = el("div", "reel-footer-row");
    topRow.appendChild(el("div", "strong small truncate", `@${reel.authorUsername || reel.authorName || "creator"}`));
    if (reel.privacy === "PUBLIC" && reel.allowDownload !== false && (fallbackVideo || photoList[0])) {
      const dl = el("a", "link-muted tiny", "⬇ Save");
      dl.href = rType === "VIDEO" ? fallbackVideo : photoList[0];
      dl.target = "_blank";
      dl.rel = "noopener";
      dl.setAttribute("download", "");
      topRow.appendChild(dl);
    }
    foot.appendChild(topRow);
    if (reel.caption) foot.appendChild(el("div", "tiny muted truncate", reel.caption));
    card.appendChild(foot);
    grid.appendChild(card);
  });
}

// ============================================================
// 8. REAL-TIME MESSAGES
// ============================================================
function getConversationTitle(conv) {
  if (String(conv.conversationType || "").toUpperCase() === "GROUP") {
    return conv.groupName || "Group Chat";
  }
  const uid = state.user?.uid || "";
  const names = conv.memberNames || {};
  const otherUid = (conv.memberUids || []).find((id) => id !== uid);
  return (otherUid && names[otherUid]) || "Direct Chat";
}

function renderConversations() {
  const list = $("conversations-list");
  const empty = $("conversations-empty");
  clearNode(list);

  if (state.conversations.length === 0) {
    empty.classList.remove("hidden");
    return;
  }
  empty.classList.add("hidden");

  state.conversations.forEach((conv) => {
    const row = el("div", `conv-row${conv.id === state.activeConvId ? " active" : ""}`);
    const av = el("img", "avatar-sm");
    const uid = state.user?.uid || "";
    const otherUid = (conv.memberUids || []).find((id) => id !== uid);
    av.src = conv.groupPhotoUrl || (conv.memberAvatars && otherUid && conv.memberAvatars[otherUid]) || "/assets/circle-logo.png";
    av.alt = "";
    row.appendChild(av);

    const meta = el("div", "conv-meta");
    meta.appendChild(el("div", "strong small truncate", getConversationTitle(conv)));
    meta.appendChild(el("div", "tiny muted truncate", conv.lastMessagePreview || "Tap to open chat"));
    row.appendChild(meta);

    row.addEventListener("click", () => openConversation(conv));
    list.appendChild(row);
  });
}

function renderActiveChatHeaderAndAccess(conv) {
  $("chat-title").textContent = getConversationTitle(conv);
  const uid = state.user?.uid || "";
  const needsAccept = conv.requestStatus === "PENDING" && conv.requestRecipientId === uid;
  const isDeclined = conv.requestStatus === "DECLINED";
  const form = $("chat-send-form");
  const existingBar = document.getElementById("chat-request-bar");
  if (existingBar) existingBar.remove();

  if (needsAccept) {
    form.classList.add("hidden");
    const bar = el("div", "chat-request-bar");
    bar.id = "chat-request-bar";
    bar.appendChild(el("span", "small", "Message request — accept to reply"));
    const acceptBtn = el("button", "btn btn-primary btn-xs", "Accept Chat");
    acceptBtn.type = "button";
    acceptBtn.addEventListener("click", async () => {
      try {
        await updateDoc(doc(db, "conversations", conv.id), {
          requestStatus: "ACCEPTED",
          updatedAt: serverTimestamp()
        });
        showToast("Chat request accepted!");
      } catch (err) {
        showToast(err.message || "Could not accept request.");
      }
    });
    bar.appendChild(acceptBtn);
    $("chat-active").appendChild(bar);
  } else if (isDeclined) {
    form.classList.add("hidden");
  } else {
    form.classList.remove("hidden");
  }
}

function openConversation(conv) {
  state.activeConvId = conv.id;
  if (state.chatUnsub) { try { state.chatUnsub(); } catch (_) {} }
  $("chat-placeholder").classList.add("hidden");
  $("chat-active").classList.remove("hidden");
  renderActiveChatHeaderAndAccess(conv);
  document.querySelector(".messages-layout").classList.add("chat-open");
  renderConversations();

  state.chatUnsub = onSnapshot(collection(db, "conversations", conv.id, "messages"), (snap) => {
    const uid = state.user?.uid || "";
    const msgs = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .filter((m) => !(Array.isArray(m.deletedForUids) && m.deletedForUids.includes(uid)))
      .sort((a, b) => tsToMs(a.createdAt) - tsToMs(b.createdAt));
    state.activeMessages = msgs;
    renderActiveMessages();
  });
}

function renderActiveMessages() {
  const box = $("chat-messages");
  clearNode(box);
  const uid = state.user?.uid || "";
  state.activeMessages.forEach((m) => {
    const mine = m.senderId === uid;
    const bubble = el("div", `msg-bubble ${mine ? "me" : "them"}`);
    if (m.deletedForEveryone) {
      bubble.textContent = "Message deleted";
    } else {
      const mType = String(m.messageType || "TEXT").toUpperCase();
      const urls = Array.isArray(m.mediaUrls) ? m.mediaUrls.filter(Boolean) : [];
      if (mType === "PHOTO" && urls[0]) {
        const img = el("img", "chat-media-img");
        img.src = urls[0];
        img.alt = "Photo";
        img.loading = "lazy";
        bubble.appendChild(img);
      } else if (mType === "VIDEO" && urls[0]) {
        const vid = el("video", "chat-media-video");
        vid.src = urls[0];
        vid.controls = true;
        vid.playsInline = true;
        vid.setAttribute("webkit-playsinline", "");
        vid.preload = "metadata";
        bubble.appendChild(vid);
      } else if (mType === "VOICE_NOTE" && urls[0]) {
        const aud = el("audio", "chat-media-audio");
        aud.src = urls[0];
        aud.controls = true;
        aud.preload = "metadata";
        bubble.appendChild(aud);
      }
      if (m.text) {
        bubble.appendChild(el("div", "", m.text));
      } else if (urls.length === 0) {
        bubble.appendChild(el("div", "", m.sharedContentTitle || `[${mType}]`));
      }
    }
    box.appendChild(bubble);
  });
  box.scrollTop = box.scrollHeight;
}

async function handleSendChatMessage(e) {
  e.preventDefault();
  const conv = state.conversations.find((c) => c.id === state.activeConvId);
  const input = $("chat-message-input");
  const text = input.value.trim();
  if (!conv || !text) return;

  const uid = state.user.uid;
  const senderName = (state.profile?.displayName || state.profile?.username || state.user.displayName || "Member").slice(0, 58);
  const avatar = state.profile?.avatarUrl || state.user.photoURL || "";
  const members = Array.isArray(conv.memberUids) && conv.memberUids.length ? conv.memberUids : [uid];

  try {
    await addDoc(collection(db, "conversations", conv.id, "messages"), {
      conversationId: conv.id,
      senderId: uid,
      senderName,
      senderAvatarUrl: avatar,
      memberUids: members,
      messageType: "TEXT",
      text: text.slice(0, 1950),
      mediaUrls: [],
      voiceDurationSec: 0,
      uploadStatus: "UPLOADED",
      stickerId: "",
      stickerCode: "",
      sharedContentId: "",
      sharedContentTitle: "",
      sharedContentPreview: "",
      replyToMessageId: "",
      replyToSenderName: "",
      replyToPreview: "",
      reactions: {},
      deliveredTo: [uid],
      readBy: [uid],
      edited: false,
      deletedForEveryone: false,
      deletedForUids: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    await updateDoc(doc(db, "conversations", conv.id), {
      lastMessagePreview: text.slice(0, 120),
      lastMessageSenderId: uid,
      lastMessageType: "TEXT",
      lastMessageAt: serverTimestamp(),
      lastMessageDeliveredTo: [uid],
      lastMessageReadBy: [uid],
      updatedAt: serverTimestamp()
    }).catch(() => {});
    input.value = "";
  } catch (err) {
    showToast(err.message || "Could not send message.");
  }
}

// ============================================================
// 9. PROFILE & 6-DIGIT ANDROID TV PAIRING (FROM PC OR iPHONE!)
// ============================================================
function renderProfileAndSidebar() {
  if (!state.user) return;
  const p = state.profile;
  const displayName = p?.displayName || state.user.displayName || "CIRCLE Member";
  const username = p?.username || (state.user.email || "member").split("@")[0];
  const avatar = p?.avatarUrl || state.user.photoURL || "/assets/circle-logo.png";

  $("sidebar-avatar").src = avatar;
  $("sidebar-name").textContent = displayName;
  $("sidebar-email").textContent = state.user.email || "";

  $("profile-avatar").src = avatar;
  $("profile-display-name").textContent = displayName;
  $("profile-username").textContent = `@${username}`;
  $("profile-bio").textContent = p?.bio || "";

  $("stat-posts").textContent = String(p?.postsCount || 0);
  $("stat-followers").textContent = String(p?.followersCount || 0);
  $("stat-following").textContent = String(p?.followingCount || 0);
  const now = Date.now();
  const activeUnlocks = state.entitlements.filter((e) => {
    const st = String(e.paymentStatus || "").toUpperCase();
    return (st === "VERIFIED" || st === "PAID_VERIFIED") && Number(e.expiresAtMs || 0) > now;
  }).length;
  $("stat-unlocks").textContent = String(activeUnlocks);

  const premActive = isPlayPremiumActive();
  $("sidebar-plan-badge").textContent = premActive ? "PLAY PREMIUM" : "PC & iOS Web";
  if (premActive) {
    const daysLeft = Math.max(1, Math.ceil((Number(state.playPremium.expiresAtMs) - now) / 86400000));
    $("premium-status-title").textContent = "CIRCLE Play Premium Active ✓";
    $("premium-status-desc").textContent = `${daysLeft} day(s) remaining • Unlimited Movies & Series across PC, iPhone, Android & TV.`;
    $("profile-premium-btn").classList.add("hidden");
  } else {
    $("premium-status-title").textContent = "CIRCLE Play Premium";
    $("premium-status-desc").textContent = "Unlimited Movies & Series for KSh 150 / 30 days across PC, iPhone, Android & TV.";
    $("profile-premium-btn").classList.remove("hidden");
  }

  // Universal Referral Link Card in Profile
  const refUrlEl = $("profile-referral-url");
  if (refUrlEl) {
    refUrlEl.textContent = buildUniversalReferralLink();
  }
  const incomingBanner = $("incoming-ref-banner");
  if (incomingBanner) {
    if (state.incomingRefCode) {
      const inviterTag = state.incomingRefBy ? ` from @${state.incomingRefBy}` : "";
      incomingBanner.textContent = `Invite code${inviterTag}: ${state.incomingRefCode} (saved for your account)`;
      incomingBanner.classList.remove("hidden");
    } else {
      incomingBanner.classList.add("hidden");
    }
  }
}

async function handleTvPairSubmit(e) {
  e.preventDefault();
  const input = $("tv-pair-code-input");
  const feedback = $("tv-pair-feedback");
  const btn = $("tv-pair-submit-btn");
  const cleanCode = input.value.replace(/\D/g, "").slice(0, 6);

  if (cleanCode.length !== 6) {
    feedback.className = "alert alert-error";
    feedback.textContent = "Enter the 6-digit code shown on your Android TV.";
    feedback.classList.remove("hidden");
    return;
  }

  btn.disabled = true;
  feedback.className = "alert alert-info";
  feedback.textContent = "Connecting your Android TV…";
  feedback.classList.remove("hidden");

  try {
    const resp = await callAuthedFunction("approveTvPairingSession", { code: cleanCode });
    feedback.className = "alert alert-success";
    feedback.textContent = resp.message || "TV connected! Look at your TV screen — CIRCLE Play is opening.";
    input.value = "";
  } catch (err) {
    feedback.className = "alert alert-error";
    feedback.textContent = err.message || "Could not link TV. Check the 6-digit code and try again.";
  } finally {
    btn.disabled = false;
  }
}

// ============================================================
// 10. BOOTSTRAP & EVENT WIRING
// ============================================================
function bindEvents() {
  $("btn-google-signin").addEventListener("click", handleGoogleSignIn);
  $("btn-sign-out").addEventListener("click", async () => {
    clearSubscriptions();
    await signOut(auth);
  });

  document.querySelectorAll(".nav-item, .bottom-nav-item").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });
  $("mobile-tv-btn").addEventListener("click", () => switchTab("profile"));

  $("play-filter-pills").addEventListener("click", (e) => {
    const pill = e.target.closest(".pill");
    if (!pill) return;
    state.playCategory = pill.dataset.cat || "ALL";
    document.querySelectorAll("#play-filter-pills .pill").forEach((p) => p.classList.toggle("active", p === pill));
    renderPlayCatalog();
  });

  $("play-search-input").addEventListener("input", (e) => {
    state.playSearch = e.target.value || "";
    renderPlayCatalog();
  });

  $("btn-open-premium-modal").addEventListener("click", () => openMpesaModal(null, true));
  $("profile-premium-btn").addEventListener("click", () => openMpesaModal(null, true));

  $("player-close-btn").addEventListener("click", closeMediaPlayer);
  $("player-trailer-btn").addEventListener("click", () => {
    if (state.activePlayerMedia && state.activePlayerMedia.trailerYoutubeId) {
      openTrailerModal(state.activePlayerMedia);
    }
  });
  $("trailer-close-btn").addEventListener("click", closeTrailerModal);
  $("player-unlock-btn").addEventListener("click", () => {
    if (state.activePlayerMedia) openMpesaModal(state.activePlayerMedia, false);
  });
  $("player-lock-unlock-cta").addEventListener("click", () => {
    if (state.activePlayerMedia) openMpesaModal(state.activePlayerMedia, false);
  });

  $("mpesa-close-btn").addEventListener("click", closeMpesaModal);
  $("plan-single-btn").addEventListener("click", () => {
    state.mpesaSelectedPremium = false;
    updateMpesaPlanButtons();
  });
  $("plan-premium-btn").addEventListener("click", () => {
    state.mpesaSelectedPremium = true;
    updateMpesaPlanButtons();
  });
  $("mpesa-form").addEventListener("submit", handleMpesaSubmit);

  $("post-composer-form").addEventListener("submit", handleCreatePost);
  $("comments-close-btn").addEventListener("click", () => {
    $("comments-modal").classList.add("hidden");
    if (state.commentsUnsub) { try { state.commentsUnsub(); } catch (_) {} state.commentsUnsub = null; }
  });
  $("comments-form").addEventListener("submit", handleSubmitComment);

  $("chat-back-mobile").addEventListener("click", () => {
    document.querySelector(".messages-layout").classList.remove("chat-open");
  });
  $("chat-send-form").addEventListener("submit", handleSendChatMessage);
  $("tv-pair-form").addEventListener("submit", handleTvPairSubmit);

  $("btn-copy-referral").addEventListener("click", async () => {
    const link = buildUniversalReferralLink();
    try {
      await navigator.clipboard.writeText(link);
      showToast("Universal invite link copied!");
    } catch (_) {
      showToast(link);
    }
  });
  $("btn-share-referral").addEventListener("click", async () => {
    const link = buildUniversalReferralLink();
    const codePart = state.myReferralCode ? ` Use my invite code: ${state.myReferralCode}.` : "";
    const text = `Join me on CIRCLE for Android, TV, PC & iPhone! ${link}${codePart}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: "Join CIRCLE", text, url: link });
        return;
      } catch (_) {}
    }
    try {
      await navigator.clipboard.writeText(text);
      showToast("Universal invite message copied!");
    } catch (_) {
      showToast(link);
    }
  });

  // PC keyboard Escape & backdrop-click modal closing
  const closeCommentsModal = () => {
    $("comments-modal").classList.add("hidden");
    if (state.commentsUnsub) { try { state.commentsUnsub(); } catch (_) {} state.commentsUnsub = null; }
  };
  $("trailer-modal").addEventListener("click", (e) => { if (e.target === $("trailer-modal")) closeTrailerModal(); });
  $("player-modal").addEventListener("click", (e) => { if (e.target === $("player-modal")) closeMediaPlayer(); });
  $("mpesa-modal").addEventListener("click", (e) => { if (e.target === $("mpesa-modal")) closeMpesaModal(); });
  $("comments-modal").addEventListener("click", (e) => { if (e.target === $("comments-modal")) closeCommentsModal(); });
  $("ios-modal").addEventListener("click", (e) => { if (e.target === $("ios-modal")) $("ios-modal").classList.add("hidden"); });

  window.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!$("trailer-modal").classList.contains("hidden")) { closeTrailerModal(); return; }
    if (!$("ios-modal").classList.contains("hidden")) { $("ios-modal").classList.add("hidden"); return; }
    if (!$("mpesa-modal").classList.contains("hidden")) { closeMpesaModal(); return; }
    if (!$("comments-modal").classList.contains("hidden")) { closeCommentsModal(); return; }
    if (!$("player-modal").classList.contains("hidden")) { closeMediaPlayer(); }
  });

  setupPlayerPreviewGuard();
}

captureIncomingReferralFromUrl();
setupPwaInstall();
bindEvents();
subscribePublicRelease();

// Complete Google Sign-In redirect flow on iOS Safari if returning from redirect
getRedirectResult(auth).catch((err) => {
  if (err && err.message) {
    $("auth-error").textContent = err.message;
    $("auth-error").classList.remove("hidden");
  }
});

onAuthStateChanged(auth, (user) => {
  state.user = user;
  state.isAdmin = Boolean(user && user.emailVerified && ADMIN_EMAILS.has(String(user.email || "").toLowerCase()));
  if (!user) {
    clearSubscriptions();
    $("app-shell").classList.add("hidden");
    $("auth-view").classList.remove("hidden");
  } else {
    $("auth-view").classList.add("hidden");
    $("app-shell").classList.remove("hidden");
    renderProfileAndSidebar();
    subscribeUserData(user);
  }
});
