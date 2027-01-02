import {
  collection,
  doc,
  query,
  where,
  limit,
  onSnapshot,
  addDoc,
  setDoc,
  updateDoc,
  getDoc,
  getDocs,
  writeBatch,
  increment,
  arrayUnion,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

const MAX_FRIENDLY_PER_OPPONENT_PER_DAY = 3;
const COUNTED_DAILY_MATCH_STATUSES = new Set([
  "PENDING",
  "ACCEPTED",
  "IN_PROGRESS",
  "AWAITING_VERIFICATION",
  "DISPUTED",
  "COMPLETED"
]);

function startOfTodayMs() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function safeHttpsUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (s.startsWith("https://") || s.startsWith("/")) return s;
  return "";
}

function normalizeKenyaPhone(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length === 12 && (digits.startsWith("2547") || digits.startsWith("2541"))) return digits;
  if (digits.length === 10 && (digits.startsWith("07") || digits.startsWith("01"))) return `254${digits.slice(1)}`;
  if (digits.length === 9 && (digits.startsWith("7") || digits.startsWith("1"))) return `254${digits}`;
  return "";
}

function maskMpesaPhone(phone254) {
  const p = String(phone254 || "");
  if (p.length < 9) return "2547***";
  return `${p.slice(0, 5)}***${p.slice(-3)}`;
}

