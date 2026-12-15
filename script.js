(() => {
  "use strict";

  const FAVORITES_KEY = "midnight-liked-songs";
  const CUSTOM_SONGS_KEY = "midnight-custom-songs";
  const RECENT_KEY = "midnight-recent-songs";
  const DEFAULT_COVER = "assets/covers/neon-afterglow.svg";
  const SPOTIFY_ID = /^[A-Za-z0-9]{22}$/;
  const player = document.querySelector("#spotify-embed");
  const seekSlider = document.querySelector("#seek-slider");
  const status = document.querySelector("#embed-state");

  let customSongs = readArray(CUSTOM_SONGS_KEY).filter(isValidSong);
  let library = mergeSongs();
  let liked = new Set(readArray(FAVORITES_KEY).filter((id) => typeof id === "string"));
  let recentIds = readArray(RECENT_KEY).filter((id) => typeof id === "string");
  let currentIndex = 0;
  let controller = null;
  let controllerReady = false;
  let pendingPlay = false;
  let shuffle = false;
  let repeat = 0;
  let queueHistory = [];
  let query = "";
  let previousAtEnd = false;
  let endedTrack = "";
  let playbackTimeout = null;

  function readArray(key) {
    try {
      const value = JSON.parse(localStorage.getItem(key) || "[]");
      return Array.isArray(value) ? value : [];
    } catch (error) {
      console.warn(`Could not read ${key} from local storage.`, error);
      return [];
    }
  }

  function isValidSong(song) {
    return Boolean(
      song &&
      typeof song.title === "string" && song.title.trim() &&
      typeof song.artist === "string" && song.artist.trim() &&
      song.type === "track" &&
      typeof song.spotifyId === "string" && SPOTIFY_ID.test(song.spotifyId)
    );
  }

  function mergeSongs() {
    const merged = [];
    const knownIds = new Set();
    [...songs, ...customSongs].forEach((song) => {
      if (!isValidSong(song) || knownIds.has(song.spotifyId)) return;
      merged.push({
        ...song,
        title: song.title.trim(),
        artist: song.artist.trim(),
        cover: typeof song.cover === "string" && song.cover ? song.cover : DEFAULT_COVER,
        genre: typeof song.genre === "string" ? song.genre : "New release",
        duration: typeof song.duration === "string" ? song.duration : "—:——"
      });
      knownIds.add(song.spotifyId);
    });
    return merged;
  }

  function currentSong() {
    return library[currentIndex];
  }

  function formatTime(milliseconds) {
    if (!Number.isFinite(milliseconds) || milliseconds <= 0) return "0:00";
    const totalSeconds = Math.floor(milliseconds / 1000);
    return `${Math.floor(totalSeconds / 60)}:${String(totalSeconds % 60).padStart(2, "0")}`;
  }

  function setStatus(message, isError = false) {
    status.textContent = isError ? "UNAVAILABLE" : message;
    status.classList.toggle("is-error", isError);
    const errorMessage = document.querySelector("#player-error");
    errorMessage.textContent = message;
    errorMessage.hidden = !isError;
  }

  function setPlaying(playing) {
    document.body.classList.toggle("is-playing", playing);
    document.querySelector("#play-button").setAttribute("aria-label", playing ? "Pause" : "Play");
  }

  function spotifyUri(song) {
    return `spotify:track:${song.spotifyId}`;
  }

  function setLikedState(button, isLiked, title) {
    button.classList.toggle("is-liked", isLiked);
    button.setAttribute("aria-pressed", String(isLiked));
    button.setAttribute("aria-label", `${isLiked ? "Unlike" : "Like"} ${title}`);
  }

  function makeCover(song, className) {
    const image = document.createElement("img");
    image.className = className;
    image.src = song.cover || DEFAULT_COVER;
    image.alt = `${song.title} cover`;
    image.loading = "lazy";
    image.addEventListener("error", () => {
      image.src = DEFAULT_COVER;
      image.alt = `${song.title} placeholder cover`;
    }, { once: true });
    return image;
  }

  function createSongCard(song, index) {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "mix-card";
    card.dataset.playSong = String(index);
    card.append(makeCover(song, "mix-cover"));

    const overlay = document.createElement("span");
    overlay.className = "mix-overlay";
    const details = document.createElement("span");
    details.className = "mix-copy";
    const title = document.createElement("strong");
    title.textContent = song.title;
    const subtitle = document.createElement("small");
    subtitle.textContent = song.genre;
    details.append(title, subtitle);
    const play = document.createElement("span");
    play.className = "mix-play";
    play.setAttribute("aria-hidden", "true");
    play.textContent = "▶";
    overlay.append(details, play);
    card.append(overlay);
    return card;
  }

  function renderMadeForYou() {
    const container = document.querySelector("#made-grid");
    container.replaceChildren();
    filteredSongs().slice(0, 5).forEach(({ song, index }) => {
      container.append(createSongCard(song, index));
    });
    if (!container.childElementCount) container.append(emptyMessage("No songs match your search."));
  }

  function renderRecentlyPlayed() {
    const container = document.querySelector("#recent-grid");
    container.replaceChildren();
    const recentIndexes = recentIds
      .map((id) => library.findIndex((song) => song.spotifyId === id))
      .filter((index) => index >= 0);
    const orderedIndexes = [...new Set([...recentIndexes, ...library.map((_, index) => index)])];
    const display = orderedIndexes
      .map((index) => ({ song: library[index], index }))
      .filter(({ song }) => `${song.title} ${song.artist} ${song.genre}`.toLowerCase().includes(query))
      .slice(0, 5);

    display.forEach(({ song, index }) => {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "recent-card";
      card.dataset.playSong = String(index);
      card.append(makeCover(song, "recent-cover"));
      const title = document.createElement("strong");
      title.textContent = song.title;
      const artist = document.createElement("span");
      artist.textContent = song.artist;
      card.append(title, artist);
      container.append(card);
    });
    if (!container.childElementCount) container.append(emptyMessage("Your recent tracks will show up here."));
  }

  function createTrackRow(song, index, position) {
    const row = document.createElement("article");
    row.className = "track-row";
    row.dataset.songIndex = String(index);
    row.classList.toggle("is-current", index === currentIndex);

    const rank = document.createElement("span");
    rank.className = "track-number";
    rank.textContent = String(position).padStart(2, "0");

    const play = document.createElement("button");
    play.type = "button";
    play.className = "track-main";
    play.dataset.playSong = String(index);
    play.append(makeCover(song, "track-cover"));
    const copy = document.createElement("span");
    copy.className = "track-copy";
    const title = document.createElement("strong");
    title.textContent = song.title;
    const artist = document.createElement("small");
    artist.textContent = song.artist;
    copy.append(title, artist);
    play.append(copy);

    const duration = document.createElement("span");
    duration.className = "track-duration";
    duration.textContent = song.duration;

    const heart = document.createElement("button");
    heart.type = "button";
    heart.className = "track-like";
    heart.dataset.likeSong = String(index);
    heart.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.8 8.8c0 4.1-8.8 10-8.8 10s-8.8-5.9-8.8-10a4.6 4.6 0 0 1 8.8-1.9 4.6 4.6 0 0 1 8.8 1.9Z"></path></svg>';
    setLikedState(heart, liked.has(song.spotifyId), song.title);

    row.append(rank, play, duration, heart);
    return row;
  }

  function renderPopular() {
    const container = document.querySelector("#popular-list");
    container.replaceChildren();
    filteredSongs().forEach(({ song, index }, position) => {
      container.append(createTrackRow(song, index, position + 1));
    });
    if (!container.childElementCount) container.append(emptyMessage("No tracks found."));
    syncCurrentTrack();
  }

  function renderLiked() {
    const container = document.querySelector("#liked-list");
    container.replaceChildren();
    library
      .filter((song) => liked.has(song.spotifyId))
      .forEach((song, position) => {
        container.append(createTrackRow(song, library.indexOf(song), position + 1));
      });
    if (!container.childElementCount) container.append(emptyMessage("Tap a heart to save a song for later."));
  }

  function filteredSongs() {
    return library
      .map((song, index) => ({ song, index }))
      .filter(({ song }) => `${song.title} ${song.artist} ${song.genre}`.toLowerCase().includes(query));
  }

  function emptyMessage(message) {
    const element = document.createElement("p");
    element.className = "empty-state";
    element.textContent = message;
    return element;
  }

  function renderAll() {
    renderMadeForYou();
    renderRecentlyPlayed();
    renderPopular();
    renderLiked();
  }

  function updateTrackDetails() {
    const song = currentSong();
    if (!song) return;

    document.querySelector("#hero-current-title").textContent = song.title;
    document.querySelector("#hero-current-artist").textContent = song.artist;
    const heroCover = document.querySelector("#hero-cover");
    heroCover.src = song.cover || DEFAULT_COVER;
    heroCover.alt = `${song.title} cover`;
    heroCover.onerror = () => {
      heroCover.onerror = null;
      heroCover.src = DEFAULT_COVER;
    };
    document.querySelector("#hero-meta-genre").textContent = `${song.genre} · ${song.duration}`;
    document.querySelector("#hero-more-copy").textContent = `${song.title} by ${song.artist}. Listen in the Spotify player.`;
    document.querySelector("#hero-meta-likes").textContent = `${liked.size} LIKED`;
    document.querySelector("#dock-title").textContent = song.title;
    document.querySelector("#dock-artist").textContent = song.artist;
    document.querySelector("#dock-cover").src = song.cover;
    document.querySelector("#dock-cover").alt = `${song.title} cover`;
    document.querySelector("#current-time").textContent = "0:00";
    document.querySelector("#total-time").textContent = song.duration || "0:00";
    document.title = `${song.title} — MIDNIGHT`;
    seekSlider.value = "0";
    updateSeekFill();
    setLikedState(document.querySelector("#dock-like"), liked.has(song.spotifyId), song.title);
    setLikedState(document.querySelector("#hero-like-button"), liked.has(song.spotifyId), song.title);
    renderAll();
  }

  function updateSeekFill() {
    const value = Number(seekSlider.value);
    seekSlider.style.setProperty("--seek-progress", `${(value / 1000) * 100}%`);
  }

  function recordRecent(song) {
    recentIds = [song.spotifyId, ...recentIds.filter((id) => id !== song.spotifyId)].slice(0, 10);
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(recentIds));
    } catch (error) {
      console.warn("Could not save recent songs.", error);
    }
    renderRecentlyPlayed();
  }

  function playCurrentSong() {
    if (!controller || !controllerReady || !currentSong()) {
      pendingPlay = true;
      setStatus("Connecting to Spotify…");
      return;
    }

    pendingPlay = false;
    const song = currentSong();
    setPlaying(false);
    setStatus(`Loading ${song.title}…`);
    previousAtEnd = false;
    endedTrack = "";
    clearTimeout(playbackTimeout);

    try {
      controller.loadUri(spotifyUri(song));
      controller.play();
      playbackTimeout = window.setTimeout(() => {
        if (!document.body.classList.contains("is-playing")) {
          setStatus("Spotify hasn't confirmed playback. Check the track or your Spotify login.", true);
        }
      }, 12000);
    } catch (error) {
      setStatus("Spotify couldn't load this track. Check its ID and try again.", true);
      console.error(`Could not load "${song.title}" in Spotify.`, error);
    }
  }

  function playSong(index, autoplay = true, fromHistory = false) {
    if (!Number.isInteger(index) || index < 0 || index >= library.length) return;
    if (!fromHistory && currentSong() && index !== currentIndex) {
      queueHistory.push(currentIndex);
      if (queueHistory.length > 30) queueHistory.shift();
    }
    currentIndex = index;
    updateTrackDetails();
    if (autoplay) {
      pendingPlay = true;
      playCurrentSong();
    }
  }

  function togglePlay() {
    if (!controller || !controllerReady) {
      pendingPlay = true;
      setStatus("Connecting to Spotify…");
      if (window.SpotifyIframeAPI) initializeSpotify(window.SpotifyIframeAPI);
      return;
    }
    try {
      if (document.body.classList.contains("is-playing")) controller.pause();
      else controller.togglePlay();
    } catch (error) {
      setStatus("Spotify couldn't change playback. Try the controls in the player.", true);
      console.error("Spotify playback toggle failed.", error);
    }
  }

  function nextSong(ended = false) {
    if (!library.length) return;
    if (ended && repeat === 2) {
      playSong(currentIndex);
      return;
    }
    if (ended && repeat === 0 && !shuffle && currentIndex === library.length - 1) {
      setPlaying(false);
      setStatus("You've reached the end of the playlist.");
      return;
    }

    let nextIndex;
    if (shuffle && library.length > 1) {
      do {
        nextIndex = Math.floor(Math.random() * library.length);
      } while (nextIndex === currentIndex);
    } else {
      nextIndex = (currentIndex + 1) % library.length;
    }
    playSong(nextIndex);
  }

  function previousSong() {
    if (!library.length) return;
    const previousIndex = queueHistory.pop();
    if (Number.isInteger(previousIndex)) {
      playSong(previousIndex, true, true);
    } else {
      playSong((currentIndex - 1 + library.length) % library.length);
    }
  }

  function toggleLike(index) {
    const song = library[index];
    if (!song) return;
    if (liked.has(song.spotifyId)) liked.delete(song.spotifyId);
    else liked.add(song.spotifyId);

    try {
      localStorage.setItem(FAVORITES_KEY, JSON.stringify([...liked]));
    } catch (error) {
      setStatus("Your browser couldn't save this like.", true);
      console.warn("Could not save liked songs.", error);
    }

    document.querySelectorAll("[data-like-song]").forEach((button) => {
      const target = library[Number(button.dataset.likeSong)];
      if (target) setLikedState(button, liked.has(target.spotifyId), target.title);
    });
    if (currentSong()) {
      setLikedState(document.querySelector("#dock-like"), liked.has(currentSong().spotifyId), currentSong().title);
      setLikedState(document.querySelector("#hero-like-button"), liked.has(currentSong().spotifyId), currentSong().title);
      document.querySelector("#hero-meta-likes").textContent = `${liked.size} LIKED`;
    }
    renderLiked();
  }

  function syncCurrentTrack() {
    document.querySelectorAll(".track-row").forEach((row) => {
      row.classList.toggle("is-current", Number(row.dataset.songIndex) === currentIndex);
    });
  }

  function updatePlayback(event) {
    const data = event && event.data;
    if (!data) return;

    const duration = Number(data.duration) || 0;
    const position = Number(data.position) || 0;
    const isPaused = Boolean(data.isPaused);
    if (duration > 0) {
      seekSlider.value = String(Math.min(1000, Math.round((position / duration) * 1000)));
      document.querySelector("#current-time").textContent = formatTime(position);
      document.querySelector("#total-time").textContent = formatTime(duration);
      updateSeekFill();
    }

    setPlaying(!isPaused);
    const nearEnd = duration > 0 && position >= duration - 1200;
    if (!isPaused && nearEnd) previousAtEnd = true;
    if (isPaused && (nearEnd || previousAtEnd) && endedTrack !== currentSong().spotifyId) {
      endedTrack = currentSong().spotifyId;
      previousAtEnd = false;
      nextSong(true);
    }
  }

  function showLikedSongs() {
    document.body.dataset.view = "liked";
    document.querySelector("#liked-section").hidden = false;
    document.querySelectorAll(".mobile-nav-link, .sidebar-link").forEach((link) => {
      link.classList.toggle("is-active", link.dataset.viewLink === "liked");
    });
    renderLiked();
    document.querySelector("#liked-section").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function hideLikedSongs() {
    document.body.dataset.view = "home";
    document.querySelector("#liked-section").hidden = true;
    document.querySelectorAll(".mobile-nav-link, .sidebar-link").forEach((link) => {
      link.classList.toggle("is-active", link.dataset.nav === "home");
    });
    document.querySelector("#home").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function parseTrackLink(value) {
    try {
      const url = new URL(value.trim());
      if (url.protocol !== "https:" || url.hostname !== "open.spotify.com") return null;
      const parts = url.pathname.split("/").filter(Boolean);
      if (parts.length < 2 || parts[0] !== "track" || !SPOTIFY_ID.test(parts[1])) return null;
      return parts[1];
    } catch {
      return null;
    }
  }

  function setHint(message, isError = false) {
    const hint = document.querySelector("#spotify-link-hint");
    hint.textContent = message;
    hint.classList.toggle("is-error", isError);
  }

  document.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    const playTrigger = target.closest("[data-play-song]");
    if (playTrigger) {
      playSong(Number(playTrigger.dataset.playSong));
      return;
    }

    const likeTrigger = target.closest("[data-like-song]");
    if (likeTrigger) {
      toggleLike(Number(likeTrigger.dataset.likeSong));
      return;
    }

    const viewTrigger = target.closest("[data-view-link='liked']");
    if (viewTrigger) showLikedSongs();
  });

  document.querySelector("#hero-play-button").addEventListener("click", () => {
    playSong(currentIndex);
  });

  document.querySelector("#play-button").addEventListener("click", togglePlay);
  document.querySelector("#next-button").addEventListener("click", () => nextSong());
  document.querySelector("#previous-button").addEventListener("click", previousSong);
  document.querySelector("#history-back").addEventListener("click", () => window.history.back());
  document.querySelector("#history-forward").addEventListener("click", () => window.history.forward());

  document.querySelector("#dock-like").addEventListener("click", () => toggleLike(currentIndex));
  document.querySelector("#hero-like-button").addEventListener("click", () => toggleLike(currentIndex));
  document.querySelector("#shuffle-button").addEventListener("click", (event) => {
    shuffle = !shuffle;
    const button = event.currentTarget;
    button.classList.toggle("is-on", shuffle);
    button.setAttribute("aria-pressed", String(shuffle));
    button.setAttribute("aria-label", `Shuffle ${shuffle ? "on" : "off"}`);
  });
  document.querySelector("#repeat-button").addEventListener("click", (event) => {
    repeat = (repeat + 1) % 3;
    const labels = ["Repeat off", "Repeat all", "Repeat one"];
    event.currentTarget.setAttribute("aria-label", labels[repeat]);
    event.currentTarget.setAttribute("aria-pressed", String(repeat !== 0));
    event.currentTarget.classList.toggle("is-on", repeat !== 0);
    event.currentTarget.classList.toggle("repeat-one", repeat === 2);
  });

  seekSlider.addEventListener("input", () => {
    const percent = Number(seekSlider.value) / 1000;
    const durationText = document.querySelector("#total-time").textContent;
    const [minutes, seconds] = durationText.split(":").map(Number);
    document.querySelector("#current-time").textContent =
      formatTime((minutes * 60 + seconds) * percent * 1000);
    updateSeekFill();
  });
  seekSlider.addEventListener("change", () => {
    if (!controller || !controllerReady) return;
    const [minutes, seconds] = document.querySelector("#total-time").textContent.split(":").map(Number);
    const durationSeconds = minutes * 60 + seconds;
    if (durationSeconds) controller.seek(Math.round(durationSeconds * Number(seekSlider.value) / 1000));
  });

  document.querySelector("#song-search").addEventListener("input", (event) => {
    query = event.currentTarget.value.trim().toLowerCase();
    renderAll();
  });

  const addSongDialog = document.querySelector("#add-song-dialog");
  const addSongForm = document.querySelector("#add-song-form");
  document.querySelector("#open-add-song").addEventListener("click", () => addSongDialog.showModal());
  document.querySelector("#mobile-add-song").addEventListener("click", () => addSongDialog.showModal());
  document.querySelector("#close-add-song").addEventListener("click", () => addSongDialog.close());
  addSongDialog.addEventListener("click", (event) => {
    if (event.target === addSongDialog) addSongDialog.close();
  });

  const spotifyLinkInput = document.querySelector("#spotify-link-input");
  spotifyLinkInput.addEventListener("input", () => {
    const id = parseTrackLink(spotifyLinkInput.value);
    setHint(id ? "Spotify track link detected." : "Paste a valid open.spotify.com/track/... link.", Boolean(spotifyLinkInput.value) && !id);
  });
  addSongForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const id = parseTrackLink(spotifyLinkInput.value);
    const formData = new FormData(addSongForm);
    const song = {
      title: String(formData.get("title") || "").trim(),
      artist: String(formData.get("artist") || "").trim(),
      spotifyId: id,
      type: "track",
      cover: DEFAULT_COVER,
      genre: String(formData.get("genre") || "").trim() || "New release",
      duration: "—:——"
    };

    if (!isValidSong(song)) {
      setHint("That link isn't a valid Spotify track URL.", true);
      spotifyLinkInput.focus();
      return;
    }
    if (library.some((track) => track.spotifyId === song.spotifyId)) {
      setHint("That track is already in your collection.", true);
      return;
    }

    customSongs.push(song);
    try {
      localStorage.setItem(CUSTOM_SONGS_KEY, JSON.stringify(customSongs));
    } catch (error) {
      customSongs.pop();
      setHint("Your browser couldn't save this track. Check its storage settings.", true);
      console.warn("Could not save custom track.", error);
      return;
    }

    library = mergeSongs();
    addSongForm.reset();
    setHint("Paste a Spotify track link to get started.");
    renderAll();
    addSongDialog.close();
    setStatus(`${song.title} added to your collection.`);
  });

  document.querySelector("#liked-close").addEventListener("click", hideLikedSongs);
  document.querySelectorAll("a[data-nav]").forEach((link) => {
    link.addEventListener("click", () => {
      if (document.body.dataset.view === "liked") {
        document.querySelector("#liked-section").hidden = true;
        document.body.dataset.view = "home";
      }
      document.querySelectorAll(".sidebar-link, .mobile-nav-link").forEach((item) => {
        item.classList.toggle("is-active", item.dataset.nav === link.dataset.nav);
      });
      if (link.dataset.nav === "search") {
        window.setTimeout(() => document.querySelector("#song-search").focus(), 0);
      }
    });
  });

  document.addEventListener("keydown", (event) => {
    const target = event.target;
    const typing = target instanceof HTMLElement &&
      (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
    if (typing || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.code === "Space") {
      event.preventDefault();
      togglePlay();
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      nextSong();
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      previousSong();
    } else if (event.key === "Escape" && addSongDialog.open) {
      addSongDialog.close();
    }
  });

  window.addEventListener("spotify-iframe-api-ready", () => {
    initializeSpotify(window.SpotifyIframeAPI);
  }, { once: true });
  window.addEventListener("spotify-iframe-api-error", () => {
    setStatus("Spotify couldn't load. Check your internet connection and refresh.", true);
  }, { once: true });

  function initializeSpotify(api) {
    if (controller || !api || !currentSong()) return;
    setStatus("Connecting to Spotify…");
    try {
      api.createController(player, {
        width: "100%",
        height: 152,
        uri: spotifyUri(currentSong())
      }, (embedController) => {
        controller = embedController;
        controller.addListener("ready", () => {
          controllerReady = true;
          setStatus("SPOTIFY PLAYER READY");
          if (pendingPlay) playCurrentSong();
        });
        controller.addListener("playback_started", (event) => {
          setPlaying(true);
          const uri = event && event.data && event.data.playingURI;
          const id = typeof uri === "string" ? uri.split(":").pop() : "";
          const matchingIndex = library.findIndex((song) => song.spotifyId === id);
          if (matchingIndex >= 0 && matchingIndex !== currentIndex) {
            currentIndex = matchingIndex;
            updateTrackDetails();
          }
          recordRecent(currentSong());
          setStatus(`NOW PLAYING · ${currentSong().title.toUpperCase()}`);
          clearTimeout(playbackTimeout);
        });
        controller.addListener("playback_update", updatePlayback);
      });
    } catch (error) {
      setStatus("Spotify player could not be created. Please refresh and try again.", true);
      console.error("Spotify player initialization failed.", error);
    }
  }

  if (!Array.isArray(songs) || !songs.length) {
    setStatus("Add tracks in songs.js to begin.", true);
    document.querySelector("#play-button").disabled = true;
  } else {
    updateTrackDetails();
    if (window.spotifyIframeApiFailed) setStatus("Spotify couldn't load. Check your internet connection and refresh.", true);
    else if (window.SpotifyIframeAPI) initializeSpotify(window.SpotifyIframeAPI);
    else setStatus("CONNECTING TO SPOTIFY…");
  }
})();
