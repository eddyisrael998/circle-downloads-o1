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
  orderBy,
  limit,
  onSnapshot,
  addDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  getDoc,
  getDocs,
  increment,
  arrayUnion,
  arrayRemove,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";
import {
  initMediaUploader,
  uploadCircleMedia,
  probeMediaDurationSec,
  extractYouTubeVideoId,
  lookupTitleMetadata
} from "./uploader.js";
import { createSocialHubController } from "./modules-social.js";
import { createAdminDashboardController } from "./admin-module.js";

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
initMediaUploader(app);
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });

const APP_WEB_DEFAULT_VERSION = "1.0";
const UNIVERSAL_FALLBACK_ORIGIN = "https://circle-kenya-money-2026.web.app";
const MAX_CONCURRENT_DOWNLOADS = 10;
const MIN_VISIBLE_STREAK_DAYS = 3;
const STREAK_INACTIVITY_EXPIRY_MS = 24 * 60 * 60 * 1000;
const ONLINE_ACTIVE_WINDOW_MS = 2 * 60 * 1000;

// Global App State
const state = {
  user: null,
  profile: null,
  allProfiles: [],
  followingIds: new Set(),
  savedPlayItemIds: new Set(),
  onlineUserIds: new Set(),
  presenceTimer: null,
  isAdmin: false,
  pcMode: false,
  activeTab: "play",
  playCategory: "ALL",
  playSearch: "",
  playCreatorFilterId: "",
  mediaItems: [],
  entitlements: [],
  playPremium: null,
  publicRelease: null,
  myReferralCode: "",
  incomingRefCode: "",
  incomingRefBy: "",
  pendingTvPairCode: "",
  pendingPlayMediaId: "",
  swRegistration: null,
  swUpdateReady: false,
  activeDownloads: new Set(),
  viewingProfileUid: "",
  viewingProfileData: null,
  viewingProfileTab: "posts",
  viewingProfilePosts: [],
  viewingProfileReels: [],
  viewingProfileUnsubs: [],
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
  activeTrailerMedia: null,
  editingPlayMedia: null,
  previewWatchedSec: 0,
  previewLastTickMs: 0,
  lastSavedWatchPosSec: 0,
  pendingSeekTargetSec: -1,
  pendingSeekUntilMs: 0,
  activeSeriesEpisodes: [],
  mpesaTargetMedia: null,
  mpesaPremiumOnly: false,
  mpesaSelectedPremium: false,
  mpesaPollingTimer: null,
  commentsPostId: null,
  commentsKind: "POST",
  reelsObserver: null,
  reelsMuted: false,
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

function isPhoneDevice() {
  const ua = navigator.userAgent || "";
  return isIosDevice() || /Android|Mobile|iPhone|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
}

function applyDeviceModeUi() {
  const params = new URLSearchParams(window.location.search || "");
  const deviceParam = (params.get("device") || "").trim().toLowerCase();
  if (deviceParam === "iphone" || deviceParam === "ios" || deviceParam === "phone" || deviceParam === "mobile") {
    state.pcMode = false;
  } else if (deviceParam === "pc" || deviceParam === "desktop" || deviceParam === "mac") {
    state.pcMode = true;
  } else {
    state.pcMode = !isPhoneDevice();
  }
  document.body.classList.toggle("pc-mode", state.pcMode);
  const badge = $("sidebar-plan-badge");
  if (badge) {
    badge.textContent = state.pcMode ? "CIRCLE Play • PC" : "Full iPhone App";
  }
  const authLead = $("auth-lead-copy");
  if (authLead) {
    authLead.textContent = state.pcMode
      ? "CIRCLE Play & Profile on PC — Stream & Upload Movies, Series, Videos, Music & Podcasts, manage your Profile & Wallet, and connect Android TV."
      : "Full CIRCLE Phone experience on iPhone — CIRCLE Play, Posts, Vertical Reels, Gaming Hub, Business, Hearts 18+, Messages, Wallet & Android TV Link.";
  }
  state.activeTab = state.pcMode ? "play" : "home";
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

    const rawTvPair = (params.get("tvpair") || "").replace(/\D/g, "").slice(0, 6);
    if (rawTvPair.length === 6) {
      state.pendingTvPairCode = rawTvPair;
    }
    const rawPlayId = (params.get("play") || "").trim().slice(0, 120);
    if (rawPlayId) {
      state.pendingPlayMediaId = rawPlayId;
    }
  } catch (_) {}
}

async function performWebAppUpdate() {
  try {
    showToast("Updating CIRCLE to the latest version…");
    const liveVer = normalizeVersionStr(state.publicRelease?.versionName || "");
    const relUpdatedMs = tsToMs(state.publicRelease?.updatedAt) || Date.now();
    if (liveVer) {
      localStorage.setItem("circle_web_ack_version", liveVer);
    }
    localStorage.setItem("circle_web_ack_ts_ms", String(Math.max(Date.now(), relUpdatedMs)));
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

function hasPendingWebUpdate() {
  const rel = state.publicRelease;
  const liveVer = normalizeVersionStr(rel?.versionName || "") || APP_WEB_DEFAULT_VERSION;
  const relUpdatedMs = tsToMs(rel?.updatedAt);

  // On first visit (or fresh reload without ack), treat the currently loaded bundle as up to date
  if (!localStorage.getItem("circle_web_ack_version") && liveVer) {
    localStorage.setItem("circle_web_ack_version", liveVer);
  }
  if (!localStorage.getItem("circle_web_ack_ts_ms")) {
    localStorage.setItem("circle_web_ack_ts_ms", String(Math.max(Date.now(), relUpdatedMs)));
  }

  const ackVer = normalizeVersionStr(localStorage.getItem("circle_web_ack_version") || "") || liveVer;
  const ackTsMs = Number(localStorage.getItem("circle_web_ack_ts_ms") || 0);
  const publishedAfterAck = relUpdatedMs > 0 && relUpdatedMs > (ackTsMs + 60_000);
  const hasNewRelease = publishedAfterAck && compareVersions(liveVer, ackVer) > 0;
  return {
    liveVer,
    ackVer,
    updateReady: Boolean(state.swUpdateReady || hasNewRelease)
  };
}

function refreshUniversalUpdateUi() {
  const rel = state.publicRelease;
  const { liveVer, ackVer, updateReady } = hasPendingWebUpdate();

  const versionEl = $("profile-app-version");
  if (versionEl) {
    versionEl.textContent = updateReady
      ? `Update v${liveVer} available (current v${ackVer}) • Universal sync`
      : `Your app is up to date (v${liveVer}) • Phone, TV, PC & iPhone`;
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
    const { liveVer, updateReady } = hasPendingWebUpdate();
    if (updateReady) {
      performWebAppUpdate();
    } else {
      refreshUniversalUpdateUi();
      showToast(`Your app is up to date (v${liveVer}).`);
    }
  });

  const hideAllInstallPrompts = () => {
    $("install-banner")?.classList.add("hidden");
    $("sidebar-install-btn")?.classList.add("hidden");
    $("mobile-install-btn")?.classList.add("hidden");
    $("auth-install-btn")?.classList.add("hidden");
  };

  const showInstallAffordances = (hasNativePrompt) => {
    if (isStandaloneMode()) {
      hideAllInstallPrompts();
      return;
    }
    const ios = isIosDevice();
    $("sidebar-install-btn")?.classList.remove("hidden");
    $("mobile-install-btn")?.classList.remove("hidden");
    $("auth-install-btn")?.classList.remove("hidden");

    if (ios) {
      $("sidebar-install-btn").textContent = "➕ Add to Home Screen";
      $("mobile-install-btn").textContent = "➕ Add App";
      $("auth-install-btn").textContent = "📲 Add CIRCLE to iPhone Home Screen";
      if (isIosNonSafari()) $("ios-chrome-notice")?.classList.remove("hidden");
      if (!sessionStorage.getItem("circle_install_dismissed")) {
        $("install-banner-title").textContent = "Add CIRCLE to iPhone Home Screen";
        $("install-banner-desc").textContent = "Tap Share ⬆️ in Safari → Add to Home Screen for full-screen app mode.";
        $("install-banner-cta").textContent = "Add to Home Screen";
        $("install-banner").classList.remove("hidden");
      }
    } else {
      $("sidebar-install-btn").textContent = "📲 Install CIRCLE App";
      $("mobile-install-btn").textContent = "📲 Install";
      $("auth-install-btn").textContent = "📲 Install CIRCLE Desktop App";
      $("pc-native-install-btn")?.classList.toggle("hidden", !hasNativePrompt);
      if (!sessionStorage.getItem("circle_install_dismissed")) {
        $("install-banner-title").textContent = "Install CIRCLE Desktop App";
        $("install-banner-desc").textContent = hasNativePrompt
          ? "Click Install to add CIRCLE directly to your PC Desktop, Start Menu & Taskbar."
          : "Open in Chrome or Edge and click the Install icon (🖥️↓) in the address bar.";
        $("install-banner-cta").textContent = hasNativePrompt ? "Install App" : "How to Install";
        $("install-banner").classList.remove("hidden");
      }
    }
  };

  // Show Add-to-Home-Screen / Install immediately on BOTH PC and iPhone (unless already running as installed app)
  showInstallAffordances(false);

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    state.deferredInstallPrompt = e;
    showInstallAffordances(true);
  });

  window.addEventListener("appinstalled", () => {
    state.deferredInstallPrompt = null;
    hideAllInstallPrompts();
    $("pc-install-modal")?.classList.add("hidden");
    showToast("CIRCLE installed on your Desktop & Home Screen!");
  });

  const triggerNativeInstallPrompt = async () => {
    if (!state.deferredInstallPrompt) return false;
    state.deferredInstallPrompt.prompt();
    const choice = await state.deferredInstallPrompt.userChoice.catch(() => null);
    if (choice && choice.outcome === "accepted") {
      hideAllInstallPrompts();
      $("pc-install-modal")?.classList.add("hidden");
      showToast("CIRCLE installed as a desktop app!");
    }
    state.deferredInstallPrompt = null;
    $("pc-native-install-btn")?.classList.add("hidden");
    return true;
  };

  const triggerInstall = async () => {
    if (await triggerNativeInstallPrompt()) return;
    if (isIosDevice()) {
      $("ios-modal")?.classList.remove("hidden");
    } else {
      $("pc-install-modal")?.classList.remove("hidden");
    }
  };

  // If opened from the Download Portal's "Install on Laptop" button (?install=1), trigger native install or open guide
  try {
    const p = new URLSearchParams(window.location.search || "");
    if (p.get("install") === "1" && !isStandaloneMode() && !isIosDevice()) {
      setTimeout(() => {
        if (!isStandaloneMode()) $("pc-install-modal")?.classList.remove("hidden");
      }, 650);
    }
  } catch (_) {}

  const copyAppUrl = async () => {
    const url = `${resolveUniversalSiteOrigin()}/app/${state.pcMode ? "?device=pc" : "?device=iphone"}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast("CIRCLE App link copied!");
    } catch (_) {
      showToast(url);
    }
  };

  $("install-banner-cta")?.addEventListener("click", triggerInstall);
  $("sidebar-install-btn")?.addEventListener("click", triggerInstall);
  $("mobile-install-btn")?.addEventListener("click", triggerInstall);
  $("auth-install-btn")?.addEventListener("click", triggerInstall);
  $("profile-install-pc-btn")?.addEventListener("click", triggerInstall);
  $("pc-native-install-btn")?.addEventListener("click", triggerNativeInstallPrompt);
  $("profile-ios-guide-btn")?.addEventListener("click", () => $("ios-modal")?.classList.remove("hidden"));
  $("ios-close-btn")?.addEventListener("click", () => $("ios-modal")?.classList.add("hidden"));
  $("ios-done-btn")?.addEventListener("click", () => $("ios-modal")?.classList.add("hidden"));
  $("ios-copy-link-btn")?.addEventListener("click", copyAppUrl);
  $("pc-install-close")?.addEventListener("click", () => $("pc-install-modal")?.classList.add("hidden"));
  $("pc-install-done")?.addEventListener("click", () => $("pc-install-modal")?.classList.add("hidden"));
  $("pc-copy-link-btn")?.addEventListener("click", copyAppUrl);
  $("pc-install-modal")?.addEventListener("click", (e) => {
    if (e.target === $("pc-install-modal")) $("pc-install-modal").classList.add("hidden");
  });
  $("install-banner-close")?.addEventListener("click", () => {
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
  if (state.presenceTimer) { clearInterval(state.presenceTimer); state.presenceTimer = null; }
  const uid = user.uid;

  // 1. Public profile
  state.unsubs.push(
    onSnapshot(doc(db, "publicProfiles", uid), (snap) => {
      state.profile = snap.exists() ? { id: snap.id, ...snap.data() } : null;
      renderProfileAndSidebar();
    }, () => {})
  );

  // 1a. Live Member Directory (no privateAccount filter so newly joined members appear instantly in search!)
  state.unsubs.push(
    onSnapshot(collection(db, "publicProfiles"), (snap) => {
      const list = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => tsToMs(b.updatedAt || b.createdAt) - tsToMs(a.updatedAt || a.createdAt));
      state.allProfiles = list;
      socialHub.renderWatchOnlineInvites();
      renderPlayCatalog();
    }, () => {})
  );

  // 1b. Subscribed / Followed Creators (syncs with Android UserRepository users/{uid}/following)
  state.unsubs.push(
    onSnapshot(collection(db, "users", uid, "following"), (snap) => {
      state.followingIds = new Set(snap.docs.map((d) => d.id));
      renderPlayCatalog();
      refreshPlayerCreatorBar();
      refreshOpenUserProfileActions();
    }, () => {})
  );

  // 1b-2. My List / Saved Play Items (syncs live across Android TV, Android Phone & PC/Laptop!)
  state.unsubs.push(
    onSnapshot(collection(db, "users", uid, "savedPlayItems"), (snap) => {
      state.savedPlayItemIds = new Set(snap.docs.map((d) => d.id));
      renderPlayCatalog();
      refreshPlayerMyListButton();
    }, () => {})
  );

  // 1c. Real-Time Online Presence (for Watch Party online invites & profile green dot)
  const writeOwnPresence = () => {
    setDoc(doc(db, "presence", uid), {
      userId: uid,
      online: true,
      lastSeenAtMs: Date.now(),
      updatedAt: serverTimestamp()
    }, { merge: true }).catch(() => {});
  };
  writeOwnPresence();
  state.presenceTimer = setInterval(writeOwnPresence, 45_000);
  state.unsubs.push(
    onSnapshot(collection(db, "presence"), (snap) => {
      const now = Date.now();
      const online = new Set();
      snap.docs.forEach((d) => {
        const data = d.data() || {};
        const lastMs = Number(data.lastSeenAtMs || tsToMs(data.updatedAt) || 0);
        if (data.online !== false && lastMs > 0 && (now - lastMs) <= ONLINE_ACTIVE_WINDOW_MS) {
          online.add(data.userId || d.id);
        }
      });
      state.onlineUserIds = online;
      socialHub.renderWatchOnlineInvites();
      if (state.viewingProfileUid) {
        $("up-online-dot")?.classList.toggle("hidden", !state.onlineUserIds.has(state.viewingProfileUid));
      }
    }, () => {})
  );

  // 1d. User's referral code for universal all-devices invite sharing (matches firestore.rules `referral_codes`)
  state.unsubs.push(
    onSnapshot(query(collection(db, "referral_codes"), where("ownerId", "==", uid), limit(1)), (snap) => {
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
      if (state.pendingPlayMediaId) {
        const target = list.find((m) => m.id === state.pendingPlayMediaId);
        if (target) {
          state.pendingPlayMediaId = "";
          switchTab("play");
          openMediaPlayer(target);
        }
      }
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

  // Phone-only feeds (Posts, Vertical Reels, Messages) — loaded on iPhone/Mobile, omitted on PC Play-only mode
  if (!state.pcMode) {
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
}

// ============================================================
// 3. NAVIGATION TABS
// ============================================================
const TAB_TITLES = {
  home: "CIRCLE",
  play: "CIRCLE Play",
  posts: "Posts",
  reels: "Reels",
  gaming: "Gaming Hub",
  business: "Business",
  hearts: "Hearts 18+",
  messages: "Messages",
  profile: "Profile & TV",
  admin: "Admin Dashboard"
};

function pauseInlineFeedMedia() {
  document.querySelectorAll("#reels-vertical-stage video, #posts-list video, #chat-messages video, #chat-messages audio").forEach((m) => {
    try { m.pause(); } catch (_) {}
  });
}

function switchTab(tabId) {
  let targetTab = tabId;
  if (state.pcMode && !["play", "profile", "admin"].includes(targetTab)) {
    targetTab = "play";
  }
  if (targetTab === "admin" && !state.isAdmin) return;
  pauseInlineFeedMedia();
  state.activeTab = targetTab;
  document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${targetTab}`));
  document.querySelectorAll(".nav-item, .bottom-nav-item").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === targetTab);
  });
  const showBackHome = !state.pcMode && !["home", "messages", "profile", "posts"].includes(targetTab);
  $("mobile-back-home-btn")?.classList.toggle("hidden", !showBackHome);
  $("mobile-page-title").textContent = targetTab === "home" ? "CIRCLE" : (TAB_TITLES[targetTab] || "CIRCLE");
  $("mobile-page-sub")?.classList.toggle("hidden", targetTab !== "home");
  if (targetTab === "reels" && !state.pcMode) {
    setTimeout(() => {
      const firstVid = document.querySelector("#reels-vertical-stage .reel-slide video");
      if (firstVid && state.activeTab === "reels") firstVid.play().catch(() => {});
    }, 120);
  }
  if (targetTab === "admin") {
    adminDash.updateVaultGateVisibility();
  }
}

