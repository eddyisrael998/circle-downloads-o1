import {
  getStorage,
  ref as storageRef,
  uploadBytesResumable,
  getDownloadURL
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-storage.js";

let storageInstance = null;

export function initMediaUploader(firebaseApp) {
  storageInstance = getStorage(firebaseApp);
}

export function sanitizeUploadFileName(rawName, fallbackExt = "bin") {
  const base = String(rawName || `file.${fallbackExt}`)
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/_+/g, "_")
    .slice(0, 72);
  return base || `upload_${Date.now()}.${fallbackExt}`;
}

export function inferMediaContentType(file, fallbackMime = "video/mp4") {
  const raw = String(file?.type || "").trim().toLowerCase();
  if (raw && raw !== "application/octet-stream") return raw;
  const name = String(file?.name || "").toLowerCase();
  const ext = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : "";
  const map = {
    mp4: "video/mp4",
    m4v: "video/mp4",
    mov: "video/quicktime",
    webm: "video/webm",
    mkv: "video/x-matroska",
    avi: "video/x-msvideo",
    ts: "video/mp2t",
    mp3: "audio/mpeg",
    m4a: "audio/mp4",
    aac: "audio/aac",
    wav: "audio/wav",
    ogg: "audio/ogg",
    flac: "audio/flac",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    gif: "image/gif"
  };
  return map[ext] || fallbackMime;
}

function formatBytesMb(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function probeMediaDurationSec(file) {
  return new Promise((resolve) => {
    const mime = inferMediaContentType(file, "");
    if (!file || (!mime.startsWith("video/") && !mime.startsWith("audio/"))) {
      resolve(0);
      return;
    }
    const tag = mime.startsWith("audio/") ? "audio" : "video";
    const mediaEl = document.createElement(tag);
    mediaEl.preload = "metadata";
    const objectUrl = URL.createObjectURL(file);
    let done = false;
    const finish = (sec) => {
      if (done) return;
      done = true;
      URL.revokeObjectURL(objectUrl);
      resolve(Number.isFinite(sec) && sec > 0 ? Math.round(sec) : 0);
    };
    mediaEl.onloadedmetadata = () => finish(mediaEl.duration);
    mediaEl.onerror = () => finish(0);
    setTimeout(() => finish(0), 6000);
    mediaEl.src = objectUrl;
  });
}

function normalizeWorkerBase(rawUrl) {
  const trimmed = String(rawUrl || "").trim().replace(/\/+$/, "");
  if (!trimmed.startsWith("https://")) return "";
  return trimmed;
}

function uploadViaXhrPut(url, file, mime, idToken, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url, true);
    xhr.setRequestHeader("Authorization", `Bearer ${idToken}`);
    xhr.setRequestHeader("Content-Type", mime);
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0 && typeof onProgress === "function") {
        onProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)), ev.loaded, ev.total);
      }
    };
    xhr.onload = () => {
      try {
        const body = JSON.parse(xhr.responseText || "{}");
        if (xhr.status >= 200 && xhr.status < 300 && body.ok && body.publicUrl) {
          if (typeof onProgress === "function") onProgress(100, file.size, file.size);
          resolve(body.publicUrl);
        } else {
          reject(new Error(body.error || `Upload error (${xhr.status})`));
        }
      } catch (_) {
        reject(new Error(`Upload error (${xhr.status})`));
      }
    };
    xhr.onerror = () => reject(new Error("Network error"));
    xhr.send(file);
  });
}

function uploadChunkWithXhr(url, chunk, idToken, onChunkProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url, true);
    xhr.setRequestHeader("Authorization", `Bearer ${idToken}`);
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && typeof onChunkProgress === "function") {
        onChunkProgress(ev.loaded);
      }
    };
    xhr.onload = () => {
      try {
        const body = JSON.parse(xhr.responseText || "{}");
        if (xhr.status >= 200 && xhr.status < 300 && body.ok && body.etag) {
          resolve(body.etag);
        } else {
          reject(new Error(body.error || `Chunk error (${xhr.status})`));
        }
      } catch (_) {
        reject(new Error(`Chunk error (${xhr.status})`));
      }
    };
    xhr.onerror = () => reject(new Error("Network error during upload"));
    xhr.send(chunk);
  });
}

