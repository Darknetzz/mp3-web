# Changelog

All notable changes to mp3-web are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- **Album and artist images:** songs without their own cover show the image of their album, or else of their artist.
  Admins set them in *Edit info*, or for the whole library in Settings → Song info → *Album and artist images*, where
  you can search for an album or artist. An album image also replaces a cover that was found online.
- **Your song table is remembered:** the columns you show, their order and how the library is sorted are saved to
  your account, so they're the same on every device. Without an account they stay in the browser.
- **Move columns** by dragging their headers. *Reset columns* in the column menu puts everything back.
- **Better search:** the best matches come first when you haven't picked a sort, and the number of songs found is shown.
  Letters like ø, æ and å match o, ae and a, both ways. Search in one field with `artist:`, `album:`, `title:`,
  `folder:` or `year:1990-1999`, and leave songs out with `-word`. The search for a playlist's missing songs works the
  same way, and now finds albums too.
- **Search shortcuts:** <kbd>/</kbd> or <kbd>Ctrl</kbd>+<kbd>F</kbd> goes to the search box and <kbd>Esc</kbd> clears it. Press
  <kbd>Ctrl</kbd>+<kbd>F</kbd> twice for the browser's own search.
- *Default table columns* in Settings → Library also offers title, artist, album, year and download.

- **Import from Spotify:** *New playlist → Import from Spotify…* takes a playlist or song link, or one of your
  playlists, and finds the songs in your library. You check the uncertain ones before saving. An admin adds a Spotify
  Client ID in Settings → Library first.
- **Missing songs** of an import stay on a list with the playlist, with links to find them. When you upload one, it
  takes its place in the playlist.
- **Songs and artists in your profile** can be clicked: a song plays, an artist shows their songs in the library.
  Right-click or long-press them for the same menu as in the library, or a menu to play, queue or add all the artist's
  songs to a playlist.
- **Right-click or long-press the playing song** in the playbar for the same menu as in the library.
- **Your own lyrics:** put a `.lrc` file next to a song, with the same name, and it's shown instead of looking the song up
  on LRCLIB. The three songs in `music/` come with new lyrics written for them by Claude.
- **Edit lyrics in the page:** admins get a pencil in the lyrics panel and *Edit lyrics* in a song's ⋯ menu. *Stamp time*
  puts the playing time on a line. The lyrics are saved in a `.lrc` file next to the song.
- **Lyrics column** in the song list: see which songs have synced lyrics, plain ones or none. Sort by it, or search for
  `lyrics:no`. If you don't see it, turn it on in the column menu.
- **New version notice:** a page or app left open tells you when mp3-web was updated, with a *Reload* button. It never
  reloads by itself.

### Changed

- **Search no longer looks at size, duration, date and row number.** They gave hits that had nothing to do with the
  song.
- **Android app:** the header with your profile, settings, upload and *Listen together* stays in view while you scroll.
- **Big libraries load much faster,** most of all on phones: only the songs around what you see are drawn, and more
  follow as you scroll. The browser's own *Find in page* only finds those; use the search box for the whole library.
- **Song titles in the list:** the song table shows the *Title* column instead of *Name* by default. Songs without a
  title tag show their file name. The sort menu can sort by title too.
- **Song titles in the queue:** the queue panel shows titles instead of file names too.
- **Clearer messages:** pop-up messages have an icon, readable text and no empty header. On phones they're smaller and
  sit right above the playbar.
- **Holding a finger on a song** in the song list no longer opens its menu; use the ⋯ button. To get it back, turn on
  *Hold a song to open its menu* in Settings → Layout.

### Security

- **Private files could be opened without signing in** by anyone who knew or guessed their address: playlists,
  Favorites, listening sessions, songs in `music/`, edited song info and caches. Apache and the Docker image now block
  them. **On nginx you must add a rule yourself**, see *Protect the private folders* in the README.

### Fixed

- Casting: the time no longer stays at 0:00, with the length of the song before, after the speaker moves on to the next
  song. Seeking and stopping work then too.
- Picking *this device* in the devices menu while casting did nothing. It now stops the speaker and plays on here.
- Playlist cover mosaics kept showing a song's old cover for up to a day after it changed.
- *Default table columns* had no effect. It now sets the columns shown until you pick your own.
- **Touch screens:** buttons, such as next and previous, stayed highlighted after you tapped them.
- **Moving songs in the queue on a phone:** drag the handle and the song follows your finger at once; the list scrolls
  near its edges. It took a long press on a tiny handle, which opened the song's menu as well.
