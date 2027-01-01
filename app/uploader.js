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

export function probeMediaDurationSec(file) {
  return new Promise((resolve) => {
    if (!file || (!file.type.startsWith("video/") && !file.type.startsWith("audio/"))) {
      resolve(0);
      return;
    }
    const tag = file.type.startsWith("audio/") ? "audio" : "video";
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

function uploadViaXhrPut(url, file, idToken, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url, true);
    xhr.setRequestHeader("Authorization", `Bearer ${idToken}`);
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0 && typeof onProgress === "function") {
        onProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
      }
    };
    xhr.onload = () => {
      try {
        const body = JSON.parse(xhr.responseText || "{}");
        if (xhr.status >= 200 && xhr.status < 300 && body.ok && body.publicUrl) {
          if (typeof onProgress === "function") onProgress(100);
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

async function tryWorkerUpload({ workerBase, folder, file, user, onProgress }) {
  if (!workerBase || !user) return "";
  const token = await user.getIdToken(false);
  const safeName = sanitizeUploadFileName(file.name);
  const mime = file.type || "application/octet-stream";

  // Multipart for files > 20 MB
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
    for (let idx = 0; idx < totalParts; idx++) {
      const partNumber = idx + 1;
      const chunk = file.slice(idx * chunkSize, Math.min(file.size, (idx + 1) * chunkSize));
      const partUrl = `${workerBase}/api/multipart/part?uploadId=${encodeURIComponent(startJson.uploadId)}&key=${encodeURIComponent(startJson.objectKey)}&partNumber=${partNumber}`;
      const partRes = await fetch(partUrl, {
        method: "PUT",
        headers: { Authorization: `Bearer ${token}` },
        body: chunk
      });
      const partJson = await partRes.json().catch(() => ({}));
      if (!partRes.ok || !partJson.ok || !partJson.etag) {
        throw new Error(partJson.error || `Part ${partNumber} failed`);
      }
      parts.push({ partNumber, etag: partJson.etag });
      if (typeof onProgress === "function") {
        onProgress(Math.min(98, Math.round((partNumber / totalParts) * 96)));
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
    if (typeof onProgress === "function") onProgress(100);
    return compJson.publicUrl;
  }

  const directUrl = `${workerBase}/api/direct-upload?folder=${encodeURIComponent(folder)}&fileName=${encodeURIComponent(safeName)}&contentType=${encodeURIComponent(mime)}`;
  return uploadViaXhrPut(directUrl, file, token, onProgress);
}

/**
 * Unified CIRCLE Browser Media Uploader.
 * Uses configured custom media worker when available and falls back cleanly to Firebase Storage
 * so Movies, Series, Episodes, Videos, Songs, Podcasts, Reels, Posts, and Business photos work
 * immediately from PC and iPhone without exposing storage internals.
 */
export async function uploadCircleMedia({
  file,
  user,
  storagePath,
  workerFolder = "posts",
  mediaWorkerUrl = "",
  label = "",
  onStatus
}) {
  if (!file) throw new Error("Please select a file to upload.");
  if (!user) throw new Error("Please sign in first.");
  if (!storageInstance) throw new Error("Uploader is not initialized.");

  const displayName = (label || file.name || "file").slice(0, 48);
  const report = (pct) => {
    if (typeof onStatus === "function") {
      onStatus(`Uploading ${displayName}… ${Math.max(0, Math.min(100, pct))}%`, pct);
    }
  };
  report(1);

  const workerBase = normalizeWorkerBase(mediaWorkerUrl);
  if (workerBase) {
    try {
      const publicUrl = await tryWorkerUpload({
        workerBase,
        folder: workerFolder,
        file,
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
  const task = uploadBytesResumable(ref, file, {
    contentType: file.type || "application/octet-stream"
  });

  return new Promise((resolve, reject) => {
    task.on(
      "state_changed",
      (snap) => {
        if (snap.totalBytes > 0) {
          const pct = Math.round((snap.bytesTransferred / snap.totalBytes) * 100);
          report(pct);
        }
      },
      (err) => {
        reject(new Error(err?.message || `Could not upload ${displayName}.`));
      },
      async () => {
        try {
          const downloadUrl = await getDownloadURL(task.snapshot.ref);
          report(100);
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
 * iTunes Search / TVMaze APIs (CORS-enabled, zero API keys), plus YouTube trailer search link.
 */
export async function lookupTitleMetadata(title, isSeries = false) {
  const clean = String(title || "").trim();
  if (clean.length < 2) return [];

  const results = [];
  try {
    if (isSeries) {
      const resp = await fetch(`https://api.tvmaze.com/search/shows?q=${encodeURIComponent(clean)}`);
      if (resp.ok) {
        const list = await resp.json();
        (Array.isArray(list) ? list.slice(0, 6) : []).forEach((entry) => {
          const show = entry?.show;
          if (!show || !show.name) return;
          results.push({
            title: show.name,
            year: show.premiered ? String(show.premiered).slice(0, 4) : "",
            genre: Array.isArray(show.genres) && show.genres.length ? show.genres.slice(0, 2).join(", ") : "Series",
            synopsis: stripHtml(show.summary || "").slice(0, 500),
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
          results.push({
            title: item.trackName,
            year: item.releaseDate ? String(item.releaseDate).slice(0, 4) : "",
            genre: item.primaryGenreName || "Movie",
            synopsis: stripHtml(item.longDescription || item.shortDescription || "").slice(0, 500),
            posterUrl: String(item.artworkUrl100 || "").replace("100x100bb", "600x600bb")
          });
        });
      }
    }
  } catch (_) {}

  return results;
}