async function tryWorkerUpload({ workerBase, folder, file, mime, user, onProgress }) {
  if (!workerBase || !user) return "";
  const token = await user.getIdToken(false);
  const safeName = sanitizeUploadFileName(file.name);

  // Multipart chunked upload with live byte-accurate progress for files > 20 MB
  if (file.size > 20 * 1024 * 1024) {
    const startRes = await fetch(`${workerBase}/api/multipart/start`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ folder, fileName: safeName, contentType: mime })
    });
    const startJson = await startRes.json().catch(() => ({}));
    if (!startRes.ok || !startJson.ok || !startJson.uploadId || !startJson.objectKey) {
      throw new Error(startJson.error || "Multipart start rejected");
    }

    const chunkSize = 8 * 1024 * 1024;
    const totalParts = Math.ceil(file.size / chunkSize);
    const parts = [];
    let uploadedBefore = 0;

    for (let idx = 0; idx < totalParts; idx++) {
      const partNumber = idx + 1;
      const chunkStart = idx * chunkSize;
      const chunkEnd = Math.min(file.size, (idx + 1) * chunkSize);
      const chunk = file.slice(chunkStart, chunkEnd);
      const partUrl = `${workerBase}/api/multipart/part?uploadId=${encodeURIComponent(startJson.uploadId)}&key=${encodeURIComponent(startJson.objectKey)}&partNumber=${partNumber}`;
      const etag = await uploadChunkWithXhr(partUrl, chunk, token, (chunkLoaded) => {
        if (typeof onProgress === "function") {
          const loaded = Math.min(file.size, uploadedBefore + chunkLoaded);
          const pct = Math.min(98, Math.round((loaded / file.size) * 98));
          onProgress(pct, loaded, file.size);
        }
      });
      uploadedBefore = chunkEnd;
      parts.push({ partNumber, etag });
      if (typeof onProgress === "function") {
        onProgress(Math.min(98, Math.round((uploadedBefore / file.size) * 98)), uploadedBefore, file.size);
      }
    }

    const compRes = await fetch(`${workerBase}/api/multipart/complete`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        uploadId: startJson.uploadId,
        objectKey: startJson.objectKey,
        parts
      })
    });
    const compJson = await compRes.json().catch(() => ({}));
    if (!compRes.ok || !compJson.ok || !compJson.publicUrl) {
      throw new Error(compJson.error || "Could not finalize upload");
    }
    if (typeof onProgress === "function") onProgress(100, file.size, file.size);
    return compJson.publicUrl;
  }

  const directUrl = `${workerBase}/api/direct-upload?folder=${encodeURIComponent(folder)}&fileName=${encodeURIComponent(safeName)}&contentType=${encodeURIComponent(mime)}`;
  return uploadViaXhrPut(directUrl, file, mime, token, onProgress);
}

/**
 * Unified CIRCLE Browser Media Uploader.
 * Uses configured custom media worker when available and falls back cleanly to Firebase Storage
 * with live byte-accurate progress updates and automatic MIME-type inference for PC files (.mp4, .mkv, .m4a, etc.).
 */
export async function uploadCircleMedia({
  file,
  user,
  storagePath,
  workerFolder = "posts",
  mediaWorkerUrl = "",
  label = "",
  fallbackMime = "video/mp4",
  onStatus
}) {
  if (!file) throw new Error("Please select a file to upload.");
  if (!user) throw new Error("Please sign in first.");
  if (!storageInstance) throw new Error("Uploader is not initialized.");

  const mime = inferMediaContentType(file, fallbackMime);
  const displayName = (label || file.name || "file").slice(0, 48);
  const report = (pct, loadedBytes = 0, totalBytes = file.size) => {
    const safePct = Math.max(0, Math.min(100, Math.round(pct)));
    if (typeof onStatus === "function") {
      const sizeSuffix = totalBytes > 0
        ? ` (${formatBytesMb(loadedBytes)} / ${formatBytesMb(totalBytes)})`
        : "";
      onStatus(`Uploading ${displayName}… ${safePct}%${sizeSuffix}`, safePct);
    }
  };
  report(1, 0, file.size);

  const workerBase = normalizeWorkerBase(mediaWorkerUrl);
  if (workerBase) {
    try {
      const publicUrl = await tryWorkerUpload({
        workerBase,
        folder: workerFolder,
        file,
        mime,
        user,
        onProgress: report
      });
      if (publicUrl && publicUrl.startsWith("https://")) {
        return publicUrl;
      }
    } catch (_) {
      // Seamless automatic fallback to Firebase Storage below
    }
  }

  const ref = storageRef(storageInstance, storagePath);
  const task = uploadBytesResumable(ref, file, { contentType: mime });

  return new Promise((resolve, reject) => {
    task.on(
      "state_changed",
      (snap) => {
        if (snap.totalBytes > 0) {
          const pct = Math.round((snap.bytesTransferred / snap.totalBytes) * 100);
          report(pct, snap.bytesTransferred, snap.totalBytes);
        }
      },
      (err) => {
        reject(new Error(err?.message || `Could not upload ${displayName}.`));
      },
      async () => {
        try {
          const downloadUrl = await getDownloadURL(task.snapshot.ref);
          report(100, file.size, file.size);
          resolve(downloadUrl);
        } catch (err) {
          reject(new Error(err?.message || "Upload finished, but link could not be loaded."));
        }
      }
    );
  });
}

