// 1:1 Android AdminConsoleScreen 13-Tab Renderer for PC & iPhone
// Strictly uses safe DOM creation (el / textContent) — zero innerHTML.

function statusBadgeClass(status) {
  const s = String(status || "").toUpperCase();
  if (["VERIFIED", "APPROVED", "COMPLETED", "ACTIVE", "RESOLVED", "OPEN", "DONE", "PAID"].includes(s)) return "adm-chip adm-chip-green";
  if (["PENDING", "PENDING_VERIFICATION", "PROCESSING", "UNDER_REVIEW", "DISPUTED", "IN_REVIEW", "CHANGES_REQUESTED", "NEW", "LIVE"].includes(s)) return "adm-chip adm-chip-gold";
  if (["REJECTED", "CANCELLED", "SUSPENDED", "HIDDEN", "FAILED", "DISMISSED"].includes(s)) return "adm-chip adm-chip-red";
  return "adm-chip adm-chip-violet";
}

function fmtKsh(n) {
  return `KSh ${Math.round(Number(n || 0)).toLocaleString()}`;
}

function buildSectionCard(el, title, subtitle) {
  const card = el("div", "adm-card");
  const head = el("div", "adm-card-head");
  head.appendChild(el("h3", "adm-card-title", title));
  if (subtitle) head.appendChild(el("p", "adm-card-sub", subtitle));
  card.appendChild(head);
  return card;
}

function buildRowCard(el, title, metaLines, badgeText, actionsList) {
  const row = el("div", "adm-row");
  const left = el("div", "adm-row-main");
  const topLine = el("div", "adm-row-top");
  topLine.appendChild(el("strong", "adm-row-title", title));
  if (badgeText) topLine.appendChild(el("span", statusBadgeClass(badgeText), String(badgeText)));
  left.appendChild(topLine);
  (metaLines || []).filter(Boolean).forEach((line) => {
    left.appendChild(el("div", "adm-row-meta", line));
  });
  row.appendChild(left);
  if (actionsList && actionsList.length > 0) {
    const act = el("div", "adm-row-actions");
    actionsList.forEach((node) => { if (node) act.appendChild(node); });
    row.appendChild(act);
  }
  return row;
}

function mkBtn(el, cls, label, onClick) {
  const b = el("button", cls, label);
  b.type = "button";
  b.addEventListener("click", onClick);
  return b;
}

