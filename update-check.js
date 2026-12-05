(() => {
  const banner = document.getElementById("update-banner");
  const refreshButton = document.getElementById("update-refresh");
  const filesToCheck = ["index.html", "styles.css", "app.js", "supabase-config.js"];
  const storageKey = "gatherwell-app-fingerprint";
  let currentFingerprint = null;
  let checkInProgress = false;

  if (!banner || !refreshButton || !window.crypto || !window.crypto.subtle) {
    console.error("Update detection is unavailable in this browser.");
    return;
  }

  async function getFingerprint() {
    const contents = await Promise.all(filesToCheck.map(async (file) => {
      const url = new URL(file, document.baseURI);
      const response = await fetch(url, { cache: "no-store" });

      if (!response.ok) {
        throw new Error(`Could not check ${file}: ${response.status}`);
      }

      return response.text();
    }));
    const bytes = new TextEncoder().encode(contents.join("\0"));
    const digest = await crypto.subtle.digest("SHA-256", bytes);

    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  async function checkForUpdates() {
    if (checkInProgress || document.visibilityState === "hidden") {
      return;
    }

    checkInProgress = true;

    try {
      const latestFingerprint = await getFingerprint();

      if (currentFingerprint && latestFingerprint !== currentFingerprint) {
        banner.hidden = false;
      } else if (!currentFingerprint) {
        try {
          const savedFingerprint = localStorage.getItem(storageKey);

          if (savedFingerprint && savedFingerprint !== latestFingerprint) {
            banner.hidden = false;
          }
        } catch (error) {
          console.warn("Could not read the saved app version:", error);
        }
      }

      currentFingerprint = latestFingerprint;

      try {
        localStorage.setItem(storageKey, latestFingerprint);
      } catch (error) {
        console.warn("Could not save the app version:", error);
      }
    } catch (error) {
      console.error("Could not check for app updates:", error);
    } finally {
      checkInProgress = false;
    }
  }

  refreshButton.addEventListener("click", () => window.location.reload());
  document.addEventListener("visibilitychange", checkForUpdates);
  window.setInterval(checkForUpdates, 60_000);
  checkForUpdates();
})();