// ============================================================
// 4. CIRCLE PLAY CATALOG + CONTINUE WATCHING + MY LIST + PLAYER
// ============================================================
function watchProgressStorageKey() {
  const uid = state.user?.uid || "guest";
  return `circle_play_watch_progress_v1:${uid}`;
}

function loadWatchProgressMap() {
  try {
    const raw = localStorage.getItem(watchProgressStorageKey());
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (_) {
    return {};
  }
}

function writeWatchProgressMap(map) {
  try {
    localStorage.setItem(watchProgressStorageKey(), JSON.stringify(map));
  } catch (_) {}
}

function saveWatchProgress(mediaId, posSec, durSec) {
  if (!state.user || !mediaId || !Number.isFinite(posSec) || !Number.isFinite(durSec) || durSec < 15) return;
  const map = loadWatchProgressMap();
  const fraction = posSec / durSec;
  if (posSec < 5 || fraction >= 0.94) {
    if (map[mediaId]) {
      delete map[mediaId];
      writeWatchProgressMap(map);
    }
    return;
  }
  map[mediaId] = {
    positionSec: Math.floor(posSec),
    durationSec: Math.floor(durSec),
    updatedAtMs: Date.now()
  };
  writeWatchProgressMap(map);
}

function clearWatchProgress(mediaId) {
  if (!mediaId) return;
  const map = loadWatchProgressMap();
  if (map[mediaId]) {
    delete map[mediaId];
    writeWatchProgressMap(map);
  }
}

function getResumePositionSec(mediaId) {
  if (!mediaId) return 0;
  const entry = loadWatchProgressMap()[mediaId];
  if (!entry) return 0;
  const pos = Number(entry.positionSec || 0);
  const dur = Number(entry.durationSec || 0);
  if (pos < 5 || (dur > 0 && pos >= dur * 0.94)) return 0;
  return pos;
}

function getContinueWatchingEntries(allVisible) {
  const map = loadWatchProgressMap();
  const byId = new Map(allVisible.map((m) => [m.id, m]));
  return Object.entries(map)
    .map(([id, entry]) => {
      const media = byId.get(id);
      if (!media || media.isSeriesContainer) return null;
      const pos = Number(entry?.positionSec || 0);
      const dur = Number(entry?.durationSec || 0);
      if (pos < 5 || dur < 15 || pos >= dur * 0.94) return null;
      return {
        media,
        positionSec: pos,
        durationSec: dur,
        fraction: Math.min(1, Math.max(0, pos / dur)),
        remainingMin: Math.max(1, Math.ceil((dur - pos) / 60)),
        updatedAtMs: Number(entry?.updatedAtMs || 0)
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
    .slice(0, 10);
}

function formatClockTime(totalSec) {
  const s = Math.max(0, Math.floor(Number(totalSec || 0)));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = String(s % 60).padStart(2, "0");
  return hrs > 0 ? `${hrs}:${String(mins).padStart(2, "0")}:${secs}` : `${mins}:${secs}`;
}

async function toggleSavedPlayItem(media) {
  if (!state.user || !media?.id) return;
  const uid = state.user.uid;
  const currentlySaved = state.savedPlayItemIds.has(media.id);
  const ref = doc(db, "users", uid, "savedPlayItems", media.id);
  try {
    if (currentlySaved) {
      await deleteDoc(ref);
      showToast(`Removed "${media.title || "Title"}" from My List`);
    } else {
      await setDoc(ref, {
        userId: uid,
        itemId: media.id,
        itemType: "MEDIA",
        createdAt: serverTimestamp()
      });
      showToast(`Added "${media.title || "Title"}" to My List`);
    }
  } catch (err) {
    showToast(err?.message || "Could not update My List right now.");
  }
}

function refreshPlayerMyListButton() {
  const btn = $("player-mylist-btn");
  const media = state.activePlayerMedia;
  if (btn) {
    if (!media) {
      btn.classList.add("hidden");
    } else {
      btn.classList.remove("hidden");
      const saved = state.savedPlayItemIds.has(media.id);
      btn.textContent = saved ? "✓ In My List" : "＋ My List";
      btn.className = saved ? "btn btn-green btn-xs" : "btn btn-soft btn-xs";
    }
  }
  const tBtn = $("trailer-mylist-btn");
  const tMedia = state.activeTrailerMedia;
  if (tBtn && tMedia) {
    const savedT = state.savedPlayItemIds.has(tMedia.id);
    tBtn.textContent = savedT ? "✓ In My List" : "＋ My List";
    tBtn.className = savedT ? "btn btn-green" : "btn btn-soft";
  }
}

function getAllVisiblePlayMedia() {
  const uid = state.user?.uid || "";
  return state.mediaItems.filter((item) => {
    const cat = String(item.category || "").toUpperCase();
    if (!["MOVIES", "SERIES", "CASUAL_VIDEOS", "SONGS", "PODCASTS"].includes(cat)) return false;
    const vis = String(item.visibility || "PUBLIC").toUpperCase();
    return vis === "PUBLIC" || state.isAdmin || item.creatorId === uid ||
      (Array.isArray(item.privateViewerIds) && item.privateViewerIds.includes(uid));
  });
}

function getVisiblePlayCatalog() {
  const q = state.playSearch.trim().toLowerCase();
  return getAllVisiblePlayMedia().filter((item) => {
    const cat = String(item.category || "").toUpperCase();
    if (cat === "SERIES" && !item.isSeriesContainer && item.seriesId) return false;
    if (state.playCategory === "MY_LIST") {
      if (!state.savedPlayItemIds.has(item.id)) return false;
    } else if (state.playCategory !== "ALL" && cat !== state.playCategory) {
      return false;
    }
    if (state.playCreatorFilterId && !isMovieOrSeries(item) && item.creatorId !== state.playCreatorFilterId) return false;
    if (q) {
      const creatorSearch = isMovieOrSeries(item) ? "" : (item.creatorName || "");
      const hay = `${item.title || ""} ${creatorSearch} ${item.genre || ""} ${item.description || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

async function toggleCreatorSubscribe(creatorId, creatorName = "Creator") {
  if (!state.user || !creatorId || creatorId === state.user.uid) return;
  const uid = state.user.uid;
  const currentlyFollowing = state.followingIds.has(creatorId);
  try {
    const followRef = doc(db, "users", uid, "following", creatorId);
    if (currentlyFollowing) {
      await deleteDoc(followRef);
      await updateDoc(doc(db, "publicProfiles", creatorId), {
        followersCount: increment(-1),
        updatedAt: serverTimestamp()
      }).catch(() => {});
      await updateDoc(doc(db, "publicProfiles", uid), {
        followingCount: increment(-1),
        updatedAt: serverTimestamp()
      }).catch(() => {});
      showToast(`Unsubscribed from ${creatorName}`);
    } else {
      await setDoc(followRef, {
        targetUserId: creatorId,
        createdAt: serverTimestamp()
      });
      await updateDoc(doc(db, "publicProfiles", creatorId), {
        followersCount: increment(1),
        updatedAt: serverTimestamp()
      }).catch(() => {});
      await updateDoc(doc(db, "publicProfiles", uid), {
        followingCount: increment(1),
        updatedAt: serverTimestamp()
      }).catch(() => {});
      showToast(`Subscribed to ${creatorName}!`);
    }
  } catch (err) {
    showToast(err?.message || "Could not update subscription.");
  }
}

function buildPlayMediaCard(media) {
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

  // Quick My List (+ / ✓) toggle button
  const inList = state.savedPlayItemIds.has(media.id);
  const listBtn = el("button", `media-mylist-btn${inList ? " saved" : ""}`, inList ? "✓" : "＋");
  listBtn.type = "button";
  listBtn.title = inList ? "Remove from My List" : "Add to My List";
  listBtn.setAttribute("aria-label", listBtn.title);
  listBtn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    toggleSavedPlayItem(media);
  });
  thumbWrap.appendChild(listBtn);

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
  const hideUploader = isMovieOrSeries(media);
  const meta = hideUploader
    ? ([media.genre, media.releaseYear, media.trailerYoutubeId ? "Official Trailer" : ""].filter(Boolean).join(" • ") || media.category)
    : ([media.genre || media.category].filter(Boolean).join(" • "));
  body.appendChild(el("div", "media-meta truncate", meta));

  // Casual Videos, Music & Podcasts show creator channel + Subscribe toggle (Movies & Series hide uploader)
  if (!hideUploader && (media.creatorName || media.creatorId)) {
    const creatorRow = el("div", "media-creator-row");
    const creatorBtn = el("button", "media-creator-link", media.creatorName || "Creator");
    creatorBtn.type = "button";
    creatorBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      if (media.creatorId) openUserProfileModal(media.creatorId);
    });
    creatorRow.appendChild(creatorBtn);

    if (media.creatorId && media.creatorId !== state.user?.uid) {
      const isSub = state.followingIds.has(media.creatorId);
      const subBtn = el("button", `creator-sub-chip${isSub ? " subscribed" : ""}`, isSub ? "Subscribed ✓" : "Subscribe");
      subBtn.type = "button";
      subBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        toggleCreatorSubscribe(media.creatorId, media.creatorName || "Creator");
      });
      creatorRow.appendChild(subBtn);
    } else if (media.creatorId && media.creatorId === state.user?.uid) {
      creatorRow.appendChild(el("span", "creator-own-pill", "Your Channel"));
    }
    body.appendChild(creatorRow);
  }
  // Direct Watch Trailer button on Movie & Series cards so users can preview the trailer before playing the movie
  if (media.trailerYoutubeId) {
    const trRow = el("div", "media-trailer-row");
    const trBtn = el("button", "media-trailer-btn", "▶ Watch Trailer");
    trBtn.type = "button";
    trBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      openTrailerModal(media);
    });
    trRow.appendChild(trBtn);
    body.appendChild(trRow);
  }
  card.appendChild(body);

  card.addEventListener("click", () => openMediaPlayer(media));
  return card;
}

function renderPlayCatalog() {
  const isCreatorTab = ["CASUAL_VIDEOS", "SONGS", "PODCASTS"].includes(state.playCategory);
  if (!isCreatorTab && state.playCreatorFilterId) {
    state.playCreatorFilterId = "";
  }
  const allVisible = getAllVisiblePlayMedia();
  const items = getVisiblePlayCatalog();
  const heroSlot = $("play-hero-slot");
  const grid = $("play-grid");
  const empty = $("play-empty");
  clearNode(heroSlot);
  clearNode(grid);

  // Subscribed Channels Strip for Casual Videos, Music & Podcasts (NEVER on Movies & Series)
  if (isCreatorTab && state.followingIds.size > 0) {
    const subProfiles = state.allProfiles.filter((p) => state.followingIds.has(p.userId || p.id));
    if (subProfiles.length > 0) {
      const strip = el("div", "play-subscribed-strip");
      const allBtn = el("button", `subscribed-channel-pill${!state.playCreatorFilterId ? " active" : ""}`, "All Channels");
      allBtn.type = "button";
      allBtn.addEventListener("click", () => {
        state.playCreatorFilterId = "";
        renderPlayCatalog();
      });
      strip.appendChild(allBtn);
      subProfiles.slice(0, 18).forEach((p) => {
        const cid = p.userId || p.id;
        const pill = el("button", `subscribed-channel-pill${state.playCreatorFilterId === cid ? " active" : ""}`);
        pill.type = "button";
        const av = el("img");
        av.src = p.avatarUrl || "/assets/circle-logo.png";
        av.alt = "";
        pill.appendChild(av);
        pill.appendChild(el("span", "", p.displayName || `@${p.username || "creator"}`));
        pill.addEventListener("click", () => {
          state.playCreatorFilterId = state.playCreatorFilterId === cid ? "" : cid;
          renderPlayCatalog();
        });
        strip.appendChild(pill);
      });
      heroSlot.appendChild(strip);
    }
  }

  // Featured Hero + Continue Watching + My List shelves when viewing ALL without search
  if (state.playCategory === "ALL" && !state.playSearch.trim() && items.length > 0) {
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

      const inList = state.savedPlayItemIds.has(feat.id);
      const heroListBtn = el("button", inList ? "btn btn-green" : "btn btn-soft", inList ? "✓ In My List" : "＋ My List");
      heroListBtn.type = "button";
      heroListBtn.addEventListener("click", () => toggleSavedPlayItem(feat));
      actions.appendChild(heroListBtn);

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

    // Continue Watching Shelf
    const cwEntries = getContinueWatchingEntries(allVisible);
    if (cwEntries.length > 0) {
      const cwSection = el("section", "play-shelf-section");
      const cwHead = el("div", "play-shelf-header");
      cwHead.appendChild(el("h3", "", "Continue Watching"));
      cwHead.appendChild(el("span", "chip chip-red", `${cwEntries.length} in progress`));
      cwSection.appendChild(cwHead);

      const cwGrid = el("div", "cw-grid");
      cwEntries.forEach((entry) => {
        const m = entry.media;
        const card = el("article", "cw-card");
        const thumb = el("div", "cw-thumb-wrap");
        if (m.coverUrl) {
          const img = el("img", "media-thumb");
          img.src = m.coverUrl;
          img.alt = m.title || "";
          img.loading = "lazy";
          thumb.appendChild(img);
        } else {
          thumb.appendChild(el("div", "media-thumb-fallback", "▶"));
        }
        const rmBtn = el("button", "cw-remove-btn", "✕");
        rmBtn.type = "button";
        rmBtn.title = "Remove from Continue Watching";
        rmBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          clearWatchProgress(m.id);
          renderPlayCatalog();
        });
        thumb.appendChild(rmBtn);
        thumb.appendChild(el("span", "chip chip-red media-badge", `${entry.remainingMin}m left`));

        const track = el("div", "cw-progress-track");
        const fill = el("div", "cw-progress-fill");
        fill.style.width = `${Math.round(entry.fraction * 100)}%`;
        track.appendChild(fill);
        thumb.appendChild(track);
        card.appendChild(thumb);

        const body = el("div", "media-card-body");
        body.appendChild(el("div", "media-title truncate", m.title || "Untitled"));
        body.appendChild(el("div", "media-meta truncate", `Resume at ${formatClockTime(entry.positionSec)}`));
        card.appendChild(body);
        card.addEventListener("click", () => openMediaPlayer(m));
        cwGrid.appendChild(card);
      });
      cwSection.appendChild(cwGrid);
      heroSlot.appendChild(cwSection);
    }

    // My List Quick Shelf on Home
    const myListItems = items.filter((m) => state.savedPlayItemIds.has(m.id));
    if (myListItems.length > 0) {
      const mlSection = el("section", "play-shelf-section");
      const mlHead = el("div", "play-shelf-header");
      mlHead.appendChild(el("h3", "", "My List"));
      mlHead.appendChild(el("span", "chip chip-violet", `${myListItems.length} saved`));
      mlSection.appendChild(mlHead);

      const mlGrid = el("div", "media-grid");
      myListItems.slice(0, 8).forEach((m) => mlGrid.appendChild(buildPlayMediaCard(m)));
      mlSection.appendChild(mlGrid);
      heroSlot.appendChild(mlSection);
    }
  }

  if (items.length === 0) {
    empty.textContent = state.playCategory === "MY_LIST"
      ? "Your My List is empty. Click ＋ on any movie, series, video, song, or podcast to save it here."
      : "No titles match your filter yet.";
    empty.classList.remove("hidden");
    return;
  }
  empty.classList.add("hidden");

  items.forEach((media) => {
    grid.appendChild(buildPlayMediaCard(media));
  });
}

function openTrailerByYoutubeId(ytId, title, subtitle, synopsis, mediaObj = null) {
  const cleanId = extractYouTubeVideoId(ytId);
  if (!cleanId) return;
  try { $("player-video").pause(); } catch (_) {}
  try { $("player-audio").pause(); } catch (_) {}
  state.activeTrailerMedia = mediaObj || null;
  $("trailer-modal-title").textContent = title || "Official Video";
  $("trailer-modal-sub").textContent = subtitle || "Free Official Trailer • Watch before playing";
  $("trailer-synopsis").textContent = synopsis || "";
  $("trailer-iframe").src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(cleanId)}?autoplay=1&rel=0&modestbranding=1&playsinline=1`;

  const actionsRow = $("trailer-actions-row");
  if (actionsRow) {
    if (mediaObj) {
      actionsRow.classList.remove("hidden");
      const paid = isPaidMedia(mediaObj);
      const unlocked = isMediaUnlocked(mediaObj);
      const playBtn = $("trailer-play-movie-btn");
      if (playBtn) {
        playBtn.textContent = mediaObj.isSeriesContainer
          ? "▶ Browse Episodes"
          : (!paid || unlocked ? "▶ Play Movie Now" : "▶ Watch 3-Min Free Preview");
      }
      const unlockBtn = $("trailer-unlock-btn");
      if (unlockBtn) {
        if (paid && !unlocked && !mediaObj.isSeriesContainer) {
          unlockBtn.textContent = `Unlock KSh ${effectivePriceKsh(mediaObj)} (M-PESA)`;
          unlockBtn.classList.remove("hidden");
        } else {
          unlockBtn.classList.add("hidden");
        }
      }
      refreshPlayerMyListButton();
    } else {
      actionsRow.classList.add("hidden");
    }
  }
  $("trailer-modal").classList.remove("hidden");
}

function openTrailerModal(media) {
  const ytId = String(media?.trailerYoutubeId || "").trim();
  if (!ytId) return;
  openTrailerByYoutubeId(
    ytId,
    `${media.title || "Movie"} — Official Trailer`,
    media.trailerTitle || "Free Official Trailer • Watch before playing",
    media.description || "",
    media
  );
}

function closeTrailerModal() {
  state.activeTrailerMedia = null;
  $("trailer-iframe").src = "about:blank";
  $("trailer-actions-row")?.classList.add("hidden");
  $("trailer-modal").classList.add("hidden");
}

function renderPlayerUpNext(currentMedia) {
  const sec = $("player-upnext-section");
  const listEl = $("player-upnext-list");
  if (!sec || !listEl) return;
  clearNode(listEl);
  if (!currentMedia || currentMedia.isSeriesContainer) {
    sec.classList.add("hidden");
    return;
  }
  const cat = String(currentMedia.category || "").toUpperCase();
  const candidates = getAllVisiblePlayMedia()
    .filter((m) => m.id !== currentMedia.id && !m.isSeriesContainer && (!m.seriesId || m.seriesId === currentMedia.seriesId))
    .sort((a, b) => {
      const sameCatA = String(a.category || "").toUpperCase() === cat ? 1 : 0;
      const sameCatB = String(b.category || "").toUpperCase() === cat ? 1 : 0;
      return sameCatB - sameCatA;
    })
    .slice(0, 6);

  if (candidates.length === 0) {
    sec.classList.add("hidden");
    return;
  }

  candidates.forEach((item) => {
    const tile = el("button", "upnext-card");
    tile.type = "button";
    const imgWrap = el("div", "upnext-thumb-wrap");
    if (item.coverUrl) {
      const img = el("img");
      img.src = item.coverUrl;
      img.alt = item.title || "";
      imgWrap.appendChild(img);
    } else {
      imgWrap.appendChild(el("div", "media-thumb-fallback", "▶"));
    }
    tile.appendChild(imgWrap);

    const info = el("div", "upnext-info");
    info.appendChild(el("div", "strong small truncate", item.title || "Untitled"));
    const hideUp = isMovieOrSeries(item);
    const subText = hideUp
      ? ([item.genre, item.releaseYear].filter(Boolean).join(" • ") || item.category)
      : ([item.creatorName || "Creator", item.genre || item.category].filter(Boolean).join(" • "));
    info.appendChild(el("div", "tiny muted truncate", subText));
    tile.appendChild(info);

    tile.addEventListener("click", () => openMediaPlayer(item));
    listEl.appendChild(tile);
  });
  sec.classList.remove("hidden");
}

function openMediaPlayer(media) {
  // Save progress of any previously playing item before switching
  const prevMedia = state.activePlayerMedia;
  const prevEl = getActiveMediaElement();
  if (prevMedia && prevEl && !prevMedia.isSeriesContainer && (!isPaidMedia(prevMedia) || isMediaUnlocked(prevMedia))) {
    saveWatchProgress(prevMedia.id, prevEl.currentTime, prevEl.duration);
  }

  pauseInlineFeedMedia();
  state.activePlayerMedia = media;
  state.previewWatchedSec = 0;
  state.previewLastTickMs = 0;
  state.lastSavedWatchPosSec = 0;
  state.pendingSeekTargetSec = -1;
  state.pendingSeekUntilMs = 0;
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
  refreshPlayerCreatorBar();
  refreshPlayerMyListButton();
  lockOverlay.classList.add("hidden");

  if (media.trailerYoutubeId) {
    trailerBtn.classList.remove("hidden");
  } else {
    trailerBtn.classList.add("hidden");
  }

  const wpBtn = $("player-watch-party-btn");
  if (wpBtn) {
    const showWp = isMovieOrSeries(media) && !media.isSeriesContainer && isMediaUnlocked(media);
    wpBtn.classList.toggle("hidden", !showWp);
  }
  const editBtn = $("player-edit-btn");
  if (editBtn) {
    const canEdit = Boolean(state.user && (state.isAdmin || media.creatorId === state.user.uid));
    editBtn.classList.toggle("hidden", !canEdit);
  }

  // Reset active media elements
  videoEl.pause();
  videoEl.removeAttribute("src");
  audioEl.pause();
  audioEl.removeAttribute("src");

  if (media.isSeriesContainer) {
    videoEl.classList.add("hidden");
    audioWrap.classList.add("hidden");
    $("player-transport-bar")?.classList.add("hidden");
    $("player-upnext-section")?.classList.add("hidden");
    previewPill.classList.add("hidden");
    unlockBtn.classList.add("hidden");
    dlBtn.classList.add("hidden");
    epSection.classList.remove("hidden");
    loadSeriesEpisodes(media.id);
    modal.classList.remove("hidden");
    return;
  }

  epSection.classList.add("hidden");
  $("player-transport-bar")?.classList.remove("hidden");
  const paid = isPaidMedia(media);
  const unlocked = isMediaUnlocked(media);
  const enforcePreview = paid && !unlocked;
  // Always prefer full mediaUrl (preview timer enforces the 3-min window cleanly)
  const streamUrl = media.mediaUrl || media.previewUrl || "";
  const resumeSec = enforcePreview ? 0 : getResumePositionSec(media.id);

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

  const targetEl = isAudioOnlyMedia(media) ? audioEl : videoEl;
  if (isAudioOnlyMedia(media)) {
    videoEl.classList.add("hidden");
    audioWrap.classList.remove("hidden");
    $("player-fullscreen-btn")?.classList.add("hidden");
    $("player-audio-cover").src = media.coverUrl || "/assets/circle-logo.png";
    $("player-audio-title").textContent = media.title || "Audio Track";
    audioEl.playbackRate = 1;
    audioEl.src = streamUrl;
  } else {
    audioWrap.classList.add("hidden");
    videoEl.classList.remove("hidden");
    $("player-fullscreen-btn")?.classList.remove("hidden");
    videoEl.playbackRate = 1;
    videoEl.poster = media.coverUrl || "";
    videoEl.src = streamUrl;
  }

  if (resumeSec >= 5) {
    targetEl.addEventListener("loadedmetadata", () => {
      if (state.activePlayerMedia?.id !== media.id) return;
      if (Number.isFinite(targetEl.duration) && resumeSec < targetEl.duration - 3) {
        try { targetEl.currentTime = resumeSec; } catch (_) {}
        showPlayerSeekToast(`▶ Resumed at ${formatClockTime(resumeSec)}`);
      }
    }, { once: true });
  }
  targetEl.play().catch(() => {});

  updatePlayerTransportControls();
  renderPlayerUpNext(media);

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
  const media = state.activePlayerMedia;
  const mediaEl = getActiveMediaElement();
  if (media && mediaEl && !media.isSeriesContainer && (!isPaidMedia(media) || isMediaUnlocked(media))) {
    saveWatchProgress(media.id, mediaEl.currentTime, mediaEl.duration);
  }
  if (document.fullscreenElement) {
    try { document.exitFullscreen(); } catch (_) {}
  }
  $("player-video").pause();
  $("player-video").removeAttribute("src");
  $("player-audio").pause();
  $("player-audio").removeAttribute("src");
  $("player-transport-bar")?.classList.add("hidden");
  $("player-seek-toast")?.classList.add("hidden");
  $("player-modal").classList.add("hidden");
  state.activePlayerMedia = null;
  if (state.seriesUnsub) { try { state.seriesUnsub(); } catch (_) {} state.seriesUnsub = null; }
  renderPlayCatalog();
}

const PLAYBACK_SPEEDS = [1, 1.25, 1.5, 2, 0.75];
let seekToastTimer = null;

function getActiveMediaElement() {
  const media = state.activePlayerMedia;
  if (!media || media.isSeriesContainer) return null;
  return isAudioOnlyMedia(media) ? $("player-audio") : $("player-video");
}

function showPlayerSeekToast(label) {
  const toastEl = $("player-seek-toast");
  if (!toastEl) return;
  toastEl.textContent = label;
  toastEl.classList.remove("hidden");
  clearTimeout(seekToastTimer);
  seekToastTimer = setTimeout(() => toastEl.classList.add("hidden"), 850);
}

function getPreviewLimitSecFor(mediaEl) {
  const dur = Number.isFinite(mediaEl?.duration) && mediaEl.duration > 0 ? mediaEl.duration : 0;
  return dur > 0 && dur < PREVIEW_LIMIT_SEC ? Math.max(30, dur / 2) : PREVIEW_LIMIT_SEC;
}

function updatePlayerTransportControls() {
  const media = state.activePlayerMedia;
  const mediaEl = getActiveMediaElement();
  const playBtn = $("player-play-pause-btn");
  const speedBtn = $("player-speed-btn");
  const prevBtn = $("player-prev-ep-btn");
  const nextBtn = $("player-next-ep-btn");
  if (playBtn && mediaEl) {
    playBtn.textContent = mediaEl.paused ? "▶ Play" : "⏸ Pause";
  }
  if (speedBtn && mediaEl) {
    speedBtn.textContent = `${mediaEl.playbackRate || 1}x`;
  }
  if (prevBtn && nextBtn) {
    const eps = Array.isArray(state.activeSeriesEpisodes) ? state.activeSeriesEpisodes : [];
    const idx = media && media.seriesId ? eps.findIndex((e) => e.id === media.id) : -1;
    prevBtn.classList.toggle("hidden", !(idx > 0));
    nextBtn.classList.toggle("hidden", !(idx >= 0 && idx < eps.length - 1));
  }
}

function seekActivePlayer(deltaSec) {
  const media = state.activePlayerMedia;
  const mediaEl = getActiveMediaElement();
  if (!media || !mediaEl) return;

  const now = performance.now();
  const baseSec = (state.pendingSeekTargetSec >= 0 && now < state.pendingSeekUntilMs)
    ? state.pendingSeekTargetSec
    : (Number.isFinite(mediaEl.currentTime) ? mediaEl.currentTime : 0);
  const dur = Number.isFinite(mediaEl.duration) && mediaEl.duration > 0 ? mediaEl.duration : Infinity;
  const target = Math.max(0, Math.min(dur, baseSec + deltaSec));

  // Enforce the exact same 3-minute Free Preview boundary as Android Phone & TV!
  if (isPaidMedia(media) && !isMediaUnlocked(media)) {
    const limitSec = getPreviewLimitSecFor(mediaEl);
    if (target >= limitSec) {
      try { mediaEl.currentTime = limitSec; } catch (_) {}
      mediaEl.pause();
      state.previewWatchedSec = limitSec;
      state.pendingSeekTargetSec = -1;
      $("player-preview-pill").textContent = "Free Preview • 0:00 left";
      $("player-lock-overlay").classList.remove("hidden");
      showPlayerSeekToast("🔒 Preview limit reached");
      updatePlayerTransportControls();
      return;
    }
  }

  state.pendingSeekTargetSec = target;
  state.pendingSeekUntilMs = now + 1200;
  try { mediaEl.currentTime = target; } catch (_) {}
  showPlayerSeekToast(deltaSec > 0 ? `⏩ +${deltaSec}s` : `⏪ ${deltaSec}s`);
  updatePlayerTransportControls();
}

function toggleActivePlayerPlayPause() {
  const mediaEl = getActiveMediaElement();
  if (!mediaEl) return;
  if (mediaEl.paused) {
    mediaEl.play().catch(() => {});
    showPlayerSeekToast("▶ Playing");
  } else {
    mediaEl.pause();
    showPlayerSeekToast("⏸ Paused");
  }
  updatePlayerTransportControls();
}

function cycleActivePlayerSpeed() {
  const mediaEl = getActiveMediaElement();
  if (!mediaEl) return;
  const idx = PLAYBACK_SPEEDS.indexOf(mediaEl.playbackRate);
  const nextSpeed = PLAYBACK_SPEEDS[(idx + 1) % PLAYBACK_SPEEDS.length];
  mediaEl.playbackRate = nextSpeed;
  showPlayerSeekToast(`⚡ Speed ${nextSpeed}x`);
  updatePlayerTransportControls();
}

function togglePlayerFullscreen() {
  const stage = $("player-stage");
  const vid = $("player-video");
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  } else if (stage && stage.requestFullscreen) {
    stage.requestFullscreen().catch(() => {
      if (vid && vid.webkitEnterFullscreen) vid.webkitEnterFullscreen();
    });
  } else if (vid && vid.webkitEnterFullscreen) {
    vid.webkitEnterFullscreen();
  }
}

function playAdjacentSeriesEpisode(offset) {
  const media = state.activePlayerMedia;
  const eps = Array.isArray(state.activeSeriesEpisodes) ? state.activeSeriesEpisodes : [];
  if (!media || !media.seriesId || eps.length === 0) return;
  const idx = eps.findIndex((e) => e.id === media.id);
  const target = eps[idx + offset];
  if (target) openMediaPlayer(target);
}

function setupPlayerPreviewGuard() {
  const videoEl = $("player-video");
  const audioEl = $("player-audio");

  const tickGuard = (mediaEl) => {
    const media = state.activePlayerMedia;
    if (!media || media.isSeriesContainer) return;

    // Save Continue Watching progress every 3 seconds of movement for unlocked/free items
    if (!isPaidMedia(media) || isMediaUnlocked(media)) {
      const cur = Number.isFinite(mediaEl.currentTime) ? mediaEl.currentTime : 0;
      const dur = Number.isFinite(mediaEl.duration) ? mediaEl.duration : 0;
      if (dur >= 15 && cur >= 5 && Math.abs(cur - state.lastSavedWatchPosSec) >= 3) {
        state.lastSavedWatchPosSec = cur;
        saveWatchProgress(media.id, cur, dur);
      }
      return;
    }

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

    const limitSec = getPreviewLimitSecFor(mediaEl);
    if (Number.isFinite(mediaEl.currentTime) && mediaEl.currentTime >= limitSec) {
      state.previewWatchedSec = limitSec;
    }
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
        const limitSec = getPreviewLimitSecFor(m);
        if (state.previewWatchedSec >= limitSec || (Number.isFinite(m.currentTime) && m.currentTime >= limitSec)) {
          m.pause();
          $("player-lock-overlay").classList.remove("hidden");
          updatePlayerTransportControls();
          return;
        }
      }
      state.previewLastTickMs = performance.now();
      updatePlayerTransportControls();
    });
    m.addEventListener("pause", () => {
      state.previewLastTickMs = 0;
      const media = state.activePlayerMedia;
      if (media && !media.isSeriesContainer && (!isPaidMedia(media) || isMediaUnlocked(media))) {
        saveWatchProgress(media.id, m.currentTime, m.duration);
      }
      updatePlayerTransportControls();
    });
    m.addEventListener("seeking", () => {
      state.previewLastTickMs = 0;
      tickGuard(m);
    });
    m.addEventListener("ended", () => {
      const media = state.activePlayerMedia;
      if (media && !media.isSeriesContainer) clearWatchProgress(media.id);
      updatePlayerTransportControls();
    });
  });

  // Double-click left/right side of movie video to jump -10s / +10s just like on Phone!
  videoEl.addEventListener("dblclick", (e) => {
    const rect = videoEl.getBoundingClientRect();
    if (!rect.width) return;
    const relX = (e.clientX - rect.left) / rect.width;
    if (relX < 0.35) {
      e.preventDefault();
      seekActivePlayer(-10);
    } else if (relX > 0.65) {
      e.preventDefault();
      seekActivePlayer(10);
    }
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
    const av = el("img", "avatar-sm clickable-author");
    av.src = post.authorAvatarUrl || "/assets/circle-logo.png";
    av.alt = post.authorUsername || "Member";
    head.appendChild(av);

    const meta = el("div");
    const authorLine = el("div", "strong small clickable-author", `@${post.authorUsername || "member"}${post.authorVerified ? " ✓" : ""}`);
    meta.appendChild(authorLine);
    meta.appendChild(el("div", "tiny muted", formatTimeAgo(tsToMs(post.createdAt))));
    head.appendChild(meta);
    if (post.authorId) {
      const openAuthor = () => openUserProfileModal(post.authorId);
      av.addEventListener("click", openAuthor);
      authorLine.addEventListener("click", openAuthor);
    }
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
  const fileInput = $("post-composer-file");
  const fileNameLabel = $("post-composer-file-name");
  const status = $("post-composer-status");
  const submitBtn = $("post-composer-submit");
  const body = textInput.value.trim();
  const file = fileInput?.files?.[0] || null;
  if (!body && !file) return;

  submitBtn.disabled = true;
  status.textContent = file ? `Uploading ${file.name}… 1%` : "Publishing post…";
  const username = (state.profile?.username || state.user.displayName || "circle_member").replace(/\s+/g, "_").slice(0, 36);
  const avatarUrl = state.profile?.avatarUrl || state.user.photoURL || "";
  const hashtags = (body.match(/#[A-Za-z0-9_]+/g) || []).slice(0, 10);

  try {
    const postRef = doc(collection(db, "posts"));
    let postType = "TEXT";
    const mediaUrls = [];
    if (file) {
      const isVideo = String(file.type || "").startsWith("video/");
      postType = isVideo ? "VIDEO" : "PHOTO";
      const safeExt = isVideo ? "mp4" : "jpg";
      const uploadedUrl = await uploadCircleMedia({
        file,
        user: state.user,
        storagePath: `posts/${state.user.uid}/${postRef.id}/${Date.now()}.${safeExt}`,
        workerFolder: "posts",
        mediaWorkerUrl: state.publicRelease?.mediaWorkerUrl || "",
        label: body.slice(0, 30) || file.name,
        onStatus: (msg) => { status.textContent = msg; }
      });
      mediaUrls.push(uploadedUrl);
    }

    await setDoc(postRef, {
      authorId: state.user.uid,
      authorUsername: username,
      authorAvatarUrl: avatarUrl,
      authorVerified: Boolean(state.profile?.verified),
      postType,
      caption: body.slice(0, 950),
      textBody: body.slice(0, 1950),
      mediaUrls,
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
    if (fileInput) fileInput.value = "";
    if (fileNameLabel) fileNameLabel.textContent = "";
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

function openCommentsModal(postOrReel, kind = "POST") {
  state.commentsPostId = postOrReel.id;
  state.commentsKind = kind;
  if (state.commentsUnsub) { try { state.commentsUnsub(); } catch (_) {} }
  const listEl = $("comments-list");
  clearNode(listEl);
  listEl.appendChild(el("div", "tiny muted", "Loading comments…"));
  $("comments-modal-title").textContent = kind === "REEL" ? "Reel Comments" : "Comments";
  $("comments-modal").classList.remove("hidden");

  const colPath = kind === "REEL" ? ["playReels", postOrReel.id, "comments"] : ["posts", postOrReel.id, "comments"];
  state.commentsUnsub = onSnapshot(collection(db, ...colPath), (snap) => {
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
      row.appendChild(el("div", "strong tiny", `@${c.authorUsername || c.authorName || "member"}`));
      row.appendChild(el("div", "", c.text || ""));
      listEl.appendChild(row);
    });
  });
}

async function handleSubmitComment(e) {
  e.preventDefault();
  const targetId = state.commentsPostId;
  const kind = state.commentsKind || "POST";
  const input = $("comments-input");
  const text = input.value.trim();
  if (!targetId || !text) return;

  const username = (state.profile?.username || state.user.displayName || "circle_member").replace(/\s+/g, "_").slice(0, 36);
  try {
    if (kind === "REEL") {
      await addDoc(collection(db, "playReels", targetId, "comments"), {
        reelId: targetId,
        authorId: state.user.uid,
        authorUsername: username,
        authorAvatarUrl: state.profile?.avatarUrl || state.user.photoURL || "",
        commentType: "TEXT",
        text: text.slice(0, 490),
        audioUrl: "",
        audioDurationSec: 0,
        likesCount: 0,
        createdAt: serverTimestamp()
      });
      await updateDoc(doc(db, "playReels", targetId), { commentsCount: increment(1), updatedAt: serverTimestamp() }).catch(() => {});
    } else {
      await addDoc(collection(db, "posts", targetId, "comments"), {
        postId: targetId,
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
      await updateDoc(doc(db, "posts", targetId), { commentsCount: increment(1), updatedAt: serverTimestamp() }).catch(() => {});
    }
    input.value = "";
  } catch (err) {
    showToast(err.message || "Could not post comment.");
  }
}

// ============================================================
// 7. VERTICAL REELS FEED (PC & iPhone — TikTok / YouTube Shorts vertical scroll!)
// ============================================================
async function toggleReelLike(reel) {
  if (!state.user || !reel?.id) return;
  const uid = state.user.uid;
  const liked = Array.isArray(reel.likedByUids) && reel.likedByUids.includes(uid);
  try {
    await updateDoc(doc(db, "playReels", reel.id), {
      likedByUids: liked ? arrayRemove(uid) : arrayUnion(uid),
      likesCount: increment(liked ? -1 : 1),
      updatedAt: serverTimestamp()
    });
  } catch (_) {
    showToast("Could not update reel like.");
  }
}

function scrollReelsBy(deltaSlides) {
  const stage = $("reels-vertical-stage");
  if (!stage) return;
  const step = stage.clientHeight + 18;
  stage.scrollBy({ top: deltaSlides * step, behavior: "smooth" });
}

function renderReels() {
  const stage = $("reels-vertical-stage");
  const empty = $("reels-empty");
  if (!stage) return;
  if (state.reelsObserver) {
    try { state.reelsObserver.disconnect(); } catch (_) {}
    state.reelsObserver = null;
  }
  clearNode(stage);
  if (state.reels.length === 0) {
    empty.classList.remove("hidden");
    return;
  }
  empty.classList.add("hidden");

  const uid = state.user?.uid || "";
  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        const vid = entry.target.querySelector("video");
        if (!vid) return;
        if (entry.isIntersecting && entry.intersectionRatio >= 0.65 && state.activeTab === "reels") {
          vid.muted = state.reelsMuted;
          vid.play().catch(() => {});
        } else {
          try { vid.pause(); } catch (_) {}
        }
      });
    },
    { root: stage, threshold: [0.3, 0.7] }
  );
  state.reelsObserver = observer;

  state.reels.forEach((reel) => {
    const slide = el("article", "reel-slide");
    const rType = String(reel.reelType || "VIDEO").toUpperCase();
    const urls = Array.isArray(reel.mediaUrls) ? reel.mediaUrls.filter(Boolean) : [];
    const fallbackVideo = reel.videoUrl || urls[0] || "";
    const photoList = urls.length > 0 ? urls : (Array.isArray(reel.photoUrls) ? reel.photoUrls.filter(Boolean) : []);

    let videoEl = null;
    if (rType === "VIDEO" && fallbackVideo) {
      videoEl = el("video");
      videoEl.src = fallbackVideo;
      if (reel.coverUrl) videoEl.poster = reel.coverUrl;
      videoEl.loop = true;
      videoEl.muted = state.reelsMuted;
      videoEl.playsInline = true;
      videoEl.setAttribute("webkit-playsinline", "");
      videoEl.preload = "metadata";
      videoEl.controls = false;
      videoEl.addEventListener("click", () => {
        if (videoEl.paused) videoEl.play().catch(() => {}); else videoEl.pause();
      });
      slide.appendChild(videoEl);
    } else if (rType === "PHOTO" && photoList.length > 0) {
      let idx = 0;
      const img = el("img");
      img.src = photoList[0];
      img.alt = reel.caption || "Photo reel";
      img.loading = "lazy";
      slide.appendChild(img);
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
        prevBtn.addEventListener("click", (ev) => { ev.stopPropagation(); idx = (idx - 1 + photoList.length) % photoList.length; updateSlide(); });
        nextBtn.addEventListener("click", (ev) => { ev.stopPropagation(); idx = (idx + 1) % photoList.length; updateSlide(); });
        slide.appendChild(counter);
        slide.appendChild(prevBtn);
        slide.appendChild(nextBtn);
      }
    } else {
      const textSlide = el("div", "reel-text-slide", reel.textContent || reel.caption || "CIRCLE Reel");
      if (reel.textBgStartHex && reel.textBgEndHex) {
        textSlide.style.background = `linear-gradient(135deg, ${reel.textBgStartHex}, ${reel.textBgEndHex})`;
      } else {
        textSlide.style.background = "linear-gradient(135deg, #4c1d95, #be185d)";
      }
      if (reel.textColorHex) textSlide.style.color = reel.textColorHex;
      slide.appendChild(textSlide);
    }

    slide.appendChild(el("div", "reel-slide-scrim"));

    const overlay = el("div", "reel-slide-overlay");
    const reelAuthor = el("div", "strong clickable-author", `@${reel.authorUsername || reel.authorName || "creator"}`);
    if (reel.authorId) {
      reelAuthor.addEventListener("click", () => openUserProfileModal(reel.authorId));
    }
    overlay.appendChild(reelAuthor);
    if (reel.caption) overlay.appendChild(el("div", "small", reel.caption));
    slide.appendChild(overlay);

    const rail = el("div", "reel-slide-actions");
    const liked = Array.isArray(reel.likedByUids) && reel.likedByUids.includes(uid);
    const likeBtn = el("button", "reel-action-btn");
    likeBtn.type = "button";
    likeBtn.setAttribute("aria-label", "Like reel");
    likeBtn.appendChild(el("span", "", liked ? "❤️" : "🤍"));
    likeBtn.appendChild(el("small", "", String(Number(reel.likesCount || 0))));
    likeBtn.addEventListener("click", () => toggleReelLike(reel));
    rail.appendChild(likeBtn);

    const cmtBtn = el("button", "reel-action-btn");
    cmtBtn.type = "button";
    cmtBtn.setAttribute("aria-label", "Comments");
    cmtBtn.appendChild(el("span", "", "💬"));
    cmtBtn.appendChild(el("small", "", String(Number(reel.commentsCount || 0))));
    cmtBtn.addEventListener("click", () => openCommentsModal(reel, "REEL"));
    rail.appendChild(cmtBtn);

    if (videoEl) {
      const muteBtn = el("button", "reel-action-btn");
      muteBtn.type = "button";
      muteBtn.setAttribute("aria-label", "Toggle mute");
      const mIco = el("span", "", state.reelsMuted ? "🔇" : "🔊");
      muteBtn.appendChild(mIco);
      muteBtn.addEventListener("click", () => {
        state.reelsMuted = !state.reelsMuted;
        document.querySelectorAll("#reels-vertical-stage video").forEach((v) => { v.muted = state.reelsMuted; });
        mIco.textContent = state.reelsMuted ? "🔇" : "🔊";
      });
      rail.appendChild(muteBtn);
    }

    if (reel.privacy === "PUBLIC" && reel.allowDownload !== false && (fallbackVideo || photoList[0])) {
      const dl = el("a", "reel-action-btn");
      dl.href = rType === "VIDEO" ? fallbackVideo : photoList[0];
      dl.target = "_blank";
      dl.rel = "noopener";
      dl.setAttribute("download", "");
      dl.setAttribute("aria-label", "Save reel");
      dl.appendChild(el("span", "", "⬇"));
      rail.appendChild(dl);
    }
    slide.appendChild(rail);
    stage.appendChild(slide);
    observer.observe(slide);
  });
}

// ============================================================
// 7B. UPLOAD & EDIT / UPDATE CIRCLE PLAY MEDIA (PC & iPhone Full Parity)
// ============================================================
function updatePlayCoverPreview(url, noteText = "Poster ready") {
  const wrap = $("pu-cover-preview-wrap");
  const img = $("pu-cover-preview");
  const note = $("pu-cover-preview-note");
  if (!wrap || !img) return;
  if (url) {
    img.src = url;
    if (note) note.textContent = noteText;
    wrap.classList.remove("hidden");
  } else {
    img.removeAttribute("src");
    wrap.classList.add("hidden");
  }
}

function suggestNextEpisodeNumber() {
  if (state.editingPlayMedia) return;
  const parentId = $("pu-series-parent")?.value || "";
  const season = Math.max(1, parseInt($("pu-season")?.value, 10) || 1);
  if (!parentId) return;
  const maxEp = state.mediaItems
    .filter((m) => !m.isSeriesContainer && m.seriesId === parentId && Number(m.seasonNumber || 1) === season)
    .reduce((acc, m) => Math.max(acc, Number(m.episodeNumber || 0)), 0);
  const epInput = $("pu-episode");
  if (epInput) epInput.value = String(maxEp + 1);
}

function refreshPlayUploadFormVisibility() {
  const cat = $("pu-category")?.value || "MOVIES";
  const isEp = cat === "SERIES_EPISODE";
  const isContainer = cat === "SERIES_CONTAINER";
  const isMovie = cat === "MOVIES";
  const isMovieOrSeriesCat = isMovie || isContainer || isEp;
  const isEditing = Boolean(state.editingPlayMedia);

  $("pu-series-parent-wrap")?.classList.toggle("hidden", !isEp);
  $("pu-media-file-wrap")?.classList.toggle("hidden", isContainer);
  $("pu-trailer-wrap")?.classList.toggle("hidden", !isMovieOrSeriesCat);

  const mediaLabel = $("pu-media-label");
  if (mediaLabel) {
    mediaLabel.textContent = isEditing
      ? "Replace Media File (optional — leave blank to keep current video/audio)"
      : ((cat === "SONGS" || cat === "PODCASTS") ? "Media File (Audio or Video)" : "Media File (Video)");
  }

  const mediaInput = $("pu-media");
  if (mediaInput) {
    mediaInput.accept = (cat === "SONGS" || cat === "PODCASTS") ? "audio/*,video/*" : "video/*";
  }

  if (isEp) {
    const sel = $("pu-series-parent");
    if (sel) {
      const prevVal = sel.value || state.editingPlayMedia?.seriesId || "";
      clearNode(sel);
      const mySeries = state.mediaItems.filter((m) =>
        m.category === "SERIES" && m.isSeriesContainer && (state.isAdmin || m.creatorId === state.user?.uid)
      );
      if (mySeries.length === 0) {
        const opt = document.createElement("option");
        opt.value = "";
        opt.textContent = "Create a New Series Show first";
        sel.appendChild(opt);
      } else {
        mySeries.forEach((s) => {
          const opt = document.createElement("option");
          opt.value = s.id;
          opt.textContent = s.title || "Series";
          sel.appendChild(opt);
        });
        if (prevVal && mySeries.some((s) => s.id === prevVal)) {
          sel.value = prevVal;
        }
      }
      suggestNextEpisodeNumber();
    }
  }
}

function openPlayUploadModal(editMedia = null) {
  state.editingPlayMedia = editMedia || null;
  const form = $("play-upload-form");
  form?.reset();
  $("pu-lookup-results")?.classList.add("hidden");
  $("pu-progress-wrap")?.classList.add("hidden");
  $("pu-progress-bar").style.width = "0%";
  $("pu-status").textContent = "";
  $("pu-cover-url-hidden").value = "";

  const catSel = $("pu-category");
  if (editMedia) {
    $("play-upload-title").textContent = `Edit / Update "${editMedia.title || "Title"}"`;
    $("pu-submit").textContent = "Save Changes to CIRCLE Play";
    $("pu-delete-btn")?.classList.remove("hidden");

    const dbCat = String(editMedia.category || "MOVIES").toUpperCase();
    if (dbCat === "SERIES") {
      catSel.value = editMedia.isSeriesContainer ? "SERIES_CONTAINER" : "SERIES_EPISODE";
    } else if (["MOVIES", "CASUAL_VIDEOS", "SONGS", "PODCASTS"].includes(dbCat)) {
      catSel.value = dbCat;
    } else {
      catSel.value = "MOVIES";
    }
    catSel.disabled = true;

    refreshPlayUploadFormVisibility();
    $("pu-title").value = editMedia.title || "";
    $("pu-genre").value = editMedia.genre || "";
    $("pu-year").value = editMedia.releaseYear || "";
    $("pu-desc").value = editMedia.description || "";
    $("pu-trailer").value = editMedia.trailerYoutubeId || "";
    if (editMedia.seriesId && $("pu-series-parent")) {
      $("pu-series-parent").value = editMedia.seriesId;
    }
    if ($("pu-season")) $("pu-season").value = String(editMedia.seasonNumber || 1);
    if ($("pu-episode")) $("pu-episode").value = String(editMedia.episodeNumber || 1);
    if (editMedia.coverUrl) {
      $("pu-cover-url-hidden").value = editMedia.coverUrl;
      updatePlayCoverPreview(editMedia.coverUrl, "Current poster (or choose a new file to replace)");
    } else {
      updatePlayCoverPreview("");
    }
  } else {
    $("play-upload-title").textContent = "Upload to CIRCLE Play";
    $("pu-submit").textContent = "Publish to CIRCLE Play";
    $("pu-delete-btn")?.classList.add("hidden");
    catSel.disabled = false;
    catSel.value = "MOVIES";
    updatePlayCoverPreview("");
    refreshPlayUploadFormVisibility();
  }

  const ytLink = $("pu-find-yt-trailer");
  const curTitle = $("pu-title").value.trim();
  if (ytLink) {
    ytLink.href = `https://www.youtube.com/results?search_query=${encodeURIComponent(`${curTitle || "movie"} official trailer`)}`;
  }
  $("play-upload-modal")?.classList.remove("hidden");
}

async function handleAutoSynopsisLookup() {
  const title = $("pu-title").value.trim();
  const cat = $("pu-category").value;
  const resultsEl = $("pu-lookup-results");
  if (title.length < 2) {
    showToast("Type a Movie or Series title first.");
    return;
  }
  const ytLink = $("pu-find-yt-trailer");
  if (ytLink) {
    ytLink.href = `https://www.youtube.com/results?search_query=${encodeURIComponent(`${title} official trailer`)}`;
  }
  clearNode(resultsEl);
  resultsEl.classList.remove("hidden");
  resultsEl.appendChild(el("div", "tiny muted", "Searching official synopsis, year, genre & poster…"));
  const hits = await lookupTitleMetadata(title, cat === "SERIES_CONTAINER" || cat === "SERIES_EPISODE");
  clearNode(resultsEl);
  if (hits.length === 0) {
    resultsEl.appendChild(el("div", "tiny muted", "No exact match found. You can enter synopsis & trailer link manually."));
    return;
  }
  hits.forEach((h) => {
    const btn = el("button", "lookup-item");
    btn.type = "button";
    btn.appendChild(el("div", "strong small", `${h.title}${h.year ? ` (${h.year})` : ""}`));
    btn.appendChild(el("div", "tiny muted truncate", `${h.genre} • ${h.synopsis.slice(0, 95)}`));
    btn.addEventListener("click", () => {
      $("pu-title").value = h.title;
      if (h.genre) $("pu-genre").value = h.genre;
      if (h.year) $("pu-year").value = h.year;
      if (h.synopsis) $("pu-desc").value = h.synopsis;
      if (h.posterUrl) {
        $("pu-cover-url-hidden").value = h.posterUrl;
        updatePlayCoverPreview(h.posterUrl, `Auto-filled poster for "${h.title}"`);
      }
      if (ytLink) {
        ytLink.href = `https://www.youtube.com/results?search_query=${encodeURIComponent(`${h.title} official trailer`)}`;
      }
      resultsEl.classList.add("hidden");
      showToast(`Filled synopsis & poster for "${h.title}"!`);
    });
    resultsEl.appendChild(btn);
  });
}

async function handleDeletePlayMedia() {
  const editing = state.editingPlayMedia;
  if (!editing || !state.user) return;
  if (!window.confirm(`Delete "${editing.title || "this title"}" from CIRCLE Play?`)) return;
  const delBtn = $("pu-delete-btn");
  const statusEl = $("pu-status");
  delBtn.disabled = true;
  statusEl.textContent = "Deleting…";
  try {
    await deleteDoc(doc(db, "playMedia", editing.id));
    if (!editing.isSeriesContainer && editing.seriesId) {
      await updateDoc(doc(db, "playMedia", editing.seriesId), {
        episodeCount: increment(-1),
        updatedAt: serverTimestamp()
      }).catch(() => {});
    }
    state.editingPlayMedia = null;
    $("play-upload-modal")?.classList.add("hidden");
    closeMediaPlayer();
    showToast(`Deleted "${editing.title || "title"}".`);
  } catch (err) {
    statusEl.textContent = err?.message || "Could not delete title.";
  } finally {
    delBtn.disabled = false;
  }
}

async function handlePlayUpload(e) {
  e.preventDefault();
  if (!state.user) return;
  const uid = state.user.uid;
  const editing = state.editingPlayMedia;
  const uiCat = $("pu-category").value;
  const title = $("pu-title").value.trim();
  let genre = $("pu-genre").value.trim();
  let releaseYear = $("pu-year").value.trim();
  const description = $("pu-desc").value.trim();
  const trailerYoutubeId = extractYouTubeVideoId($("pu-trailer").value.trim());
  const coverFile = $("pu-cover").files?.[0] || null;
  const autoCoverUrl = $("pu-cover-url-hidden").value.trim();
  const mediaFile = $("pu-media").files?.[0] || null;
  const statusEl = $("pu-status");
  const progWrap = $("pu-progress-wrap");
  const progBar = $("pu-progress-bar");
  const submitBtn = $("pu-submit");

  if (title.length < 2) {
    statusEl.textContent = "Please enter a title.";
    return;
  }
  const isContainer = uiCat === "SERIES_CONTAINER";
  const isEp = uiCat === "SERIES_EPISODE";
  const parentSeriesId = isEp ? ($("pu-series-parent").value || "") : "";
  if (isEp && !parentSeriesId) {
    statusEl.textContent = "Select a Series show first (or create a New Series Show).";
    return;
  }
  if (!editing && !isContainer && !mediaFile) {
    statusEl.textContent = "Please choose a video or audio file to upload.";
    return;
  }

  // Inherit parent Series cover/genre/year for episodes if not explicitly entered
  const parentSeries = isEp ? state.mediaItems.find((m) => m.id === parentSeriesId) : null;
  if (parentSeries) {
    if (!genre && parentSeries.genre) genre = parentSeries.genre;
    if (!releaseYear && parentSeries.releaseYear) releaseYear = parentSeries.releaseYear;
  }

  submitBtn.disabled = true;
  progWrap.classList.remove("hidden");
  progBar.style.width = "4%";
  statusEl.textContent = editing ? `Updating ${title}…` : `Uploading ${title}… 1%`;

  try {
    const mediaRef = editing ? doc(db, "playMedia", editing.id) : doc(collection(db, "playMedia"));
    let coverUrl = autoCoverUrl.startsWith("https://")
      ? autoCoverUrl
      : (editing?.coverUrl || parentSeries?.coverUrl || "");

    if (coverFile) {
      coverUrl = await uploadCircleMedia({
        file: coverFile,
        user: state.user,
        storagePath: `play_media/${uid}/${mediaRef.id}/cover_${Date.now()}.jpg`,
        workerFolder: "movies",
        mediaWorkerUrl: state.publicRelease?.mediaWorkerUrl || "",
        label: `${title} poster`,
        fallbackMime: "image/jpeg",
        onStatus: (msg, pct) => {
          statusEl.textContent = msg;
          progBar.style.width = `${Math.max(5, Math.round(pct * (mediaFile ? 0.15 : 0.9)))}%`;
        }
      });
    }

    let mediaUrl = editing?.mediaUrl || "";
    let durationSec = Number(editing?.durationSec || 0);
    let mediaFormat = editing?.mediaFormat || "VIDEO_MP4";

    if (!isContainer && mediaFile) {
      statusEl.textContent = `Checking media length for ${title}…`;
      durationSec = await probeMediaDurationSec(mediaFile);
      const maxDur = uiCat === "MOVIES" ? 9600 : 6000;
      if (durationSec > maxDur) {
        throw new Error(`File duration exceeds the maximum allowed (${Math.round(maxDur / 60)} min).`);
      }
      const isAudioFile = String(mediaFile.type || "").startsWith("audio/") ||
        /\.(mp3|m4a|wav|aac|ogg|flac)$/i.test(mediaFile.name || "");
      mediaFormat = isAudioFile ? "AUDIO_MP3" : "VIDEO_MP4";
      const ext = isAudioFile ? "mp3" : "mp4";
      mediaUrl = await uploadCircleMedia({
        file: mediaFile,
        user: state.user,
        storagePath: `play_media/${uid}/${mediaRef.id}/${Date.now()}.${ext}`,
        workerFolder: "movies",
        mediaWorkerUrl: state.publicRelease?.mediaWorkerUrl || "",
        label: title,
        fallbackMime: isAudioFile ? "audio/mpeg" : "video/mp4",
        onStatus: (msg, pct) => {
          statusEl.textContent = msg;
          progBar.style.width = `${Math.max(15, Math.min(96, pct))}%`;
        }
      });
    }

    statusEl.textContent = editing ? "Saving updated details to CIRCLE Play…" : "Publishing to CIRCLE Play…";
    progBar.style.width = "98%";

    const dbCategory = (isContainer || isEp) ? "SERIES" : uiCat;
    const isPaid = dbCategory === "MOVIES" || (dbCategory === "SERIES" && !isContainer);
    const priceKsh = (dbCategory === "MOVIES" || dbCategory === "SERIES") ? 5 : 0;

    if (editing) {
      const updatedFields = {
        title: title.slice(0, 120),
        description: description.slice(0, 800),
        genre: genre.slice(0, 40),
        releaseYear: releaseYear.slice(0, 4),
        priceKsh,
        mediaUrl,
        previewUrl: mediaUrl,
        coverUrl,
        mediaFormat,
        durationSec,
        trailerYoutubeId,
        trailerTitle: trailerYoutubeId ? `${title} — Official Trailer` : "",
        seasonNumber: isEp ? Math.max(1, parseInt($("pu-season").value, 10) || 1) : Number(editing.seasonNumber || 1),
        episodeNumber: isEp ? Math.max(1, parseInt($("pu-episode").value, 10) || 1) : Number(editing.episodeNumber || 1),
        updatedAt: serverTimestamp()
      };
      await updateDoc(mediaRef, updatedFields);
      if (state.activePlayerMedia && state.activePlayerMedia.id === editing.id) {
        const merged = { ...state.activePlayerMedia, ...updatedFields };
        state.activePlayerMedia = merged;
        $("player-title").textContent = merged.title || "CIRCLE Play";
        $("player-description").textContent = merged.description || "";
        $("player-trailer-btn")?.classList.toggle("hidden", !merged.trailerYoutubeId);
      }
      progBar.style.width = "100%";
      state.editingPlayMedia = null;
      $("play-upload-form").reset();
      $("pu-cover-url-hidden").value = "";
      updatePlayCoverPreview("");
      $("pu-lookup-results").classList.add("hidden");
      progWrap.classList.add("hidden");
      statusEl.textContent = "";
      $("play-upload-modal").classList.add("hidden");
      showToast(`Updated "${title}" on CIRCLE Play!`);
      return;
    }

    const creatorName = (state.profile?.displayName || state.profile?.username || state.user.displayName || "Creator").slice(0, 60);

    await setDoc(mediaRef, {
      title: title.slice(0, 120),
      description: description.slice(0, 800),
      category: dbCategory,
      genre: genre.slice(0, 40),
      releaseYear: releaseYear.slice(0, 4),
      creatorId: uid,
      creatorName,
      adminPublished: false,
      featured: false,
      visibility: "PUBLIC",
      paid: isPaid,
      priceKsh,
      isSeriesContainer: isContainer,
      seriesId: isEp ? parentSeriesId : "",
      seasonNumber: isEp ? Math.max(1, parseInt($("pu-season").value, 10) || 1) : 1,
      episodeNumber: isEp ? Math.max(1, parseInt($("pu-episode").value, 10) || 1) : 1,
      episodeCount: 0,
      mediaUrl,
      previewUrl: mediaUrl,
      coverUrl,
      mediaFormat,
      durationSec,
      trailerYoutubeId,
      trailerTitle: trailerYoutubeId ? `${title} — Official Trailer` : "",
      allowDownload: !isPaid,
      likesCount: 0,
      viewsCount: 0,
      commentsCount: 0,
      goldenLikesCount: 0,
      goldenLikesTotalKsh: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    if (isEp && parentSeriesId) {
      await updateDoc(doc(db, "playMedia", parentSeriesId), {
        episodeCount: increment(1),
        updatedAt: serverTimestamp()
      }).catch(() => {});
    }

    progBar.style.width = "100%";
    $("play-upload-form").reset();
    $("pu-cover-url-hidden").value = "";
    updatePlayCoverPreview("");
    $("pu-lookup-results").classList.add("hidden");
    progWrap.classList.add("hidden");
    statusEl.textContent = "";
    $("play-upload-modal").classList.add("hidden");
    showToast(`"${title}" is now live on CIRCLE Play!`);
  } catch (err) {
    statusEl.textContent = err?.message || "Upload failed. Please try again.";
  } finally {
    submitBtn.disabled = false;
  }
}

async function handleReelUpload(e) {
  e.preventDefault();
  if (!state.user) return;
  const uid = state.user.uid;
  const reelType = $("ru-type").value || "VIDEO";
  const files = Array.from($("ru-files").files || []);
  const textContent = $("ru-text-content").value.trim();
  const caption = $("ru-caption").value.trim();
  const privacy = $("ru-privacy").value || "PUBLIC";
  const statusEl = $("ru-status");
  const progWrap = $("ru-progress-wrap");
  const progBar = $("ru-progress-bar");
  const submitBtn = $("ru-submit");

  if (reelType === "TEXT" && !textContent) {
    statusEl.textContent = "Write text for your Text Reel.";
    return;
  }
  if (reelType !== "TEXT" && files.length === 0) {
    statusEl.textContent = `Please select a ${reelType.toLowerCase()} file.`;
    return;
  }

  submitBtn.disabled = true;
  progWrap.classList.remove("hidden");
  progBar.style.width = "4%";
  statusEl.textContent = "Preparing Reel…";

  try {
    const reelRef = doc(collection(db, "playReels"));
    const mediaUrls = [];
    let durationSec = 0;

    if (reelType === "VIDEO") {
      const vidFile = files[0];
      durationSec = await probeMediaDurationSec(vidFile);
      if (durationSec > 600) {
        throw new Error("Video Reels can be up to 10 minutes (600 seconds) maximum.");
      }
      const url = await uploadCircleMedia({
        file: vidFile,
        user: state.user,
        storagePath: `play_reels/${uid}/${reelRef.id}/${Date.now()}.mp4`,
        workerFolder: "reels",
        mediaWorkerUrl: state.publicRelease?.mediaWorkerUrl || "",
        label: caption.slice(0, 28) || "Video Reel",
        onStatus: (msg, pct) => {
          statusEl.textContent = msg;
          progBar.style.width = `${Math.max(5, pct)}%`;
        }
      });
      mediaUrls.push(url);
    } else if (reelType === "PHOTO") {
      const slice = files.slice(0, 10);
      for (let i = 0; i < slice.length; i++) {
        const url = await uploadCircleMedia({
          file: slice[i],
          user: state.user,
          storagePath: `play_reels/${uid}/${reelRef.id}/${Date.now()}_${i}.jpg`,
          workerFolder: "reels",
          mediaWorkerUrl: state.publicRelease?.mediaWorkerUrl || "",
          label: `Photo ${i + 1}/${slice.length}`,
          onStatus: (msg, pct) => {
            statusEl.textContent = msg;
            progBar.style.width = `${Math.round(((i + pct / 100) / slice.length) * 100)}%`;
          }
        });
        mediaUrls.push(url);
      }
    }

    const username = (state.profile?.username || state.user.displayName || "creator").replace(/\s+/g, "_").slice(0, 36);
    await setDoc(reelRef, {
      authorId: uid,
      authorUsername: username,
      authorName: (state.profile?.displayName || username).slice(0, 60),
      authorAvatarUrl: state.profile?.avatarUrl || state.user.photoURL || "",
      reelType,
      privacy,
      allowDownload: privacy === "PUBLIC",
      durationSec: Math.min(600, Math.max(0, durationSec)),
      maxQualityP: 720,
      mediaUrls,
      videoUrl: reelType === "VIDEO" ? (mediaUrls[0] || "") : "",
      photoUrls: reelType === "PHOTO" ? mediaUrls : [],
      textContent: reelType === "TEXT" ? textContent : "",
      textBgStartHex: "#4c1d95",
      textBgEndHex: "#db2777",
      textColorHex: "#ffffff",
      caption: caption.slice(0, 280),
      likesCount: 0,
      likedByUids: [],
      viewsCount: 0,
      commentsCount: 0,
      sharesCount: 0,
      repostsCount: 0,
      goldenLikesCount: 0,
      goldenLikesTotalKsh: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    $("reel-upload-form").reset();
    progWrap.classList.add("hidden");
    statusEl.textContent = "";
    $("reel-upload-modal").classList.add("hidden");
    showToast("Reel published!");
  } catch (err) {
    statusEl.textContent = err?.message || "Could not upload Reel.";
  } finally {
    submitBtn.disabled = false;
  }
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

function isStreakVisible(conv, nowMs = Date.now()) {
  const count = Number(conv?.streakCount || 0);
  if (count < MIN_VISIBLE_STREAK_DAYS) return false;
  const lastActivityMs = Number(conv?.streakLastActivityAtMs || 0) || tsToMs(conv?.lastMessageAt);
  if (lastActivityMs <= 0) return false;
  return (nowMs - lastActivityMs) <= STREAK_INACTIVITY_EXPIRY_MS;
}

function getTodayDateStr(nowMs = Date.now()) {
  const d = new Date(nowMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function computeUpdatedStreakWeb(conv, senderUid, nowMs = Date.now()) {
  const today = getTodayDateStr(nowMs);
  const yesterday = getTodayDateStr(nowMs - 86400000);
  const existingLastMs = Number(conv?.streakLastActivityAtMs || 0) || tsToMs(conv?.lastMessageAt);
  const expired24h = existingLastMs > 0 && (nowMs - existingLastMs) > STREAK_INACTIVITY_EXPIRY_MS;
  const rawCount = Number(conv?.streakCount || 0);
  const currentCount = expired24h ? 0 : rawCount;
  const currentDate = expired24h ? "" : String(conv?.streakLastActivityDate || "");
  const senderDates = expired24h ? {} : { ...(conv?.streakSenderDates || {}) };
  senderDates[senderUid] = today;

  let nextCount = currentCount;
  let nextDate = currentDate;
  if (currentDate === today) {
    nextCount = Math.max(1, currentCount);
    nextDate = today;
  } else if (currentDate === yesterday) {
    nextCount = currentCount + 1;
    nextDate = today;
  } else {
    nextCount = 1;
    nextDate = today;
  }
  return {
    streakCount: nextCount,
    streakLastActivityDate: nextDate,
    streakLastActivityAtMs: nowMs,
    streakLastSenderId: senderUid,
    streakSenderDates: senderDates
  };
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
    const titleRow = el("div", "conv-title-row");
    titleRow.appendChild(el("div", "strong small truncate", getConversationTitle(conv)));
    if (isStreakVisible(conv)) {
      titleRow.appendChild(el("span", "streak-pill", `🔥 ${conv.streakCount}d`));
    }
    meta.appendChild(titleRow);
    meta.appendChild(el("div", "tiny muted truncate", conv.lastMessagePreview || "Tap to open chat"));
    row.appendChild(meta);

    row.addEventListener("click", () => openConversation(conv));
    list.appendChild(row);
  });
}

function renderActiveChatHeaderAndAccess(conv) {
  const streakLabel = isStreakVisible(conv) ? `  •  🔥 ${conv.streakCount}d` : "";
  $("chat-title").textContent = `${getConversationTitle(conv)}${streakLabel}`;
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
    const streakUpdate = computeUpdatedStreakWeb(conv, uid, Date.now());
    await updateDoc(doc(db, "conversations", conv.id), {
      lastMessagePreview: text.slice(0, 120),
      lastMessageSenderId: uid,
      lastMessageType: "TEXT",
      lastMessageAt: serverTimestamp(),
      lastMessageDeliveredTo: [uid],
      lastMessageReadBy: [uid],
      ...streakUpdate,
      updatedAt: serverTimestamp()
    }).catch(() => {});
    input.value = "";
  } catch (err) {
    showToast(err.message || "Could not send message.");
  }
}

async function openOrCreateDirectChat(targetUid, targetName, targetAvatar = "") {
  if (!state.user || !targetUid || targetUid === state.user.uid) return;
  const uid = state.user.uid;
  const existing = state.conversations.find((c) =>
    String(c.conversationType || "DIRECT").toUpperCase() !== "GROUP" &&
    Array.isArray(c.memberUids) && c.memberUids.length === 2 &&
    c.memberUids.includes(uid) && c.memberUids.includes(targetUid)
  );
  if (existing) {
    switchTab("messages");
    openConversation(existing);
    return;
  }
  const sorted = [uid, targetUid].sort();
  const convId = `dm_${sorted[0]}_${sorted[1]}`;
  const myName = (state.profile?.displayName || state.profile?.username || state.user.displayName || "Member").slice(0, 50);
  const myAvatar = state.profile?.avatarUrl || state.user.photoURL || "";
  try {
    const convRef = doc(db, "conversations", convId);
    const snap = await getDoc(convRef).catch(() => null);
    if (!snap || !snap.exists()) {
      await setDoc(convRef, {
        conversationType: "DIRECT",
        memberUids: sorted,
        memberNames: { [uid]: myName, [targetUid]: String(targetName || "Member").slice(0, 50) },
        memberAvatars: { [uid]: myAvatar, [targetUid]: targetAvatar || "" },
        createdBy: uid,
        requestStatus: "ACCEPTED",
        requestRecipientId: targetUid,
        lastMessagePreview: "Chat started",
        lastMessageSenderId: uid,
        lastMessageType: "TEXT",
        lastMessageAt: serverTimestamp(),
        lastMessageDeliveredTo: [uid],
        lastMessageReadBy: [uid],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    }
    switchTab("messages");
    const refreshed = {
      id: convId,
      conversationType: "DIRECT",
      memberUids: sorted,
      memberNames: { [uid]: myName, [targetUid]: String(targetName || "Member") },
      memberAvatars: { [uid]: myAvatar, [targetUid]: targetAvatar || "" },
      requestStatus: "ACCEPTED"
    };
    openConversation(refreshed);
  } catch (err) {
    showToast(err?.message || "Could not open chat.");
  }
}

let memberSearchTimer = null;
function handleNewChatSearch(q) {
  clearTimeout(memberSearchTimer);
  const resultsEl = $("new-chat-results");
  if (!resultsEl) return;
  const term = String(q || "").trim().replace(/^@+/, "").toLowerCase();
  if (term.length < 1) {
    clearNode(resultsEl);
    return;
  }
  memberSearchTimer = setTimeout(async () => {
    clearNode(resultsEl);
    resultsEl.appendChild(el("div", "tiny muted", "Searching CIRCLE members…"));
    try {
      let pool = Array.isArray(state.allProfiles) && state.allProfiles.length > 0 ? state.allProfiles : [];
      if (pool.length === 0) {
        const snap = await getDocs(collection(db, "publicProfiles"));
        pool = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        state.allProfiles = pool;
      }
      const matches = pool
        .filter((p) => {
          const id = p.userId || p.id;
          if (!id || id === state.user?.uid) return false;
          const hay = `${p.username || ""} ${p.displayName || ""} ${p.bio || ""}`.toLowerCase();
          return hay.includes(term);
        })
        .slice(0, 25);
      clearNode(resultsEl);
      if (matches.length === 0) {
        resultsEl.appendChild(el("div", "tiny muted", "No CIRCLE account found."));
        return;
      }
      matches.forEach((p) => {
        const targetId = p.userId || p.id;
        const row = el("div", "lookup-item");
        row.style.display = "flex";
        row.style.alignItems = "center";
        row.style.justifyContent = "space-between";
        row.style.gap = "8px";

        const infoBtn = el("button", "media-creator-link");
        infoBtn.type = "button";
        infoBtn.style.color = "var(--text)";
        infoBtn.style.flex = "1";
        infoBtn.textContent = `${p.displayName || "Member"} (@${p.username || "user"})`;
        infoBtn.addEventListener("click", () => {
          openUserProfileModal(targetId);
        });
        row.appendChild(infoBtn);

        const chatBtn = el("button", "btn btn-primary btn-xs", "Chat");
        chatBtn.type = "button";
        chatBtn.addEventListener("click", () => {
          $("new-chat-box").classList.add("hidden");
          $("new-chat-search").value = "";
          clearNode(resultsEl);
          openOrCreateDirectChat(targetId, p.displayName || p.username || "Member", p.avatarUrl || "");
        });
        row.appendChild(chatBtn);
        resultsEl.appendChild(row);
      });
    } catch (_) {
      clearNode(resultsEl);
    }
  }, 180);
}

// ============================================================
// 8B. CREATOR BAR, 10-CONCURRENT DOWNLOADS & FULL-SCREEN PROFILES
// ============================================================
function refreshPlayerCreatorBar() {
  const bar = $("player-creator-bar");
  const media = state.activePlayerMedia;
  if (!bar) return;
  if (!media || isMovieOrSeries(media) || (!media.creatorId && !media.creatorName)) {
    bar.classList.add("hidden");
    return;
  }
  const creatorProfile = state.allProfiles.find((p) => (p.userId || p.id) === media.creatorId);
  $("player-creator-avatar").src = creatorProfile?.avatarUrl || "/assets/circle-logo.png";
  $("player-creator-name").textContent = media.creatorName || creatorProfile?.displayName || "Creator";
  const followerCount = Number(creatorProfile?.followersCount || 0);
  $("player-creator-subs").textContent = followerCount > 0 ? `${followerCount} subscribers` : "Creator Channel";
  const subBtn = $("player-subscribe-btn");
  if (subBtn) {
    if (!media.creatorId || media.creatorId === state.user?.uid) {
      subBtn.classList.add("hidden");
    } else {
      subBtn.classList.remove("hidden");
      const isSub = state.followingIds.has(media.creatorId);
      subBtn.textContent = isSub ? "Subscribed ✓" : "Subscribe";
      subBtn.className = isSub ? "btn btn-soft btn-sm" : "btn btn-red btn-sm";
    }
  }
  bar.classList.remove("hidden");
}

async function handleConcurrentMediaDownload(e) {
  const media = state.activePlayerMedia;
  if (!media || !canDownloadFreePlayMedia(media) || !media.mediaUrl) return;
  e.preventDefault();
  if (state.activeDownloads.has(media.id)) {
    showToast("Already downloading this item…");
    return;
  }
  if (state.activeDownloads.size >= MAX_CONCURRENT_DOWNLOADS) {
    showToast(`Max ${MAX_CONCURRENT_DOWNLOADS} downloads at a go. Wait for one to finish.`);
    return;
  }
  state.activeDownloads.add(media.id);
  const count = state.activeDownloads.size;
  showToast(`Downloading "${media.title || "Media"}" (${count}/${MAX_CONCURRENT_DOWNLOADS} active)…`);
  try {
    const resp = await fetch(media.mediaUrl);
    if (!resp.ok) throw new Error("Direct save fallback");
    const blob = await resp.blob();
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = blobUrl;
    const safeTitle = String(media.title || "circle_media").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 60);
    a.download = safeTitle;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
    showToast(`Saved "${media.title || "Media"}"!`);
  } catch (_) {
    window.open(media.mediaUrl, "_blank", "noopener");
  } finally {
    state.activeDownloads.delete(media.id);
  }
}

function closeUserProfileModal() {
  state.viewingProfileUnsubs.forEach((fn) => { try { fn(); } catch (_) {} });
  state.viewingProfileUnsubs = [];
  state.viewingProfileUid = "";
  state.viewingProfileData = null;
  $("user-profile-modal")?.classList.add("hidden");
}

function refreshOpenUserProfileActions() {
  const targetUid = state.viewingProfileUid;
  if (!targetUid) return;
  const followBtn = $("up-follow-btn");
  const msgBtn = $("up-message-btn");
  const isMe = targetUid === state.user?.uid;
  if (followBtn) {
    followBtn.classList.toggle("hidden", isMe);
    const isFollowing = state.followingIds.has(targetUid);
    followBtn.textContent = isFollowing ? "Following ✓" : "Follow";
    followBtn.className = isFollowing ? "btn btn-soft btn-lg up-action-main" : "btn btn-primary btn-lg up-action-main";
  }
  if (msgBtn) {
    msgBtn.classList.toggle("hidden", isMe || state.pcMode);
  }
}

function renderUserProfileHeader() {
  const p = state.viewingProfileData || {};
  const targetUid = state.viewingProfileUid;
  const name = p.displayName || "CIRCLE Member";
  const handle = p.username || "member";
  $("up-header-handle").textContent = `@${handle}`;
  $("up-avatar").src = p.avatarUrl || "/assets/circle-logo.png";
  $("up-display-name").textContent = name;
  $("up-username").textContent = `@${handle}${p.verified ? " ✓" : ""}`;
  $("up-bio").textContent = p.bio || "";
  $("up-stat-following").textContent = String(Number(p.followingCount || 0));
  $("up-stat-followers").textContent = String(Number(p.followersCount || 0));
  const totalLikes = state.viewingProfilePosts.reduce((acc, it) => acc + Number(it.likesCount || 0), 0) +
    state.viewingProfileReels.reduce((acc, it) => acc + Number(it.likesCount || 0), 0);
  $("up-stat-likes").textContent = String(totalLikes);
  $("up-online-dot")?.classList.toggle("hidden", !state.onlineUserIds.has(targetUid));
  refreshOpenUserProfileActions();
}

function renderUserProfileGrid() {
  const grid = $("up-content-grid");
  const empty = $("up-content-empty");
  if (!grid || !empty) return;
  clearNode(grid);
  const tab = state.viewingProfileTab || "posts";
  let items = [];
  if (tab === "posts") {
    items = state.viewingProfilePosts;
  } else if (tab === "reels") {
    items = state.viewingProfileReels;
  } else {
    // Creator channel shows ONLY Casual Videos, Songs & Podcasts — NEVER Movies/Series uploader!
    items = state.mediaItems.filter((m) =>
      m.creatorId === state.viewingProfileUid && !isMovieOrSeries(m)
    );
  }

  if (items.length === 0) {
    empty.classList.remove("hidden");
    return;
  }
  empty.classList.add("hidden");

  items.forEach((item) => {
    const tile = el("button", "up-tile");
    tile.type = "button";
    if (tab === "posts") {
      const url = Array.isArray(item.mediaUrls) ? item.mediaUrls[0] : "";
      if (url && String(item.postType || "").toUpperCase() !== "VIDEO") {
        const img = el("img");
        img.src = url;
        img.alt = "";
        img.loading = "lazy";
        tile.appendChild(img);
      } else {
        tile.appendChild(el("div", "up-tile-text", (item.textBody || item.caption || "Post").slice(0, 80)));
      }
      tile.appendChild(el("span", "up-tile-badge", `❤️ ${Number(item.likesCount || 0)}`));
    } else if (tab === "reels") {
      const imgUrl = (Array.isArray(item.photoUrls) && item.photoUrls[0]) || "";
      const vidUrl = item.videoUrl || (Array.isArray(item.mediaUrls) ? item.mediaUrls[0] : "");
      if (imgUrl) {
        const img = el("img");
        img.src = imgUrl;
        img.alt = "";
        img.loading = "lazy";
        tile.appendChild(img);
      } else if (vidUrl) {
        const v = el("video");
        v.src = vidUrl;
        v.muted = true;
        v.preload = "metadata";
        tile.appendChild(v);
      } else {
        tile.appendChild(el("div", "up-tile-text", (item.textContent || item.caption || "Reel").slice(0, 80)));
      }
      tile.appendChild(el("span", "up-tile-badge", `▶ ${Number(item.viewsCount || item.likesCount || 0)}`));
    } else {
      if (item.coverUrl) {
        const img = el("img");
        img.src = item.coverUrl;
        img.alt = item.title || "";
        img.loading = "lazy";
        tile.appendChild(img);
      } else {
        tile.appendChild(el("div", "up-tile-text", item.title || "Media"));
      }
      tile.appendChild(el("span", "up-tile-badge", item.category === "SONGS" ? "🎵 Song" : (item.category === "PODCASTS" ? "🎙️ Podcast" : "🎬 Video")));
      tile.addEventListener("click", () => {
        closeUserProfileModal();
        openMediaPlayer(item);
      });
    }
    grid.appendChild(tile);
  });
}

function openUserProfileModal(targetUid) {
  if (!targetUid) return;
  closeUserProfileModal();
  state.viewingProfileUid = targetUid;
  state.viewingProfileTab = "posts";
  state.viewingProfilePosts = [];
  state.viewingProfileReels = [];
  state.viewingProfileData = state.allProfiles.find((p) => (p.userId || p.id) === targetUid) || null;

  document.querySelectorAll("#up-tabs .up-tab").forEach((t) => {
    t.classList.toggle("active", t.dataset.uptab === "posts");
  });
  renderUserProfileHeader();
  renderUserProfileGrid();
  $("user-profile-modal")?.classList.remove("hidden");

  state.viewingProfileUnsubs.push(
    onSnapshot(doc(db, "publicProfiles", targetUid), (snap) => {
      if (snap.exists()) {
        state.viewingProfileData = { id: snap.id, ...snap.data() };
        renderUserProfileHeader();
      }
    }, () => {})
  );
  state.viewingProfileUnsubs.push(
    onSnapshot(query(collection(db, "posts"), where("authorId", "==", targetUid), limit(30)), (snap) => {
      state.viewingProfilePosts = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((p) => String(p.audience || "PUBLIC").toUpperCase() === "PUBLIC" || targetUid === state.user?.uid)
        .sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt));
      renderUserProfileHeader();
      renderUserProfileGrid();
    }, () => {})
  );
  state.viewingProfileUnsubs.push(
    onSnapshot(query(collection(db, "playReels"), where("authorId", "==", targetUid), limit(30)), (snap) => {
      state.viewingProfileReels = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((r) => String(r.privacy || "PUBLIC").toUpperCase() === "PUBLIC" || targetUid === state.user?.uid)
        .sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt));
      renderUserProfileHeader();
      renderUserProfileGrid();
    }, () => {})
  );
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

  const mobileHeaderAvatar = $("mobile-header-avatar");
  if (mobileHeaderAvatar) mobileHeaderAvatar.src = avatar;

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
    socialHub.cleanup();
    adminDash.cleanup();
    await signOut(auth);
  });

  document.querySelectorAll(".nav-item, .bottom-nav-item[data-tab]").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });
  $("mobile-tv-btn")?.addEventListener("click", () => switchTab("profile"));
  $("mobile-admin-btn")?.addEventListener("click", () => switchTab("admin"));
  $("mobile-search-btn")?.addEventListener("click", () => {
    switchTab("play");
    setTimeout(() => $("play-search-input")?.focus(), 80);
  });
  $("mobile-notif-btn")?.addEventListener("click", openNotificationsModal);
  $("notifications-modal-close")?.addEventListener("click", () => $("notifications-modal")?.classList.add("hidden"));
  $("notifications-modal")?.addEventListener("click", (e) => {
    if (e.target === $("notifications-modal")) $("notifications-modal").classList.add("hidden");
  });
  $("mobile-back-home-btn")?.addEventListener("click", () => switchTab("home"));
  $("home-create-reel-btn")?.addEventListener("click", (e) => {
    e.stopPropagation();
    $("reel-upload-modal")?.classList.remove("hidden");
  });
  document.querySelectorAll("[data-home-jump]").forEach((tile) => {
    tile.addEventListener("click", () => {
      const targetTab = tile.dataset.homeJump;
      if (targetTab) switchTab(targetTab);
    });
  });

  // Mobile Hub Drawer (Gaming Hub, Business, Hearts 18+, Messages, Admin)
  $("btn-mobile-hub-drawer")?.addEventListener("click", () => $("mobile-hub-modal")?.classList.remove("hidden"));
  $("mobile-hub-close")?.addEventListener("click", () => $("mobile-hub-modal")?.classList.add("hidden"));
  $("mobile-hub-modal")?.addEventListener("click", (e) => {
    if (e.target === $("mobile-hub-modal")) $("mobile-hub-modal").classList.add("hidden");
    const jump = e.target.closest("[data-tab-jump]");
    if (jump) {
      $("mobile-hub-modal").classList.add("hidden");
      switchTab(jump.dataset.tabJump);
    }
  });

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

  // Upload & Edit / Update CIRCLE Play Modal
  $("btn-open-play-upload-modal")?.addEventListener("click", () => openPlayUploadModal(null));
  $("player-edit-btn")?.addEventListener("click", () => {
    if (state.activePlayerMedia) openPlayUploadModal(state.activePlayerMedia);
  });
  $("play-upload-close")?.addEventListener("click", () => {
    state.editingPlayMedia = null;
    $("play-upload-modal")?.classList.add("hidden");
  });
  $("pu-category")?.addEventListener("change", refreshPlayUploadFormVisibility);
  $("pu-series-parent")?.addEventListener("change", suggestNextEpisodeNumber);
  $("pu-season")?.addEventListener("input", suggestNextEpisodeNumber);
  $("pu-title")?.addEventListener("input", () => {
    const ytLink = $("pu-find-yt-trailer");
    const t = $("pu-title").value.trim();
    if (ytLink) {
      ytLink.href = `https://www.youtube.com/results?search_query=${encodeURIComponent(`${t || "movie"} official trailer`)}`;
    }
  });
  $("pu-cover")?.addEventListener("change", () => {
    const f = $("pu-cover").files?.[0];
    if (f) {
      const previewUrl = URL.createObjectURL(f);
      updatePlayCoverPreview(previewUrl, `Selected: ${f.name}`);
    }
  });
  $("pu-auto-lookup-btn")?.addEventListener("click", handleAutoSynopsisLookup);
  $("pu-delete-btn")?.addEventListener("click", handleDeletePlayMedia);
  $("play-upload-form")?.addEventListener("submit", handlePlayUpload);

  // Upload Reel Modal & Vertical Reel Navigation
  $("btn-open-reel-upload-modal")?.addEventListener("click", () => $("reel-upload-modal")?.classList.remove("hidden"));
  $("reel-upload-close")?.addEventListener("click", () => $("reel-upload-modal")?.classList.add("hidden"));
  $("ru-type")?.addEventListener("change", () => {
    const t = $("ru-type").value;
    $("ru-file-wrap")?.classList.toggle("hidden", t === "TEXT");
    $("ru-text-wrap")?.classList.toggle("hidden", t !== "TEXT");
    const inp = $("ru-files");
    if (inp) {
      inp.accept = t === "PHOTO" ? "image/*" : "video/*";
      inp.multiple = t === "PHOTO";
    }
  });
  $("reel-upload-form")?.addEventListener("submit", handleReelUpload);
  $("btn-reels-prev")?.addEventListener("click", () => scrollReelsBy(-1));
  $("btn-reels-next")?.addEventListener("click", () => scrollReelsBy(1));

  // Post Media Picker preview label
  $("post-composer-file")?.addEventListener("change", (e) => {
    const f = e.target.files?.[0];
    $("post-composer-file-name").textContent = f ? f.name : "";
  });

  // Messages New Chat toggle & search
  $("btn-new-chat-toggle")?.addEventListener("click", () => {
    $("new-chat-box")?.classList.toggle("hidden");
    if (!$("new-chat-box")?.classList.contains("hidden")) $("new-chat-search")?.focus();
  });
  $("new-chat-search")?.addEventListener("input", (e) => handleNewChatSearch(e.target.value));

  $("player-close-btn").addEventListener("click", closeMediaPlayer);
  $("player-mylist-btn")?.addEventListener("click", () => {
    if (state.activePlayerMedia) toggleSavedPlayItem(state.activePlayerMedia);
  });
  $("player-download-btn")?.addEventListener("click", handleConcurrentMediaDownload);
  $("player-creator-open-btn")?.addEventListener("click", () => {
    const cid = state.activePlayerMedia?.creatorId;
    if (cid) {
      closeMediaPlayer();
      openUserProfileModal(cid);
    }
  });
  $("player-subscribe-btn")?.addEventListener("click", () => {
    const m = state.activePlayerMedia;
    if (m && m.creatorId) {
      toggleCreatorSubscribe(m.creatorId, m.creatorName || "Creator");
    }
  });
  $("up-back-btn")?.addEventListener("click", closeUserProfileModal);
  $("up-follow-btn")?.addEventListener("click", () => {
    if (state.viewingProfileUid) {
      toggleCreatorSubscribe(state.viewingProfileUid, state.viewingProfileData?.displayName || "Member");
    }
  });
  $("up-message-btn")?.addEventListener("click", () => {
    if (state.viewingProfileUid) {
      const uidTarget = state.viewingProfileUid;
      const p = state.viewingProfileData || {};
      closeUserProfileModal();
      openOrCreateDirectChat(uidTarget, p.displayName || p.username || "Member", p.avatarUrl || "");
    }
  });
  $("up-share-btn")?.addEventListener("click", async () => {
    const handle = state.viewingProfileData?.username || "";
    const url = `${resolveUniversalSiteOrigin()}/app/${handle ? `?by=${encodeURIComponent(handle)}` : ""}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast("Profile link copied!");
    } catch (_) {
      showToast(url);
    }
  });
  $("up-tabs")?.addEventListener("click", (e) => {
    const btn = e.target.closest(".up-tab");
    if (!btn) return;
    state.viewingProfileTab = btn.dataset.uptab || "posts";
    document.querySelectorAll("#up-tabs .up-tab").forEach((t) => t.classList.toggle("active", t === btn));
    renderUserProfileGrid();
  });
  $("player-watch-party-btn")?.addEventListener("click", () => {
    const media = state.activePlayerMedia;
    if (media) {
      closeMediaPlayer();
      socialHub.openWatchPartyForMedia(media);
    }
  });
  $("player-trailer-btn").addEventListener("click", () => {
    if (state.activePlayerMedia && state.activePlayerMedia.trailerYoutubeId) {
      openTrailerModal(state.activePlayerMedia);
    }
  });
  $("trailer-close-btn").addEventListener("click", closeTrailerModal);
  $("trailer-play-movie-btn")?.addEventListener("click", () => {
    const media = state.activeTrailerMedia;
    closeTrailerModal();
    if (media) openMediaPlayer(media);
  });
  $("trailer-mylist-btn")?.addEventListener("click", () => {
    if (state.activeTrailerMedia) toggleSavedPlayItem(state.activeTrailerMedia);
  });
  $("trailer-unlock-btn")?.addEventListener("click", () => {
    const media = state.activeTrailerMedia;
    closeTrailerModal();
    if (media) openMpesaModal(media, false);
  });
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

  // PC keyboard navigation (ArrowUp/ArrowDown in Vertical Reels + Escape modal closing)
  const closeCommentsModal = () => {
    $("comments-modal").classList.add("hidden");
    if (state.commentsUnsub) { try { state.commentsUnsub(); } catch (_) {} state.commentsUnsub = null; }
  };
  $("trailer-modal").addEventListener("click", (e) => { if (e.target === $("trailer-modal")) closeTrailerModal(); });
  $("player-modal").addEventListener("click", (e) => { if (e.target === $("player-modal")) closeMediaPlayer(); });
  $("mpesa-modal").addEventListener("click", (e) => { if (e.target === $("mpesa-modal")) closeMpesaModal(); });
  $("comments-modal").addEventListener("click", (e) => { if (e.target === $("comments-modal")) closeCommentsModal(); });
  $("ios-modal").addEventListener("click", (e) => { if (e.target === $("ios-modal")) $("ios-modal").classList.add("hidden"); });

  // Movie / Media Player Transport Buttons (-10s, Play/Pause, +10s, +30s, Prev/Next Ep, Speed, Fullscreen)
  $("player-rewind-10-btn")?.addEventListener("click", () => seekActivePlayer(-10));
  $("player-play-pause-btn")?.addEventListener("click", toggleActivePlayerPlayPause);
  $("player-forward-10-btn")?.addEventListener("click", () => seekActivePlayer(10));
  $("player-forward-30-btn")?.addEventListener("click", () => seekActivePlayer(30));
  $("player-prev-ep-btn")?.addEventListener("click", () => playAdjacentSeriesEpisode(-1));
  $("player-next-ep-btn")?.addEventListener("click", () => playAdjacentSeriesEpisode(1));
  $("player-speed-btn")?.addEventListener("click", cycleActivePlayerSpeed);
  $("player-fullscreen-btn")?.addEventListener("click", togglePlayerFullscreen);

  window.addEventListener("keydown", (e) => {
    const tag = (e.target?.tagName || "").toUpperCase();
    const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
    const playerOpen = !$("player-modal").classList.contains("hidden") && Boolean(state.activePlayerMedia) && !state.activePlayerMedia.isSeriesContainer;

    if (!typing && playerOpen) {
      if (e.key === "ArrowRight" || e.key === "l" || e.key === "L") {
        e.preventDefault();
        seekActivePlayer(e.shiftKey ? 30 : 10);
        return;
      }
      if (e.key === "ArrowLeft" || e.key === "j" || e.key === "J") {
        e.preventDefault();
        seekActivePlayer(e.shiftKey ? -30 : -10);
        return;
      }
      if (e.key === " " || e.key === "k" || e.key === "K") {
        e.preventDefault();
        toggleActivePlayerPlayPause();
        return;
      }
      if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        togglePlayerFullscreen();
        return;
      }
    }

    if (!typing && !playerOpen && state.activeTab === "reels") {
      if (e.key === "ArrowDown" || e.key === "PageDown") { e.preventDefault(); scrollReelsBy(1); return; }
      if (e.key === "ArrowUp" || e.key === "PageUp") { e.preventDefault(); scrollReelsBy(-1); return; }
    }
    if (e.key !== "Escape") return;
    if (!$("user-profile-modal")?.classList.contains("hidden")) { closeUserProfileModal(); return; }
    if (!$("trailer-modal").classList.contains("hidden")) { closeTrailerModal(); return; }
    if (!$("watch-party-modal").classList.contains("hidden")) { socialHub.closeWatchParty(); return; }
    if (!$("play-upload-modal").classList.contains("hidden")) { $("play-upload-modal").classList.add("hidden"); return; }
    if (!$("reel-upload-modal").classList.contains("hidden")) { $("reel-upload-modal").classList.add("hidden"); return; }
    if (!$("biz-create-modal").classList.contains("hidden")) { $("biz-create-modal").classList.add("hidden"); return; }
    if (!$("biz-item-modal").classList.contains("hidden")) { $("biz-item-modal").classList.add("hidden"); return; }
    if (!$("pc-install-modal").classList.contains("hidden")) { $("pc-install-modal").classList.add("hidden"); return; }
    if (!$("ios-modal").classList.contains("hidden")) { $("ios-modal").classList.add("hidden"); return; }
    if (!$("mpesa-modal").classList.contains("hidden")) { closeMpesaModal(); return; }
    if (!$("comments-modal").classList.contains("hidden")) { closeCommentsModal(); return; }
    if (!$("player-modal").classList.contains("hidden")) { closeMediaPlayer(); }
  });

  setupPlayerPreviewGuard();
  socialHub.bindEvents();
  adminDash.bindEvents();
}

const sharedCtx = {
  db,
  state,
  $,
  el,
  clearNode,
  showToast,
  tsToMs,
  formatTimeAgo,
  openTrailerByYoutubeId,
  uploadCircleMedia,
  switchTab,
  openOrCreateDirectChat,
  openUserProfileModal,
  toggleCreatorSubscribe
};
const socialHub = createSocialHubController(sharedCtx);
const adminDash = createAdminDashboardController(sharedCtx);

// ============================================================
// 11. ANDROID 1:1 HOME PARITY (8-THEME ENGINE, COUNTDOWN, HERO, NOTIFICATIONS)
// ============================================================
const CIRCLE_THEMES = {
  LAVENDER_CRYSTAL: {
    dark: { gradStart: "#120B22", gradMid: "#1D1336", gradEnd: "#2A194C", card: "rgba(37, 26, 66, 0.82)", card2: "rgba(49, 35, 84, 0.86)", inputBg: "rgba(15, 11, 28, 0.88)", border: "rgba(203, 178, 255, 0.28)", text: "#F2ECFF", muted: "#C9BCDF", primary: "#CBB2FF", primary2: "#A78BFA" },
    light: { gradStart: "#F7F2FF", gradMid: "#EDE3FF", gradEnd: "#E2D4FF", card: "rgba(255, 255, 255, 0.84)", card2: "rgba(255, 255, 255, 0.94)", inputBg: "rgba(255, 255, 255, 0.96)", border: "rgba(185, 154, 245, 0.45)", text: "#1A132A", muted: "#4D4363", primary: "#6B46C1", primary2: "#8B5CF6" }
  },
  OCEAN_BREEZE: {
    dark: { gradStart: "#06181F", gradMid: "#0D2833", gradEnd: "#123847", card: "rgba(17, 48, 60, 0.82)", card2: "rgba(25, 66, 82, 0.86)", inputBg: "rgba(7, 26, 33, 0.9)", border: "rgba(106, 226, 242, 0.30)", text: "#E2F7FA", muted: "#A6CDD6", primary: "#6AE2F2", primary2: "#4DD0E1" },
    light: { gradStart: "#EEFBFC", gradMid: "#DDF5F9", gradEnd: "#C8ECF5", card: "rgba(255, 255, 255, 0.85)", card2: "rgba(255, 255, 255, 0.95)", inputBg: "rgba(255, 255, 255, 0.96)", border: "rgba(100, 200, 216, 0.45)", text: "#0A2229", muted: "#36555E", primary: "#007991", primary2: "#00A8B5" }
  },
  MIDNIGHT_NEON: {
    dark: { gradStart: "#090717", gradMid: "#151036", gradEnd: "#1F124D", card: "rgba(25, 21, 61, 0.84)", card2: "rgba(36, 30, 84, 0.88)", inputBg: "rgba(10, 8, 24, 0.9)", border: "rgba(0, 240, 255, 0.30)", text: "#ECF6FF", muted: "#B5B9E3", primary: "#00F0FF", primary2: "#C084FC" },
    light: { gradStart: "#EEF1FF", gradMid: "#E2E5FF", gradEnd: "#D6F4FF", card: "rgba(255, 255, 255, 0.85)", card2: "rgba(255, 255, 255, 0.95)", inputBg: "rgba(255, 255, 255, 0.96)", border: "rgba(129, 140, 248, 0.45)", text: "#10122A", muted: "#3E4266", primary: "#4F46E5", primary2: "#06B6D4" }
  },
  ROYAL_GOLD: {
    dark: { gradStart: "#161108", gradMid: "#241B0D", gradEnd: "#332410", card: "rgba(44, 33, 17, 0.84)", card2: "rgba(59, 44, 23, 0.88)", inputBg: "rgba(23, 18, 9, 0.9)", border: "rgba(255, 213, 79, 0.32)", text: "#FFF6E0", muted: "#D9C7A3", primary: "#FFD54F", primary2: "#E6C08A" },
    light: { gradStart: "#FFFBF0", gradMid: "#FFF3D6", gradEnd: "#FCE8BA", card: "rgba(255, 255, 255, 0.85)", card2: "rgba(255, 255, 255, 0.95)", inputBg: "rgba(255, 255, 255, 0.96)", border: "rgba(212, 175, 55, 0.45)", text: "#241B08", muted: "#594A2B", primary: "#9A6B00", primary2: "#6D4C41" }
  },
  FOREST_GREEN: {
    dark: { gradStart: "#0A1911", gradMid: "#122B1E", gradEnd: "#193D2A", card: "rgba(22, 51, 36, 0.84)", card2: "rgba(32, 71, 51, 0.88)", inputBg: "rgba(11, 26, 18, 0.9)", border: "rgba(123, 227, 169, 0.30)", text: "#E3F7EC", muted: "#A7CCB7", primary: "#7BE3A9", primary2: "#66BB6A" },
    light: { gradStart: "#F0FAF4", gradMid: "#E0F5E9", gradEnd: "#CBEBD9", card: "rgba(255, 255, 255, 0.85)", card2: "rgba(255, 255, 255, 0.95)", inputBg: "rgba(255, 255, 255, 0.96)", border: "rgba(102, 187, 106, 0.45)", text: "#0E2418", muted: "#385745", primary: "#1E7E4A", primary2: "#3D9970" }
  },
  SUNSET_AMBER: {
    dark: { gradStart: "#1C0E0A", gradMid: "#2E170F", gradEnd: "#422116", card: "rgba(54, 29, 20, 0.84)", card2: "rgba(74, 39, 27, 0.88)", inputBg: "rgba(30, 15, 10, 0.9)", border: "rgba(255, 158, 128, 0.32)", text: "#FFEDE6", muted: "#E0B8AA", primary: "#FF9E80", primary2: "#FFB74D" },
    light: { gradStart: "#FFF5EE", gradMid: "#FFE8D9", gradEnd: "#FFD8C4", card: "rgba(255, 255, 255, 0.85)", card2: "rgba(255, 255, 255, 0.95)", inputBg: "rgba(255, 255, 255, 0.96)", border: "rgba(255, 138, 101, 0.45)", text: "#2B140C", muted: "#634033", primary: "#D84315", primary2: "#EF6C00" }
  },
  ARCTIC_BLUE: {
    dark: { gradStart: "#091321", gradMid: "#10223B", gradEnd: "#173154", card: "rgba(20, 39, 66, 0.84)", card2: "rgba(30, 56, 92, 0.88)", inputBg: "rgba(10, 20, 36, 0.9)", border: "rgba(144, 202, 249, 0.30)", text: "#E6F1FF", muted: "#ACC2E0", primary: "#90CAF9", primary2: "#81D4FA" },
    light: { gradStart: "#EFF6FF", gradMid: "#DFECFF", gradEnd: "#CCE0FF", card: "rgba(255, 255, 255, 0.85)", card2: "rgba(255, 255, 255, 0.95)", inputBg: "rgba(255, 255, 255, 0.96)", border: "rgba(100, 181, 246, 0.45)", text: "#0D1D33", muted: "#3A4E6B", primary: "#1565C0", primary2: "#0288D1" }
  },
  ROSE_BLUSH: {
    dark: { gradStart: "#1C0A12", gradMid: "#2E111E", gradEnd: "#42182B", card: "rgba(54, 22, 36, 0.84)", card2: "rgba(74, 30, 49, 0.88)", inputBg: "rgba(30, 11, 19, 0.9)", border: "rgba(255, 138, 181, 0.32)", text: "#FFEBF2", muted: "#E0B4C5", primary: "#FF8AB5", primary2: "#F48FB1" },
    light: { gradStart: "#FFF2F7", gradMid: "#FFE2EC", gradEnd: "#FCD0E0", card: "rgba(255, 255, 255, 0.85)", card2: "rgba(255, 255, 255, 0.95)", inputBg: "rgba(255, 255, 255, 0.96)", border: "rgba(244, 143, 177, 0.45)", text: "#2B0E1A", muted: "#633B4B", primary: "#C2185B", primary2: "#E91E63" }
  }
};

function applyCircleTheme(themeId, appearanceMode) {
  const safeTheme = CIRCLE_THEMES[themeId] ? themeId : "LAVENDER_CRYSTAL";
  const safeMode = ["device", "dark", "light"].includes(appearanceMode) ? appearanceMode : "dark";
  const prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
  const resolved = safeMode === "device" ? (prefersDark ? "dark" : "light") : safeMode;
  const pal = CIRCLE_THEMES[safeTheme][resolved];
  const root = document.documentElement;
  root.style.setProperty("--grad-start", pal.gradStart);
  root.style.setProperty("--grad-mid", pal.gradMid);
  root.style.setProperty("--grad-end", pal.gradEnd);
  root.style.setProperty("--bg", pal.gradStart);
  root.style.setProperty("--card", pal.card);
  root.style.setProperty("--card-2", pal.card2);
  root.style.setProperty("--input-bg", pal.inputBg);
  root.style.setProperty("--border", pal.border);
  root.style.setProperty("--text", pal.text);
  root.style.setProperty("--muted", pal.muted);
  root.style.setProperty("--primary", pal.primary);
  root.style.setProperty("--primary-2", pal.primary2);
  document.body.dataset.appearance = resolved;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", pal.gradStart);
  document.querySelectorAll("#theme-gallery-grid .theme-swatch").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.themeId === safeTheme);
  });
  document.querySelectorAll("#appearance-mode-pills .pill").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.appearance === safeMode);
  });
}

function initCircleThemeEngine() {
  let savedTheme = "LAVENDER_CRYSTAL";
  let savedMode = "dark";
  try {
    savedTheme = localStorage.getItem("circle_theme_id") || "LAVENDER_CRYSTAL";
    savedMode = localStorage.getItem("circle_appearance_mode") || "dark";
  } catch (_) {}
  applyCircleTheme(savedTheme, savedMode);

  $("theme-gallery-grid")?.addEventListener("click", (e) => {
    const btn = e.target.closest(".theme-swatch");
    if (!btn) return;
    savedTheme = btn.dataset.themeId || "LAVENDER_CRYSTAL";
    try { localStorage.setItem("circle_theme_id", savedTheme); } catch (_) {}
    applyCircleTheme(savedTheme, savedMode);
    showToast(`Theme updated to ${btn.textContent.trim()}`);
  });

  $("appearance-mode-pills")?.addEventListener("click", (e) => {
    const btn = e.target.closest(".pill");
    if (!btn) return;
    savedMode = btn.dataset.appearance || "dark";
    try { localStorage.setItem("circle_appearance_mode", savedMode); } catch (_) {}
    applyCircleTheme(savedTheme, savedMode);
  });

  if (window.matchMedia) {
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", () => {
      if (savedMode === "device") applyCircleTheme(savedTheme, savedMode);
    });
  }
}

function startNewYearCountdown() {
  const tick = () => {
    const now = new Date();
    const curYear = now.getFullYear();
    const targetYear = curYear < 2027 ? 2027 : curYear + 1;
    const targetDate = new Date(targetYear, 0, 1, 0, 0, 0, 0);
    const diffSec = Math.max(0, Math.floor((targetDate.getTime() - now.getTime()) / 1000));
    const days = Math.floor(diffSec / 86400);
    const hours = Math.floor((diffSec % 86400) / 3600);
    const mins = Math.floor((diffSec % 3600) / 60);
    const secs = diffSec % 60;
    const pad = (n) => String(n).padStart(2, "0");
    if ($("home-countdown-target")) $("home-countdown-target").textContent = `Countdown to ${targetYear}`;
    if ($("ny-days")) $("ny-days").textContent = pad(days);
    if ($("ny-hours")) $("ny-hours").textContent = pad(hours);
    if ($("ny-mins")) $("ny-mins").textContent = pad(mins);
    if ($("ny-secs")) $("ny-secs").textContent = pad(secs);
  };
  tick();
  setInterval(tick, 1000);
}

function bindHomeHeroCarousel() {
  const track = $("home-hero-track");
  const dotsWrap = $("home-hero-dots");
  if (!track || !dotsWrap) return;
  const dots = Array.from(dotsWrap.querySelectorAll(".hero-dot"));
  track.addEventListener("scroll", () => {
    const width = track.clientWidth || 1;
    const idx = Math.max(0, Math.min(dots.length - 1, Math.round(track.scrollLeft / width)));
    dots.forEach((d, i) => d.classList.toggle("active", i === idx));
  }, { passive: true });
}

async function openNotificationsModal() {
  const modal = $("notifications-modal");
  const list = $("notifications-modal-list");
  if (!modal || !list) return;
  modal.classList.remove("hidden");
  clearNode(list);
  list.appendChild(el("div", "tiny muted center", "Loading official CIRCLE announcements…"));
  try {
    const snap = await getDocs(query(collection(db, "app_announcements"), orderBy("createdAt", "desc"), limit(15)));
    clearNode(list);
    if (snap.empty) {
      list.appendChild(el("div", "empty-state", "You're all caught up! Official CIRCLE updates will appear here."));
      return;
    }
    snap.docs.forEach((d) => {
      const data = d.data() || {};
      const item = el("div", "card");
      item.appendChild(el("strong", "", data.title || "Official CIRCLE Notice"));
      item.appendChild(el("p", "small muted", data.message || ""));
      item.appendChild(el("span", "tiny muted", formatTimeAgo(tsToMs(data.createdAt))));
      list.appendChild(item);
    });
  } catch (_) {
    clearNode(list);
    list.appendChild(el("div", "empty-state", "You're all caught up!"));
  }
}

initCircleThemeEngine();
startNewYearCountdown();
bindHomeHeroCarousel();
applyDeviceModeUi();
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
  $("nav-item-admin")?.classList.toggle("hidden", !state.isAdmin);
  $("mobile-drawer-admin-btn")?.classList.toggle("hidden", !state.isAdmin);
  $("mobile-admin-btn")?.classList.toggle("hidden", !state.isAdmin);
  $("home-admin-tile")?.classList.toggle("hidden", !state.isAdmin);
  $("bottom-nav-admin")?.classList.toggle("hidden", !(state.isAdmin && state.pcMode));

  if (!user) {
    clearSubscriptions();
    socialHub.cleanup();
    adminDash.cleanup();
    $("app-shell").classList.add("hidden");
    $("auth-view").classList.remove("hidden");
  } else {
    $("auth-view").classList.add("hidden");
    $("app-shell").classList.remove("hidden");
    switchTab(state.pcMode ? "play" : "home");
    renderProfileAndSidebar();
    subscribeUserData(user);
    socialHub.subscribeAll(user);
    if (state.isAdmin) {
      adminDash.subscribeAdminData();
    } else {
      adminDash.cleanup();
      if (state.activeTab === "admin") switchTab(state.pcMode ? "play" : "home");
    }
    if (state.pendingTvPairCode) {
      const code = state.pendingTvPairCode;
      state.pendingTvPairCode = "";
      switchTab("profile");
      const pairInput = $("tv-pair-code-input");
      if (pairInput) {
        pairInput.value = `${code.slice(0, 3)} ${code.slice(3)}`;
        pairInput.focus();
      }
      showToast("TV pairing code filled — tap Connect TV!");
    }
  }
});