export function extractYouTubeVideoId(raw) {
  const input = String(raw || "").trim();
  if (!input) return "";
  if (/^[a-zA-Z0-9_-]{11}$/.test(input)) return input;
  const patterns = [
    /[?&]v=([a-zA-Z0-9_-]{11})/,
    /youtu\.be\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/embed\/([a-zA-Z0-9_-]{11})/,
    /youtube\.com\/shorts\/([a-zA-Z0-9_-]{11})/,
    /youtube-nocookie\.com\/embed\/([a-zA-Z0-9_-]{11})/
  ];
  for (const re of patterns) {
    const m = input.match(re);
    if (m && m[1]) return m[1];
  }
  return "";
}

function stripHtml(raw) {
  return String(raw || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Auto-lookup Movie or Series synopsis, release year, genre & poster art from public
 * iTunes Search / TVMaze + Wikipedia REST API fallback (all CORS-enabled, zero API keys).
 */
export async function lookupTitleMetadata(title, isSeries = false) {
  const clean = String(title || "").trim();
  if (clean.length < 2) return [];

  const results = [];
  const seen = new Set();
  const pushHit = (hit) => {
    const key = `${String(hit.title || "").toLowerCase()}|${hit.year || ""}`;
    if (!hit.title || seen.has(key)) return;
    seen.add(key);
    results.push(hit);
  };

  try {
    if (isSeries) {
      const resp = await fetch(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(clean)}`);
      if (resp.ok) {
        const list = await resp.json();
        (Array.isArray(list) ? list.slice(0, 6) : []).forEach((entry) => {
          const show = entry?.show;
          if (!show || !show.name) return;
          pushHit({
            title: show.name,
            year: show.premiered ? String(show.premiered).slice(0, 4) : "",
            genre: Array.isArray(show.genres) && show.genres.length ? show.genres.slice(0, 2).join(", ") : "Series",
            synopsis: stripHtml(show.summary || "").slice(0, 600),
            posterUrl: show.image?.original || show.image?.medium || ""
          });
        });
      }
    } else {
      const resp = await fetch(
        `https://itunes.apple.com/search?term=${encodeURIComponent(clean)}&media=movie&entity=movie&limit=6`
      );
      if (resp.ok) {
        const body = await resp.json();
        (Array.isArray(body?.results) ? body.results : []).forEach((item) => {
          if (!item?.trackName) return;
          pushHit({
            title: item.trackName,
            year: item.releaseDate ? String(item.releaseDate).slice(0, 4) : "",
            genre: item.primaryGenreName || "Movie",
            synopsis: stripHtml(item.longDescription || item.shortDescription || "").slice(0, 600),
            posterUrl: String(item.artworkUrl100 || "").replace("100x100bb", "600x600bb")
          });
        });
      }
    }
  } catch (_) {}

  // Fallback to Wikipedia REST summary for regional / Kenyan / indie / newer titles
  if (results.length < 2) {
    try {
      const suffix = isSeries ? " TV series" : " film";
      const opRes = await fetch(
        `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(clean + suffix)}&limit=3&namespace=0&format=json&origin=*`
      );
      if (opRes.ok) {
        const opData = await opRes.json();
        const titles = Array.isArray(opData?.[1]) ? opData[1] : [];
        for (const pageTitle of titles.slice(0, 2)) {
          const sumRes = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(pageTitle)}`);
          if (!sumRes.ok) continue;
          const sum = await sumRes.json();
          if (!sum?.extract) continue;
          const yearMatch = String(sum.description || sum.extract).match(/\b(19\d{2}|20\d{2})\b/);
          pushHit({
            title: String(sum.title || pageTitle).replace(/\s*\([^)]*\)\s*$/, "").trim(),
            year: yearMatch ? yearMatch[1] : "",
            genre: isSeries ? "Series" : "Movie",
            synopsis: stripHtml(sum.extract).slice(0, 600),
            posterUrl: sum.originalimage?.source || sum.thumbnail?.source || ""
          });
        }
      }
    } catch (_) {}
  }

  return results;
}