export function createSocialHubController(ctx) {
  const { db, state, $, el, clearNode, showToast, tsToMs, formatTimeAgo, openTrailerByYoutubeId, uploadCircleMedia, switchTab, openOrCreateDirectChat } = ctx;

  const hubState = {
    unsubs: [],
    gamingSubTab: "matches",
    businessSubTab: "shops",
    heartsSubTab: "discover",
    friendlyMatches: [],
    gamingProfiles: [],
    tournaments: [],
    footballClubs: [],
    footballRecaps: [],
    hallOfFame: [],
    gamingPoints: [],
    gamingPremium: null,
    businesses: [],
    products: [],
    services: [],
    foodItems: [],
    houseHelp: [],
    heartsProfiles: [],
    myHeartsProfile: null,
    heartsSwipes: [],
    heartsMatches: [],
    wallet: null,
    myWithdrawals: [],
    watchRoom: null,
    watchRoomUnsub: null,
    watchChatUnsub: null,
    watchMessages: [],
    watchChatSeeded: false,
    watchLastMsgId: "",
    watchChatToastTimer: null,
    watchLocalStream: null,
    watchFacingMode: "user",
    watchCamOn: false,
    watchMicOn: false
  };

  function cleanup() {
    hubState.unsubs.forEach((fn) => { try { fn(); } catch (_) {} });
    hubState.unsubs = [];
    closeWatchParty();
  }

  function subscribeAll(user) {
    cleanup();
    if (!user) return;
    const uid = user.uid;

    // --- WALLET & WITHDRAWALS (Always active on BOTH PC and iPhone/Mobile Profile!) ---
    hubState.unsubs.push(
      onSnapshot(doc(db, "user_wallets", uid), (snap) => {
        hubState.wallet = snap.exists() ? snap.data() : null;
        renderProfileWallet();
      }, () => {})
    );
    hubState.unsubs.push(
      onSnapshot(query(collection(db, "withdrawal_requests"), where("userId", "==", uid), limit(20)), (snap) => {
        hubState.myWithdrawals = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt));
        renderProfileWallet();
      }, () => {})
    );

    // PC Desktop mode focuses on CIRCLE Play + Profile (+ Owner Admin) — skip phone-only Gaming, Business & Hearts feeds
    if (state.pcMode) return;

    // --- GAMING HUB (Phone / iPhone Mode) ---
    hubState.unsubs.push(
      onSnapshot(query(collection(db, "friendlyMatches"), where("memberUids", "array-contains", uid)), (snap) => {
        hubState.friendlyMatches = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => tsToMs(b.updatedAt || b.createdAt) - tsToMs(a.updatedAt || a.createdAt));
        renderGamingHub();
      }, () => {})
    );
    hubState.unsubs.push(
      onSnapshot(query(collection(db, "gamingProfiles"), limit(60)), (snap) => {
        hubState.gamingProfiles = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        renderGamingHub();
      }, () => {})
    );
    hubState.unsubs.push(
      onSnapshot(query(collection(db, "officialTournaments"), limit(24)), (snap) => {
        hubState.tournaments = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt));
        renderGamingHub();
      }, () => {})
    );
    hubState.unsubs.push(
      onSnapshot(query(collection(db, "footballClubs"), limit(40)), (snap) => {
        hubState.footballClubs = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => Number(b.memberCount || 0) - Number(a.memberCount || 0));
        renderGamingHub();
      }, () => {})
    );
    hubState.unsubs.push(
      onSnapshot(query(collection(db, "footballRecaps"), limit(30)), (snap) => {
        hubState.footballRecaps = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .filter((r) => !r.embedBlocked && r.videoId)
          .sort((a, b) => tsToMs(b.publishedAt || b.createdAt) - tsToMs(a.publishedAt || a.createdAt));
        renderGamingHub();
      }, () => {})
    );
    hubState.unsubs.push(
      onSnapshot(query(collection(db, "gaming_points"), limit(50)), (snap) => {
        hubState.gamingPoints = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => Number(b.totalPoints || b.points || 0) - Number(a.totalPoints || a.points || 0));
        renderGamingHub();
      }, () => {})
    );
    hubState.unsubs.push(
      onSnapshot(doc(db, "gamingPremium", uid), (snap) => {
        hubState.gamingPremium = snap.exists() ? snap.data() : null;
        renderGamingHub();
      }, () => {})
    );

    // --- BUSINESS MARKETPLACE ---
    hubState.unsubs.push(
      onSnapshot(query(collection(db, "businesses"), where("status", "==", "PUBLISHED"), limit(60)), (snap) => {
        const map = new Map();
        snap.docs.forEach((d) => map.set(d.id, { id: d.id, ...d.data() }));
        hubState.businesses = Array.from(map.values()).sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt));
        renderBusinessHub();
      }, () => {})
    );
    hubState.unsubs.push(
      onSnapshot(query(collection(db, "businessProducts"), limit(80)), (snap) => {
        hubState.products = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt));
        renderBusinessHub();
      }, () => {})
    );
    hubState.unsubs.push(
      onSnapshot(query(collection(db, "businessServices"), limit(60)), (snap) => {
        hubState.services = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt));
        renderBusinessHub();
      }, () => {})
    );
    hubState.unsubs.push(
      onSnapshot(query(collection(db, "foodMenuItems"), limit(60)), (snap) => {
        hubState.foodItems = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt));
        renderBusinessHub();
      }, () => {})
    );
    hubState.unsubs.push(
      onSnapshot(query(collection(db, "houseHelpProfiles"), limit(40)), (snap) => {
        hubState.houseHelp = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt));
        renderBusinessHub();
      }, () => {})
    );

    // --- CIRCLE HEARTS (18+) ---
    hubState.unsubs.push(
      onSnapshot(doc(db, "heartsProfiles", uid), (snap) => {
        hubState.myHeartsProfile = snap.exists() ? { id: snap.id, ...snap.data() } : null;
        renderHeartsHub();
      }, () => {})
    );
    hubState.unsubs.push(
      onSnapshot(
        query(collection(db, "heartsProfiles"), where("discoverable", "==", true), where("paused", "==", false), limit(40)),
        (snap) => {
          hubState.heartsProfiles = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
          renderHeartsHub();
        },
        () => {}
      )
    );
    hubState.unsubs.push(
      onSnapshot(query(collection(db, "heartsSwipes"), where("fromUserId", "==", uid)), (snap) => {
        hubState.heartsSwipes = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        renderHeartsHub();
      }, () => {})
    );
    hubState.unsubs.push(
      onSnapshot(query(collection(db, "heartsMatches"), where("memberUids", "array-contains", uid)), (snap) => {
        hubState.heartsMatches = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .sort((a, b) => tsToMs(b.updatedAt || b.createdAt) - tsToMs(a.updatedAt || a.createdAt));
        renderHeartsHub();
      }, () => {})
    );
  }

  // ============================================================
  // A. GAMING HUB (with strict 3 friendly matches/day per opponent!)
  // ============================================================
  function countTodayFriendlyMatchesWith(opponentUid) {
    const uid = state.user?.uid || "";
    const sinceMs = startOfTodayMs();
    return hubState.friendlyMatches.filter((m) => {
      const members = Array.isArray(m.memberUids) ? m.memberUids : [];
      if (!members.includes(uid) || !members.includes(opponentUid)) return false;
      const st = String(m.status || "").toUpperCase();
      if (!COUNTED_DAILY_MATCH_STATUSES.has(st)) return false;
      const createdMs = tsToMs(m.createdAt);
      return createdMs >= sinceMs;
    }).length;
  }

  async function challengePlayerFriendly(opponent, gameId) {
    const uid = state.user?.uid;
    if (!uid || !opponent || opponent.userId === uid) return;

    const todayCount = countTodayFriendlyMatchesWith(opponent.userId);
    if (todayCount >= MAX_FRIENDLY_PER_OPPONENT_PER_DAY) {
      showToast(`Daily limit reached: you can only play ${MAX_FRIENDLY_PER_OPPONENT_PER_DAY} friendly matches with the same opponent per day.`);
      return;
    }

    const myName = (state.profile?.displayName || state.profile?.username || state.user.displayName || "Player").slice(0, 48);
    const oppName = (opponent.displayName || opponent.username || opponent.codMobileName || opponent.efootballName || "Opponent").slice(0, 48);
    const cleanGame = ["PUBG_MOBILE", "COD_MOBILE", "EFOOTBALL"].includes(gameId) ? gameId : "EFOOTBALL";

    try {
      await addDoc(collection(db, "friendlyMatches"), {
        gameId: cleanGame,
        matchMode: "1V1_FRIENDLY",
        isTeamMatch: false,
        bestOfThree: true,
        memberUids: [uid, opponent.userId],
        challengerId: uid,
        challengerName: myName,
        challengerGameId: "",
        opponentId: opponent.userId,
        opponentName: oppName,
        opponentGameId: "",
        teamAName: myName,
        teamBName: oppName,
        teamAMemberUids: [uid],
        teamBMemberUids: [opponent.userId],
        teamMemberNames: { [uid]: myName, [opponent.userId]: oppName },
        teamAReportingLeaderId: uid,
        teamAReportingLeaderName: myName,
        teamBReportingLeaderId: opponent.userId,
        teamBReportingLeaderName: oppName,
        status: "PENDING",
        matchRoomId: "",
        matchRoomActive: false,
        matchStartedAtMs: 0,
        startedByUid: "",
        resultDeadlineAtMs: 0,
        efootballRoomCode: "",
        cancelledReason: "",
        challengerSubmittedWinnerId: "",
        opponentSubmittedWinnerId: "",
        sideAGame1Winner: "",
        sideAGame2Winner: "",
        sideAGame3Winner: "",
        sideBGame1Winner: "",
        sideBGame2Winner: "",
        sideBGame3Winner: "",
        verifiedWinnerId: "",
        verifiedLoserId: "",
        verifiedScoreSummary: "",
        pointsAwarded: false,
        disputeReason: "",
        disputeResolvedBy: "",
        disputeResolutionNote: "",
        notes: "Challenged from CIRCLE Web",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      showToast(`Friendly challenge sent to ${oppName}! (${todayCount + 1}/${MAX_FRIENDLY_PER_OPPONENT_PER_DAY} today)`);
    } catch (err) {
      showToast(err?.message || "Could not create friendly match.");
    }
  }

  async function updateFriendlyMatchStatus(match, nextStatus) {
    try {
      const updates = { status: nextStatus, updatedAt: serverTimestamp() };
      if (nextStatus === "IN_PROGRESS") {
        const nowMs = Date.now();
        updates.matchRoomActive = true;
        updates.matchStartedAtMs = nowMs;
        updates.startedByUid = state.user.uid;
        updates.resultDeadlineAtMs = nowMs + 3 * 3600 * 1000;
      }
      await updateDoc(doc(db, "friendlyMatches", match.id), updates);
      showToast(`Match updated to ${nextStatus.replace(/_/g, " ")}.`);
    } catch (err) {
      showToast(err?.message || "Could not update match.");
    }
  }

  async function registerForTournament(t) {
    const uid = state.user?.uid;
    if (!uid || !t?.id) return;
    const regId = `${t.id}_${uid}`;
    const regRef = doc(db, "officialTournaments", t.id, "registrations", regId);
    try {
      const existing = await getDoc(regRef);
      if (existing.exists()) {
        showToast("You are already registered for this tournament.");
        return;
      }
      await setDoc(regRef, {
        tournamentId: t.id,
        userId: uid,
        displayName: (state.profile?.displayName || state.user.displayName || "Player").slice(0, 50),
        username: (state.profile?.username || "").slice(0, 40),
        qualifiedTop100: false,
        qualifiedTop20: false,
        qualifiedFinal2: false,
        top100RewardGranted: false,
        top20RewardGranted: false,
        createdAt: serverTimestamp()
      });
      await updateDoc(doc(db, "officialTournaments", t.id), {
        registeredCount: Number(t.registeredCount || 0) + 1,
        updatedAt: serverTimestamp()
      }).catch(() => {});
      showToast(`Registered for ${t.title || t.gameId}!`);
    } catch (err) {
      showToast(err?.message || "Could not register right now.");
    }
  }

  async function toggleClubJoin(club) {
    const uid = state.user?.uid;
    if (!uid || !club?.id) return;
    const members = Array.isArray(club.memberUids) ? [...club.memberUids] : [];
    const joined = members.includes(uid);
    const nextMembers = joined ? members.filter((id) => id !== uid) : [...members, uid];
    try {
      await updateDoc(doc(db, "footballClubs", club.id), {
        memberUids: nextMembers,
        memberCount: nextMembers.length,
        updatedAt: serverTimestamp()
      });
      showToast(joined ? `Left ${club.name}` : `Joined ${club.name}!`);
    } catch (err) {
      showToast(err?.message || "Could not update club membership.");
    }
  }

  function renderGamingHub() {
    const container = $("gaming-content");
    if (!container) return;
    clearNode(container);
    const uid = state.user?.uid || "";
    const sub = hubState.gamingSubTab;

    // Header stats bar
    const premActive = Boolean(hubState.gamingPremium?.active);
    const statusBar = el("div", "hub-banner-row");
    statusBar.appendChild(el("span", premActive ? "chip chip-gold" : "chip chip-violet", premActive ? "★ GAMING PREMIUM ACTIVE" : "ESPORTS & FOOTBALL HUB"));
    statusBar.appendChild(el("span", "tiny muted", `Daily fair-play cap: max ${MAX_FRIENDLY_PER_OPPONENT_PER_DAY} friendly matches per day with the same opponent`));
    container.appendChild(statusBar);

    if (sub === "matches") {
      // Challenge Players Card
      const oppWrap = el("div", "card hub-section-card");
      const head = el("div", "section-header");
      head.appendChild(el("h3", "", "Challenge Players (1v1 Friendly • Max 3/day per Opponent)"));
      const gameSelect = el("select", "select select-compact");
      gameSelect.id = "gaming-challenge-game";
      [
        ["EFOOTBALL", "eFootball"],
        ["COD_MOBILE", "COD Mobile"],
        ["PUBG_MOBILE", "PUBG Mobile"]
      ].forEach(([val, label]) => {
        const opt = document.createElement("option");
        opt.value = val;
        opt.textContent = label;
        gameSelect.appendChild(opt);
      });
      head.appendChild(gameSelect);
      oppWrap.appendChild(head);

      const others = hubState.gamingProfiles.filter((p) => (p.userId || p.id) !== uid).slice(0, 12);
      if (others.length === 0) {
        oppWrap.appendChild(el("p", "tiny muted", "No other gaming profiles listed yet."));
      } else {
        const grid = el("div", "hub-grid-3");
        others.forEach((p) => {
          const oppUid = p.userId || p.id;
          const todayCount = countTodayFriendlyMatchesWith(oppUid);
          const remaining = Math.max(0, MAX_FRIENDLY_PER_OPPONENT_PER_DAY - todayCount);
          const card = el("div", "mini-panel");
          card.appendChild(el("div", "strong small truncate", p.displayName || p.username || "Gamer"));
          card.appendChild(el("div", "tiny muted", `Today vs player: ${todayCount}/${MAX_FRIENDLY_PER_OPPONENT_PER_DAY}`));
          const btn = el("button", remaining > 0 ? "btn btn-primary btn-xs btn-block" : "btn btn-ghost btn-xs btn-block",
            remaining > 0 ? `Challenge (${remaining} left today)` : "Daily 3/3 Limit Reached"
          );
          btn.type = "button";
          btn.disabled = remaining === 0;
          btn.addEventListener("click", () => challengePlayerFriendly({ ...p, userId: oppUid }, gameSelect.value));
          card.appendChild(btn);
          grid.appendChild(card);
        });
        oppWrap.appendChild(grid);
      }
      container.appendChild(oppWrap);

      // Active & Recent Friendly Matches
      const listCard = el("div", "card hub-section-card");
      listCard.appendChild(el("h3", "", "My Friendly Matches"));
      if (hubState.friendlyMatches.length === 0) {
        listCard.appendChild(el("div", "empty-state", "No friendly matches yet. Challenge a player above!"));
      } else {
        const stack = el("div", "hub-stack");
        hubState.friendlyMatches.slice(0, 25).forEach((m) => {
          const row = el("div", "hub-row-card");
          const left = el("div");
          left.appendChild(el("div", "strong small", `${m.challengerName || "Player A"} vs ${m.opponentName || "Player B"}`));
          left.appendChild(el("div", "tiny muted", `${m.gameId || "GAME"} • ${String(m.status || "").replace(/_/g, " ")} • ${formatTimeAgo(tsToMs(m.createdAt))}`));
          row.appendChild(left);

          const actions = el("div", "hub-row-actions");
          if (m.status === "PENDING" && m.opponentId === uid) {
            const acc = el("button", "btn btn-green btn-xs", "Accept & Start");
            acc.type = "button";
            acc.addEventListener("click", () => updateFriendlyMatchStatus(m, "IN_PROGRESS"));
            const dec = el("button", "btn btn-ghost btn-xs", "Decline");
            dec.type = "button";
            dec.addEventListener("click", () => updateFriendlyMatchStatus(m, "DECLINED"));
            actions.appendChild(acc);
            actions.appendChild(dec);
          } else {
            actions.appendChild(el("span", "chip chip-violet", String(m.status || "OPEN")));
          }
          row.appendChild(actions);
          stack.appendChild(row);
        });
        listCard.appendChild(stack);
      }
      container.appendChild(listCard);
    } else if (sub === "tournaments") {
      if (hubState.tournaments.length === 0) {
        container.appendChild(el("div", "empty-state", "No official tournaments posted yet."));
      } else {
        const grid = el("div", "hub-grid-2");
        hubState.tournaments.forEach((t) => {
          const card = el("div", "card hub-section-card");
          card.appendChild(el("span", "chip chip-gold", `${t.gameId || "ESPORTS"} • ${t.status || "OPEN"}`));
          card.appendChild(el("h3", "", t.title || "Official Monthly Tournament"));
          card.appendChild(el("p", "small muted", `Registered: ${Number(t.registeredCount || 0)} / ${Number(t.maxCapacity || 4000)}`));
          if (t.autoFlowMessage) card.appendChild(el("p", "tiny muted", t.autoFlowMessage));
          if (t.status === "REGISTRATION") {
            const regBtn = el("button", "btn btn-primary btn-sm", "Register Now");
            regBtn.type = "button";
            regBtn.addEventListener("click", () => registerForTournament(t));
            card.appendChild(regBtn);
          }
          grid.appendChild(card);
        });
        container.appendChild(grid);
      }
    } else if (sub === "clubs") {
      if (hubState.footballClubs.length === 0) {
        container.appendChild(el("div", "empty-state", "No football clubs available yet."));
      } else {
        const grid = el("div", "hub-grid-3");
        hubState.footballClubs.forEach((c) => {
          const members = Array.isArray(c.memberUids) ? c.memberUids : [];
          const joined = members.includes(uid);
          const card = el("div", "card hub-section-card");
          card.appendChild(el("div", "strong", `${c.name || "Football Club"}${c.officialVerified ? " ✓" : ""}`));
          card.appendChild(el("div", "tiny muted", `${c.league || c.country || "Supporters Club"} • ${Number(c.memberCount || members.length)} members`));
          const btn = el("button", joined ? "btn btn-soft btn-xs" : "btn btn-primary btn-xs", joined ? "Joined ✓" : "Join Club");
          btn.type = "button";
          btn.addEventListener("click", () => toggleClubJoin(c));
          card.appendChild(btn);
          grid.appendChild(card);
        });
        container.appendChild(grid);
      }
    } else if (sub === "recaps") {
      if (hubState.footballRecaps.length === 0) {
        container.appendChild(el("div", "empty-state", "No football recaps available yet."));
      } else {
        const grid = el("div", "media-grid");
        hubState.footballRecaps.forEach((r) => {
          const card = el("article", "media-card");
          const wrap = el("div", "media-thumb-wrap");
          const img = el("img", "media-thumb");
          img.src = safeHttpsUrl(r.thumbnailUrl) || `https://i.ytimg.com/vi/${encodeURIComponent(r.videoId)}/hqdefault.jpg`;
          img.alt = r.title || "Football Recap";
          img.loading = "lazy";
          wrap.appendChild(img);
          wrap.appendChild(el("span", "chip chip-green media-badge", "FREE RECAP"));
          card.appendChild(wrap);
          const body = el("div", "media-card-body");
          body.appendChild(el("div", "media-title truncate", r.title || "Match Highlights"));
          body.appendChild(el("div", "media-meta truncate", r.channelTitle || "Official Highlights"));
          card.appendChild(body);
          card.addEventListener("click", () => openTrailerByYoutubeId(r.videoId, r.title || "Football Recap", r.channelTitle || "Free Official Highlights", ""));
          grid.appendChild(card);
        });
        container.appendChild(grid);
      }
    } else if (sub === "leaderboard") {
      const card = el("div", "card hub-section-card");
      card.appendChild(el("h3", "", "CIRCLE Gaming Leaderboard"));
      if (hubState.gamingPoints.length === 0) {
        card.appendChild(el("div", "empty-state", "Play friendly matches & tournaments to earn Gaming Points!"));
      } else {
        const stack = el("div", "hub-stack");
        hubState.gamingPoints.slice(0, 25).forEach((entry, i) => {
          const row = el("div", "hub-row-card");
          row.appendChild(el("div", "strong small", `#${i + 1}  ${entry.displayName || entry.username || "Player"}`));
          row.appendChild(el("span", "chip chip-gold", `${Number(entry.totalPoints || entry.points || 0)} pts`));
          stack.appendChild(row);
        });
        card.appendChild(stack);
      }
      container.appendChild(card);
    }
  }

  // ============================================================
  // B. BUSINESS MARKETPLACE (Shops, Food, Services, 18+ House Help + Create)
  // ============================================================
  async function handleCreateBusiness(e) {
    e.preventDefault();
    const uid = state.user?.uid;
    if (!uid) return;
    const name = $("biz-create-name").value.trim();
    const category = $("biz-create-cat").value || "SHOP";
    const location = $("biz-create-loc").value.trim() || "Kenya";
    const desc = $("biz-create-desc").value.trim();
    const statusEl = $("biz-create-status");
    const logoFile = $("biz-create-logo").files?.[0] || null;

    if (name.length < 2 || name.length > 90) {
      statusEl.textContent = "Business name must be 2–90 characters.";
      return;
    }

    const submitBtn = $("biz-create-submit");
    submitBtn.disabled = true;
    statusEl.textContent = "Creating business…";
    try {
      const newRef = doc(collection(db, "businesses"));
      let logoUrl = "";
      if (logoFile) {
        logoUrl = await uploadCircleMedia({
          file: logoFile,
          user: state.user,
          storagePath: `business_media/${uid}/${newRef.id}/${Date.now()}_logo.jpg`,
          workerFolder: "posts",
          mediaWorkerUrl: state.publicRelease?.mediaWorkerUrl || "",
          label: name,
          onStatus: (msg) => { statusEl.textContent = msg; }
        });
      }
      await setDoc(newRef, {
        ownerId: uid,
        ownerName: (state.profile?.displayName || state.user.displayName || "Owner").slice(0, 60),
        managerUids: [],
        name,
        category,
        description: desc.slice(0, 500),
        location: location.slice(0, 80),
        serviceArea: location.slice(0, 80),
        logoUrl,
        coverUrl: logoUrl,
        verificationStatus: "NOT_SUBMITTED",
        isFeatured: false,
        isPromoted: false,
        followersCount: 0,
        status: "PUBLISHED",
        offersDelivery: true,
        offersCollection: true,
        offersCatering: category === "FOOD_CATERING",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      $("biz-create-form").reset();
      $("biz-create-modal").classList.add("hidden");
      statusEl.textContent = "";
      showToast(`Business "${name}" published!`);
    } catch (err) {
      statusEl.textContent = err?.message || "Could not create business.";
    } finally {
      submitBtn.disabled = false;
    }
  }

  async function handleAddBusinessListing(e) {
    e.preventDefault();
    const uid = state.user?.uid;
    if (!uid) return;
    const bizId = $("biz-item-business").value;
    const kind = $("biz-item-kind").value || "PRODUCT";
    const name = $("biz-item-name").value.trim();
    const priceKsh = Math.max(1, parseInt($("biz-item-price").value, 10) || 100);
    const desc = $("biz-item-desc").value.trim();
    const photoFile = $("biz-item-photo").files?.[0] || null;
    const statusEl = $("biz-item-status");
    const biz = hubState.businesses.find((b) => b.id === bizId);

    if (!biz || name.length < 2) {
      statusEl.textContent = "Choose your business and enter a listing title (2+ chars).";
      return;
    }

    const btn = $("biz-item-submit");
    btn.disabled = true;
    statusEl.textContent = "Publishing listing…";
    try {
      const colName = kind === "SERVICE" ? "businessServices" : (kind === "FOOD" ? "foodMenuItems" : "businessProducts");
      const ref = doc(collection(db, colName));
      let imageUrl = "";
      if (photoFile) {
        imageUrl = await uploadCircleMedia({
          file: photoFile,
          user: state.user,
          storagePath: `business_media/${uid}/${ref.id}/${Date.now()}_item.jpg`,
          workerFolder: "posts",
          mediaWorkerUrl: state.publicRelease?.mediaWorkerUrl || "",
          label: name,
          onStatus: (msg) => { statusEl.textContent = msg; }
        });
      }
      await setDoc(ref, {
        businessId: biz.id,
        businessName: biz.name || "",
        businessOwnerId: biz.ownerId,
        managerUids: Array.isArray(biz.managerUids) ? biz.managerUids : [],
        name: name.slice(0, 100),
        description: desc.slice(0, 400),
        priceKsh,
        imageUrl,
        photoUrls: imageUrl ? [imageUrl] : [],
        available: true,
        ordersCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      $("biz-item-form").reset();
      $("biz-item-modal").classList.add("hidden");
      statusEl.textContent = "";
      showToast(`"${name}" added to ${biz.name}!`);
    } catch (err) {
      statusEl.textContent = err?.message || "Could not publish listing.";
    } finally {
      btn.disabled = false;
    }
  }

  async function placeQuickOrder(item, type) {
    const uid = state.user?.uid;
    if (!uid || !item) return;
    const colName = type === "FOOD" ? "foodOrders" : (type === "SERVICE" ? "serviceEnquiries" : "businessOrders");
    const ownerId = item.businessOwnerId || hubState.businesses.find((b) => b.id === item.businessId)?.ownerId || "";
    if (!ownerId) {
      showToast("Business owner details unavailable.");
      return;
    }
    try {
      const payload = {
        businessId: item.businessId || "",
        businessName: item.businessName || "",
        businessOwnerId: ownerId,
        managerUids: Array.isArray(item.managerUids) ? item.managerUids : [],
        customerId: uid,
        customerName: (state.profile?.displayName || state.user.displayName || "Customer").slice(0, 60),
        itemId: item.id,
        itemName: item.name || "Item",
        unitPriceKsh: Number(item.priceKsh || 0),
        totalAmountKsh: Number(item.priceKsh || 0),
        quantity: 1,
        status: "SUBMITTED",
        paymentStatus: "UNPAID_DARAJA_INACTIVE",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      };
      await addDoc(collection(db, colName), payload);
      showToast(`${type === "SERVICE" ? "Enquiry" : "Order"} submitted for ${item.name}!`);
    } catch (err) {
      showToast(err?.message || "Could not submit order.");
    }
  }

  function renderBusinessHub() {
    const container = $("business-content");
    if (!container) return;
    clearNode(container);
    const uid = state.user?.uid || "";
    const sub = hubState.businessSubTab;

    // Populate "Add Listing" business selector with user's businesses
    const myBusinesses = hubState.businesses.filter((b) => b.ownerId === uid || (Array.isArray(b.managerUids) && b.managerUids.includes(uid)));
    const sel = $("biz-item-business");
    if (sel) {
      clearNode(sel);
      myBusinesses.forEach((b) => {
        const opt = document.createElement("option");
        opt.value = b.id;
        opt.textContent = b.name || "My Business";
        sel.appendChild(opt);
      });
    }
    const addItemBtn = $("btn-open-biz-item-modal");
    if (addItemBtn) addItemBtn.classList.toggle("hidden", myBusinesses.length === 0);

    if (sub === "shops") {
      // Businesses Directory
      if (hubState.businesses.length > 0) {
        container.appendChild(el("h3", "hub-subhead", "Verified & Community Businesses"));
        const bGrid = el("div", "hub-grid-3");
        hubState.businesses.slice(0, 18).forEach((b) => {
          const card = el("div", "card hub-section-card");
          const top = el("div", "post-head");
          const av = el("img", "avatar-sm");
          av.src = safeHttpsUrl(b.logoUrl || b.coverUrl) || "/assets/circle-logo.png";
          av.alt = b.name || "Business";
          top.appendChild(av);
          const meta = el("div");
          meta.appendChild(el("div", "strong small truncate", `${b.name || "Business"}${b.verificationStatus === "VERIFIED" ? " ✓" : ""}`));
          meta.appendChild(el("div", "tiny muted truncate", `${b.category || "SHOP"} • ${b.location || "Kenya"}`));
          top.appendChild(meta);
          card.appendChild(top);
          if (b.description) card.appendChild(el("p", "tiny muted", b.description.slice(0, 110)));
          const actions = el("div", "hub-row-actions");
          if (b.ownerId && b.ownerId !== uid) {
            const msgBtn = el("button", "btn btn-soft btn-xs", "💬 Message Owner");
            msgBtn.type = "button";
            msgBtn.addEventListener("click", () => openOrCreateDirectChat(b.ownerId, b.name || "Business Owner", b.logoUrl || ""));
            actions.appendChild(msgBtn);
          }
          card.appendChild(actions);
          bGrid.appendChild(card);
        });
        container.appendChild(bGrid);
      }

      // Products Grid
      container.appendChild(el("h3", "hub-subhead", "Shop Products"));
      if (hubState.products.length === 0) {
        container.appendChild(el("div", "empty-state", "No products listed yet. Create a business and add your first product!"));
      } else {
        const grid = el("div", "media-grid");
        hubState.products.slice(0, 30).forEach((p) => {
          const card = el("article", "media-card");
          const wrap = el("div", "media-thumb-wrap");
          const imgUrl = safeHttpsUrl(p.imageUrl || (Array.isArray(p.photoUrls) ? p.photoUrls[0] : ""));
          if (imgUrl) {
            const img = el("img", "media-thumb");
            img.src = imgUrl;
            img.alt = p.name || "Product";
            img.loading = "lazy";
            wrap.appendChild(img);
          } else {
            wrap.appendChild(el("div", "media-thumb-fallback", "🛍️"));
          }
          wrap.appendChild(el("span", "chip chip-gold media-badge", `KSh ${Number(p.priceKsh || 0)}`));
          card.appendChild(wrap);
          const body = el("div", "media-card-body");
          body.appendChild(el("div", "media-title truncate", p.name || "Product"));
          body.appendChild(el("div", "media-meta truncate", p.businessName || "Shop"));
          const orderBtn = el("button", "btn btn-primary btn-xs btn-block", "Order Now");
          orderBtn.type = "button";
          orderBtn.addEventListener("click", () => placeQuickOrder(p, "PRODUCT"));
          body.appendChild(orderBtn);
          card.appendChild(body);
          grid.appendChild(card);
        });
        container.appendChild(grid);
      }
    } else if (sub === "food") {
      if (hubState.foodItems.length === 0) {
        container.appendChild(el("div", "empty-state", "No food & catering menus listed yet."));
      } else {
        const grid = el("div", "media-grid");
        hubState.foodItems.forEach((f) => {
          const card = el("article", "media-card");
          const wrap = el("div", "media-thumb-wrap");
          const imgUrl = safeHttpsUrl(f.imageUrl || (Array.isArray(f.photoUrls) ? f.photoUrls[0] : ""));
          if (imgUrl) {
            const img = el("img", "media-thumb");
            img.src = imgUrl;
            img.alt = f.name || "Food";
            wrap.appendChild(img);
          } else {
            wrap.appendChild(el("div", "media-thumb-fallback", "🍽️"));
          }
          wrap.appendChild(el("span", "chip chip-gold media-badge", `KSh ${Number(f.priceKsh || 0)}`));
          card.appendChild(wrap);
          const body = el("div", "media-card-body");
          body.appendChild(el("div", "media-title truncate", f.name || "Meal"));
          body.appendChild(el("div", "media-meta truncate", f.businessName || "Kitchen"));
          const btn = el("button", "btn btn-primary btn-xs btn-block", "Order Food");
          btn.type = "button";
          btn.addEventListener("click", () => placeQuickOrder(f, "FOOD"));
          body.appendChild(btn);
          card.appendChild(body);
          grid.appendChild(card);
        });
        container.appendChild(grid);
      }
    } else if (sub === "services") {
      if (hubState.services.length === 0) {
        container.appendChild(el("div", "empty-state", "No services listed yet."));
      } else {
        const grid = el("div", "hub-grid-3");
        hubState.services.forEach((s) => {
          const card = el("div", "card hub-section-card");
          card.appendChild(el("div", "strong", s.name || "Service"));
          card.appendChild(el("div", "tiny muted", `${s.businessName || "Provider"} • KSh ${Number(s.priceKsh || 0)}`));
          if (s.description) card.appendChild(el("p", "tiny muted", s.description.slice(0, 140)));
          const btn = el("button", "btn btn-primary btn-xs", "Send Service Enquiry");
          btn.type = "button";
          btn.addEventListener("click", () => placeQuickOrder(s, "SERVICE"));
          card.appendChild(btn);
          grid.appendChild(card);
        });
        container.appendChild(grid);
      }
    } else if (sub === "househelp") {
      if (hubState.houseHelp.length === 0) {
        container.appendChild(el("div", "empty-state", "No 18+ House Help profiles listed yet."));
      } else {
        const grid = el("div", "hub-grid-3");
        hubState.houseHelp.forEach((h) => {
          const card = el("div", "card hub-section-card");
          card.appendChild(el("div", "strong", `${h.displayName || "Provider"}${h.verificationStatus === "VERIFIED" ? " ✓" : ""}`));
          card.appendChild(el("div", "tiny muted", `${h.approximateLocation || "Kenya"} • 18+ Verified Adult`));
          if (h.bio) card.appendChild(el("p", "tiny muted", h.bio.slice(0, 140)));
          grid.appendChild(card);
        });
        container.appendChild(grid);
      }
    }
  }

  // ============================================================
  // C. CIRCLE HEARTS (18+ DATING & MATCHING)
  // ============================================================
  async function handleHeartsSwipe(target, action) {
    const uid = state.user?.uid;
    if (!uid || !target?.userId) return;
    const swipeId = `${uid}_${target.userId}`;
    try {
      await setDoc(doc(db, "heartsSwipes", swipeId), {
        fromUserId: uid,
        fromDisplayName: (hubState.myHeartsProfile?.displayName || state.profile?.displayName || "Member").slice(0, 40),
        toUserId: target.userId,
        action,
        createdAt: serverTimestamp()
      });
      if (action === "LIKE") {
        // Check mutual like
        const reverseSnap = await getDoc(doc(db, "heartsSwipes", `${target.userId}_${uid}`)).catch(() => null);
        if (reverseSnap && reverseSnap.exists() && reverseSnap.data()?.action === "LIKE") {
          const sorted = [uid, target.userId].sort();
          const matchId = `${sorted[0]}_${sorted[1]}`;
          await setDoc(doc(db, "heartsMatches", matchId), {
            memberUids: sorted,
            userAId: sorted[0],
            userBId: sorted[1],
            userAName: sorted[0] === uid ? (hubState.myHeartsProfile?.displayName || state.profile?.displayName || "You") : (target.displayName || "Match"),
            userBName: sorted[1] === uid ? (hubState.myHeartsProfile?.displayName || state.profile?.displayName || "You") : (target.displayName || "Match"),
            userAPaid: false,
            userBPaid: false,
            userAAmountKsh: 0,
            userBAmountKsh: 0,
            userAUsedFreePass: false,
            userBUsedFreePass: false,
            chatUnlocked: false,
            status: "LOCKED",
            reminderSent: false,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          });
          showToast(`It's a Match with ${target.displayName || "Member"}!`);
          return;
        }
      }
      showToast(action === "LIKE" ? `Liked ${target.displayName || "profile"} ❤️` : "Passed");
    } catch (err) {
      showToast(err?.message || "Could not record swipe.");
    }
  }

  function renderHeartsHub() {
    const container = $("hearts-content");
    if (!container) return;
    clearNode(container);
    const uid = state.user?.uid || "";
    const sub = hubState.heartsSubTab;

    if (sub === "discover") {
      const swipedIds = new Set(hubState.heartsSwipes.map((s) => s.toUserId));
      const candidates = hubState.heartsProfiles.filter((p) => (p.userId || p.id) !== uid && !swipedIds.has(p.userId || p.id));
      if (candidates.length === 0) {
        container.appendChild(el("div", "empty-state", "You have seen all nearby 18+ CIRCLE Hearts profiles for now. Check back soon!"));
        return;
      }
      const grid = el("div", "hub-grid-3");
      candidates.slice(0, 12).forEach((p) => {
        const card = el("div", "card hub-section-card");
        const photos = Array.isArray(p.photoUrls) ? p.photoUrls.filter(Boolean) : [];
        if (photos[0]) {
          const img = el("img", "hearts-card-photo");
          img.src = safeHttpsUrl(photos[0]) || "/assets/circle-logo.png";
          img.alt = p.displayName || "Hearts Profile";
          card.appendChild(img);
        }
        card.appendChild(el("div", "strong", `${p.displayName || "Member"}, ${Number(p.age || 18)}${p.verificationStatus === "VERIFIED" ? " ✓" : ""}`));
        card.appendChild(el("div", "tiny muted", p.approximateLocation || "Kenya"));
        if (p.bio) card.appendChild(el("p", "tiny muted", p.bio.slice(0, 120)));
        const actions = el("div", "hub-row-actions");
        const passBtn = el("button", "btn btn-ghost btn-xs", "✕ Pass");
        passBtn.type = "button";
        passBtn.addEventListener("click", () => handleHeartsSwipe({ ...p, userId: p.userId || p.id }, "PASS"));
        const likeBtn = el("button", "btn btn-primary btn-xs", "❤️ Like");
        likeBtn.type = "button";
        likeBtn.addEventListener("click", () => handleHeartsSwipe({ ...p, userId: p.userId || p.id }, "LIKE"));
        actions.appendChild(passBtn);
        actions.appendChild(likeBtn);
        card.appendChild(actions);
        grid.appendChild(card);
      });
      container.appendChild(grid);
    } else {
      if (hubState.heartsMatches.length === 0) {
        container.appendChild(el("div", "empty-state", "No matches yet. Swipe right on Discover to meet people on CIRCLE Hearts!"));
        return;
      }
      const stack = el("div", "hub-stack");
      hubState.heartsMatches.forEach((m) => {
        const otherName = m.userAId === uid ? (m.userBName || "Match") : (m.userAName || "Match");
        const row = el("div", "hub-row-card");
        const left = el("div");
        left.appendChild(el("div", "strong small", otherName));
        left.appendChild(el("div", "tiny muted", `Status: ${m.status || "LOCKED"} ${m.chatUnlocked ? "• Chat Open" : "• Unlock in Android/M-PESA"}`));
        row.appendChild(left);
        row.appendChild(el("span", m.chatUnlocked ? "chip chip-green" : "chip chip-gold", m.chatUnlocked ? "UNLOCKED" : "MATCHED"));
        stack.appendChild(row);
      });
      container.appendChild(stack);
    }
  }

  // ============================================================
  // D. PROFILE WALLET & MANUAL M-PESA WITHDRAWAL
  // ============================================================
  function renderProfileWallet() {
    const balEl = $("wallet-available-ksh");
    const resEl = $("wallet-reserved-ksh");
    const lifeEl = $("wallet-lifetime-ksh");
    const listEl = $("wallet-withdrawals-list");
    if (!balEl) return;

    const w = hubState.wallet || {};
    const avail = Number(w.availableBalanceKsh || 0);
    const reserved = Number(w.reservedBalanceKsh || 0);
    const lifetime = Number(w.lifetimeEarningsKsh || w.totalEarnedKsh || 0);
    balEl.textContent = `KSh ${avail.toLocaleString()}`;
    if (resEl) resEl.textContent = `Reserved: KSh ${reserved.toLocaleString()}`;
    if (lifeEl) lifeEl.textContent = `Lifetime Earned: KSh ${lifetime.toLocaleString()}`;

    if (listEl) {
      clearNode(listEl);
      if (hubState.myWithdrawals.length === 0) {
        listEl.appendChild(el("div", "tiny muted", "No withdrawal requests yet."));
      } else {
        hubState.myWithdrawals.slice(0, 6).forEach((wd) => {
          const row = el("div", "hub-row-card");
          row.appendChild(el("div", "tiny", `KSh ${Number(wd.amountKsh || 0)} → ${wd.maskedDestination || wd.destinationPhone || "M-PESA"}`));
          row.appendChild(el("span", wd.status === "COMPLETED" ? "chip chip-green" : "chip chip-gold", String(wd.status || "PENDING")));
          listEl.appendChild(row);
        });
      }
    }
  }

  async function handleWithdrawalSubmit(e) {
    e.preventDefault();
    const uid = state.user?.uid;
    if (!uid) return;
    const amountKsh = parseInt($("wallet-withdraw-amount").value, 10) || 0;
    const phone254 = normalizeKenyaPhone($("wallet-withdraw-phone").value.trim());
    const feedback = $("wallet-withdraw-feedback");

    if (amountKsh < 20 || amountKsh > 10000) {
      feedback.className = "alert alert-error";
      feedback.textContent = "Withdrawal amount must be between KSh 20 and KSh 10,000.";
      feedback.classList.remove("hidden");
      return;
    }
    if (!phone254) {
      feedback.className = "alert alert-error";
      feedback.textContent = "Enter a valid Kenyan M-PESA phone number (07XX or 01XX).";
      feedback.classList.remove("hidden");
      return;
    }

    const w = hubState.wallet || {};
    const avail = Number(w.availableBalanceKsh || 0);
    const withdrawable = Number(w.withdrawableBalanceKsh ?? avail);
    const reserved = Number(w.reservedBalanceKsh || 0);
    if (amountKsh > avail || amountKsh > withdrawable) {
      feedback.className = "alert alert-error";
      feedback.textContent = `Insufficient balance. Available: KSh ${avail}.`;
      feedback.classList.remove("hidden");
      return;
    }

    const btn = $("wallet-withdraw-btn");
    btn.disabled = true;
    try {
      const batch = writeBatch(db);
      const wdRef = doc(collection(db, "withdrawal_requests"));
      const ledgerRef = doc(collection(db, "wallet_ledger"));
      const auditRef = doc(collection(db, "payout_audit_logs"));
      const walletRef = doc(db, "user_wallets", uid);
      const masked = maskMpesaPhone(phone254);

      batch.update(walletRef, {
        availableBalanceKsh: avail - amountKsh,
        withdrawableBalanceKsh: Math.max(0, withdrawable - amountKsh),
        reservedBalanceKsh: reserved + amountKsh,
        withdrawalEligible: (avail - amountKsh) >= 20,
        updatedAt: serverTimestamp()
      });
      batch.set(wdRef, {
        userId: uid,
        userDisplayName: (state.profile?.displayName || state.user.displayName || "Member").slice(0, 60),
        userEmail: state.user.email || "",
        amountKsh,
        transactionFeeKsh: 0,
        totalDeductedKsh: amountKsh,
        currency: "KES",
        destinationType: "MPESA_PHONE",
        destinationPhone: phone254,
        maskedDestination: masked,
        payoutMode: "MANUAL_ADMIN",
        status: "PENDING_VERIFICATION",
        reservationState: "RESERVED",
        assignedAgentUid: "",
        claimedByUid: "",
        mpesaReceiptNumber: "",
        idempotencyKey: `web_wd_${uid}_${Date.now()}`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      batch.set(ledgerRef, {
        userId: uid,
        amountKsh,
        currency: "KES",
        transactionType: "RESERVATION_HOLD",
        direction: "RESERVE",
        status: "PROCESSING",
        relatedReferenceType: "WITHDRAWAL",
        relatedReferenceId: wdRef.id,
        description: `Manual M-PESA withdrawal to ${masked}`,
        createdAt: serverTimestamp()
      });
      batch.set(auditRef, {
        withdrawalId: wdRef.id,
        actorUid: uid,
        actorEmail: state.user.email || "",
        amountKsh,
        action: "REQUEST_SUBMITTED",
        note: `Requested on Web for ${masked}`,
        createdAt: serverTimestamp()
      });

      await batch.commit();
      $("wallet-withdraw-form").reset();
      feedback.className = "alert alert-success";
      feedback.textContent = `Withdrawal of KSh ${amountKsh} submitted! Admin will send to ${masked}.`;
      feedback.classList.remove("hidden");
    } catch (err) {
      feedback.className = "alert alert-error";
      feedback.textContent = err?.message || "Could not submit withdrawal.";
      feedback.classList.remove("hidden");
    } finally {
      btn.disabled = false;
    }
  }

  // ============================================================
  // E. WATCH PARTY (PC & iPhone ONLY — Simple Cam/Mic/Sync, NO Reactions!)
  // ============================================================
  function stopWatchLocalMedia() {
    if (hubState.watchLocalStream) {
      hubState.watchLocalStream.getTracks().forEach((t) => { try { t.stop(); } catch (_) {} });
      hubState.watchLocalStream = null;
    }
    hubState.watchCamOn = false;
    hubState.watchMicOn = false;
    const localVid = $("wp-local-video");
    if (localVid) {
      localVid.srcObject = null;
      localVid.classList.add("hidden");
    }
    updateWatchMediaButtons();
  }

  function updateWatchMediaButtons() {
    const camBtn = $("wp-toggle-cam");
    const flipBtn = $("wp-flip-cam");
    const micBtn = $("wp-toggle-mic");
    if (camBtn) {
      camBtn.textContent = hubState.watchCamOn ? "📷 Camera Off" : "📷 Camera On";
      camBtn.classList.toggle("btn-primary", hubState.watchCamOn);
      camBtn.classList.toggle("btn-ghost", !hubState.watchCamOn);
    }
    if (flipBtn) flipBtn.classList.toggle("hidden", !hubState.watchCamOn);
    if (micBtn) {
      micBtn.textContent = hubState.watchMicOn ? "🎤 Mic Off" : "🎤 Mic On";
      micBtn.classList.toggle("btn-green", hubState.watchMicOn);
      micBtn.classList.toggle("btn-ghost", !hubState.watchMicOn);
    }
  }

  async function refreshWatchUserMedia() {
    if (hubState.watchLocalStream) {
      hubState.watchLocalStream.getTracks().forEach((t) => { try { t.stop(); } catch (_) {} });
      hubState.watchLocalStream = null;
    }
    const localVid = $("wp-local-video");
    if (!hubState.watchCamOn && !hubState.watchMicOn) {
      if (localVid) { localVid.srcObject = null; localVid.classList.add("hidden"); }
      updateWatchMediaButtons();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: hubState.watchCamOn ? { facingMode: hubState.watchFacingMode } : false,
        audio: hubState.watchMicOn
      });
      hubState.watchLocalStream = stream;
      if (localVid) {
        if (hubState.watchCamOn) {
          localVid.srcObject = stream;
          localVid.classList.remove("hidden");
        } else {
          localVid.srcObject = null;
          localVid.classList.add("hidden");
        }
      }
      updateWatchMediaButtons();
    } catch (err) {
      hubState.watchCamOn = false;
      hubState.watchMicOn = false;
      updateWatchMediaButtons();
      showToast(err?.message || "Camera/Microphone permission denied.");
    }
  }

  async function openWatchPartyForMedia(media) {
    if (!media || !state.user) return;
    const modal = $("watch-party-modal");
    if (!modal) return;
    closeWatchParty();

    const uid = state.user.uid;
    $("wp-title").textContent = `Watch Party — ${media.title || "Movie"}`;
    $("wp-status").textContent = "Synced Watch Room • Simple Camera, Mic & Live Chat";
    const vid = $("wp-video");
    vid.src = media.mediaUrl || media.previewUrl || "";
    vid.poster = media.coverUrl || "";
    modal.classList.remove("hidden");

    // Try finding an active room the user belongs to for this media, or create one if owner/admin
    try {
      const existingSnap = await getDocs(
        query(collection(db, "playWatchRooms"), where("hostUserId", "==", uid), limit(10))
      );
      const match = existingSnap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .find((r) => r.status === "ACTIVE" && Array.isArray(r.paidMediaIds) && r.paidMediaIds.includes(media.id));

      let roomId = match?.id || "";
      if (!roomId && state.isAdmin) {
        const roomRef = doc(collection(db, "playWatchRooms"));
        await setDoc(roomRef, {
          hostUserId: uid,
          hostName: state.profile?.displayName || state.user.displayName || "Host",
          category: media.category === "SERIES" ? "SERIES" : "MOVIES",
          streamOnly: true,
          status: "ACTIVE",
          paidFriendSlots: 10,
          maxParticipants: 11,
          paidMediaIds: [media.id],
          invitedUserIds: [],
          activeParticipantIds: [uid],
          participantStates: {},
          isPlaying: false,
          positionMs: 0,
          playbackSpeed: 1,
          currentMediaIndex: 0,
          syncUpdatedAtMs: Date.now(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
        roomId = roomRef.id;
      }

      if (roomId) {
        attachWatchRoom(roomId);
      } else {
        $("wp-room-code-label").textContent = "Join an invited Watch Party room code below to sync with friends.";
      }
    } catch (_) {
      $("wp-room-code-label").textContent = "Enter a Watch Party Room ID below to sync with friends.";
    }
  }

  function showWatchChatToast(senderName, text) {
    const toastEl = $("wp-chat-toast");
    if (!toastEl || !text) return;
    toastEl.textContent = `💬 ${senderName || "Viewer"}: ${String(text).slice(0, 72)}`;
    toastEl.classList.remove("hidden");
    clearTimeout(hubState.watchChatToastTimer);
    hubState.watchChatToastTimer = setTimeout(() => {
      toastEl.classList.add("hidden");
    }, 1250);
  }

  function renderWatchOnlineInvites() {
    const bar = $("wp-online-invite-bar");
    const listEl = $("wp-online-list");
    const countEl = $("wp-online-count");
    if (!bar || !listEl) return;
    const room = hubState.watchRoom;
    const myUid = state.user?.uid || "";
    const isHost = Boolean(room && room.hostUserId === myUid);
    if (!isHost) {
      bar.classList.add("hidden");
      return;
    }
    bar.classList.remove("hidden");
    const onlineSet = state.onlineUserIds instanceof Set ? state.onlineUserIds : new Set();
    const invitedSet = new Set(Array.isArray(room.invitedUserIds) ? room.invitedUserIds : []);
    const profiles = (Array.isArray(state.allProfiles) ? state.allProfiles : [])
      .filter((p) => {
        const id = p.userId || p.id;
        return id && id !== myUid && onlineSet.has(id);
      })
      .slice(0, 20);
    if (countEl) countEl.textContent = `${profiles.length} online`;
    clearNode(listEl);
    if (profiles.length === 0) {
      listEl.appendChild(el("div", "tiny muted", "No other members online right now — share Room ID or wait for friends to come online."));
      return;
    }
    profiles.forEach((p) => {
      const targetUid = p.userId || p.id;
      const alreadyInvited = invitedSet.has(targetUid);
      const chip = el("button", `wp-online-chip${alreadyInvited ? " invited" : ""}`);
      chip.type = "button";
      chip.appendChild(el("span", "online-dot"));
      chip.appendChild(el("span", "", p.displayName || `@${p.username || "member"}`));
      chip.appendChild(el("span", "tiny muted", alreadyInvited ? "Invited ✓" : "+ Invite"));
      chip.disabled = alreadyInvited;
      chip.addEventListener("click", async () => {
        try {
          await updateDoc(doc(db, "playWatchRooms", room.id), {
            invitedUserIds: arrayUnion(targetUid),
            updatedAt: serverTimestamp()
          });
          await addDoc(collection(db, "notifications"), {
            recipientId: targetUid,
            actorId: myUid,
            actorUsername: state.profile?.username || "host",
            actorName: state.profile?.displayName || state.user?.displayName || "Host",
            type: "WATCH_PARTY_INVITE",
            title: "Watch Party Invite",
            body: `${state.profile?.displayName || "A friend"} invited you to a Watch Party room (${room.id})`,
            targetId: room.id,
            read: false,
            createdAt: serverTimestamp()
          }).catch(() => {});
          showToast(`Invited ${p.displayName || "member"} to Watch Party!`);
        } catch (err) {
          showToast(err?.message || "Could not send Watch Party invite.");
        }
      });
      listEl.appendChild(chip);
    });
  }

  function attachWatchRoom(roomId) {
    if (hubState.watchRoomUnsub) { try { hubState.watchRoomUnsub(); } catch (_) {} }
    if (hubState.watchChatUnsub) { try { hubState.watchChatUnsub(); } catch (_) {} }
    hubState.watchChatSeeded = false;
    hubState.watchLastMsgId = "";
    $("wp-room-code-label").textContent = `Room ID: ${roomId}`;

    hubState.watchRoomUnsub = onSnapshot(doc(db, "playWatchRooms", roomId), (snap) => {
      if (!snap.exists()) return;
      const room = { id: snap.id, ...snap.data() };
      hubState.watchRoom = room;
      const vid = $("wp-video");
      const isHost = room.hostUserId === state.user?.uid;
      $("wp-sync-now").textContent = isHost ? "📡 Broadcast Sync" : "🔄 Sync to Host";
      renderWatchOnlineInvites();
      if (!isHost && vid && Number.isFinite(room.positionMs)) {
        const targetSec = (Number(room.positionMs) + (room.isPlaying ? Math.max(0, Date.now() - Number(room.syncUpdatedAtMs || Date.now())) : 0)) / 1000;
        if (Math.abs((vid.currentTime || 0) - targetSec) > 1.8) {
          try { vid.currentTime = Math.max(0, targetSec); } catch (_) {}
        }
        if (room.isPlaying && vid.paused) vid.play().catch(() => {});
        if (!room.isPlaying && !vid.paused) vid.pause();
      }
    }, () => {});

    hubState.watchChatUnsub = onSnapshot(collection(db, "playWatchRooms", roomId, "messages"), (snap) => {
      const sorted = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .sort((a, b) => tsToMs(a.createdAt) - tsToMs(b.createdAt));
      hubState.watchMessages = sorted;
      const latestText = [...sorted].reverse().find((m) => String(m.type || "TEXT").toUpperCase() === "TEXT" && m.text);
      if (hubState.watchChatSeeded && latestText && latestText.id !== hubState.watchLastMsgId && latestText.senderId !== state.user?.uid) {
        showWatchChatToast(latestText.senderName || "Viewer", latestText.text);
      }
      hubState.watchLastMsgId = latestText ? latestText.id : "";
      hubState.watchChatSeeded = true;
      renderWatchChat();
    }, () => {});
  }

  function renderWatchChat() {
    const box = $("wp-chat-messages");
    if (!box) return;
    clearNode(box);
    hubState.watchMessages.forEach((m) => {
      const row = el("div", "comment-item");
      row.appendChild(el("div", "strong tiny", m.senderName || "Member"));
      row.appendChild(el("div", "small", m.text || ""));
      box.appendChild(row);
    });
    box.scrollTop = box.scrollHeight;
  }

  async function syncWatchRoomNow() {
    const room = hubState.watchRoom;
    const vid = $("wp-video");
    if (!room || !vid) {
      showToast("Join or start an active Watch Room first.");
      return;
    }
    const isHost = room.hostUserId === state.user?.uid;
    if (isHost) {
      try {
        await updateDoc(doc(db, "playWatchRooms", room.id), {
          isPlaying: !vid.paused,
          positionMs: Math.round((vid.currentTime || 0) * 1000),
          syncUpdatedAtMs: Date.now(),
          updatedAt: serverTimestamp()
        });
        showToast("Synced all viewers to your playback position!");
      } catch (err) {
        showToast(err?.message || "Could not sync room.");
      }
    } else {
      const targetSec = (Number(room.positionMs || 0) + (room.isPlaying ? Math.max(0, Date.now() - Number(room.syncUpdatedAtMs || Date.now())) : 0)) / 1000;
      try { vid.currentTime = Math.max(0, targetSec); } catch (_) {}
      if (room.isPlaying) vid.play().catch(() => {}); else vid.pause();
      showToast("Synced to Host!");
    }
  }

  async function sendWatchChatMessage(e) {
    e.preventDefault();
    const room = hubState.watchRoom;
    const input = $("wp-chat-input");
    const text = input.value.trim();
    if (!room || !text) return;
    try {
      await addDoc(collection(db, "playWatchRooms", room.id, "messages"), {
        senderId: state.user.uid,
        senderName: (state.profile?.displayName || state.user.displayName || "Member").slice(0, 40),
        type: "TEXT",
        text: text.slice(0, 380),
        audioUrl: "",
        createdAt: serverTimestamp()
      });
      input.value = "";
    } catch (err) {
      showToast(err?.message || "Could not send message.");
    }
  }

  function closeWatchParty() {
    if (hubState.watchRoomUnsub) { try { hubState.watchRoomUnsub(); } catch (_) {} hubState.watchRoomUnsub = null; }
    if (hubState.watchChatUnsub) { try { hubState.watchChatUnsub(); } catch (_) {} hubState.watchChatUnsub = null; }
    clearTimeout(hubState.watchChatToastTimer);
    $("wp-chat-toast")?.classList.add("hidden");
    $("wp-online-invite-bar")?.classList.add("hidden");
    hubState.watchRoom = null;
    hubState.watchChatSeeded = false;
    hubState.watchLastMsgId = "";
    stopWatchLocalMedia();
    const vid = $("wp-video");
    if (vid) { try { vid.pause(); vid.removeAttribute("src"); } catch (_) {} }
    const modal = $("watch-party-modal");
    if (modal) modal.classList.add("hidden");
  }

  // ============================================================
  // BIND ALL EVENTS
  // ============================================================
  function bindEvents() {
    $("gaming-subtabs")?.addEventListener("click", (e) => {
      const btn = e.target.closest(".pill");
      if (!btn) return;
      hubState.gamingSubTab = btn.dataset.sub || "matches";
      document.querySelectorAll("#gaming-subtabs .pill").forEach((p) => p.classList.toggle("active", p === btn));
      renderGamingHub();
    });

    $("business-subtabs")?.addEventListener("click", (e) => {
      const btn = e.target.closest(".pill");
      if (!btn) return;
      hubState.businessSubTab = btn.dataset.sub || "shops";
      document.querySelectorAll("#business-subtabs .pill").forEach((p) => p.classList.toggle("active", p === btn));
      renderBusinessHub();
    });

    $("hearts-subtabs")?.addEventListener("click", (e) => {
      const btn = e.target.closest(".pill");
      if (!btn) return;
      hubState.heartsSubTab = btn.dataset.sub || "discover";
      document.querySelectorAll("#hearts-subtabs .pill").forEach((p) => p.classList.toggle("active", p === btn));
      renderHeartsHub();
    });

    $("btn-open-biz-create-modal")?.addEventListener("click", () => $("biz-create-modal")?.classList.remove("hidden"));
    $("biz-create-close")?.addEventListener("click", () => $("biz-create-modal")?.classList.add("hidden"));
    $("biz-create-form")?.addEventListener("submit", handleCreateBusiness);

    $("btn-open-biz-item-modal")?.addEventListener("click", () => $("biz-item-modal")?.classList.remove("hidden"));
    $("biz-item-close")?.addEventListener("click", () => $("biz-item-modal")?.classList.add("hidden"));
    $("biz-item-form")?.addEventListener("submit", handleAddBusinessListing);

    $("wallet-withdraw-form")?.addEventListener("submit", handleWithdrawalSubmit);

    // Watch Party controls (simple Camera On/Off, Flip Front/Back, Mic On/Off, Sync)
    $("wp-close-btn")?.addEventListener("click", closeWatchParty);
    $("wp-sync-now")?.addEventListener("click", syncWatchRoomNow);
    $("wp-chat-form")?.addEventListener("submit", sendWatchChatMessage);
    $("wp-join-room-form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const id = $("wp-join-room-id").value.trim();
      if (id) attachWatchRoom(id);
    });
    $("wp-toggle-cam")?.addEventListener("click", () => {
      hubState.watchCamOn = !hubState.watchCamOn;
      refreshWatchUserMedia();
    });
    $("wp-flip-cam")?.addEventListener("click", () => {
      hubState.watchFacingMode = hubState.watchFacingMode === "user" ? "environment" : "user";
      refreshWatchUserMedia();
    });
    $("wp-toggle-mic")?.addEventListener("click", () => {
      hubState.watchMicOn = !hubState.watchMicOn;
      refreshWatchUserMedia();
    });
    const seekWatchVideo = (deltaSec) => {
      const vid = $("wp-video");
      if (!vid) return;
      const dur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : Infinity;
      try { vid.currentTime = Math.max(0, Math.min(dur, (vid.currentTime || 0) + deltaSec)); } catch (_) {}
      showToast(deltaSec > 0 ? `Forwarded +${deltaSec}s` : `Rewound ${deltaSec}s`);
      if (hubState.watchRoom && hubState.watchRoom.hostUserId === state.user?.uid) {
        syncWatchRoomNow();
      }
    };
    $("wp-rewind-10")?.addEventListener("click", () => seekWatchVideo(-10));
    $("wp-forward-10")?.addEventListener("click", () => seekWatchVideo(10));
    $("wp-forward-30")?.addEventListener("click", () => seekWatchVideo(30));
    $("wp-play-pause")?.addEventListener("click", () => {
      const vid = $("wp-video");
      if (!vid) return;
      if (vid.paused) vid.play().catch(() => {}); else vid.pause();
      if (hubState.watchRoom && hubState.watchRoom.hostUserId === state.user?.uid) {
        syncWatchRoomNow();
      }
    });
  }

  return {
    bindEvents,
    subscribeAll,
    cleanup,
    openWatchPartyForMedia,
    closeWatchParty,
    renderWatchOnlineInvites,
    renderGamingHub,
    renderBusinessHub,
    renderHeartsHub,
    renderProfileWallet
  };
}