// ============================================================
// OFFICIAL CIRCLE LAUNCH POSTER CANVAS RENDERER (TAB 3)
// ============================================================
function renderLaunchPosterCanvas(canvas, portalUrl) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const W = canvas.width;
  const H = canvas.height;

  // Background royal dark obsidian-violet gradient
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, "#0A0B14");
  grad.addColorStop(0.5, "#1E123B");
  grad.addColorStop(1, "#0D081D");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Luminous radial glows
  const g1 = ctx.createRadialGradient(W * 0.2, H * 0.16, 10, W * 0.2, H * 0.16, 360);
  g1.addColorStop(0, "rgba(217, 70, 239, 0.36)");
  g1.addColorStop(1, "rgba(217, 70, 239, 0)");
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, W, H);

  const g2 = ctx.createRadialGradient(W * 0.85, H * 0.78, 10, W * 0.85, H * 0.78, 380);
  g2.addColorStop(0, "rgba(255, 193, 7, 0.28)");
  g2.addColorStop(1, "rgba(255, 193, 7, 0)");
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, W, H);

  // Gold outer frame
  ctx.strokeStyle = "rgba(255, 193, 7, 0.55)";
  ctx.lineWidth = 4;
  ctx.strokeRect(36, 36, W - 72, H - 72);

  // Top badge
  ctx.fillStyle = "rgba(255, 193, 7, 0.16)";
  ctx.fillRect(W / 2 - 210, 72, 420, 44);
  ctx.fillStyle = "#FFC107";
  ctx.font = "bold 22px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("OFFICIAL KENYAN ALL-IN-ONE APP", W / 2, 102);

  // Brand title
  ctx.fillStyle = "#FFFFFF";
  ctx.font = "900 92px system-ui, -apple-system, sans-serif";
  ctx.fillText("CIRCLE", W / 2, 310);

  ctx.fillStyle = "#CBB2FF";
  ctx.font = "700 28px system-ui, -apple-system, sans-serif";
  ctx.fillText("Connect • Create • Play • Earn • Grow", W / 2, 358);

  // Feature pills (2x3)
  const features = [
    "🎬 CIRCLE Play (KSh 5 Movies)",
    "🎞️ Vertical Reels Studio",
    "🎮 Gaming Hub & Clubs",
    "❤️ CIRCLE Hearts (18+)",
    "🏪 Local Business & Help",
    "💬 Messages & Voice Notes"
  ];
  ctx.font = "bold 24px system-ui, -apple-system, sans-serif";
  features.forEach((feat, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const bx = 76 + col * 474;
    const by = 415 + row * 78;
    ctx.fillStyle = "rgba(255,255,255,0.08)";
    ctx.fillRect(bx, by, 454, 58);
    ctx.strokeStyle = "rgba(203,178,255,0.35)";
    ctx.lineWidth = 2;
    ctx.strokeRect(bx, by, 454, 58);
    ctx.fillStyle = "#F8FAFC";
    ctx.textAlign = "left";
    ctx.fillText(feat, bx + 22, by + 37);
  });

  // Platforms row
  ctx.textAlign = "center";
  ctx.fillStyle = "#34D399";
  ctx.font = "bold 26px system-ui, -apple-system, sans-serif";
  ctx.fillText("📱 Android Phone   •   📺 Android TV   •   🍎 iPhone   •   💻 PC & Mac", W / 2, 706);

  // QR Container Box
  const qrSize = 310;
  const qrX = (W - qrSize) / 2;
  const qrY = 748;
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(qrX - 18, qrY - 18, qrSize + 36, qrSize + 36);

  // Draw official logo at top center
  const logoImg = new Image();
  logoImg.crossOrigin = "anonymous";
  logoImg.onload = () => {
    ctx.save();
    ctx.beginPath();
    ctx.arc(W / 2, 186, 56, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(logoImg, W / 2 - 56, 130, 112, 112);
    ctx.restore();
    ctx.strokeStyle = "#FFC107";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(W / 2, 186, 58, 0, Math.PI * 2);
    ctx.stroke();
  };
  logoImg.src = "/assets/circle-logo-192.png";

  // Draw QR code image for universal link
  const qrImg = new Image();
  qrImg.crossOrigin = "anonymous";
  qrImg.onload = () => {
    ctx.drawImage(qrImg, qrX, qrY, qrSize, qrSize);
  };
  qrImg.onerror = () => {
    ctx.fillStyle = "#0A0B14";
    ctx.font = "bold 24px system-ui, sans-serif";
    ctx.fillText("SCAN OR VISIT LINK BELOW", W / 2, qrY + qrSize / 2);
  };
  qrImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=320x320&margin=4&data=${encodeURIComponent(portalUrl)}`;

  // Bottom Callout
  ctx.fillStyle = "#FFC107";
  ctx.font = "900 32px system-ui, -apple-system, sans-serif";
  ctx.fillText("SCAN TO GET CIRCLE FREE", W / 2, 1146);

  ctx.fillStyle = "#FFFFFF";
  ctx.font = "bold 28px ui-monospace, Menlo, monospace";
  ctx.fillText(portalUrl.replace(/^https?:\/\//, ""), W / 2, 1196);

  ctx.fillStyle = "#94A3B8";
  ctx.font = "600 22px system-ui, -apple-system, sans-serif";
  ctx.fillText("By Circlora Technologies Kenya • Support: 0743840105", W / 2, 1264);
}

// ============================================================
// MAIN 13-TAB RENDERER ENTRY POINT
// ============================================================
export function renderAdminActiveTab(container, deps) {
  const { adminState, state, el, actions, tsToMs, formatTimeAgo, showToast } = deps;
  const sub = adminState.subTab || "overview";

  // Pre-compute live KPIs and Treasury split (exact Android AdminConsoleScreen logic)
  const pendingWd = adminState.withdrawals.filter((w) => w.status === "PENDING_VERIFICATION" || w.status === "PROCESSING");
  const pendingWdKsh = pendingWd.reduce((s, w) => s + Number(w.amountKsh || 0), 0);
  const completedWdKsh = adminState.withdrawals
    .filter((w) => w.status === "COMPLETED")
    .reduce((s, w) => s + Number(w.amountKsh || 0), 0);

  const usersTillKsh = adminState.wallets.reduce(
    (s, w) => s + Number(w.availableBalanceKsh || 0) + Number(w.reservedBalanceKsh || 0),
    0
  );
  const grossPaymentsKsh = adminState.payments
    .filter((p) => ["COMPLETED", "VERIFIED", "PAID", "SUCCESS"].includes(String(p.status || "").toUpperCase()))
    .reduce((s, p) => s + Number(p.amountKsh || 0), 0);
  const settledToBankKsh = adminState.bankSettlements.reduce((s, b) => s + Number(b.amountKsh || 0), 0);
  const circleRevenueEstimate = Math.max(0, grossPaymentsKsh - usersTillKsh - completedWdKsh);
  const circleMoneyInBank = Math.max(0, circleRevenueEstimate - settledToBankKsh);

  const openPostRep = adminState.postReports.filter((r) => isReportOpen(r));
  const openBizRep = adminState.businessReports.filter((r) => isReportOpen(r));
  const openAdRep = adminState.adReports.filter((r) => isReportOpen(r));
  const openHeartsRep = adminState.heartsReports.filter((r) => isReportOpen(r));
  const openMsgRep = adminState.messageReports.filter((r) => isReportOpen(r));
  const openProfileRep = adminState.profileReports.filter((r) => isReportOpen(r));
  const pendingBizVer = adminState.businessVerifications.filter((v) => isPendingStatus(v.status));
  const pendingHelpVer = adminState.houseHelpVerifications.filter((v) => isPendingStatus(v.status));
  const pendingPlayReq = adminState.playContentRequests.filter((r) => isPendingStatus(r.status));
  const pendingAds = adminState.adCampaigns.filter((c) => isPendingStatus(c.status));
  const disputedMatches = adminState.friendlyMatches.filter((m) => String(m.status || "").toUpperCase() === "DISPUTED");
  const unreadSuggestions = adminState.suggestions.filter((s) => !s.read && String(s.status || "NEW").toUpperCase() === "NEW");
  const pendingDeletions = adminState.deletionRequests.filter((d) => isPendingStatus(d.status));

  // ------------------------------------------------------------
  // 1. OVERVIEW TAB
  // ------------------------------------------------------------
  if (sub === "overview") {
    const kpiGrid = el("div", "adm-kpi-grid");
    [
      ["Members", String(adminState.profiles.length), "adm-accent-violet", "users"],
      ["CIRCLE Play", String(adminState.playMedia.length || state.mediaItems.length), "adm-accent-cyan", "play"],
      ["Posts & Reels", `${adminState.posts.length} / ${adminState.reels.length}`, "adm-accent-pink", "posts"],
      ["Businesses", String(adminState.businesses.length), "adm-accent-gold", "business"],
      ["Pending Payouts", `${pendingWd.length} (${fmtKsh(pendingWdKsh)})`, "adm-accent-green", "financial"],
      ["Users' Till Money", fmtKsh(usersTillKsh), "adm-accent-cyan", "financial"],
      ["CIRCLE Bank Money", fmtKsh(circleMoneyInBank), "adm-accent-gold", "financial"],
      ["Open Queue Items", String(
        openPostRep.length + openBizRep.length + openAdRep.length + openHeartsRep.length +
        openMsgRep.length + openProfileRep.length + pendingBizVer.length + pendingHelpVer.length +
        pendingPlayReq.length + pendingAds.length + disputedMatches.length + pendingDeletions.length
      ), "adm-accent-red", "users"]
    ].forEach(([label, value, cls, jumpTab]) => {
      const box = el("button", `adm-kpi-box ${cls}`);
      box.type = "button";
      box.appendChild(el("strong", "", value));
      box.appendChild(el("span", "", label));
      box.addEventListener("click", () => actions.jumpToTab(jumpTab));
      kpiGrid.appendChild(box);
    });
    container.appendChild(kpiGrid);

    const queueCard = buildSectionCard(
      el,
      "Live Action Queues Across CIRCLE",
      "Click any queue to jump straight to that management tab — identical to Android Admin Console."
    );
    const qStack = el("div", "adm-stack");
    [
      ["Manual M-PESA Withdrawals Pending", `${pendingWd.length} request(s) • ${fmtKsh(pendingWdKsh)}`, "financial", pendingWd.length],
      ["Business & House Help Verifications", `${pendingBizVer.length} business • ${pendingHelpVer.length} house help`, "business", pendingBizVer.length + pendingHelpVer.length],
      ["CIRCLE Play Content Requests", `${pendingPlayReq.length} pending upload approval(s)`, "play", pendingPlayReq.length],
      ["Ad Campaigns Pending Review", `${pendingAds.length} campaign(s) • ${openAdRep.length} report(s)`, "ads", pendingAds.length + openAdRep.length],
      ["Gaming Disputes", `${disputedMatches.length} disputed friendly match(es)`, "gaming", disputedMatches.length],
      ["Unread User Suggestions & Message Reports", `${unreadSuggestions.length} new suggestion(s) • ${openMsgRep.length} report(s)`, "messages", unreadSuggestions.length + openMsgRep.length],
      ["Account Deletions & Safety Reports", `${pendingDeletions.length} deletion(s) • ${openProfileRep.length + openPostRep.length + openHeartsRep.length} report(s)`, "users", pendingDeletions.length + openProfileRep.length]
    ].forEach(([title, subTxt, tabKey, count]) => {
      qStack.appendChild(
        buildRowCard(
          el,
          title,
          [subTxt],
          count > 0 ? `${count} PENDING` : "CLEAR",
          [mkBtn(el, "btn btn-soft btn-xs", "Open →", () => actions.jumpToTab(tabKey))]
        )
      );
    });
    queueCard.appendChild(qStack);
    container.appendChild(queueCard);
    return;
  }

  // ------------------------------------------------------------
  // 2. APP UPDATES & BROADCASTS TAB (forms live in #admin-release-panel + history below)
  // ------------------------------------------------------------
  if (sub === "broadcasts") {
    const histCard = buildSectionCard(
      el,
      `Published Announcements & App Updates (${adminState.announcements.length})`,
      "All broadcasts sent to Android Phone, Android TV, iPhone & PC."
    );
    if (adminState.announcements.length === 0) {
      histCard.appendChild(el("div", "empty-state", "No announcements published yet."));
    } else {
      const stack = el("div", "adm-stack");
      adminState.announcements.slice(0, 30).forEach((ann) => {
        stack.appendChild(
          buildRowCard(
            el,
            ann.title || "Official CIRCLE Notice",
            [
              ann.message || "",
              `${ann.type || ann.announcementType || "BROADCAST"} • ${ann.versionName ? `v${ann.versionName} • ` : ""}${formatTimeAgo(tsToMs(ann.createdAt))}`
            ],
            ann.active === false ? "INACTIVE" : "LIVE",
            [
              mkBtn(el, "btn btn-danger btn-xs", "Delete", () => actions.deleteDocByPath("app_announcements", ann.id, "Announcement deleted."))
            ]
          )
        );
      });
      histCard.appendChild(stack);
    }
    container.appendChild(histCard);
    return;
  }

  // ------------------------------------------------------------
  // 3. APP POSTER TAB (Exact Android AdminPosterTab.kt)
  // ------------------------------------------------------------
  if (sub === "poster") {
    const portalUrl = (state.publicRelease?.websiteUrl && state.publicRelease.websiteUrl.startsWith("https://"))
      ? state.publicRelease.websiteUrl
      : "https://circle-kenya-money-2026.web.app";

    const card = buildSectionCard(
      el,
      "Official CIRCLE Launch Poster & QR Code",
      "Download this high-resolution poster to share on WhatsApp, Instagram, X, or print — the QR points to your universal all-devices portal."
    );
    const wrap = el("div", "adm-poster-wrap");
    const canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 1350;
    canvas.className = "adm-poster-canvas";
    wrap.appendChild(canvas);

    const btnRow = el("div", "adm-row-actions");
    btnRow.style.justifyContent = "center";
    btnRow.style.marginTop = "14px";
    btnRow.appendChild(
      mkBtn(el, "btn btn-gold", "⬇ Download Poster (PNG)", () => {
        try {
          const url = canvas.toDataURL("image/png");
          const a = document.createElement("a");
          a.href = url;
          a.download = "CIRCLE-Official-Launch-Poster.png";
          document.body.appendChild(a);
          a.click();
          a.remove();
          showToast("CIRCLE Launch Poster downloaded!");
        } catch (_) {
          showToast("Right-click the poster and choose Save Image As.");
        }
      })
    );
    btnRow.appendChild(
      mkBtn(el, "btn btn-soft", "📋 Copy Universal Link", async () => {
        try {
          await navigator.clipboard.writeText(portalUrl);
          showToast("Universal portal link copied!");
        } catch (_) {
          showToast(portalUrl);
        }
      })
    );
    wrap.appendChild(btnRow);
    card.appendChild(wrap);
    container.appendChild(card);

    renderLaunchPosterCanvas(canvas, portalUrl);
    return;
  }

  // ------------------------------------------------------------
  // 4. POSTS & STORIES TAB
  // ------------------------------------------------------------
  if (sub === "posts") {
    const repCard = buildSectionCard(el, `Post Reports (${openPostRep.length} open / ${adminState.postReports.length} total)`, "Review and resolve community post reports.");
    if (adminState.postReports.length === 0) {
      repCard.appendChild(el("div", "empty-state", "No post reports."));
    } else {
      const stack = el("div", "adm-stack");
      adminState.postReports.slice(0, 30).forEach((r) => {
        stack.appendChild(
          buildRowCard(
            el,
            r.reason || r.category || "Post Report",
            [r.details || r.description || `Post ID: ${r.postId || r.targetId || "—"}`, formatTimeAgo(tsToMs(r.createdAt))],
            r.status || "OPEN",
            isReportOpen(r)
              ? [
                  mkBtn(el, "btn btn-green btn-xs", "Resolve", () => actions.updateReportStatus("postReports", r.id, "RESOLVED")),
                  mkBtn(el, "btn btn-ghost btn-xs", "Dismiss", () => actions.updateReportStatus("postReports", r.id, "DISMISSED")),
                  r.postId ? mkBtn(el, "btn btn-danger btn-xs", "Delete Post", () => actions.deleteDocByPath("posts", r.postId, "Reported post removed.")) : null
                ]
              : []
          )
        );
      });
      repCard.appendChild(stack);
    }
    container.appendChild(repCard);

    const postsCard = buildSectionCard(el, `Recent Posts (${adminState.posts.length})`, "Moderate or remove any post across CIRCLE.");
    if (adminState.posts.length === 0) {
      postsCard.appendChild(el("div", "empty-state", "No posts yet."));
    } else {
      const stack = el("div", "adm-stack");
      adminState.posts.slice(0, 30).forEach((p) => {
        stack.appendChild(
          buildRowCard(
            el,
            `${p.authorName || p.displayName || p.username || "Member"}`,
            [
              (p.text || p.content || p.caption || "[Media post]").slice(0, 180),
              `${p.audience || "PUBLIC"} • ${Number(p.likesCount || 0)} likes • ${formatTimeAgo(tsToMs(p.createdAt))}`
            ],
            p.mediaType || "POST",
            [mkBtn(el, "btn btn-danger btn-xs", "Delete", () => actions.deleteDocByPath("posts", p.id, "Post deleted."))]
          )
        );
      });
      postsCard.appendChild(stack);
    }
    container.appendChild(postsCard);

    const storiesCard = buildSectionCard(el, `Active Stories (${adminState.stories.length})`, "Moderate 24-hour user stories.");
    if (adminState.stories.length === 0) {
      storiesCard.appendChild(el("div", "empty-state", "No active stories."));
    } else {
      const stack = el("div", "adm-stack");
      adminState.stories.slice(0, 25).forEach((st) => {
        stack.appendChild(
          buildRowCard(
            el,
            st.authorName || st.username || "Member Story",
            [st.caption || st.text || st.mediaType || "Story", formatTimeAgo(tsToMs(st.createdAt))],
            "STORY",
            [mkBtn(el, "btn btn-danger btn-xs", "Delete", () => actions.deleteDocByPath("stories", st.id, "Story deleted."))]
          )
        );
      });
      storiesCard.appendChild(stack);
    }
    container.appendChild(storiesCard);
    return;
  }

  // ------------------------------------------------------------
  // 5. REELS TAB
  // ------------------------------------------------------------
  if (sub === "reels") {
    const card = buildSectionCard(el, `CIRCLE Reels Moderation (${adminState.reels.length})`, "Review published short videos, photo reels, and text reels.");
    if (adminState.reels.length === 0) {
      card.appendChild(el("div", "empty-state", "No reels published yet."));
    } else {
      const stack = el("div", "adm-stack");
      adminState.reels.slice(0, 40).forEach((r) => {
        stack.appendChild(
          buildRowCard(
            el,
            `${r.creatorName || r.authorName || r.username || "Creator"} — ${r.reelType || "VIDEO"}`,
            [
              (r.caption || r.textContent || "No caption").slice(0, 160),
              `${Number(r.likesCount || 0)} likes • ${Number(r.viewsCount || 0)} views • ${r.privacy || "PUBLIC"} • ${formatTimeAgo(tsToMs(r.createdAt))}`
            ],
            r.reelType || "REEL",
            [mkBtn(el, "btn btn-danger btn-xs", "Delete Reel", () => actions.deleteDocByPath("playReels", r.id, "Reel deleted."))]
          )
        );
      });
      card.appendChild(stack);
    }
    container.appendChild(card);
    return;
  }

  // ------------------------------------------------------------
  // 6. CIRCLE PLAY TAB
  // ------------------------------------------------------------
  if (sub === "play") {
    const reqCard = buildSectionCard(el, `CIRCLE Play Content Requests (${pendingPlayReq.length} pending)`, "Approve or reject creator content requests.");
    if (adminState.playContentRequests.length === 0) {
      reqCard.appendChild(el("div", "empty-state", "No pending CIRCLE Play content requests."));
    } else {
      const stack = el("div", "adm-stack");
      adminState.playContentRequests.slice(0, 30).forEach((req) => {
        const isPend = isPendingStatus(req.status);
        stack.appendChild(
          buildRowCard(
            el,
            req.title || req.mediaTitle || "Content Request",
            [
              `${req.category || "MEDIA"} • Requested by ${req.creatorName || req.userEmail || req.userId || "User"}`,
              req.description || req.notes || ""
            ],
            req.status || "PENDING",
            isPend
              ? [
                  mkBtn(el, "btn btn-green btn-xs", "Approve", () => actions.updateDocFields("playContentRequests", req.id, { status: "APPROVED" }, "Request approved.")),
                  mkBtn(el, "btn btn-danger btn-xs", "Reject", () => actions.updateDocFields("playContentRequests", req.id, { status: "REJECTED" }, "Request rejected."))
                ]
              : []
          )
        );
      });
      reqCard.appendChild(stack);
    }
    container.appendChild(reqCard);

    const catCard = buildSectionCard(el, `CIRCLE Play Catalog (${adminState.playMedia.length})`, "Manage all Movies, Series, Episodes, Casual Videos, Songs & Podcasts.");
    const searchInput = el("input", "input adm-search");
    searchInput.type = "search";
    searchInput.placeholder = "Filter titles by name or category…";
    searchInput.value = adminState.playFilter || "";
    const listWrap = el("div", "adm-stack");

    const drawList = () => {
      listWrap.textContent = "";
      const q = (adminState.playFilter || "").trim().toLowerCase();
      const filtered = adminState.playMedia.filter((m) =>
        !q ||
        String(m.title || "").toLowerCase().includes(q) ||
        String(m.category || "").toLowerCase().includes(q) ||
        String(m.genre || "").toLowerCase().includes(q)
      );
      if (filtered.length === 0) {
        listWrap.appendChild(el("div", "empty-state", "No CIRCLE Play titles match."));
        return;
      }
      filtered.slice(0, 50).forEach((m) => {
        listWrap.appendChild(
          buildRowCard(
            el,
            m.title || "Untitled",
            [
              `${m.category || "MEDIA"}${m.isSeriesContainer ? " (Series Show)" : ""} • ${m.genre || "General"} ${m.releaseYear ? `(${m.releaseYear})` : ""}`,
              `${m.paid || m.category === "MOVIES" ? "KSh 5 / Premium" : "FREE"} • ${formatTimeAgo(tsToMs(m.createdAt))}`
            ],
            m.category || "PLAY",
            [mkBtn(el, "btn btn-danger btn-xs", "Delete", () => actions.deleteDocByPath("playMedia", m.id, "Title deleted from CIRCLE Play."))]
          )
        );
      });
    };
    searchInput.addEventListener("input", () => {
      adminState.playFilter = searchInput.value;
      drawList();
    });
    catCard.appendChild(searchInput);
    catCard.appendChild(listWrap);
    drawList();
    container.appendChild(catCard);
    return;
  }

  // ------------------------------------------------------------
  // 7. BUSINESS & HOUSE HELP TAB
  // ------------------------------------------------------------
  if (sub === "business") {
    const verCard = buildSectionCard(
      el,
      `Business & House Help Verifications (${pendingBizVer.length + pendingHelpVer.length} pending)`,
      "Review submitted verification documents and approve or reject merchants & 18+ House Help workers."
    );
    const allVers = [
      ...adminState.businessVerifications.map((v) => ({ ...v, _kind: "BUSINESS" })),
      ...adminState.houseHelpVerifications.map((v) => ({ ...v, _kind: "HOUSE_HELP" }))
    ].sort((a, b) => tsToMs(b.createdAt) - tsToMs(a.createdAt));

    if (allVers.length === 0) {
      verCard.appendChild(el("div", "empty-state", "No verification submissions yet."));
    } else {
      const stack = el("div", "adm-stack");
      allVers.slice(0, 30).forEach((v) => {
        const isPend = isPendingStatus(v.status);
        const docUrl = v.documentUrl || v.idDocumentUrl || v.permitUrl || "";
        const acts = [];
        if (docUrl && docUrl.startsWith("https://")) {
          const link = el("a", "btn btn-ghost btn-xs", "View Doc ↗");
          link.href = docUrl;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          acts.push(link);
        }
        if (isPend) {
          acts.push(mkBtn(el, "btn btn-green btn-xs", "Approve ✓", () => actions.decideVerification(v, "APPROVED")));
          acts.push(mkBtn(el, "btn btn-danger btn-xs", "Reject", () => actions.decideVerification(v, "REJECTED")));
        }
        stack.appendChild(
          buildRowCard(
            el,
            `[${v._kind}] ${v.businessName || v.fullName || v.applicantName || v.id}`,
            [
              `${v.ownerEmail || v.phone || v.userId || ""} • ${formatTimeAgo(tsToMs(v.createdAt))}`,
              v.notes || v.location || ""
            ],
            v.status || "PENDING",
            acts
          )
        );
      });
      verCard.appendChild(stack);
    }
    container.appendChild(verCard);

    // Add Business Category form (matches Android)
    const addCatCard = buildSectionCard(el, "Add Business Category", "Add a new category to CIRCLE Business marketplace.");
    const catForm = el("form", "adm-inline-form");
    const catName = el("input", "input");
    catName.placeholder = "Category name (e.g. Electronics, Salon)";
    catName.required = true;
    const catType = el("select", "select");
    [["SHOP", "Shop / Retail"], ["SERVICES", "Services"], ["FOOD_CATERING", "Food & Catering"]].forEach(([val, lbl]) => {
      const opt = el("option", "", lbl);
      opt.value = val;
      catType.appendChild(opt);
    });
    const catBtn = el("button", "btn btn-gold btn-sm", "＋ Add Category");
    catBtn.type = "submit";
    catForm.appendChild(catName);
    catForm.appendChild(catType);
    catForm.appendChild(catBtn);
    catForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!catName.value.trim()) return;
      await actions.addBusinessCategory(catName.value.trim(), catType.value);
      catName.value = "";
    });
    addCatCard.appendChild(catForm);
    container.appendChild(addCatCard);

    // Business Directory
    const bizCard = buildSectionCard(el, `Registered Businesses (${adminState.businesses.length})`, "Verify, suspend, or restore businesses.");
    if (adminState.businesses.length === 0) {
      bizCard.appendChild(el("div", "empty-state", "No businesses registered yet."));
    } else {
      const stack = el("div", "adm-stack");
      adminState.businesses.slice(0, 40).forEach((b) => {
        const acts = [];
        if (b.verificationStatus !== "VERIFIED") {
          acts.push(mkBtn(el, "btn btn-green btn-xs", "Verify ✓", () => actions.updateDocFields("businesses", b.id, { verificationStatus: "VERIFIED" }, `${b.name} verified.`)));
        }
        if (b.suspended) {
          acts.push(mkBtn(el, "btn btn-soft btn-xs", "Restore", () => actions.updateDocFields("businesses", b.id, { suspended: false }, `${b.name} restored.`)));
        } else {
          acts.push(mkBtn(el, "btn btn-danger btn-xs", "Suspend", () => actions.updateDocFields("businesses", b.id, { suspended: true }, `${b.name} suspended.`)));
        }
        stack.appendChild(
          buildRowCard(
            el,
            `${b.name || "Business"} (${b.category || "SHOP"})`,
            [`${b.location || "Kenya"} • ${b.ownerEmail || b.ownerId || ""}`, formatTimeAgo(tsToMs(b.createdAt))],
            b.suspended ? "SUSPENDED" : (b.verificationStatus || "UNVERIFIED"),
            acts
          )
        );
      });
      bizCard.appendChild(stack);
    }
    container.appendChild(bizCard);

    // Business Reports
    if (adminState.businessReports.length > 0) {
      const bRepCard = buildSectionCard(el, `Business Reports (${openBizRep.length} open)`, "Moderate business complaints.");
      const stack = el("div", "adm-stack");
      adminState.businessReports.slice(0, 25).forEach((r) => {
        stack.appendChild(
          buildRowCard(
            el,
            r.reason || "Business Report",
            [r.details || r.businessName || r.businessId || "", formatTimeAgo(tsToMs(r.createdAt))],
            r.status || "OPEN",
            isReportOpen(r)
              ? [
                  mkBtn(el, "btn btn-green btn-xs", "Resolve", () => actions.updateReportStatus("businessReports", r.id, "RESOLVED")),
                  mkBtn(el, "btn btn-ghost btn-xs", "Dismiss", () => actions.updateReportStatus("businessReports", r.id, "DISMISSED"))
                ]
              : []
          )
        );
      });
      bRepCard.appendChild(stack);
      container.appendChild(bRepCard);
    }
    return;
  }

  // ------------------------------------------------------------
  // 8. ADS TAB (Exact Android Ad Delivery Config + Campaigns + Reports)
  // ------------------------------------------------------------
  if (sub === "ads") {
    const cfg = adminState.adConfig || { adsEnabled: true, feedInterval: 6, storiesInterval: 5 };
    const cfgCard = buildSectionCard(el, "Global Ad Delivery Settings", "Controls how frequently sponsored ads appear in Posts Feed and Stories.");
    const cfgForm = el("form", "adm-grid-form");
    const enabledWrap = el("label", "adm-toggle-label");
    const enabledChk = document.createElement("input");
    enabledChk.type = "checkbox";
    enabledChk.checked = cfg.adsEnabled !== false;
    enabledWrap.appendChild(enabledChk);
    enabledWrap.appendChild(el("span", "", "Ads Delivery Enabled Globally"));

    const feedWrap = el("div");
    feedWrap.appendChild(el("label", "label", "Feed Interval (3–15 posts)"));
    const feedInp = el("input", "input");
    feedInp.type = "number";
    feedInp.min = "3";
    feedInp.max = "15";
    feedInp.value = String(cfg.feedInterval || 6);
    feedWrap.appendChild(feedInp);

    const storyWrap = el("div");
    storyWrap.appendChild(el("label", "label", "Stories Interval (2–15 stories)"));
    const storyInp = el("input", "input");
    storyInp.type = "number";
    storyInp.min = "2";
    storyInp.max = "15";
    storyInp.value = String(cfg.storiesInterval || 5);
    storyWrap.appendChild(storyInp);

    const saveBtn = el("button", "btn btn-gold btn-sm", "Save Ad Settings");
    saveBtn.type = "submit";
    cfgForm.appendChild(enabledWrap);
    cfgForm.appendChild(feedWrap);
    cfgForm.appendChild(storyWrap);
    cfgForm.appendChild(saveBtn);
    cfgForm.addEventListener("submit", (e) => {
      e.preventDefault();
      actions.saveAdDeliveryConfig({
        adsEnabled: enabledChk.checked,
        feedInterval: Math.max(3, Math.min(15, Number(feedInp.value) || 6)),
        storiesInterval: Math.max(2, Math.min(15, Number(storyInp.value) || 5))
      });
    });
    cfgCard.appendChild(cfgForm);
    container.appendChild(cfgCard);

    const campCard = buildSectionCard(el, `Advertising Campaigns (${pendingAds.length} pending / ${adminState.adCampaigns.length} total)`, "Approve, request changes, or reject sponsored campaigns.");
    if (adminState.adCampaigns.length === 0) {
      campCard.appendChild(el("div", "empty-state", "No advertising campaigns submitted yet."));
    } else {
      const stack = el("div", "adm-stack");
      adminState.adCampaigns.slice(0, 30).forEach((c) => {
        stack.appendChild(
          buildRowCard(
            el,
            c.title || c.headline || c.businessName || "Ad Campaign",
            [
              `${c.placement || "FEED"} • Budget: ${fmtKsh(c.budgetKsh || c.amountKsh || 0)} • ${formatTimeAgo(tsToMs(c.createdAt))}`,
              c.description || c.body || ""
            ],
            c.status || "PENDING",
            [
              mkBtn(el, "btn btn-green btn-xs", "Approve", () => actions.updateDocFields("advertisingCampaigns", c.id, { status: "ACTIVE" }, "Campaign approved & live.")),
              mkBtn(el, "btn btn-soft btn-xs", "Changes", () => actions.updateDocFields("advertisingCampaigns", c.id, { status: "CHANGES_REQUESTED" }, "Requested campaign changes.")),
              mkBtn(el, "btn btn-danger btn-xs", "Reject", () => actions.updateDocFields("advertisingCampaigns", c.id, { status: "REJECTED" }, "Campaign rejected."))
            ]
          )
        );
      });
      campCard.appendChild(stack);
    }
    container.appendChild(campCard);

    if (adminState.adReports.length > 0) {
      const repCard = buildSectionCard(el, `Ad Reports (${openAdRep.length} open)`, "Review reported sponsored ads.");
      const stack = el("div", "adm-stack");
      adminState.adReports.slice(0, 20).forEach((r) => {
        stack.appendChild(
          buildRowCard(
            el,
            r.reason || "Ad Report",
            [r.details || r.campaignId || "", formatTimeAgo(tsToMs(r.createdAt))],
            r.status || "OPEN",
            isReportOpen(r)
              ? [
                  mkBtn(el, "btn btn-green btn-xs", "Resolve", () => actions.updateReportStatus("adReports", r.id, "RESOLVED")),
                  mkBtn(el, "btn btn-ghost btn-xs", "Dismiss", () => actions.updateReportStatus("adReports", r.id, "DISMISSED"))
                ]
              : []
          )
        );
      });
      repCard.appendChild(stack);
      container.appendChild(repCard);
    }
    return;
  }

  // ------------------------------------------------------------
  // 9. GAMING TAB (Tournaments + Football Clubs + Match Disputes)
  // ------------------------------------------------------------
  if (sub === "gaming") {
    const createCard = buildSectionCard(el, "Create Official Tournament", "Publish an official CIRCLE Esports tournament (COD Mobile, eFootball, PUBG Mobile).");
    const tForm = el("form", "adm-grid-form");
    const tTitle = el("input", "input");
    tTitle.placeholder = "Tournament Title (e.g. Nairobi eFootball Cup)";
    tTitle.required = true;
    const tGame = el("select", "select");
    ["eFootball", "COD Mobile", "PUBG Mobile", "EA FC Mobile"].forEach((g) => {
      const o = el("option", "", g);
      o.value = g;
      tGame.appendChild(o);
    });
    const tFee = el("input", "input");
    tFee.type = "number";
    tFee.min = "0";
    tFee.placeholder = "Entry Fee (KSh)";
    tFee.value = "50";
    const tPrize = el("input", "input");
    tPrize.type = "number";
    tPrize.min = "0";
    tPrize.placeholder = "Prize Pool (KSh)";
    tPrize.value = "2000";
    const tSlots = el("input", "input");
    tSlots.type = "number";
    tSlots.min = "4";
    tSlots.max = "128";
    tSlots.placeholder = "Max Players";
    tSlots.value = "32";
    const tBtn = el("button", "btn btn-gold btn-sm", "🏆 Publish Tournament");
    tBtn.type = "submit";
    [tTitle, tGame, tFee, tPrize, tSlots, tBtn].forEach((n) => tForm.appendChild(n));
    tForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!tTitle.value.trim()) return;
      await actions.createOfficialTournament({
        title: tTitle.value.trim(),
        game: tGame.value,
        entryFeeKsh: Number(tFee.value || 0),
        prizePoolKsh: Number(tPrize.value || 0),
        maxPlayers: Number(tSlots.value || 32)
      });
      tTitle.value = "";
    });
    createCard.appendChild(tForm);
    container.appendChild(createCard);

    const tListCard = buildSectionCard(el, `Official Tournaments (${adminState.tournaments.length})`, "Advance tournament status from OPEN → LIVE → COMPLETED.");
    if (adminState.tournaments.length === 0) {
      tListCard.appendChild(el("div", "empty-state", "No official tournaments yet."));
    } else {
      const stack = el("div", "adm-stack");
      adminState.tournaments.slice(0, 20).forEach((t) => {
        const curStatus = String(t.status || "OPEN").toUpperCase();
        const nextStatus = curStatus === "OPEN" ? "LIVE" : (curStatus === "LIVE" ? "COMPLETED" : null);
        stack.appendChild(
          buildRowCard(
            el,
            `${t.title || "Tournament"} (${t.game || "Esports"})`,
            [`Entry: ${fmtKsh(t.entryFeeKsh || 0)} • Prize: ${fmtKsh(t.prizePoolKsh || 0)} • Max ${t.maxPlayers || 32} players`],
            curStatus,
            [
              nextStatus ? mkBtn(el, "btn btn-green btn-xs", `Mark ${nextStatus}`, () => actions.updateDocFields("officialTournaments", t.id, { status: nextStatus }, `Tournament marked ${nextStatus}.`)) : null,
              mkBtn(el, "btn btn-danger btn-xs", "Delete", () => actions.deleteDocByPath("officialTournaments", t.id, "Tournament deleted."))
            ]
          )
        );
      });
      tListCard.appendChild(stack);
    }
    container.appendChild(tListCard);

    const clubsCard = buildSectionCard(el, `Football Clubs (${adminState.footballClubs.length})`, "Toggle Official Verified badge for top Kenyan football clubs.");
    if (adminState.footballClubs.length === 0) {
      clubsCard.appendChild(el("div", "empty-state", "No football clubs created yet."));
    } else {
      const stack = el("div", "adm-stack");
      adminState.footballClubs.slice(0, 30).forEach((c) => {
        const isOff = Boolean(c.official || c.verified);
        stack.appendChild(
          buildRowCard(
            el,
            c.name || "Football Club",
            [`${c.league || c.country || "Club"} • ${Number(c.membersCount || 0)} member(s)`],
            isOff ? "VERIFIED" : "COMMUNITY",
            [
              mkBtn(el, isOff ? "btn btn-ghost btn-xs" : "btn btn-gold btn-xs", isOff ? "Remove Official" : "Verify Official ✓", () =>
                actions.updateDocFields("footballClubs", c.id, { official: !isOff, verified: !isOff }, `${c.name} updated.`)
              )
            ]
          )
        );
      });
      clubsCard.appendChild(stack);
    }
    container.appendChild(clubsCard);

    const matchCard = buildSectionCard(el, `Friendly Match Disputes (${disputedMatches.length} disputed)`, "Resolve match result disputes.");
    if (disputedMatches.length === 0) {
      matchCard.appendChild(el("div", "empty-state", "No disputed matches right now."));
    } else {
      const stack = el("div", "adm-stack");
      disputedMatches.forEach((m) => {
        stack.appendChild(
          buildRowCard(
            el,
            `${m.game || "Match"}: ${m.creatorName || "Host"} vs ${m.opponentName || "Opponent"}`,
            [m.disputeReason || `Match ID: ${m.id}`, formatTimeAgo(tsToMs(m.createdAt))],
            "DISPUTED",
            [
              mkBtn(el, "btn btn-green btn-xs", "Resolve Completed", () => actions.updateDocFields("friendlyMatches", m.id, { status: "COMPLETED" }, "Dispute resolved.")),
              mkBtn(el, "btn btn-danger btn-xs", "Cancel Match", () => actions.updateDocFields("friendlyMatches", m.id, { status: "CANCELLED" }, "Match cancelled."))
            ]
          )
        );
      });
      matchCard.appendChild(stack);
    }
    container.appendChild(matchCard);
    return;
  }

  // ------------------------------------------------------------
  // 10. HEARTS (18+) TAB
  // ------------------------------------------------------------
  if (sub === "hearts") {
    const repCard = buildSectionCard(el, `Hearts Safety Reports (${openHeartsRep.length} open)`, "Keep CIRCLE Hearts 18+ safe and verified.");
    if (adminState.heartsReports.length === 0) {
      repCard.appendChild(el("div", "empty-state", "No Hearts reports."));
    } else {
      const stack = el("div", "adm-stack");
      adminState.heartsReports.slice(0, 25).forEach((r) => {
        stack.appendChild(
          buildRowCard(
            el,
            r.reason || "Hearts Report",
            [r.details || `Target: ${r.reportedUserId || r.targetId || "—"}`, formatTimeAgo(tsToMs(r.createdAt))],
            r.status || "OPEN",
            isReportOpen(r)
              ? [
                  mkBtn(el, "btn btn-green btn-xs", "Resolve", () => actions.updateReportStatus("heartsReports", r.id, "RESOLVED")),
                  mkBtn(el, "btn btn-ghost btn-xs", "Dismiss", () => actions.updateReportStatus("heartsReports", r.id, "DISMISSED"))
                ]
              : []
          )
        );
      });
      repCard.appendChild(stack);
    }
    container.appendChild(repCard);

    const profCard = buildSectionCard(el, `Hearts Profiles (${adminState.heartsProfiles.length})`, "Approve, hide, or remove dating profiles.");
    if (adminState.heartsProfiles.length === 0) {
      profCard.appendChild(el("div", "empty-state", "No Hearts profiles yet."));
    } else {
      const stack = el("div", "adm-stack");
      adminState.heartsProfiles.slice(0, 35).forEach((p) => {
        const hidden = Boolean(p.hidden || p.suspended);
        stack.appendChild(
          buildRowCard(
            el,
            `${p.displayName || p.name || "Member"}${p.age ? `, ${p.age}` : ""}`,
            [`${p.city || p.location || "Kenya"} • ${(p.bio || "").slice(0, 120)}`],
            hidden ? "HIDDEN" : "ACTIVE",
            [
              mkBtn(el, hidden ? "btn btn-green btn-xs" : "btn btn-soft btn-xs", hidden ? "Approve / Show" : "Hide", () =>
                actions.updateDocFields("heartsProfiles", p.id, { hidden: !hidden, suspended: !hidden }, "Hearts profile updated.")
              ),
              mkBtn(el, "btn btn-danger btn-xs", "Delete", () => actions.deleteDocByPath("heartsProfiles", p.id, "Hearts profile deleted."))
            ]
          )
        );
      });
      profCard.appendChild(stack);
    }
    container.appendChild(profCard);
    return;
  }

  // ------------------------------------------------------------
  // 11. MESSAGES & NOTES TAB
  // ------------------------------------------------------------
  if (sub === "messages") {
    const sugCard = buildSectionCard(el, `User Suggestions Inbox (${unreadSuggestions.length} new / ${adminState.suggestions.length} total)`, "Read user feedback, mark status, or reply directly.");
    if (adminState.suggestions.length === 0) {
      sugCard.appendChild(el("div", "empty-state", "No user suggestions yet."));
    } else {
      const stack = el("div", "adm-stack");
      adminState.suggestions.slice(0, 35).forEach((s) => {
        const st = String(s.status || (s.read ? "REVIEWED" : "NEW")).toUpperCase();
        stack.appendChild(
          buildRowCard(
            el,
            s.title || s.category || "User Suggestion",
            [
              s.message || s.text || "",
              `From: ${s.userDisplayName || s.userEmail || s.userId || "Member"} • ${formatTimeAgo(tsToMs(s.createdAt))}`
            ],
            st,
            [
              st === "NEW" ? mkBtn(el, "btn btn-soft btn-xs", "Mark Read", () => actions.updateDocFields("userSuggestions", s.id, { read: true, status: "REVIEWED" }, "Marked reviewed.")) : null,
              st !== "DONE" ? mkBtn(el, "btn btn-green btn-xs", "Mark Done", () => actions.updateDocFields("userSuggestions", s.id, { read: true, status: "DONE" }, "Marked done.")) : null,
              mkBtn(el, "btn btn-danger btn-xs", "Delete", () => actions.deleteDocByPath("userSuggestions", s.id, "Suggestion deleted."))
            ]
          )
        );
      });
      sugCard.appendChild(stack);
    }
    container.appendChild(sugCard);

    const notesCard = buildSectionCard(el, `CIRCLE Notes (${adminState.circleNotes.length})`, "Moderate 24-hour status notes in Messages.");
    if (adminState.circleNotes.length === 0) {
      notesCard.appendChild(el("div", "empty-state", "No active CIRCLE Notes."));
    } else {
      const stack = el("div", "adm-stack");
      adminState.circleNotes.slice(0, 25).forEach((n) => {
        stack.appendChild(
          buildRowCard(
            el,
            n.authorName || n.username || "Member",
            [n.text || n.note || "", formatTimeAgo(tsToMs(n.createdAt))],
            "NOTE",
            [mkBtn(el, "btn btn-danger btn-xs", "Delete", () => actions.deleteDocByPath("circleNotes", n.id, "Note removed."))]
          )
        );
      });
      notesCard.appendChild(stack);
    }
    container.appendChild(notesCard);

    if (adminState.messageReports.length > 0) {
      const mRepCard = buildSectionCard(el, `Message Reports (${openMsgRep.length} open)`, "Moderate reported chat messages.");
      const stack = el("div", "adm-stack");
      adminState.messageReports.slice(0, 20).forEach((r) => {
        stack.appendChild(
          buildRowCard(
            el,
            r.reason || "Message Report",
            [r.details || "", formatTimeAgo(tsToMs(r.createdAt))],
            r.status || "OPEN",
            isReportOpen(r)
              ? [
                  mkBtn(el, "btn btn-green btn-xs", "Resolve", () => actions.updateReportStatus("messageReports", r.id, "RESOLVED")),
                  mkBtn(el, "btn btn-ghost btn-xs", "Dismiss", () => actions.updateReportStatus("messageReports", r.id, "DISMISSED"))
                ]
              : []
          )
        );
      });
      mRepCard.appendChild(stack);
      container.appendChild(mRepCard);
    }
    return;
  }

  // ------------------------------------------------------------
  // 12. USERS & SAFETY TAB
  // ------------------------------------------------------------
  if (sub === "users") {
    if (adminState.deletionRequests.length > 0) {
      const delCard = buildSectionCard(el, `Account Deletion Requests (${pendingDeletions.length} pending)`, "Approve or reject user account deletion requests.");
      const stack = el("div", "adm-stack");
      adminState.deletionRequests.slice(0, 25).forEach((d) => {
        const isPend = isPendingStatus(d.status);
        stack.appendChild(
          buildRowCard(
            el,
            d.userEmail || d.displayName || d.userId || d.id,
            [d.reason || "Requested account deletion", formatTimeAgo(tsToMs(d.createdAt))],
            d.status || "PENDING",
            isPend
              ? [
                  mkBtn(el, "btn btn-green btn-xs", "Approve", () => actions.updateDocFields("accountDeletionRequests", d.id, { status: "APPROVED" }, "Deletion approved.")),
                  mkBtn(el, "btn btn-danger btn-xs", "Reject", () => actions.updateDocFields("accountDeletionRequests", d.id, { status: "REJECTED" }, "Deletion rejected."))
                ]
              : []
          )
        );
      });
      delCard.appendChild(stack);
      container.appendChild(delCard);
    }

    if (adminState.profileReports.length > 0) {
      const pRepCard = buildSectionCard(el, `Profile Reports (${openProfileRep.length} open)`, "Review reported user accounts.");
      const stack = el("div", "adm-stack");
      adminState.profileReports.slice(0, 25).forEach((r) => {
        stack.appendChild(
          buildRowCard(
            el,
            r.reason || "Profile Report",
            [r.details || `User: ${r.reportedUserId || r.targetId || "—"}`, formatTimeAgo(tsToMs(r.createdAt))],
            r.status || "OPEN",
            isReportOpen(r)
              ? [
                  mkBtn(el, "btn btn-green btn-xs", "Resolve", () => actions.updateReportStatus("profileReports", r.id, "RESOLVED")),
                  mkBtn(el, "btn btn-ghost btn-xs", "Dismiss", () => actions.updateReportStatus("profileReports", r.id, "DISMISSED"))
                ]
              : []
          )
        );
      });
      pRepCard.appendChild(stack);
      container.appendChild(pRepCard);
    }

    const dirCard = buildSectionCard(el, `CIRCLE Members Directory (${adminState.profiles.length})`, "Search members and suspend or restore accounts.");
    const search = el("input", "input adm-search");
    search.type = "search";
    search.placeholder = "Search by name, @username, or UID…";
    search.value = adminState.userFilter || "";
    const listWrap = el("div", "adm-stack");

    const drawUsers = () => {
      listWrap.textContent = "";
      const q = (adminState.userFilter || "").trim().toLowerCase();
      const matched = adminState.profiles.filter((u) =>
        !q ||
        String(u.displayName || "").toLowerCase().includes(q) ||
        String(u.username || "").toLowerCase().includes(q) ||
        String(u.id || "").toLowerCase().includes(q)
      );
      if (matched.length === 0) {
        listWrap.appendChild(el("div", "empty-state", "No members match your search."));
        return;
      }
      matched.slice(0, 50).forEach((u) => {
        const susp = Boolean(u.suspended);
        listWrap.appendChild(
          buildRowCard(
            el,
            `${u.displayName || "CIRCLE Member"} (@${u.username || "user"})`,
            [`UID: ${u.id} • Followers: ${Number(u.followersCount || 0)} • Posts: ${Number(u.postsCount || 0)}`],
            susp ? "SUSPENDED" : "ACTIVE",
            [
              mkBtn(el, susp ? "btn btn-green btn-xs" : "btn btn-danger btn-xs", susp ? "Restore Account" : "Suspend", () =>
                actions.updateDocFields("publicProfiles", u.id, { suspended: !susp }, `${u.displayName || u.id} ${susp ? "restored" : "suspended"}.`)
              )
            ]
          )
        );
      });
    };
    search.addEventListener("input", () => {
      adminState.userFilter = search.value;
      drawUsers();
    });
    dirCard.appendChild(search);
    dirCard.appendChild(listWrap);
    drawUsers();
    container.appendChild(dirCard);
    return;
  }

  // ------------------------------------------------------------
  // 13. FINANCIAL & PAYOUT DESK TAB (Exact Android AdminPayoutDeskTab.kt)
  // ------------------------------------------------------------
  if (sub === "financial") {
    // A. Treasury Separation Card (Users' Money Till vs CIRCLE Money Bank)
    const treasCard = buildSectionCard(
      el,
      "CIRCLE Treasury Separation (Till vs Bank)",
      "Exact separation between Users' Money (kept in M-PESA Till for withdrawals) and CIRCLE Money (available for Bank settlement)."
    );
    const tGrid = el("div", "adm-treasury-grid");
    [
      ["Users' Money (Keep in Till)", fmtKsh(usersTillKsh), `Pending payouts: ${fmtKsh(pendingWdKsh)}`, "adm-accent-cyan"],
      ["CIRCLE Money (Bank)", fmtKsh(circleMoneyInBank), `Settled to bank: ${fmtKsh(settledToBankKsh)}`, "adm-accent-gold"],
      ["Paid Out to Users", fmtKsh(completedWdKsh), `${adminState.withdrawals.filter((w) => w.status === "COMPLETED").length} completed payout(s)`, "adm-accent-green"]
    ].forEach(([lbl, val, subTxt, cls]) => {
      const box = el("div", `adm-treasury-box ${cls}`);
      box.appendChild(el("span", "adm-treasury-lbl", lbl));
      box.appendChild(el("strong", "adm-treasury-val", val));
      box.appendChild(el("small", "adm-treasury-sub", subTxt));
      tGrid.appendChild(box);
    });
    treasCard.appendChild(tGrid);

    const settleForm = el("form", "adm-inline-form");
    settleForm.style.marginTop = "12px";
    const sAmt = el("input", "input");
    sAmt.type = "number";
    sAmt.min = "1";
    sAmt.placeholder = "Bank Settlement Amount (KSh)";
    sAmt.required = true;
    const sRef = el("input", "input");
    sRef.placeholder = "Bank / M-PESA Reference";
    sRef.required = true;
    const sBtn = el("button", "btn btn-gold btn-sm", "Record Bank Settlement");
    sBtn.type = "submit";
    settleForm.appendChild(sAmt);
    settleForm.appendChild(sRef);
    settleForm.appendChild(sBtn);
    settleForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      await actions.recordBankSettlement(Number(sAmt.value || 0), sRef.value.trim());
      sAmt.value = "";
      sRef.value = "";
    });
    treasCard.appendChild(settleForm);
    container.appendChild(treasCard);

    // B. Manual M-PESA Payout Desk
    const wdCard = buildSectionCard(el, `Manual M-PESA Payout Desk (${pendingWd.length} pending)`, "Claim, confirm paid with unique M-PESA receipt code, or decline & refund atomically.");
    const filterRow = el("div", "adm-mini-pills");
    const curFilter = adminState.payoutFilter || "OPEN";
    [["OPEN", `Pending (${pendingWd.length})`], ["COMPLETED", "Completed"], ["CANCELLED", "Cancelled"], ["ALL", "All"]].forEach(([key, lbl]) => {
      const p = mkBtn(el, `pill ${curFilter === key ? "active" : ""}`, lbl, () => {
        adminState.payoutFilter = key;
        actions.rerender();
      });
      filterRow.appendChild(p);
    });
    wdCard.appendChild(filterRow);

    const visibleWds = adminState.withdrawals.filter((w) => {
      if (curFilter === "OPEN") return w.status === "PENDING_VERIFICATION" || w.status === "PROCESSING";
      if (curFilter === "ALL") return true;
      return w.status === curFilter;
    });

    if (visibleWds.length === 0) {
      wdCard.appendChild(el("div", "empty-state", "No withdrawal requests in this view."));
    } else {
      const stack = el("div", "adm-stack");
      visibleWds.slice(0, 40).forEach((wd) => {
        const isOpen = wd.status === "PENDING_VERIFICATION" || wd.status === "PROCESSING";
        const acts = [];
        if (isOpen) {
          if (wd.status === "PENDING_VERIFICATION") {
            acts.push(mkBtn(el, "btn btn-soft btn-xs", "Claim", () => actions.claimWithdrawal(wd)));
          }
          const receiptInput = el("input", "input input-xs");
          receiptInput.type = "text";
          receiptInput.placeholder = "M-PESA Receipt";
          receiptInput.maxLength = 20;
          acts.push(receiptInput);
          acts.push(mkBtn(el, "btn btn-green btn-xs", "Confirm Paid", () => actions.confirmWithdrawalPaid(wd, receiptInput.value)));
          acts.push(mkBtn(el, "btn btn-danger btn-xs", "Decline & Refund", () => actions.declineWithdrawalAndRefund(wd)));
        }
        stack.appendChild(
          buildRowCard(
            el,
            `${fmtKsh(wd.amountKsh)} → ${wd.destinationPhone || wd.maskedDestination || "M-PESA"}`,
            [
              `${wd.userDisplayName || wd.userEmail || wd.userId} • ${formatTimeAgo(tsToMs(wd.createdAt))}`,
              wd.mpesaReceiptNumber ? `Receipt: ${wd.mpesaReceiptNumber}` : (wd.claimedByEmail ? `Claimed by: ${wd.claimedByEmail}` : "")
            ],
            wd.status || "PENDING_VERIFICATION",
            acts
          )
        );
      });
      wdCard.appendChild(stack);
    }
    container.appendChild(wdCard);

    // C. Payout Staff / Agents Management
    const staffCard = buildSectionCard(el, `Payout Staff & Agents (${adminState.payoutAgents.length})`, "Authorize trusted payout staff to help process M-PESA withdrawals.");
    const agForm = el("form", "adm-inline-form");
    const agEmail = el("input", "input");
    agEmail.type = "email";
    agEmail.placeholder = "Staff Google Email";
    agEmail.required = true;
    const agName = el("input", "input");
    agName.placeholder = "Staff Full Name";
    agName.required = true;
    const agBtn = el("button", "btn btn-primary btn-sm", "＋ Add Agent");
    agBtn.type = "submit";
    agForm.appendChild(agEmail);
    agForm.appendChild(agName);
    agForm.appendChild(agBtn);
    agForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      await actions.addPayoutAgent(agEmail.value.trim(), agName.value.trim());
      agEmail.value = "";
      agName.value = "";
    });
    staffCard.appendChild(agForm);

    if (adminState.payoutAgents.length > 0) {
      const stack = el("div", "adm-stack");
      stack.style.marginTop = "10px";
      adminState.payoutAgents.forEach((ag) => {
        const active = ag.active !== false;
        stack.appendChild(
          buildRowCard(
            el,
            ag.name || ag.email || ag.id,
            [`${ag.email || ""} • Role: ${ag.role || "PAYOUT_AGENT"}`],
            active ? "ACTIVE" : "INACTIVE",
            [
              mkBtn(el, active ? "btn btn-danger btn-xs" : "btn btn-green btn-xs", active ? "Deactivate" : "Activate", () =>
                actions.updateDocFields("payout_agents", ag.id, { active: !active }, "Agent status updated.")
              )
            ]
          )
        );
      });
      staffCard.appendChild(stack);
    }
    container.appendChild(staffCard);

    // D. Payout Audit Logs + CSV Export
    const logCard = buildSectionCard(el, `Payout Audit Log (${adminState.payoutAuditLogs.length})`, "Immutable audit trail of every claim, payment confirmation, and refund.");
    const exportBtn = mkBtn(el, "btn btn-soft btn-xs", "⬇ Export Audit CSV", () => actions.exportAuditLogsCsv());
    exportBtn.style.marginBottom = "10px";
    logCard.appendChild(exportBtn);

    if (adminState.payoutAuditLogs.length === 0) {
      logCard.appendChild(el("div", "empty-state", "No audit events recorded yet."));
    } else {
      const stack = el("div", "adm-stack");
      adminState.payoutAuditLogs.slice(0, 30).forEach((log) => {
        stack.appendChild(
          buildRowCard(
            el,
            `${log.action || "EVENT"} — ${fmtKsh(log.amountKsh || 0)}`,
            [`Actor: ${log.actorEmail || log.actorUid || "Admin"} • ${log.note || ""}`, formatTimeAgo(tsToMs(log.createdAt))],
            log.action || "LOG",
            []
          )
        );
      });
      logCard.appendChild(stack);
    }
    container.appendChild(logCard);
  }
}

export function isReportOpen(r) {
  const s = String(r?.status || "OPEN").toUpperCase();
  return s === "OPEN" || s === "PENDING" || s === "NEW" || s === "UNRESOLVED";
}

export function isPendingStatus(status) {
  const s = String(status || "PENDING").toUpperCase();
  return s === "PENDING" || s === "PENDING_VERIFICATION" || s === "PENDING_REVIEW" || s === "UNDER_REVIEW" || s === "SUBMITTED";
}