- **"Database is locked" errors** on servers with a slow disk: requests no longer keep each other waiting for it.
- **Silence while a song shows as playing,** for example after a phone call, with loudness equalization or the waveform
  on: the page now notices that the sound is stuck and starts it again.

## [2.4.0] - 2026-12-21

### Added

- **Queue, lyrics and song info at the same time:** on wide windows (1600 px and up) a third panel opens in a second
  column. *Panel with its own column* in Settings → Layout picks which one goes there: the queue, the lyrics or the
  song info.
- **Queue and lyrics together:** they can share the side column, like song info already could.

### Changed

- **One line per song in the list:** long titles, artists and other columns no longer wrap. They're trimmed with "…",
  and the full text is the tooltip.
- **Repeat has three modes:** the button (and <kbd>L</kbd>) goes through off, repeat playlist and repeat song (marked
  with a 1). With repeat off, playback now stops after the last song. It used to start over; pick repeat playlist
  for that. *Start with loop on* in the settings is now *Start with repeat*.
- **Shuffle plays every song once** before any song plays again.
- **After queued songs, the playlist goes on where it was**, also when a queued song is from the same playlist.

### Removed

- **Play first and Random buttons** in the page header, and their setting. Click a song, or play *All songs* or a
  playlist from the playlist list, with shuffle on for a random order.

### Fixed

- **Keep me signed in** now works behind a reverse proxy that maps the site to a subfolder. The browser never sent the
  cookie back, so you were signed out when the browser or app closed. Sign in once more for it to take effect.
- **Æ, Ø and Å in file names:** uploads keep letters like æ, ø, å, ö and é. They used to become `__`. To repair songs
  uploaded earlier, run `sudo -u www-data php tools/restore-names.php`. It lists the new names, taken from the songs'
  tags, and `--apply` renames the files. Playlists, favorites, history and edits follow along.

## [2.3.0] - 2026-12-21

### Added

