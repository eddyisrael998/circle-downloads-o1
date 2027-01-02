import {
  collection,
  doc,
  query,
  limit,
  onSnapshot,
  addDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  getDoc,
  writeBatch,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";
import {
  renderAdminActiveTab,
  isReportOpen,
  isPendingStatus
} from "./admin-tabs.js";

const DEFAULT_APK_URL = "https://github.com/eddyisrael998/circle-downloads-o1/releases/latest/download/Circle.apk";
const DEFAULT_PORTAL_URL = "https://circle-kenya-money-2026.web.app";
const DEFAULT_PBKDF2_ITERATIONS = 100000;
const PIN_MAX_ATTEMPTS = 5;
const PIN_LOCKOUT_MS = 15 * 60 * 1000;

const WEAK_PINS = new Set([
  "0000", "1111", "2222", "3333", "4444", "5555", "6666", "7777", "8888", "9999",
  "1234", "4321", "0123", "3210", "12345", "54321", "123456", "654321", "000000", "111111",
  "1122", "2211", "1212", "2121", "1010", "2020", "6969", "2580", "0852", "1379", "1470", "3690",
  "1990", "1991", "1992", "1993", "1994", "1995", "1996", "1997", "1998", "1999",
  "2000", "2001", "2002", "2003", "2004", "2005", "2006", "2023", "2024", "2025", "2026", "2027"
]);

function base64ToBytes(b64) {
  const clean = String(b64 || "").replace(/\s+/g, "");
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function hexToBytes(hex) {
  const clean = String(hex || "").trim();
  if (!clean || clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) return null;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToHex(bytes) {
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

function constantTimeEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= (a[i] ^ b[i]);
  return diff === 0;
}

async function derivePbkdf2Sha256(pin, saltBytes, iterations) {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    "raw",
    enc.encode(pin),
    { name: "PBKDF2" },
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: saltBytes,
      iterations: Math.max(50000, Math.min(500000, Number(iterations) || DEFAULT_PBKDF2_ITERATIONS)),
      hash: "SHA-256"
    },
    baseKey,
    256
  );
  return new Uint8Array(bits);
}

// Android CirclePinCrypto stores 16-byte salt as 32-char lowercase hex and 32-byte hash as 64-char lowercase hex
// inside fields named saltBase64/hashBase64. Support hex (primary, Android-compatible) plus legacy Base64 fallback.
async function verifyPinAgainstConfig(pin, cfg) {
  const saltRaw = String(cfg?.saltBase64 || "").trim();
  const hashRaw = String(cfg?.hashBase64 || "").trim();
  const iters = cfg?.iterations || DEFAULT_PBKDF2_ITERATIONS;

  const hexSalt = hexToBytes(saltRaw);
  const hexHash = hexToBytes(hashRaw);
  if (hexSalt && hexHash && hexHash.length === 32) {
    const derived = await derivePbkdf2Sha256(pin, hexSalt, iters);
    if (constantTimeEqual(hexHash, derived)) {
      return { matched: true, format: "hex", saltBytes: hexSalt, hashBytes: hexHash };
    }
  }

  try {
    const b64Salt = base64ToBytes(saltRaw);
    const b64Hash = base64ToBytes(hashRaw);
    if (b64Salt.length >= 8 && b64Hash.length === 32) {
      const derived = await derivePbkdf2Sha256(pin, b64Salt, iters);
      if (constantTimeEqual(b64Hash, derived)) {
        return { matched: true, format: "base64", saltBytes: b64Salt, hashBytes: b64Hash };
      }
    }
  } catch (_) {}

  return { matched: false, format: "none", saltBytes: null, hashBytes: null };
}

function validateNewPin(pin) {
  const p = String(pin || "").trim();
  if (!/^\d{4,6}$/.test(p)) return "PIN must be 4 to 6 digits.";
  if (WEAK_PINS.has(p)) return "Choose a stronger PIN (avoid repeated digits or sequences like 1234).";
  const allSame = p.split("").every((c) => c === p[0]);
  const asc = p.split("").every((c, i) => i === 0 || (c.charCodeAt(0) - p.charCodeAt(i - 1) === 1));
  const desc = p.split("").every((c, i) => i === 0 || (c.charCodeAt(0) - p.charCodeAt(i - 1) === -1));
  if (allSame || asc || desc) return "Choose a stronger PIN (avoid sequences or repeated digits).";
  return "";
}

export function createAdminDashboardController(ctx) {
  const { db, state, $, el, clearNode, showToast, tsToMs, formatTimeAgo } = ctx;

  const adminState = {
    unsubs: [],
    subTab: "overview",
    payoutFilter: "OPEN",
    playFilter: "",
    userFilter: "",
    vaultConfig: null,
    vaultLoaded: false,
    vaultUnlocked: false,
    // Collections matching Android AdminRepository.kt (1:1)
    announcements: [],
    posts: [],
    stories: [],
    postReports: [],
    reels: [],
    playMedia: [],
    playContentRequests: [],
    businesses: [],
    businessVerifications: [],
    houseHelpVerifications: [],
    businessReports: [],
    adConfig: { adsEnabled: true, feedInterval: 6, storiesInterval: 5 },
    adCampaigns: [],
    adReports: [],
    tournaments: [],
    footballClubs: [],
    friendlyMatches: [],
    heartsReports: [],
    heartsProfiles: [],
    suggestions: [],
    circleNotes: [],
    messageReports: [],
    profiles: [],
    deletionRequests: [],
    profileReports: [],
    withdrawals: [],
    wallets: [],
    payments: [],
    bankSettlements: [],
    payoutAgents: [],
    payoutAuditLogs: []
  };

  function cleanup() {
    adminState.unsubs.forEach((fn) => { try { fn(); } catch (_) {} });
    adminState.unsubs = [];
    adminState.vaultUnlocked = false;
    adminState.vaultLoaded = false;
    adminState.vaultConfig = null;
  }

  function updateVaultGateVisibility() {
    const gate = $("admin-pin-gate");
    const body = $("admin-unlocked-body");
    if (!gate || !body) return;

    if (!state.isAdmin) {
      gate.classList.add("hidden");
      body.classList.add("hidden");
      return;
    }

    const ownerEmailEl = $("admin-owner-email");
    if (ownerEmailEl) ownerEmailEl.textContent = `Official Owner • ${state.user?.email || ""}`;

    if (adminState.vaultUnlocked) {
      gate.classList.add("hidden");
      body.classList.remove("hidden");
      return;
    }

    gate.classList.remove("hidden");
    body.classList.add("hidden");

    const titleEl = $("admin-pin-gate-title");
    const descEl = $("admin-pin-gate-desc");
    const confirmWrap = $("admin-pin-confirm-wrap");
    const submitBtn = $("admin-pin-submit");

    if (!adminState.vaultLoaded) {
      if (titleEl) titleEl.textContent = "Checking your saved Admin PIN…";
      if (descEl) descEl.textContent = "Syncing your CIRCLE Admin Vault PIN (PIN-only on PC & iPhone — no fingerprint required).";
      if (confirmWrap) confirmWrap.classList.add("hidden");
      if (submitBtn) submitBtn.disabled = true;
      return;
    }

    if (submitBtn) submitBtn.disabled = false;
    const hasCloudPin = Boolean(
      adminState.vaultConfig &&
      adminState.vaultConfig.saltBase64 &&
      adminState.vaultConfig.hashBase64
    );

    if (hasCloudPin) {
      if (titleEl) titleEl.textContent = "Enter Your Saved Admin PIN";
      if (descEl) descEl.textContent = "Same saved PIN you set on Android — PIN-only unlock on PC & iPhone (no fingerprint needed).";
      if (confirmWrap) confirmWrap.classList.add("hidden");
      if (submitBtn) submitBtn.textContent = "Unlock Admin Console";
    } else {
      if (titleEl) titleEl.textContent = "Set Your CIRCLE Admin Vault PIN";
      if (descEl) descEl.textContent = "Create a 4–6 digit Admin PIN. It syncs safely across Android, PC & iPhone.";
      if (confirmWrap) confirmWrap.classList.remove("hidden");
      if (submitBtn) submitBtn.textContent = "Save PIN & Unlock";
    }
  }

  async function loadVaultConfig() {
    if (!state.isAdmin || !state.user) return;
    adminState.vaultLoaded = false;
    updateVaultGateVisibility();
    try {
      const snap = await getDoc(doc(db, "admin_vault_config", "owner"));
      adminState.vaultConfig = snap.exists() ? snap.data() : null;
    } catch (_) {
      adminState.vaultConfig = null;
    } finally {
      adminState.vaultLoaded = true;
      updateVaultGateVisibility();
    }
  }

  async function saveNewPinHash(pin) {
    const saltBytes = new Uint8Array(16);
    crypto.getRandomValues(saltBytes);
    const derived = await derivePbkdf2Sha256(pin, saltBytes, DEFAULT_PBKDF2_ITERATIONS);
    const newConfig = {
      ownerUid: state.user.uid,
      saltBase64: bytesToHex(saltBytes),
      hashBase64: bytesToHex(derived),
      iterations: DEFAULT_PBKDF2_ITERATIONS,
      biometricRequired: adminState.vaultConfig?.biometricRequired !== false,
      failedAttempts: 0,
      lockoutUntilMs: 0,
      updatedAt: serverTimestamp()
    };
    await setDoc(doc(db, "admin_vault_config", "owner"), newConfig);
    adminState.vaultConfig = { ...newConfig, updatedAt: Date.now() };
  }

  async function handlePinGateSubmit(e) {
    e.preventDefault();
    if (!state.isAdmin || !state.user) return;
    const pinInput = $("admin-pin-input");
    const confirmInput = $("admin-pin-confirm");
    const errEl = $("admin-pin-error");
    const submitBtn = $("admin-pin-submit");
    const pin = String(pinInput?.value || "").trim();
    errEl.classList.add("hidden");

    const hasCloudPin = Boolean(
      adminState.vaultConfig &&
      adminState.vaultConfig.saltBase64 &&
      adminState.vaultConfig.hashBase64
    );

    submitBtn.disabled = true;
    try {
      if (hasCloudPin) {
        const cfg = adminState.vaultConfig;
        const nowMs = Date.now();
        const lockUntil = Number(cfg.lockoutUntilMs || 0);
        if (lockUntil > nowMs) {
          const minsLeft = Math.max(1, Math.ceil((lockUntil - nowMs) / 60000));
          errEl.textContent = `Admin Vault is temporarily locked. Try again in ${minsLeft} minute(s).`;
          errEl.classList.remove("hidden");
          return;
        }
        if (!/^\d{4,6}$/.test(pin)) {
          errEl.textContent = "Enter your saved 4–6 digit Admin PIN.";
          errEl.classList.remove("hidden");
          return;
        }

        const verifyRes = await verifyPinAgainstConfig(pin, cfg);
        if (verifyRes.matched) {
          const syncedSalt = verifyRes.format === "hex" ? cfg.saltBase64 : bytesToHex(verifyRes.saltBytes);
          const syncedHash = verifyRes.format === "hex" ? cfg.hashBase64 : bytesToHex(verifyRes.hashBytes);
          const resetCfg = {
            ownerUid: state.user.uid,
            saltBase64: syncedSalt,
            hashBase64: syncedHash,
            iterations: Number(cfg.iterations || DEFAULT_PBKDF2_ITERATIONS),
            biometricRequired: cfg.biometricRequired !== false,
            failedAttempts: 0,
            lockoutUntilMs: 0,
            updatedAt: serverTimestamp()
          };
          adminState.vaultConfig = { ...resetCfg, updatedAt: Date.now() };
          setDoc(doc(db, "admin_vault_config", "owner"), resetCfg).catch(() => {});

          if (pinInput) pinInput.value = "";
          adminState.vaultUnlocked = true;
          updateVaultGateVisibility();
          startAdminDataListeners();
          showToast("CIRCLE Admin Console unlocked!");
        } else {
          const nextFails = Number(cfg.failedAttempts || 0) + 1;
          const nextLock = nextFails >= PIN_MAX_ATTEMPTS ? (nowMs + PIN_LOCKOUT_MS) : 0;
          adminState.vaultConfig = { ...cfg, failedAttempts: nextFails, lockoutUntilMs: nextLock };
          setDoc(doc(db, "admin_vault_config", "owner"), {
            ownerUid: state.user.uid,
            saltBase64: cfg.saltBase64,
            hashBase64: cfg.hashBase64,
            iterations: Number(cfg.iterations || DEFAULT_PBKDF2_ITERATIONS),
            biometricRequired: cfg.biometricRequired !== false,
            failedAttempts: nextFails,
            lockoutUntilMs: nextLock,
            updatedAt: serverTimestamp()
          }).catch(() => {});

          if (nextLock > nowMs) {
            errEl.textContent = "Too many incorrect attempts. Admin Vault locked for 15 minutes.";
          } else {
            const left = Math.max(0, PIN_MAX_ATTEMPTS - nextFails);
            errEl.textContent = `Incorrect Admin PIN. ${left} attempt(s) remaining.`;
          }
          errEl.classList.remove("hidden");
        }
      } else {
        const validationErr = validateNewPin(pin);
        if (validationErr) {
          errEl.textContent = validationErr;
          errEl.classList.remove("hidden");
          return;
        }
        const confirmPin = String(confirmInput?.value || "").trim();
        if (pin !== confirmPin) {
          errEl.textContent = "PINs do not match. Enter the same PIN twice.";
          errEl.classList.remove("hidden");
          return;
        }
        await saveNewPinHash(pin);
        if (pinInput) pinInput.value = "";
        if (confirmInput) confirmInput.value = "";
        adminState.vaultUnlocked = true;
        updateVaultGateVisibility();
        startAdminDataListeners();
        showToast("Admin PIN saved & synced across Android, PC & iPhone!");
      }
    } catch (err) {
      errEl.textContent = err?.message || "Could not verify PIN. Please try again.";
      errEl.classList.remove("hidden");
    } finally {
      submitBtn.disabled = false;
    }
  }

  async function handleChangeVaultPin(e) {
    e.preventDefault();
    if (!state.isAdmin || !adminState.vaultUnlocked) return;
    const curInp = $("admin-change-pin-current");
    const newInp = $("admin-change-pin-new");
    const confInp = $("admin-change-pin-confirm");
    const errEl = $("admin-change-pin-error");
    const btn = $("admin-change-pin-submit");
    errEl.classList.add("hidden");

    const curPin = String(curInp?.value || "").trim();
    const newPin = String(newInp?.value || "").trim();
    const confPin = String(confInp?.value || "").trim();

    const valErr = validateNewPin(newPin);
    if (valErr) {
      errEl.textContent = valErr;
      errEl.classList.remove("hidden");
      return;
    }
    if (newPin !== confPin) {
      errEl.textContent = "New PINs do not match.";
      errEl.classList.remove("hidden");
      return;
    }

    btn.disabled = true;
    try {
      if (adminState.vaultConfig?.saltBase64 && adminState.vaultConfig?.hashBase64) {
        const check = await verifyPinAgainstConfig(curPin, adminState.vaultConfig);
        if (!check.matched) {
          errEl.textContent = "Current Admin PIN is incorrect.";
          errEl.classList.remove("hidden");
          return;
        }
      }
      await saveNewPinHash(newPin);
      $("admin-change-pin-form")?.reset();
      $("admin-vault-settings-modal")?.classList.add("hidden");
      showToast("Admin Vault PIN updated & synced to Android, PC & iPhone!");
    } catch (err) {
      errEl.textContent = err?.message || "Could not update Admin PIN.";
      errEl.classList.remove("hidden");
    } finally {
      btn.disabled = false;
    }
  }

  function lockAdminVault() {
    adminState.unsubs.forEach((fn) => { try { fn(); } catch (_) {} });
    adminState.unsubs = [];
    adminState.vaultUnlocked = false;
    updateVaultGateVisibility();
    showToast("Admin Console locked.");
  }

  function subscribeAdminData() {
    cleanup();
    if (!state.isAdmin || !state.user) return;
    loadVaultConfig();
  }

  function watchCollection(colName, key, maxDocs = 80, sortField = "createdAt") {
    try {
      const unsub = onSnapshot(
        query(collection(db, colName), limit(maxDocs)),
        (snap) => {
          adminState[key] = snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .sort((a, b) => tsToMs(b[sortField]) - tsToMs(a[sortField]));
          renderAdminDashboard();
        },
        () => {}
      );
      adminState.unsubs.push(unsub);
    } catch (_) {}
  }

  function startAdminDataListeners() {
    adminState.unsubs.forEach((fn) => { try { fn(); } catch (_) {} });
    adminState.unsubs = [];
    if (!state.isAdmin || !state.user || !adminState.vaultUnlocked) return;

    // 1:1 Collections from Android AdminRepository.kt
    watchCollection("app_announcements", "announcements", 40);
    watchCollection("posts", "posts", 60);
    watchCollection("stories", "stories", 40);
    watchCollection("postReports", "postReports", 50);
    watchCollection("playReels", "reels", 60);
    watchCollection("playMedia", "playMedia", 120);
    watchCollection("playContentRequests", "playContentRequests", 50);
    watchCollection("businesses", "businesses", 80);
    watchCollection("businessVerification", "businessVerifications", 50);
    watchCollection("houseHelpVerifications", "houseHelpVerifications", 50);
    watchCollection("businessReports", "businessReports", 50);
    watchCollection("advertisingCampaigns", "adCampaigns", 60);
    watchCollection("adReports", "adReports", 40);
    watchCollection("officialTournaments", "tournaments", 40);
    watchCollection("footballClubs", "footballClubs", 50);
    watchCollection("friendlyMatches", "friendlyMatches", 60);
    watchCollection("heartsReports", "heartsReports", 40);
    watchCollection("heartsProfiles", "heartsProfiles", 60);
    watchCollection("userSuggestions", "suggestions", 60);
    watchCollection("circleNotes", "circleNotes", 40);
    watchCollection("messageReports", "messageReports", 40);
    watchCollection("publicProfiles", "profiles", 300, "updatedAt");
    watchCollection("accountDeletionRequests", "deletionRequests", 40);
    watchCollection("profileReports", "profileReports", 40);
    watchCollection("withdrawal_requests", "withdrawals", 100);
    watchCollection("user_wallets", "wallets", 200, "updatedAt");
    watchCollection("payment_requests", "payments", 150);
    watchCollection("admin_bank_settlements", "bankSettlements", 60);
    watchCollection("payout_agents", "payoutAgents", 40);
    watchCollection("payout_audit_logs", "payoutAuditLogs", 100);

    try {
      adminState.unsubs.push(
        onSnapshot(doc(db, "adDeliveryConfig", "default"), (snap) => {
          if (snap.exists()) {
            adminState.adConfig = snap.data();
            renderAdminDashboard();
          }
        }, () => {})
      );
    } catch (_) {}

    prefillReleaseForm();
    renderAdminDashboard();
  }

  function prefillReleaseForm() {
    const rel = state.publicRelease || {};
    const resolvedSite = (rel.websiteUrl && rel.websiteUrl.startsWith("https://") && !rel.websiteUrl.includes("github.io") && !rel.websiteUrl.includes("netlify.app"))
      ? rel.websiteUrl
      : DEFAULT_PORTAL_URL;
    const resolvedApk = (rel.downloadUrl && rel.downloadUrl.startsWith("https://"))
      ? rel.downloadUrl
      : DEFAULT_APK_URL;
    if ($("admin-rel-version") && !$("admin-rel-version").value) $("admin-rel-version").value = rel.versionName || "1.0";
    if ($("admin-rel-website") && !$("admin-rel-website").value) $("admin-rel-website").value = resolvedSite;
    if ($("admin-rel-apk") && !$("admin-rel-apk").value) $("admin-rel-apk").value = resolvedApk;
    if ($("admin-rel-worker") && !$("admin-rel-worker").value) $("admin-rel-worker").value = rel.mediaWorkerUrl || "";
  }

  // ============================================================
  // SHARED ADMIN MUTATION ACTIONS
  // ============================================================
  async function updateDocFields(colName, docId, fields, successMsg) {
    try {
      await updateDoc(doc(db, colName, docId), { ...fields, updatedAt: serverTimestamp() });
      if (successMsg) showToast(successMsg);
    } catch (err) {
      showToast(err?.message || "Action failed.");
    }
  }

  async function deleteDocByPath(colName, docId, successMsg) {
    try {
      await deleteDoc(doc(db, colName, docId));
      if (successMsg) showToast(successMsg);
    } catch (err) {
      showToast(err?.message || "Could not delete item.");
    }
  }

  async function updateReportStatus(colName, docId, status) {
    await updateDocFields(colName, docId, {
      status,
      reviewedByUid: state.user.uid,
      reviewedByEmail: state.user.email || ""
    }, `Report marked ${status}.`);
  }

  async function decideVerification(ver, decision) {
    try {
      const colName = ver._kind === "HOUSE_HELP" ? "houseHelpVerifications" : "businessVerification";
      await updateDoc(doc(db, colName, ver.id), {
        status: decision,
        reviewedByUid: state.user.uid,
        reviewedAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      if (ver._kind === "BUSINESS" && ver.businessId) {
        await updateDoc(doc(db, "businesses", ver.businessId), {
          verificationStatus: decision === "APPROVED" ? "VERIFIED" : "REJECTED",
          updatedAt: serverTimestamp()
        }).catch(() => {});
      } else if (ver._kind === "HOUSE_HELP" && (ver.profileId || ver.userId)) {
        await updateDoc(doc(db, "houseHelpProfiles", ver.profileId || ver.userId), {
          verificationStatus: decision === "APPROVED" ? "VERIFIED" : "REJECTED",
          verified: decision === "APPROVED",
          updatedAt: serverTimestamp()
        }).catch(() => {});
      }
      showToast(`Verification ${decision.toLowerCase()}.`);
    } catch (err) {
      showToast(err?.message || "Could not update verification.");
    }
  }

  async function addBusinessCategory(name, type) {
    try {
      await addDoc(collection(db, "businessCategories"), {
        name,
        type,
        active: true,
        createdByUid: state.user.uid,
        createdAt: serverTimestamp()
      });
      showToast(`Category "${name}" added!`);
    } catch (err) {
      showToast(err?.message || "Could not add category.");
    }
  }

  async function saveAdDeliveryConfig(cfg) {
    try {
      await setDoc(doc(db, "adDeliveryConfig", "default"), {
        ...cfg,
        updatedByUid: state.user.uid,
        updatedAt: serverTimestamp()
      }, { merge: true });
      showToast("Ad delivery settings saved!");
    } catch (err) {
      showToast(err?.message || "Could not save ad settings.");
    }
  }

  async function createOfficialTournament(data) {
    try {
      await addDoc(collection(db, "officialTournaments"), {
        ...data,
        status: "OPEN",
        official: true,
        createdByUid: state.user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      showToast(`Tournament "${data.title}" published!`);
    } catch (err) {
      showToast(err?.message || "Could not create tournament.");
    }
  }

  async function recordBankSettlement(amountKsh, reference) {
    if (!amountKsh || amountKsh <= 0) {
      showToast("Enter a valid KSh amount.");
      return;
    }
    try {
      await addDoc(collection(db, "admin_bank_settlements"), {
        amountKsh,
        reference,
        recordedByUid: state.user.uid,
        recordedByEmail: state.user.email || "",
        createdAt: serverTimestamp()
      });
      showToast(`Bank settlement of KSh ${amountKsh.toLocaleString()} recorded!`);
    } catch (err) {
      showToast(err?.message || "Could not record settlement.");
    }
  }

  async function addPayoutAgent(email, name) {
    const cleanEmail = String(email || "").trim().toLowerCase();
    if (!cleanEmail.includes("@")) {
      showToast("Enter a valid email address.");
      return;
    }
    try {
      await addDoc(collection(db, "payout_agents"), {
        email: cleanEmail,
        name: name || cleanEmail,
        role: "PAYOUT_AGENT",
        active: true,
        addedByUid: state.user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      showToast(`Payout agent ${cleanEmail} added!`);
    } catch (err) {
      showToast(err?.message || "Could not add payout agent.");
    }
  }

  function exportAuditLogsCsv() {
    const rows = [["Date", "Action", "Amount_KSh", "Actor_Email", "Withdrawal_ID", "Note"]];
    adminState.payoutAuditLogs.forEach((log) => {
      const dt = tsToMs(log.createdAt) ? new Date(tsToMs(log.createdAt)).toISOString() : "";
      rows.push([
        dt,
        String(log.action || ""),
        String(log.amountKsh || 0),
        String(log.actorEmail || log.actorUid || ""),
        String(log.withdrawalId || ""),
        String(log.note || "")
      ]);
    });
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `circle-payout-audit-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    showToast("Payout Audit CSV exported!");
  }

  // ============================================================
  // PAYOUT DESK ACTIONS (Zero-Trust Firestore Rules Compliant)
  // ============================================================
  async function claimWithdrawal(wd) {
    try {
      await updateDoc(doc(db, "withdrawal_requests", wd.id), {
        status: "PROCESSING",
        claimedByUid: state.user.uid,
        claimedByEmail: state.user.email || "",
        updatedAt: serverTimestamp()
      });
      await addDoc(collection(db, "payout_audit_logs"), {
        withdrawalId: wd.id,
        actorUid: state.user.uid,
        actorEmail: state.user.email || "",
        amountKsh: Number(wd.amountKsh || 0),
        action: "CLAIMED",
        note: "Claimed on PC/Web Admin Console",
        createdAt: serverTimestamp()
      }).catch(() => {});
      showToast("Withdrawal claimed for payout.");
    } catch (err) {
      showToast(err?.message || "Could not claim withdrawal.");
    }
  }

  async function confirmWithdrawalPaid(wd, rawReceipt) {
    const receipt = String(rawReceipt || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (receipt.length < 6 || receipt.length > 20) {
      showToast("Enter a valid M-PESA receipt code (6–20 letters/digits).");
      return;
    }
    const amountKsh = Number(wd.amountKsh || 0);
    try {
      const walletRef = doc(db, "user_wallets", wd.userId);
      const walletSnap = await getDoc(walletRef);
      const w = walletSnap.exists() ? walletSnap.data() : {};
      const nextReserved = Math.max(0, Number(w.reservedBalanceKsh || 0) - amountKsh);
      const nextLifeWithdrawn = Number(w.lifetimeWithdrawnKsh || 0) + amountKsh;

      const batch = writeBatch(db);
      batch.set(doc(db, "mpesa_receipt_locks", receipt), {
        receiptCode: receipt,
        withdrawalId: wd.id,
        amountKsh,
        confirmedByUid: state.user.uid,
        createdAt: serverTimestamp()
      });
      batch.update(doc(db, "withdrawal_requests", wd.id), {
        status: "COMPLETED",
        reservationState: "CAPTURED",
        mpesaReceiptNumber: receipt,
        claimedByUid: state.user.uid,
        updatedAt: serverTimestamp()
      });
      if (walletSnap.exists()) {
        batch.update(walletRef, {
          availableBalanceKsh: Number(w.availableBalanceKsh || 0),
          withdrawableBalanceKsh: Number(w.withdrawableBalanceKsh || 0),
          reservedBalanceKsh: nextReserved,
          lifetimeWithdrawnKsh: nextLifeWithdrawn,
          withdrawalEligible: Number(w.availableBalanceKsh || 0) >= 20,
          updatedAt: serverTimestamp()
        });
      }
      batch.set(doc(collection(db, "wallet_ledger")), {
        userId: wd.userId,
        amountKsh,
        currency: "KES",
        transactionType: "WITHDRAWAL",
        direction: "DEBIT",
        status: "COMPLETED",
        relatedReferenceType: "WITHDRAWAL",
        relatedReferenceId: wd.id,
        description: `Paid via M-PESA (${receipt})`,
        createdAt: serverTimestamp()
      });
      batch.set(doc(collection(db, "payout_audit_logs")), {
        withdrawalId: wd.id,
        actorUid: state.user.uid,
        actorEmail: state.user.email || "",
        amountKsh,
        action: "CONFIRMED_PAID",
        note: `M-PESA Receipt ${receipt}`,
        createdAt: serverTimestamp()
      });
      await batch.commit();
      showToast(`Confirmed paid (Receipt ${receipt})!`);
    } catch (err) {
      showToast(err?.message || "Could not confirm payout (check receipt uniqueness).");
    }
  }

  async function declineWithdrawalAndRefund(wd) {
    const amountKsh = Number(wd.amountKsh || 0);
    try {
      const walletRef = doc(db, "user_wallets", wd.userId);
      const walletSnap = await getDoc(walletRef);
      const w = walletSnap.exists() ? walletSnap.data() : {};
      const nextAvail = Number(w.availableBalanceKsh || 0) + amountKsh;
      const nextWithdrawable = Number(w.withdrawableBalanceKsh || 0) + amountKsh;
      const nextReserved = Math.max(0, Number(w.reservedBalanceKsh || 0) - amountKsh);

      const batch = writeBatch(db);
      batch.update(doc(db, "withdrawal_requests", wd.id), {
        status: "CANCELLED",
        reservationState: "RELEASED",
        claimedByUid: state.user.uid,
        updatedAt: serverTimestamp()
      });
      if (walletSnap.exists()) {
        batch.update(walletRef, {
          availableBalanceKsh: nextAvail,
          withdrawableBalanceKsh: nextWithdrawable,
          reservedBalanceKsh: nextReserved,
          lifetimeWithdrawnKsh: Number(w.lifetimeWithdrawnKsh || 0),
          withdrawalEligible: nextAvail >= 20,
          updatedAt: serverTimestamp()
        });
      }
      batch.set(doc(collection(db, "wallet_ledger")), {
        userId: wd.userId,
        amountKsh,
        currency: "KES",
        transactionType: "RESERVATION_RELEASE",
        direction: "RELEASE",
        status: "COMPLETED",
        relatedReferenceType: "WITHDRAWAL",
        relatedReferenceId: wd.id,
        description: "Withdrawal declined & refunded to balance",
        createdAt: serverTimestamp()
      });
      batch.set(doc(collection(db, "payout_audit_logs")), {
        withdrawalId: wd.id,
        actorUid: state.user.uid,
        actorEmail: state.user.email || "",
        amountKsh,
        action: "REJECTED_REFUNDED",
        note: "Declined on Web Admin Console",
        createdAt: serverTimestamp()
      });
      await batch.commit();
      showToast(`Declined & refunded KSh ${amountKsh} to user wallet.`);
    } catch (err) {
      showToast(err?.message || "Could not decline withdrawal.");
    }
  }

  // ============================================================
  // PUBLISH UNIVERSAL UPDATE & BROADCAST
  // ============================================================
  async function handlePublishRelease(e) {
    e.preventDefault();
    if (!state.isAdmin || !adminState.vaultUnlocked) return;
    const versionName = $("admin-rel-version").value.trim() || "1.0";
    const websiteUrl = ($("admin-rel-website").value.trim() || DEFAULT_PORTAL_URL).replace(/\/+$/, "");
    const downloadUrl = $("admin-rel-apk").value.trim() || DEFAULT_APK_URL;
    const mediaWorkerUrl = $("admin-rel-worker").value.trim().replace(/\/+$/, "");
    const notes = $("admin-rel-notes").value.trim() || `CIRCLE v${versionName} is live across Android Phone, Android TV, PC & iPhone!`;
    const statusEl = $("admin-rel-status");

    if (!websiteUrl.startsWith("https://") || !downloadUrl.startsWith("https://")) {
      statusEl.textContent = "Website URL and APK URL must start with https://";
      return;
    }

    const btn = $("admin-rel-submit");
    btn.disabled = true;
    statusEl.textContent = "Publishing universal update…";
    try {
      await setDoc(doc(db, "public_app_release", "latest"), {
        versionName,
        websiteUrl,
        downloadUrl,
        mediaWorkerUrl,
        releaseNotes: notes.slice(0, 600),
        updatedByEmail: state.user.email || "",
        updatedAt: serverTimestamp()
      }, { merge: true });

      await addDoc(collection(db, "app_announcements"), {
        type: "APP_UPDATE",
        announcementType: "APP_UPDATE",
        senderName: "CIRCLE",
        title: `CIRCLE v${versionName} Available`.slice(0, 140),
        message: notes.slice(0, 1900),
        versionName,
        websiteUrl,
        updateUrl: downloadUrl,
        downloadUrl,
        authorEmail: state.user.email || "",
        readOnlyBroadcast: true,
        active: true,
        createdByUid: state.user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      statusEl.textContent = `Published v${versionName} across Android Phone, Android TV, PC & iPhone!`;
      showToast(`Universal release v${versionName} published!`);
    } catch (err) {
      statusEl.textContent = err?.message || "Could not publish release.";
    } finally {
      btn.disabled = false;
    }
  }

  async function handleSendBroadcast(e) {
    e.preventDefault();
    if (!state.isAdmin || !adminState.vaultUnlocked) return;
    const title = $("admin-bc-title").value.trim();
    const message = $("admin-bc-message").value.trim();
    const statusEl = $("admin-bc-status");
    if (!title || !message) return;

    const btn = $("admin-bc-submit");
    btn.disabled = true;
    try {
      await addDoc(collection(db, "app_announcements"), {
        type: "OFFICIAL_BROADCAST",
        title: title.slice(0, 140),
        message: message.slice(0, 1900),
        active: true,
        createdByUid: state.user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      $("admin-bc-form").reset();
      statusEl.textContent = "Official CIRCLE broadcast published!";
      showToast("Broadcast sent to CIRCLE users!");
    } catch (err) {
      statusEl.textContent = err?.message || "Could not send broadcast.";
    } finally {
      btn.disabled = false;
    }
  }

  // ============================================================
  // LIVE BADGE COUNTS ON ALL 13 ANDROID TABS
  // ============================================================
  function updateTabBadges() {
    const counts = {
      posts: adminState.postReports.filter(isReportOpen).length,
      play: adminState.playContentRequests.filter((r) => isPendingStatus(r.status)).length,
      business:
        adminState.businessVerifications.filter((v) => isPendingStatus(v.status)).length +
        adminState.houseHelpVerifications.filter((v) => isPendingStatus(v.status)).length +
        adminState.businessReports.filter(isReportOpen).length,
      ads:
        adminState.adCampaigns.filter((c) => isPendingStatus(c.status)).length +
        adminState.adReports.filter(isReportOpen).length,
      gaming: adminState.friendlyMatches.filter((m) => String(m.status || "").toUpperCase() === "DISPUTED").length,
      hearts: adminState.heartsReports.filter(isReportOpen).length,
      messages:
        adminState.suggestions.filter((s) => !s.read && String(s.status || "NEW").toUpperCase() === "NEW").length +
        adminState.messageReports.filter(isReportOpen).length,
      users:
        adminState.deletionRequests.filter((d) => isPendingStatus(d.status)).length +
        adminState.profileReports.filter(isReportOpen).length,
      financial: adminState.withdrawals.filter((w) => w.status === "PENDING_VERIFICATION" || w.status === "PROCESSING").length
    };

    Object.entries(counts).forEach(([tabKey, n]) => {
      const badge = $(`adm-badge-${tabKey}`);
      if (!badge) return;
      badge.textContent = n > 99 ? "99+" : String(n);
      badge.classList.toggle("hidden", n <= 0);
    });
  }

  function jumpToTab(tabKey) {
    adminState.subTab = tabKey || "overview";
    document.querySelectorAll("#admin-subtabs .adm-tab-chip").forEach((p) => {
      p.classList.toggle("active", p.dataset.sub === adminState.subTab);
    });
    renderAdminDashboard();
  }

  // ============================================================
  // RENDER ADMIN CONSOLE (1:1 WITH ANDROID AdminConsoleScreen.kt)
  // ============================================================
  function renderAdminDashboard() {
    if (!state.isAdmin || !adminState.vaultUnlocked) return;
    const container = $("admin-content");
    if (!container) return;
    clearNode(container);

    updateTabBadges();

    const releasePanel = $("admin-release-panel");
    if (releasePanel) {
      releasePanel.classList.toggle("hidden", adminState.subTab !== "broadcasts");
      if (adminState.subTab === "broadcasts") prefillReleaseForm();
    }

    renderAdminActiveTab(container, {
      adminState,
      state,
      el,
      tsToMs,
      formatTimeAgo,
      showToast,
      actions: {
        jumpToTab,
        rerender: renderAdminDashboard,
        updateDocFields,
        deleteDocByPath,
        updateReportStatus,
        decideVerification,
        addBusinessCategory,
        saveAdDeliveryConfig,
        createOfficialTournament,
        recordBankSettlement,
        addPayoutAgent,
        exportAuditLogsCsv,
        claimWithdrawal,
        confirmWithdrawalPaid,
        declineWithdrawalAndRefund
      }
    });
  }

  function bindEvents() {
    $("admin-pin-form")?.addEventListener("submit", handlePinGateSubmit);
    $("btn-lock-admin-vault")?.addEventListener("click", lockAdminVault);
    $("btn-refresh-admin")?.addEventListener("click", () => {
      if (!adminState.vaultUnlocked) return;
      startAdminDataListeners();
      showToast("Admin Console refreshed!");
    });
    $("btn-open-vault-settings")?.addEventListener("click", () => {
      $("admin-change-pin-error")?.classList.add("hidden");
      $("admin-vault-settings-modal")?.classList.remove("hidden");
    });
    $("admin-vault-settings-close")?.addEventListener("click", () => {
      $("admin-vault-settings-modal")?.classList.add("hidden");
    });
    $("admin-vault-settings-modal")?.addEventListener("click", (e) => {
      if (e.target === $("admin-vault-settings-modal")) $("admin-vault-settings-modal")?.classList.add("hidden");
    });
    $("admin-change-pin-form")?.addEventListener("submit", handleChangeVaultPin);

    $("admin-subtabs")?.addEventListener("click", (e) => {
      const btn = e.target.closest(".adm-tab-chip");
      if (!btn) return;
      jumpToTab(btn.dataset.sub || "overview");
    });
    $("admin-rel-form")?.addEventListener("submit", handlePublishRelease);
    $("admin-bc-form")?.addEventListener("submit", handleSendBroadcast);
  }

  return {
    bindEvents,
    subscribeAdminData,
    cleanup,
    renderAdminDashboard,
    updateVaultGateVisibility
  };
}
