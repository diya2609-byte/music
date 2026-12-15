# MIDNIGHT

A responsive static music website built with HTML, CSS, and vanilla JavaScript. Spotify playback uses the official Embed iFrame API; there are no API keys, frameworks, build tools, or downloads.

## Run locally

- Double-click `index.html` to open it directly, or
- In VS Code, install/use Live Server, right-click `index.html`, and choose **Open with Live Server**.

An internet connection is required for Spotify embeds and Google Fonts. For full tracks, sign in to Spotify in the same browser; otherwise Spotify may provide 30-second previews. The official embed API does not expose a volume control, so adjust volume inside the Spotify player.

## Add tracks

1. Copy a Spotify track link such as `https://open.spotify.com/track/2Foc5Q5nqNiosCNqttzHof`.
2. The track ID is the 22-character value after `/track/`.
3. Add an object to the `songs` array in `songs.js`:

   ```js
   {
     title: "My Song",
     artist: "My Artist",
     spotifyId: "2Foc5Q5nqNiosCNqttzHof",
     type: "track",
     cover: "assets/covers/neon-afterglow.svg",
     genre: "Dream pop",
     duration: "3:45"
   }
   ```

You can also use **Add Song** on the page. Custom tracks, favorites, and recently played items are saved in this browser's local storage.

The site can be hosted as-is on GitHub Pages, Netlify, or Cloudflare Pages.
