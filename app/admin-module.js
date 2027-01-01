import {
  collection,
  doc,
  query,
  limit,
  onSnapshot,
  addDoc,
  setDoc,
  updateDoc,
  getDoc,
  writeBatch,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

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

// Android CirclePinCrypto stores 16-byte salt as 32-char lowercase hex and 32-byte hash as 64-char lowercase hex
// inside fields named saltBase64/hashBase64. Support hex (primary, Android-compatible) plus legacy Base64 fallback.
async function verifyPinAgainstConfig(pin, cfg) {
  const saltRaw = String(cfg?.saltBase64 || "").trim();
  const hashRaw = String(cfg?.hashBase64 || "").trim();
  const iters = cfg?.iterations || DEFAULT_PBKDF2_ITERATIONS;

  // 1. Primary: Android CirclePinCrypto lowercase hex format (32-char salt, 64-char hash)
  const hexSalt = hexToBytes(saltRaw);
  const hexHash = hexToBytes(hashRaw);
  if (hexSalt && hexHash && hexHash.length === 32) {
    const derived = await derivePbkdf2Sha256(pin, hexSalt, iters);
    if (constantTimeEqual(hexHash, derived)) {
      return { matched: true, format: "hex", saltBytes: hexSalt, hashBytes: hexHash };
    }
  }

  // 2. Fallback: standard Base64 format (in case an earlier web session wrote Base64)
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
    vaultConfig: null,
    vaultLoaded: false,
    vaultUnlocked: false,
    withdrawals: [],
    usersCount: 0,
    businesses: [],
    suggestions: [],
    postReports: [],
    businessReports: []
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
      if (descEl) descEl.textContent = "Syncing your CIRCLE Admin Vault PIN (PIN-only on PC — no fingerprint required).";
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
      if (descEl) descEl.textContent = "PC & Web unlock uses your saved CIRCLE Admin Vault PIN directly (no fingerprint sensor needed).";
      if (confirmWrap) confirmWrap.classList.add("hidden");
      if (submitBtn) submitBtn.textContent = "Unlock Admin Dashboard";
    } else {
      if (titleEl) titleEl.textContent = "Set Your CIRCLE Admin Vault PIN";
      if (descEl) descEl.textContent = "Create a 4–6 digit Admin PIN. It syncs safely to your account for both Android and PC/iPhone (no fingerprint needed on PC).";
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
          // Always normalize stored format to Android CirclePinCrypto lowercase hex & clear lockout/failures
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
          showToast("Admin Dashboard unlocked with your saved PIN!");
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

        const saltBytes = new Uint8Array(16);
        crypto.getRandomValues(saltBytes);
        const derived = await derivePbkdf2Sha256(pin, saltBytes, DEFAULT_PBKDF2_ITERATIONS);
        // Save in lowercase hex matching Android CirclePinCrypto so Android & PC stay 100% synced
        const newConfig = {
          ownerUid: state.user.uid,
          saltBase64: bytesToHex(saltBytes),
          hashBase64: bytesToHex(derived),
          iterations: DEFAULT_PBKDF2_ITERATIONS,
          biometricRequired: false,
          failedAttempts: 0,
          lockoutUntilMs: 0,
          updatedAt: serverTimestamp()
        };
        await setDoc(doc(db, "admin_vault_config", "owner"), newConfig);
        adminState.vaultConfig = newConfig;
        if (pinInput) pinInput.value = "";
        if (confirmInput) confirmInput.value = "";
        adminState.vaultUnlocked = true;
        updateVaultGateVisibility();
        startAdminDataListeners();
        showToast("Admin PIN saved & Dashboard unlocked!");
      }
    } catch (err) {
      errEl.textContent = err?.message || "Could not verify PIN. Please try again.";
      errEl.classList.remove("hidden");
    } finally {
      submitBtn.disabled = false;
    }
  }

  function lockAdminVault() {
    adminState.unsubs.forEach((fn) => { try { fn(); } catch (_) {} });
    adminState.unsubs = [];
    adminState.vaultUnlocked = false;
    updateVaultGateVisibility();
    showToast("Admin Vault locked.");
  }

  function subscribeAdminData() {
    cleanup();
    if (!state.isAdmin || !state.user) return;
    loadVaultConfig();
  }

  function startAdminDataListeners() {
    adminState.unsubs.forEach((fn) => { try { fn(); } catch (_) {} });
    adminState.unsubs = [];
    if (!state.isAdmin || !state.user || !adminState.vaultUnlocked) return;

    adminState.unsubs.push(
      onSnapshot(query(collection(db, "withdrawal_requests"), limit(80)), (snap) => {
        adminState.withdrawals = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt));
        renderAdminDashboard();
      }, () => {})
    );
    adminState.unsubs.push(
      onSnapshot(query(collection(db, "publicProfiles"), limit(500)), (snap) => {
        adminState.usersCount = snap.size;
        renderAdminDashboard();
      }, () => {})
    );
    adminState.unsubs.push(
      onSnapshot(query(collection(db, "businesses"), limit(80)), (snap) => {
        adminState.businesses = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt));
        renderAdminDashboard();
      }, () => {})
    );
    adminState.unsubs.push(
      onSnapshot(query(collection(db, "userSuggestions"), limit(60)), (snap) => {
        adminState.suggestions = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt));
        renderAdminDashboard();
      }, () => {})
    );
    adminState.unsubs.push(
      onSnapshot(query(collection(db, "postReports"), limit(40)), (snap) => {
        adminState.postReports = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt));
        renderAdminDashboard();
      }, () => {})
    );
    adminState.unsubs.push(
      onSnapshot(query(collection(db, "businessReports"), limit(40)), (snap) => {
        adminState.businessReports = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt));
        renderAdminDashboard();
      }, () => {})
    );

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
        note: "Claimed on PC/Web Admin Dashboard",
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
        note: "Declined on Web Admin Dashboard",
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

  async function updateBusinessVerification(biz, nextStatus) {
    try {
      await updateDoc(doc(db, "businesses", biz.id), {
        verificationStatus: nextStatus,
        updatedAt: serverTimestamp()
      });
      showToast(`${biz.name} marked ${nextStatus}.`);
    } catch (err) {
      showToast(err?.message || "Could not update business status.");
    }
  }

  // ============================================================
  // RENDER ADMIN DASHBOARD
  // ============================================================
  function renderAdminDashboard() {
    if (!state.isAdmin || !adminState.vaultUnlocked) return;
    const container = $("admin-content");
    if (!container) return;
    clearNode(container);

    const pendingWd = adminState.withdrawals.filter((w) => w.status === "PENDING_VERIFICATION" || w.status === "PROCESSING");
    const pendingKsh = pendingWd.reduce((acc, w) => acc + Number(w.amountKsh || 0), 0);
    const openReports = adminState.postReports.length + adminState.businessReports.length;

    const kpiGrid = el("div", "kpi-grid");
    [
      ["Members", String(adminState.usersCount)],
      ["CIRCLE Play Titles", String(state.mediaItems.length)],
      ["Reels & Posts", String(state.reels.length + state.posts.length)],
      ["Businesses", String(adminState.businesses.length)],
      ["Pending Payouts", `${pendingWd.length} (KSh ${pendingKsh.toLocaleString()})`],
      ["Reports & Suggestions", `${openReports} / ${adminState.suggestions.length}`]
    ].forEach(([label, value]) => {
      const box = el("div", "stat-box kpi-box");
      box.appendChild(el("strong", "", value));
      box.appendChild(el("span", "", label));
      kpiGrid.appendChild(box);
    });
    container.appendChild(kpiGrid);

    const sub = adminState.subTab;
    if (sub === "overview" || sub === "payouts") {
      const card = el("div", "card hub-section-card");
      card.appendChild(el("h3", "", `Manual M-PESA Payout Desk (${pendingWd.length} pending)`));
      if (adminState.withdrawals.length === 0) {
        card.appendChild(el("div", "empty-state", "No withdrawal requests yet."));
      } else {
        const stack = el("div", "hub-stack");
        adminState.withdrawals.slice(0, 30).forEach((wd) => {
          const isOpen = wd.status === "PENDING_VERIFICATION" || wd.status === "PROCESSING";
          const row = el("div", "hub-row-card admin-payout-row");
          const left = el("div");
          left.appendChild(el("div", "strong small", `KSh ${Number(wd.amountKsh || 0).toLocaleString()} → ${wd.destinationPhone || wd.maskedDestination}`));
          left.appendChild(el("div", "tiny muted", `${wd.userDisplayName || wd.userEmail || wd.userId} • ${wd.status} • ${formatTimeAgo(tsToMs(wd.createdAt))}`));
          if (wd.mpesaReceiptNumber) left.appendChild(el("div", "tiny", `Receipt: ${wd.mpesaReceiptNumber}`));
          row.appendChild(left);

          const actions = el("div", "hub-row-actions");
          if (isOpen) {
            if (wd.status === "PENDING_VERIFICATION") {
              const claimBtn = el("button", "btn btn-soft btn-xs", "Claim");
              claimBtn.type = "button";
              claimBtn.addEventListener("click", () => claimWithdrawal(wd));
              actions.appendChild(claimBtn);
            }
            const receiptInput = el("input", "input input-xs");
            receiptInput.type = "text";
            receiptInput.placeholder = "M-PESA Receipt";
            receiptInput.maxLength = 20;
            actions.appendChild(receiptInput);

            const payBtn = el("button", "btn btn-green btn-xs", "Confirm Paid");
            payBtn.type = "button";
            payBtn.addEventListener("click", () => confirmWithdrawalPaid(wd, receiptInput.value));
            actions.appendChild(payBtn);

            const rejBtn = el("button", "btn btn-danger btn-xs", "Decline & Refund");
            rejBtn.type = "button";
            rejBtn.addEventListener("click", () => declineWithdrawalAndRefund(wd));
            actions.appendChild(rejBtn);
          } else {
            actions.appendChild(el("span", wd.status === "COMPLETED" ? "chip chip-green" : "chip chip-violet", wd.status));
          }
          row.appendChild(actions);
          stack.appendChild(row);
        });
        card.appendChild(stack);
      }
      container.appendChild(card);
    }

    if (sub === "businesses") {
      const card = el("div", "card hub-section-card");
      card.appendChild(el("h3", "", "Business Verification & Directory"));
      if (adminState.businesses.length === 0) {
        card.appendChild(el("div", "empty-state", "No businesses registered yet."));
      } else {
        const stack = el("div", "hub-stack");
        adminState.businesses.forEach((b) => {
          const row = el("div", "hub-row-card");
          const left = el("div");
          left.appendChild(el("div", "strong small", `${b.name || "Business"} (${b.category || "SHOP"})`));
          left.appendChild(el("div", "tiny muted", `Status: ${b.verificationStatus || "NOT_SUBMITTED"} • ${b.location || ""}`));
          row.appendChild(left);
          const actions = el("div", "hub-row-actions");
          if (b.verificationStatus !== "VERIFIED") {
            const vBtn = el("button", "btn btn-green btn-xs", "Verify ✓");
            vBtn.type = "button";
            vBtn.addEventListener("click", () => updateBusinessVerification(b, "VERIFIED"));
            actions.appendChild(vBtn);
          } else {
            actions.appendChild(el("span", "chip chip-green", "VERIFIED ✓"));
          }
          row.appendChild(actions);
          stack.appendChild(row);
        });
        card.appendChild(stack);
      }
      container.appendChild(card);
    }

    if (sub === "reports") {
      const sugCard = el("div", "card hub-section-card");
      sugCard.appendChild(el("h3", "", `User Suggestions (${adminState.suggestions.length})`));
      if (adminState.suggestions.length === 0) {
        sugCard.appendChild(el("p", "tiny muted", "No suggestions yet."));
      } else {
        const stack = el("div", "hub-stack");
        adminState.suggestions.slice(0, 20).forEach((s) => {
          const row = el("div", "hub-row-card");
          row.appendChild(el("div", "small", `${s.title || s.category || "Suggestion"}: ${s.message || s.text || ""}`));
          row.appendChild(el("span", "tiny muted", formatTimeAgo(tsToMs(s.createdAt))));
          stack.appendChild(row);
        });
        sugCard.appendChild(stack);
      }
      container.appendChild(sugCard);

      const repCard = el("div", "card hub-section-card");
      repCard.appendChild(el("h3", "", `Moderation Reports (${openReports})`));
      const allReports = [
        ...adminState.postReports.map((r) => ({ ...r, kind: "POST" })),
        ...adminState.businessReports.map((r) => ({ ...r, kind: "BUSINESS" }))
      ];
      if (allReports.length === 0) {
        repCard.appendChild(el("p", "tiny muted", "No open moderation reports."));
      } else {
        const stack = el("div", "hub-stack");
        allReports.slice(0, 25).forEach((r) => {
          const row = el("div", "hub-row-card");
          row.appendChild(el("div", "small", `[${r.kind}] ${r.reason || r.details || "Report"}`));
          row.appendChild(el("span", "chip chip-gold", r.status || "OPEN"));
          stack.appendChild(row);
        });
        repCard.appendChild(stack);
      }
      container.appendChild(repCard);
    }

    const releasePanel = $("admin-release-panel");
    if (releasePanel) {
      releasePanel.classList.toggle("hidden", sub !== "releases" && sub !== "overview");
      prefillReleaseForm();
    }
  }

  function bindEvents() {
    $("admin-pin-form")?.addEventListener("submit", handlePinGateSubmit);
    $("btn-lock-admin-vault")?.addEventListener("click", lockAdminVault);
    $("admin-subtabs")?.addEventListener("click", (e) => {
      const btn = e.target.closest(".pill");
      if (!btn) return;
      adminState.subTab = btn.dataset.sub || "overview";
      document.querySelectorAll("#admin-subtabs .pill").forEach((p) => p.classList.toggle("active", p === btn));
      renderAdminDashboard();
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