- **Desktop app:** [the app](https://gitlab.roste.org/mp3-web/mp3-web-desktop) for Linux and Windows shows up in the
  devices list under its own name.
- **Playlist info:** *Playlist info* in a playlist's ⋯ menu shows the number of songs, total time, total size,
  file types, average length, the longest and shortest song, and when it was created and changed. The playlist
  header shows the total time too.
- **Play from the playlist list:** hover a playlist (or *All songs*) and click its cover to play or pause it.
- **What's playing in the playlist list:** the playlist the music comes from has a green name and moving bars.
- **Download songs:** *Download songs* in a playlist's ⋯ menu saves its audio files as a zip, numbered in playlist order.

### Changed

- **Relative dates:** dates and times are shown as "5 minutes ago" or "yesterday". Hover one to see the full date and time.
- **Bigger playlist list:** larger covers and text in the sidebar, which is a little wider.
- **What's new:** the *Project page* button has a GitHub icon and an outlined, rounded style.

### Fixed

- **Playlist cover mosaic:** it only uses songs that have a cover, so there are no more empty squares.
- *Play* in a playlist's right-click menu did nothing if the playlist hadn't been opened yet.
- **Songs that don't load:** the player got stuck at 0:00 when a song couldn't be loaded (a missing file, or a server or
  network problem). It now tries once more, then plays the next song. After three failures in a row it stops.

## [2.2.0] - 2026-12-21

### Added

- **Large covers:** click the cover on the song info card to see it as large as the window allows. The artist
  photo works the same way. A click or Esc closes it.
- **Playlist covers in the sidebar:** a playlist without its own image shows the covers of its first four songs
  there too, like in the playlist header.

### Fixed

- **Playlist cover mosaic:** one song without a cover no longer hides the other three.

## [2.1.1] - 2026-12-19

### Fixed

- **Resuming after a device disappeared:** when the playing device crashed or lost its connection, the song
  counted as still playing, and the next device started it at the very end. It now goes on from where
  the device was last heard from.

## [2.1.0] - 2026-12-19

One player shared by all your devices, listening history and profiles, drag-and-drop covers and uploads.

### Added

- **One player on all your devices:** playback belongs to your account. One device plays or casts, and the
  others show the same song, position and queue and work as a remote. The devices button in the playbar
  moves the music between them, and to a speaker. *Play separately on this device* gives a browser or phone its own player.
- **Android app:** Android browsers get a link to [the app](https://gitlab.roste.org/mp3-web/mp3-web-android)
  on the sign-in page and in the user menu. In the app, the volume keys change the speaker while casting,
  also when the phone is locked.
- **Listening history and profile:** turn on "Keep my listening history" under Settings → Account, and your
  profile (in the user menu) shows minutes listened, plays, most played songs and artists, and what you
  played recently. It is off by default, only you can see it, and you can clear it at any time.
- **Edit your profile:** change your display name and add a profile image, from your profile or under
  Settings → Account. Others see the image in the Activity panel, listening sessions and the user list.
- **Drop an image to set a cover:** drag an image file onto a playlist's header or its details dialog, or
  (admins) onto the song info card or the song editor.
- **Drop audio files on a playlist** (admins): on one in the sidebar, on *New playlist* or on the open
  playlist. They are uploaded and added to it in one go.
- **Position images:** when you pick a playlist image or song cover, drag and zoom to choose which part
  shows. *Adjust* changes it later, from the original image. Animated GIFs and WebPs keep moving (needs
  `ffmpeg` on the server).
- **Sort menu** next to the search box: recently added, oldest, name, duration or folder order. It
  works in grid view too, and the library's sort is remembered per browser. Changing the default sort
  in Settings applies to the library only; a playlist on screen keeps its order.
- **Listening sessions:** when joining, a guest can pick "My speaker" or "Host's speaker only". On the
  host's speaker, their device stays in sync but muted and works as a remote. A switch in the session
  changes this, and the choice is remembered per browser.
- **Listening sessions:** the host can remove members (who can't rejoin that session) and make
  another member host.
- **What's new:** clicking the version number in the header shows this changelog.
- **New playlist dialog** has description and image fields, the same as Edit details.
- **Opus files** (`.opus`) are listed and accepted for upload by default. Installs that already saved
  their settings can add `opus` under Settings → Library → File types.
- **Tags, cover art and duration** are read from every audio format, not only MP3.
- **Upload box** accepts every allowed file type, not only MP3.

### Changed

- **Devices and Cast are one button** in the playbar. Its menu lists your devices and *Cast to a speaker…*.
- **Song info card** stays open above the queue or the lyrics. Small windows still show one at a time.
- **Queue panel** lists the next 20 songs when shuffle is on. Shuffle no longer repeats a song within them.
- **Upload box** is hidden behind a + button in the header. Dragging files onto the page opens it.
  A file dropped next to the box no longer makes the browser leave the page.
- **Casting:** the next 20 songs (the queue and what follows it) are added to the speaker's own queue,
  so it moves on by itself even when the phone is locked. The page catches up when it wakes.
- **Damaged spots in a song** (corrupt MP3 frames) are skipped instead of stopping playback, on
  this device and on a Cast speaker. If a song keeps failing, the player moves on to the next one.
- **Uploaded songs** show up right away. No refresh, so the music keeps playing.
- **Uploads** follow the server's PHP size limit instead of a fixed 10 MB.
- **Song info card:** while it is open, selecting another song in the list shows that song.
- The selection follows playback when the selected row is the song that was playing.
- The song list only scrolls to the playing song when it is off screen.
- **Song table** uses DataTables instead of bootstrap-table. Search matches words in any order (put
  a phrase in "quotes" to match it exactly), and a third click on a column header restores the
  original order. The refresh button, which did nothing, is gone.
- Updated jQuery (4.1), Tabler (1.8), qrcode-generator (2.0), Lucide icons, getID3 and phpdotenv.
- Docker: base image is `php:8.6.1-apache`.
- **License:** mp3-web is now licensed under [AGPL-3.0-or-later](LICENSE).

### Fixed

- Dragging a playlist in the sidebar shows a clear line where it will land. It was almost invisible.
- Listening sessions: joining on a phone now starts playback, and Play no longer pauses the host.
- Casting: the page follows the speaker to the next song after a playback error, instead of staying on
  the old one. An error in a song's last seconds no longer reloads it.
- Casting from a locked phone: the next songs are sent together with the first one, so the speaker no
  longer stops after the current song. When the phone wakes, the page asks the speaker what it plays.
- Casting: the player no longer keeps showing a song as playing when the speaker stopped, got stuck or
  failed to load it. Pressing Play then loads the song again. A slow cover no longer holds up a song.
- Phones: long-press on a song opens its menu again.
- Phones: the page header stays within the screen instead of zooming the whole page out.
- Upload: files rejected in the browser (wrong type, too big) show a message instead of nothing.
- Playlist rows no longer show a grab cursor on hover.
- The cover play overlay no longer sticks on the selected row with a mouse.
- MP3 comments stored as UTF-8 no longer show up as random Chinese characters.
- Covers embedded in older MP3 tags (ID3v2.2) now show up, and *Save to file* keeps them.

## [2.0.0] - 2026-11-12

A near-complete redesign: accounts, a new player, playlists, casting and listening together.

### Upgrade notes (breaking)

- **Sign-in is now required by default.** A first-run setup screen creates the admin account.
  Set `AUTH_REQUIRED=false` (or turn off "Require sign-in") to keep the old open behaviour,
  or set `ADMIN_USERNAME`/`ADMIN_PASSWORD` to skip setup. `SETUP_TOKEN` protects the setup page.
- The first account takes over existing playlists and favorites; these are now per user.
- Users are stored in SQLite at `data/mp3web.sqlite`. In Docker, keep `data/` and `playlists/` as volumes.
- The single `audio_path` setting became a list of music folders. Old configs are read as one
  folder with subfolders.
- Songs are now served through `stream.php` with signed URLs instead of directly from the web root.
- `.env` is optional; see `.env.example` for the available variables.

### Added

- **Accounts:** users with admin and user roles, remember me, sign-in throttling, Account and
  Users settings, per-user favorites, playlists and settings (global settings stay admin-only).
- **First-run setup** for the admin account, music folders, site title, theme, sign-in and metadata lookup.
- **Activity panel** showing what other users are playing, with Play and Listen along.
- **Multiple music folders** with optional subfolders and an inline folder browser.
- **Playlists:** server-side playlists with a playlist bar, favorites, reordering, M3U import/export,
  details, images, pinning, sidebar reorder, read-only or editable sharing, and drag-and-drop of songs
  onto playlists in the sidebar.
- **Left sidebar** with All songs and playlists.
- **Grid view** with song cards.
- **Cover art**, select and double-click to play, Lucide icons.
- **Queue side panel** (now playing, queue, next from playlist) with drag-to-reorder rows.
- **Lyrics panel** with synced lyrics from LRCLIB.
- **Song info card** that slides in from the right, with online lookup.
- **Song editing** and metadata fetching for the whole library.
- **Google Cast** support with media keys and the cast device's volume on the slider.
- **Listening sessions** (listen together) with member display names, QR code to join and per-user session defaults.
- Right-click context menu for songs.
- Docked three-column player bar with waveform; customizable in the new Player bar settings.
- Autoplay toggle, loudness equalization setting, scroll-to-adjust volume.
- Previous goes back through the play history.
- Themes, accent colors and many more settings in a redesigned, categorized settings dialog that applies changes live.
- Logo, banner, social preview, branded favicons and README screenshots.
- `.env.example`.

### Changed

- Player bar shows the tag title and artist, and a pause button on the playing song's cover.
- Compact phone player bar, two-line song names and a new cover placeholder.
- Toned-down player bar button colors.
- No auto-scroll when the next song starts because the previous one ended.
- README brought up to date with the code.

### Fixed

- Auto-advance to the next song while casting.
- Playback stopping when switching between a cast device and this computer.
- Loudness equalization being far too loud at low volume.
- Lyrics matching a title that is only the artist's name.

### Security

- CSRF protection on all state-changing API requests.
- Song keys are resolved inside the music folders only; `stream.php` only serves audio extensions.

## [1.5.0] - 2025-12-28

### Added

- Light mode option (dark stays default), player theme and opacity settings.
- Reset settings button and `config.default.php`.
- Editable list settings with add/remove buttons.
- Public option for sessions; session settings moved to a separate stylesheet.
- Dynamic favicons that show play/pause state.
- Volume saved in localStorage, taking precedence over the config value.
- Options for which table columns to show by default and a fluid container toggle.

### Changed

- Updated Tabler, bootstrap-table and Bootstrap Icons.
- Download button hidden by default, centered action buttons, new add-to-queue icon.
- Docker image on PHP 8.3 with Apache, installs Composer dependencies and clones `main` with submodules.
- File uploads report per-file success and error counts and validate MIME types against the allowed types.

### Fixed

- Duration formatting (rounding to 60 seconds, float-to-int deprecation).
- Toast messages (#21), event listeners on dynamic elements, volume slider rounding.

### Security

- Path traversal protection in file operations, escaped settings output to prevent XSS.

## [1.4.4] - 2024-10-12

### Added

- Environment variables via `.env` (`vlucas/phpdotenv`).
- Sortable playlist.
- Input warning/success helpers.

### Changed

- Session modal improvements and modal backdrop.
- Volume range in settings shows a percentage; config textareas auto-size.
- Updated Tabler to 1.0.0-beta21 and Dropzone to 6.0.0-beta.2.

### Fixed

- Toasts hiding behind other elements.

## [1.4.3] - 2024-10-11

### Added

- `VERSION` file; the Dockerfile pulls the app from git.

### Fixed

- File uploads.
- Reload script placement and failsafe constants in `_includes.php`.

## [1.4.2] - 2024-10-11

### Fixed

- Page reload.

## [1.4.1] - 2024-10-11

### Added

- `env` config option.

### Fixed

- Config type selection and the `$key` check in `getConfig`.

## [1.4.0] - 2024-10-11

### Added

- Queue system (#6).
- Change the config from the GUI.

### Changed

- Delete button and unnecessary table columns hidden by default; new play/pause button.
- Better file upload error messages.
- Previous resets the current song's time.

### Fixed

- `Array to string conversion` error after the config restructure.

## [1.3.0] - 2024-10-05

### Added

- Auto-scroll to the playing song (with a config option to disable it).
- Favicon.
- API responses shown as toast messages.

### Changed

- Song table uses bootstrap-table; functions moved to `functions.php` and includes to `_includes.php`.

### Fixed

- Download and delete buttons after the table update.

## [1.2.0] - 2024-10-03

### Added

- API for uploading, deleting and downloading songs.
- `config.php` replaces `config.json`.
- Song durations in the table.
- Dockerfile and Composer setup.

### Changed

- Centered player layout.

### Fixed

- Media keys and upload permissions in the Docker image.

## [1.1.1] - 2024-10-01

### Added

- `default_volume` and `include_file_extension` settings.

### Changed

- Improved song indexing.

## [1.1.0] - 2024-10-01

### Added

- Custom audio player with loop, shuffle and volume control.
- Click the volume icon to mute; space toggles play/pause.
- `config.json` for customization.
- Song table with search.

## [1.0.1] - 2024-10-01

### Fixed

- Play/pause behaviour and playlist looping.

## [1.0.0] - 2024-10-01

Initial release.

[Unreleased]: https://github.com/Darknetzz/mp3-web/compare/v2.4.0...dev
[2.4.0]: https://github.com/Darknetzz/mp3-web/compare/v2.3.0...v2.4.0
[2.3.0]: https://github.com/Darknetzz/mp3-web/compare/v2.2.0...v2.3.0
[2.2.0]: https://github.com/Darknetzz/mp3-web/compare/v2.1.1...v2.2.0
[2.1.1]: https://github.com/Darknetzz/mp3-web/compare/v2.1.0...v2.1.1
[2.1.0]: https://github.com/Darknetzz/mp3-web/compare/v2.0.0...v2.1.0
[2.0.0]: https://github.com/Darknetzz/mp3-web/compare/v1.5.0...v2.0.0
[1.5.0]: https://github.com/Darknetzz/mp3-web/compare/v1.4.4...v1.5.0
[1.4.4]: https://github.com/Darknetzz/mp3-web/compare/v1.4.3...v1.4.4
[1.4.3]: https://github.com/Darknetzz/mp3-web/compare/v1.4.2...v1.4.3
[1.4.2]: https://github.com/Darknetzz/mp3-web/compare/v1.4.1...v1.4.2
[1.4.1]: https://github.com/Darknetzz/mp3-web/compare/v1.4.0...v1.4.1
[1.4.0]: https://github.com/Darknetzz/mp3-web/compare/v1.3.0...v1.4.0
[1.3.0]: https://github.com/Darknetzz/mp3-web/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/Darknetzz/mp3-web/compare/v1.1.1...v1.2.0
[1.1.1]: https://github.com/Darknetzz/mp3-web/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/Darknetzz/mp3-web/compare/v1.0.1...v1.1.0
[1.0.1]: https://github.com/Darknetzz/mp3-web/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/Darknetzz/mp3-web/releases/tag/v1.0.0
