<?php

/* ───────────────────────── Listening session modal ──────────────────────── */
echo '
<div class="modal fade" id="sessionModal" tabindex="-1" aria-labelledby="sessionModalLabel" aria-hidden="true">
  <div class="modal-dialog modal-xl">
    <div class="modal-content">
      <div class="modal-header">
        <h1 class="modal-title" id="sessionModalLabel">Listen together</h1>
        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
        <div class="modal-status bg-primary"></div>
      </div>
      <div class="modal-body">

      <!-- # NOTE: Your display name (shown to others in a session) -->
      <form class="displayNameForm mx-2 mb-2" autocomplete="off">
        <label class="form-label" for="displayNameInput">Your name</label>
        <div class="input-group" style="max-width: 420px;">
          <span class="input-group-text">'.icon("user", 1.2, 0).'</span>
          <input type="text" class="form-control" id="displayNameInput" name="name" maxlength="30" required
                 placeholder="What others in the session see">
          <button type="submit" class="btn btn-outline-primary">Save</button>
        </div>
      </form>

      <!-- # NOTE: Session defaults (per user; saved by session.js via setUserPrefs) -->
      <div class="mx-2 mb-3">
        <a class="text-muted small d-inline-flex align-items-center gap-1" data-bs-toggle="collapse" href="#sessionDefaults"
           role="button" aria-expanded="false" aria-controls="sessionDefaults">
          '.icon("settings", 1, 0).' Session defaults
        </a>
        <div class="collapse" id="sessionDefaults">
          <div class="card card-body mt-2" style="max-width: 520px;">
            <p class="text-muted small mb-2">Used for sessions you create.</p>
            <label class="form-check form-switch d-flex align-items-center gap-2 mb-2">
              <input class="form-check-input m-0" type="checkbox" data-pref="session_allow_all">
              <span>Let everyone control playback</span>
            </label>
            <label class="form-check form-switch d-flex align-items-center gap-2 mb-2">
              <input class="form-check-input m-0" type="checkbox" data-pref="session_public">
              <span>Make sessions public</span>
            </label>
            <label class="form-check form-switch d-flex align-items-center gap-2 mb-2">
              <input class="form-check-input m-0" type="checkbox" data-pref="session_share_playback">
              <span>Start with what I&rsquo;m playing <small class="text-muted">(off: start with nothing playing)</small></span>
            </label>
            <label class="form-label small mb-1" for="prefSessionName">Default session name</label>
            <input type="text" class="form-control" id="prefSessionName" data-pref="session_name" maxlength="40"
                   placeholder="Leave empty for &ldquo;Session ABCD1234&rdquo;">
          </div>
        </div>
      </div>

      <!-- # NOTE: Not in a session: create / join -->
      <div class="sessionLobby">
      <div class="d-flex flex-column flex-md-row justify-content-around">

        <div class="card m-2 w-100">
          <div class="card-status-top bg-success"></div>
          <h4 class="card-header text-center">Create session</h4>
          <div class="card-body text-center">
            <p class="text-muted">Start a session and invite others. Everyone hears the same song, in sync.</p>
            <a href="javascript:void(0);" class="btn btn-success m-2 sessionBtn" data-target="#createSessionForm">
                '.icon("user-plus", 2).'
            </a>
            <form class="sessionForm" id="createSessionForm" style="display:none;" method="POST">
              <input type="text" class="form-control m-1 w-100" name="name" maxlength="40" placeholder="Session name (optional)">
              <div class="m-2 d-flex flex-column align-items-center gap-1">
                <label class="form-check d-inline-flex align-items-center gap-2">
                  <input type="checkbox" class="form-check-input m-0" name="public" value="1">
                  <span>Public <small class="text-muted">(listed for anyone on this server to join)</small></span>
                </label>
                <label class="form-check d-inline-flex align-items-center gap-2">
                  <input type="checkbox" class="form-check-input m-0" name="allow_all" value="1">
                  <span>Let everyone control playback</span>
                </label>
              </div>
              <div class="btn-group w-100 m-1">
                <button type="submit" class="btn btn-success m-1">Create session</button>
                <a href="javascript:void(0);" class="btn btn-secondary m-1 cancelSessionBtn">Cancel</a>
              </div>
            </form>
          </div>
        </div>

        <div class="card m-2 w-100">
          <div class="card-status-top bg-primary"></div>
          <h4 class="card-header text-center">Join session</h4>
          <div class="card-body text-center">
            <p class="text-muted">Join with a code, or pick a public session below.</p>
            <div class="mb-2">
              <div class="text-muted small mb-1">Play the music on</div>
              <div class="btn-group" role="group" aria-label="Where to play the session">
                <input type="radio" class="btn-check" name="sessionSpeakerChoice" id="sessionSpeakerHere" value="here" autocomplete="off" checked>
                <label class="btn btn-outline-primary" for="sessionSpeakerHere">'.icon("volume-2", 1.2, 0).' My speaker</label>
                <input type="radio" class="btn-check" name="sessionSpeakerChoice" id="sessionSpeakerHost" value="host" autocomplete="off">
                <label class="btn btn-outline-primary" for="sessionSpeakerHost">'.icon("volume-x", 1.2, 0).' Host&rsquo;s speaker only</label>
              </div>
              <div class="text-muted small mt-1">Host&rsquo;s speaker only: this device stays silent and works as a remote.</div>
            </div>
            <a href="javascript:void(0);" class="btn btn-primary m-2 sessionBtn" data-target="#joinSessionForm">
                '.icon("users", 2).'
            </a>
            <form class="sessionForm" id="joinSessionForm" style="display:none;" method="POST">
              <input type="text" class="form-control m-1 w-100 font-monospace" name="sessionCode" maxlength="8"
                     placeholder="Session code (8 characters)" autocomplete="off" spellcheck="false">
              <div class="btn-group w-100 m-1">
                <button type="submit" class="btn btn-primary m-1">Join session</button>
                <a href="javascript:void(0);" class="btn btn-secondary m-1 cancelSessionBtn">Cancel</a>
              </div>
            </form>
            <h5 class="mt-3 text-start">Public sessions</h5>
            <div class="sessionPublicList text-start"></div>
          </div>
        </div>

      </div>
      </div>

      <!-- # NOTE: In a session -->
      <div class="sessionActive" style="display:none;">
        <div class="card m-2">
          <div class="card-status-top bg-green"></div>
          <div class="card-body text-center">
            <h2 class="sessionName mb-1"></h2>
            <div class="mb-3">
              <span class="sessionListening fw-bold"></span> listening
              <span class="badge sessionRoleBadge ms-2"></span>
            </div>
            <div class="text-muted small">Session code</div>
            <div class="sessionCodeText font-monospace fs-1 mb-3"></div>
            <div class="sessionQr mx-auto mb-2" role="img" aria-label="QR code with the invite link" style="display:none;"></div>
            <div class="sessionQrHint text-muted small mb-3" style="display:none;">Scan to join on a phone</div>
            <div class="input-group mb-3 mx-auto" style="max-width: 520px;">
              <input type="text" class="form-control sessionInviteLink" readonly aria-label="Invite link">
              <button type="button" class="btn btn-outline-primary copyInviteBtn">'.icon("link", 1.2, 0).' Copy invite link</button>
            </div>
            <div class="mx-auto mb-3 text-start" style="max-width: 520px;">
              <div class="text-muted small mb-1">Members</div>
              <div class="list-group sessionMembers"></div>
            </div>
            <div class="sessionGuestOnly mb-3" style="display:none;">
              <label class="form-check form-switch d-inline-flex align-items-center gap-2">
                <input class="form-check-input m-0" type="checkbox" id="sessionPlayHere" checked>
                <span>Play on my speaker too <small class="text-muted">(off: only on the host&rsquo;s speaker)</small></span>
              </label>
            </div>
            <div class="sessionHostOnly mb-3" style="display:none;">
              <label class="form-check form-switch d-inline-flex align-items-center gap-2">
                <input class="form-check-input m-0" type="checkbox" id="sessionAllowAll">
                <span>Let everyone control playback</span>
              </label>
            </div>
            <button type="button" class="btn btn-danger leaveSessionBtn">'.icon("log-out", 1.2, 0).' Leave session</button>
          </div>
        </div>
      </div>

      </div>
    </div>
  </div>
</div>
';

/* ──────────────────────── Song info: images, metadata job ───────────────── */
# Shown in Settings → Song info under the settings rows.
function songInfoHtml(): string {
  return libraryImagesHtml() . metaJobHtml();
}

# Opens the album and artist images dialog (libraryimages.js).
function libraryImagesHtml(): string {
  return '
            <div class="settingsCard metaJob" data-search="album artist images covers pictures artwork">
              <div class="metaJobHead">
                <div class="settingText">
                  <div class="settingName">Album and artist images</div>
                  <div class="settingDesc">Songs without their own cover show the image of their album, or else of their artist.</div>
                </div>
                <div class="metaJobControls">
                  <button type="button" class="btn btn-sm btn-outline-secondary btn-pill" data-library-images>'.icon("image", 0.9, 1).'Choose images</button>
                </div>
              </div>
            </div>';
}

# The Fetch metadata job; driven by songedit.js.
function metaJobHtml(): string {
  $modes = '';
  foreach (METAJOB_MODES as $value => $label) {
    $modes .= '<option value="'.settingsEsc($value).'">'.settingsEsc($label).'</option>';
  }
  return '
            <div class="settingsCard metaJob" data-search="fetch metadata musicbrainz job library lookup songs without info edit">
              <div class="metaJobHead">
                <div class="settingText">
                  <div class="settingName">Fetch metadata</div>
                  <div class="settingDesc">Look up every song now instead of when its card is opened. Runs on the server, so you can close this page. About 5 seconds per new song.</div>
                </div>
                <div class="metaJobControls">
                  <select class="form-select form-select-sm metaJobMode" aria-label="Which songs">'.$modes.'</select>
                  <button type="button" class="btn btn-sm btn-success btn-pill metaJobStart">'.icon("play", 0.9, 0, true).' Start</button>
                  <button type="button" class="btn btn-sm btn-outline-danger btn-pill metaJobStop" hidden>'.icon("square", 0.9, 0, true).' Stop</button>
                </div>
              </div>
              <div class="metaJobProgress" hidden>
                <div class="progress progress-sm"><div class="progress-bar bg-success" role="progressbar" style="width:0%"></div></div>
                <div class="metaJobStats small text-secondary"></div>
                <div class="metaJobCurrent small text-truncate"></div>
              </div>
              <div class="metaJobMessage small" hidden></div>
              <details class="metaJobLogWrap" hidden><summary class="small text-secondary">Log</summary><pre class="metaJobLog small"></pre></details>
              <div class="metaJobUnknown">
                <div class="settingName mt-3">Songs without info</div>
                <div class="settingDesc mb-2">Not found online. Add their info by hand, or paste a MusicBrainz link for the right song.</div>
                <div class="metaJobUnknownList"></div>
              </div>
            </div>';
}

/* ───────────────────────────── Account and users ──────────────────────── */
# Change, adjust and remove your profile image (account.js).
function avatarButtonsHtml(array $u): string {
  $hide = userAvatar($u) === null ? ' hidden' : '';
  return '<div class="avatarButtons">
              <button type="button" class="btn btn-sm btn-outline-secondary btn-pill" data-avatar="choose">'.icon("image", 0.9, 1).'Choose image</button>
              <button type="button" class="btn btn-sm btn-outline-secondary btn-pill" data-avatar="adjust"'.$hide.'>'.icon("crop", 0.9, 1).'Adjust</button>
              <button type="button" class="btn btn-sm btn-outline-danger btn-pill" data-avatar="remove"'.$hide.'>'.icon("image-off", 0.9, 1).'Remove</button>
            </div>';
}

# Settings → Account: your name, password and sharing (account.js).
function accountHtml(): string {
  $u = currentUser();
  if (!$u || (int) $u['id'] <= 0) {
    return '<div class="settingsCard"><div class="settingRow"><div class="settingText"><div class="settingDesc">'
         . 'Sign-in is off and nobody has an account yet. Create one under <a href="#settings-users" class="openSettingsSection" data-section="settings-users">Users</a>.</div></div></div></div>';
  }
  return '
            <div class="settingsCard accountCard" data-search="account name profile image picture avatar photo password sign out share playing activity listening history profile statistics spotify import connect">
              <div class="settingRow">
                <div class="settingText">
                  <div class="settingName">'.(isSignedIn() ? 'Signed in as ' : 'Using the account ').settingsEsc($u['username']).'</div>
                  <div class="settingDesc">'.(!isSignedIn() ? 'Sign-in is off, so everyone uses this account. Turn on “Require sign-in” under Users to give people their own.' : ($u['role'] === 'admin' ? 'Admin: you manage users, music folders and settings for everyone.' : 'Your playlists, favorites and look are your own.')).'</div>
                </div>'.(isSignedIn() ? '
                <div class="settingControl"><button type="button" class="btn btn-sm btn-outline-secondary btn-pill logoutBtn">'.icon("log-out", 0.9, 1).'Sign out</button></div>' : '').'
              </div>
              <div class="settingRow accountImage">
                '.userAvatarHtml($u, 'myAvatar profileAvatar').'
                <div class="settingText">
                  <div class="settingName">Profile image</div>
                  <div class="settingDesc">Shown to others next to your name. You can also drop an image here.</div>
                </div>
                <div class="settingControl">'.avatarButtonsHtml($u).'</div>
              </div>
              <div class="settingRow">
                <div class="settingText">
                  <div class="settingName"><label for="accountDisplayName">Display name</label></div>
                  <div class="settingDesc">Shown to others in listen-together sessions and the Activity panel.</div>
                </div>
                <div class="settingControl"><input type="text" class="form-control accountDisplayName" id="accountDisplayName" maxlength="'.AUTH_DISPLAY_MAX.'" value="'.settingsEsc(userDisplayName($u)).'"></div>
              </div>
              <div class="settingRow">
                <div class="settingText">
                  <div class="settingName">Show others what I\'m playing</div>
                  <div class="settingDesc">Other users see your song in their Activity panel and can listen along.</div>
                </div>
                <div class="settingControl"><label class="form-check form-switch settingSwitch m-0"><input class="form-check-input accountSharePlaying" type="checkbox" role="switch" aria-label="Show others what I\'m playing"'.(!empty($u['share_playing']) ? ' checked' : '').'></label></div>
              </div>
              <div class="settingRow">
                <div class="settingText">
                  <div class="settingName">Keep my listening history</div>
                  <div class="settingDesc">Counts your plays and listening time for <a href="#" class="openProfile">your profile</a>. Only you can see it.</div>
                </div>
                <div class="settingControl d-flex align-items-center gap-2"><button type="button" class="btn btn-sm btn-outline-danger btn-pill clearHistoryBtn">Clear history</button>
                  <label class="form-check form-switch settingSwitch m-0"><input class="form-check-input accountTrackHistory" type="checkbox" role="switch" aria-label="Keep my listening history"'.(!empty($u['track_history']) ? ' checked' : '').'></label></div>
              </div>
              <div class="settingRow accountSpotify" hidden>
                <div class="settingText">
                  <div class="settingName">Spotify</div>
                  <div class="settingDesc"></div>
                </div>
                <div class="settingControl"><button type="button" class="btn btn-sm btn-pill"></button></div>
              </div>
              <form class="settingRow settingRowWide accountPassword" autocomplete="on">
                <div class="settingText">
                  <div class="settingName">Change password</div>
                  <div class="settingDesc">Signs you out on your other devices.</div>
                </div>
                <div class="accountPasswordFields">
                  <input type="text" name="username" value="'.settingsEsc($u['username']).'" autocomplete="username" hidden>
                  <input type="password" class="form-control" name="current_password" placeholder="Current password" autocomplete="current-password" aria-label="Current password" required>
                  <input type="password" class="form-control" name="new_password" placeholder="New password" autocomplete="new-password" minlength="'.AUTH_PASSWORD_MIN.'" aria-label="New password" required>
                  <button type="submit" class="btn btn-sm btn-success btn-pill">'.icon("key-round", 0.9, 1).'Change</button>
                </div>
              </form>
            </div>';
}

# Settings → Users (admins): the people who can sign in (account.js fills the list).
function usersHtml(): string {
  if (!isAdmin()) return '';
  return '
            <div class="settingsCard usersCard" data-search="users accounts admin add user password role delete">
              <div class="usersList" aria-live="polite"><div class="text-secondary small p-2">Loading…</div></div>
              <form class="usersAdd" autocomplete="off">
                <div class="settingName mb-2">'.icon("user-plus", 1, 0).' Add a user</div>
                <div class="usersAddFields">
                  <input type="text" class="form-control" name="username" placeholder="Username" autocapitalize="none" spellcheck="false" pattern="[A-Za-z0-9._\-]{2,32}" aria-label="Username" required>
                  <input type="text" class="form-control" name="display_name" placeholder="Display name (optional)" maxlength="'.AUTH_DISPLAY_MAX.'" aria-label="Display name">
                  <input type="password" class="form-control" name="password" placeholder="Password" autocomplete="new-password" minlength="'.AUTH_PASSWORD_MIN.'" aria-label="Password" required>
                  <select class="form-select" name="role" aria-label="Role"><option value="user">User</option><option value="admin">Admin</option></select>
                  <button type="submit" class="btn btn-success btn-pill">Add</button>
                </div>
              </form>
            </div>';
}

/* ─────────────────────────────── Song editor ──────────────────────────── */
# Edit a song's info (songedit.js): saved as an app override, or into the file's tags.
$editFields = [
  ["title",  "Title",   "text",   "col-12"],
  ["artist", "Artist",  "text",   "col-12"],
  ["album",  "Album",   "text",   "col-12 col-sm-8"],
  ["year",   "Year",    "text",   "col-6 col-sm-4"],
  ["genre",  "Genre",   "text",   "col-6 col-sm-8"],
  ["track",  "Track",   "text",   "col-6 col-sm-4"],
];
$editFieldsHtml = '';
foreach ($editFields as [$key, $label, $type, $col]) {
  $editFieldsHtml .= '
          <div class="'.$col.'">
            <label class="form-label small mb-1" for="songEdit-'.$key.'">'.$label.'</label>
            <input type="'.$type.'" class="form-control songEditField" id="songEdit-'.$key.'" name="'.$key.'" maxlength="300" autocomplete="off">
          </div>';
}
echo '
<div class="modal fade" id="songEditModal" tabindex="-1" aria-labelledby="songEditModalLabel" aria-hidden="true">
  <div class="modal-dialog modal-lg modal-dialog-scrollable modal-fullscreen-sm-down">
    <form class="modal-content songEditForm" autocomplete="off">
      <div class="modal-header">
        <div class="min-w-0">
          <h1 class="modal-title" id="songEditModalLabel">Edit song info</h1>
          <div class="songEditFile small text-secondary text-truncate"></div>
        </div>
        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
      </div>
      <div class="modal-body">
        <div class="songEditLayout">
          <div class="songEditCoverCol">
            <button type="button" class="coverThumb songEditCover" data-cover="choose" title="Choose or drop a cover image" aria-label="Choose a cover image">
              <img class="coverImg" alt="" hidden>
            </button>
            <input type="file" class="songEditCoverInput" accept="image/jpeg,image/png,image/gif,image/webp" hidden>
            <div class="songEditCoverButtons">
              <button type="button" class="btn btn-sm btn-ghost-secondary" data-cover="choose">'.icon("upload", 0.9, 0).' Choose</button>
              <button type="button" class="btn btn-sm btn-ghost-secondary" data-cover="adjust" title="Move or zoom the cover" hidden>'.icon("crop", 0.9, 0).' Adjust</button>
              <button type="button" class="btn btn-sm btn-ghost-danger" data-cover="remove" hidden>'.icon("trash-2", 0.9, 0).' Remove</button>
            </div>
            <div class="songEditCoverNote small text-secondary"></div>
            <div class="songEditImages" hidden>
              <div class="libImgList"></div>
              <div class="songEditImagesNote small text-secondary">Shown for songs without their own cover.</div>
              <button type="button" class="btn btn-sm btn-link px-0" data-library-images>All albums and artists</button>
            </div>
          </div>
          <div class="songEditFields row g-2">'.$editFieldsHtml.'
            <div class="col-12">
              <label class="form-label small mb-1" for="songEdit-comment">Comment</label>
              <textarea class="form-control songEditField" id="songEdit-comment" name="comment" rows="2" maxlength="300"></textarea>
            </div>
            <div class="col-12">
              <label class="form-label small mb-1" for="songEdit-mbid">MusicBrainz recording</label>
              <input type="text" class="form-control" id="songEdit-mbid" name="mbid" autocomplete="off" placeholder="https://musicbrainz.org/recording/…">
              <div class="form-hint small text-secondary mt-1">Optional. Paste the link of the right song on musicbrainz.org to use it for release info, cover and similar artists.</div>
            </div>
          </div>
        </div>
        <p class="songEditHint small text-secondary mt-3 mb-0">Empty fields keep the file’s own value (shown in grey). <strong>Save</strong> keeps your changes in this app only; <strong>Save to file</strong> writes them into the song’s tags, so other players see them too.</p>
      </div>
      <div class="modal-footer songEditFooter">
        <button type="button" class="btn btn-ghost-secondary btn-pill songEditFill" title="Fill empty fields from MusicBrainz">'.icon("globe", 0.9, 0).' Fill from MusicBrainz</button>
        <button type="button" class="btn btn-ghost-danger btn-pill songEditReset" title="Forget your changes in this app">Reset</button>
        <span class="flex-grow-1"></span>
        <button type="button" class="btn btn-outline-secondary btn-pill songEditToFile">'.icon("save", 0.9, 0).' Save to file</button>
        <button type="submit" class="btn btn-success btn-pill songEditSave">Save</button>
      </div>
    </form>
  </div>
</div>
';

/* ────────────────────────────── Settings Modal ──────────────────────────── */

# Settings are grouped by key; anything not listed here ends up under "Other".
$settingsCategories = [
  "account"    => ["name" => "Account",    "icon" => "user-cog",        "keys" => [], "extra" => "accountHtml"],
  "users"      => ["name" => "Users",      "icon" => "users",           "keys" => ["auth_required"], "extra" => "usersHtml"],
  "general"    => ["name" => "General",    "icon" => "sliders-horizontal", "keys" => ["site_title", "no_song_text", "env"]],
  "library"    => ["name" => "Library",    "icon" => "list-video", "keys" => ["music_folders", "allowed_types", "include_file_extension", "default_sort", "default_sort_order", "default_table_cols", "spotify_client_id"]],
  "songinfo"   => ["name" => "Song info",  "icon" => "disc-3",          "keys" => ["online_metadata", "acoustid_key"], "extra" => "songInfoHtml"],
  "playback"   => ["name" => "Playback",   "icon" => "circle-play", "keys" => ["autoplay_next", "default_volume", "loudness_equalization", "seek_step", "start_shuffle", "start_repeat", "remember_position", "auto_scroll", "auto_scroll_on_end", "cast_end_action"]],
  "appearance" => ["name" => "Appearance", "icon" => "palette",         "keys" => ["player_theme", "custom_base", "custom_background", "custom_surface", "custom_text", "accent_color", "custom_accent"]],
  "player"     => ["name" => "Player bar", "icon" => "music",           "keys" => ["player_position", "player_size", "player_buttons", "player_show_cover", "player_progress", "player_time_format", "show_waveform", "waveform_placement", "waveform_style", "waveform_bars", "waveform_color", "waveform_custom_color", "waveform_opacity", "waveform_sensitivity", "use_legacy_player"]],
  "layout"     => ["name" => "Layout",     "icon" => "panels-top-left", "keys" => ["playlist_nav", "side_column", "show_upload", "hold_song_menu", "compact_rows", "fluid-container"]],
  "background" => ["name" => "Background", "icon" => "image",           "keys" => ["background_image", "background_dim", "background_blur"]],
  "other"      => ["name" => "Other",      "icon" => "ellipsis", "keys" => []],
];

# Rows that only make sense for a particular value of another setting.
$settingsShowWhen = [
  "custom_base"       => "player_theme=custom",
  "custom_background" => "player_theme=custom",
  "custom_surface"    => "player_theme=custom",
  "custom_text"       => "player_theme=custom",
  "custom_accent"     => "accent_color=custom",
  "background_dim"    => "background_image!=",
  "background_blur"   => "background_image!=",
  "auto_scroll_on_end" => "auto_scroll=true",
  # Several rules joined with & must all hold
  "waveform_placement"    => "show_waveform=true",
  "waveform_style"        => "show_waveform=true",
  "waveform_bars"         => "show_waveform=true",
  "waveform_color"        => "show_waveform=true",
  "waveform_custom_color" => "show_waveform=true&waveform_color=custom",
  "waveform_opacity"      => "show_waveform=true&waveform_placement=background",
  "waveform_sensitivity"  => "show_waveform=true",
];

$accentSwatches = [
  "green" => "#2fb344", "blue" => "#3b82f6", "purple" => "#a855f7", "pink" => "#ec4899",
  "orange" => "#f97316", "red" => "#ef4444", "teal" => "#14b8a6", "yellow" => "#eab308",
];

function settingsEsc($v): string {
  return htmlspecialchars((string) $v, ENT_QUOTES, 'UTF-8');
}

function formatRangeValue($value, string $format): string {
  if ($format === "px") return round((float) $value) . " px";
  if ($format === "count") return (float) $value == 0 ? "Auto" : (string) round((float) $value);
  return round((float) $value * 100) . "%";
}

/** The input for one setting. Every control carries .settingInput and data-key. */
# One music folder in the "folders" setting (js.php builds the same markup for new ones).
function folderItemHtml(string $path, bool $recursive, ?array $stats): string {
  $id = "folderSub-" . substr(sha1($path), 0, 8);
  if ($stats === null) {
    $status = "";
  } elseif (!$stats["exists"]) {
    $status = '<span class="text-danger">Not found</span>';
  } else {
    $status = $stats["songs"] . ($stats["songs"] === 1 ? " song" : " songs")
            . ($stats["hidden"] ? " · " . $stats["hidden"] . " hidden (also in an earlier folder)" : "");
  }
  return '<li class="folderItem" data-path="'.settingsEsc($path).'">
            '.icon("folder", 1.1, 0).'
            <span class="folderInfo"><span class="folderName">'.settingsEsc($path).'</span><span class="folderStatus">'.$status.'</span></span>
            <label class="form-check form-switch folderSub m-0" for="'.$id.'">
              <input class="form-check-input folderRecursive" type="checkbox" role="switch" id="'.$id.'"'.($recursive ? ' checked' : '').'>
              <span class="form-check-label">Subfolders</span>
            </label>
            <button type="button" class="folderRemove" aria-label="Remove '.settingsEsc($path).'">&times;</button>
          </li>';
}

function renderSettingControl(string $key, array $setting): string {
  global $accentSwatches;
  $type  = $setting["type"] ?? "string";
  $value = $setting["value"] ?? "";
  $attrs = $setting["attributes"] ?? [];
  $k     = settingsEsc($key);
  $id    = "cfg-" . preg_replace('/[^a-z0-9_-]/i', '', $key);

  switch ($type) {
    case "bool":
      $on = ($value === true || $value === "true" || $value === 1 || $value === "1");
      return '<label class="form-check form-switch settingSwitch m-0">
                <input class="form-check-input settingInput" type="checkbox" role="switch" id="'.$id.'" data-key="'.$k.'"'.($on ? ' checked' : '').'>
              </label>';

    case "selection":
      $options = is_array($setting["options"] ?? null) ? $setting["options"] : [];
      if (count($options) <= 4) {
        $html = '<div class="settingSegmented" role="radiogroup">';
        foreach ($options as $optValue => $optName) {
          $optId = $id . "-" . preg_replace('/[^a-z0-9_-]/i', '', (string) $optValue);
          $html .= '<input type="radio" class="btn-check settingInput" name="'.$id.'" id="'.$optId.'" value="'.settingsEsc($optValue).'" data-key="'.$k.'"'.((string) $optValue === (string) $value ? ' checked' : '').'>'
                .  '<label class="segBtn" for="'.$optId.'">'.settingsEsc($optName).'</label>';
        }
        return $html . '</div>';
      }
      $html = '<select class="form-select settingInput" id="'.$id.'" data-key="'.$k.'">';
      foreach ($options as $optValue => $optName) {
        $html .= '<option value="'.settingsEsc($optValue).'"'.((string) $optValue === (string) $value ? ' selected' : '').'>'.settingsEsc($optName).'</option>';
      }
      $html .= '</select>';
      if ($key === "accent_color") {
        $swatch = $accentSwatches[$value] ?? "var(--tblr-success)";
        $html = '<div class="d-flex align-items-center gap-2"><span class="accentDot" style="background:'.settingsEsc($swatch).'"></span>'.$html.'</div>';
      }
      return $html;

    case "range":
      $min    = $attrs["min"] ?? 0;
      $max    = $attrs["max"] ?? 1;
      $step   = $attrs["step"] ?? 0.05;
      $format = $attrs["format"] ?? "percent";
      return '<div class="settingRangeWrap">
                <input type="range" class="form-range settingInput settingRange" id="'.$id.'" data-key="'.$k.'" data-format="'.settingsEsc($format).'"
                       min="'.settingsEsc($min).'" max="'.settingsEsc($max).'" step="'.settingsEsc($step).'" value="'.settingsEsc($value).'">
                <output class="settingRangeValue" for="'.$id.'">'.formatRangeValue($value, $format).'</output>
              </div>';

    case "number":
      $unit = $attrs["unit"] ?? "";
      return '<div class="input-group settingNumber">
                <input type="number" class="form-control settingInput" id="'.$id.'" data-key="'.$k.'"
                       min="'.settingsEsc($attrs["min"] ?? "").'" max="'.settingsEsc($attrs["max"] ?? "").'" step="'.settingsEsc($attrs["step"] ?? 1).'" value="'.settingsEsc($value).'">
                '.($unit !== "" ? '<span class="input-group-text">'.settingsEsc($unit).'</span>' : '').'
              </div>';

    case "color":
      return '<div class="d-flex align-items-center gap-2 justify-content-end">
                <span class="settingColorHex font-monospace small text-secondary">'.settingsEsc($value).'</span>
                <input type="color" class="form-control form-control-color settingInput" id="'.$id.'" data-key="'.$k.'" value="'.settingsEsc($value).'">
              </div>';

    case "array":
      $items = is_array($value) ? $value : [];
      $html  = '<div class="settingChips" data-key="'.$k.'">';
      foreach ($items as $item) {
        $html .= '<span class="settingChip"><span class="chipText">'.settingsEsc($item).'</span>'
              .  '<button type="button" class="chipRemove" aria-label="Remove '.settingsEsc($item).'">&times;</button></span>';
      }
      $html .= '<input type="text" class="chipAdd" placeholder="Add…" aria-label="Add item" size="6">';
      return $html . '</div>';

    case "folders":
      $stats = musicFolderStats();
      $html  = '<div class="settingFolders" data-key="'.$k.'"><ul class="folderList">';
      foreach (musicFolders() as $i => $f) {
        $html .= folderItemHtml($f["path"], $f["recursive"], $stats[$i] ?? null);
      }
      return $html . '</ul>
        <button type="button" class="btn btn-sm btn-outline-secondary btn-pill folderAddBtn" aria-expanded="false">'.icon("folder-plus", 1, 0).' Add folder…</button>
        <div class="folderBrowser" hidden>
          <div class="folderBrowserBar">
            <button type="button" class="btn btn-sm btn-ghost-secondary folderUp" title="Up one folder" aria-label="Up one folder">'.icon("corner-left-up", 1.1, 0).'</button>
            <input type="text" class="form-control form-control-sm folderPathInput" aria-label="Folder path" placeholder="/path/to/music" spellcheck="false" autocomplete="off">
          </div>
          <ul class="folderDirs" aria-label="Subfolders"></ul>
          <div class="folderBrowserButtons">
            <button type="button" class="btn btn-sm btn-outline-secondary btn-pill folderCancel">Cancel</button>
            <button type="button" class="btn btn-sm btn-success btn-pill folderUse">Add this folder</button>
          </div>
        </div>
      </div>';

    case "multiselect":
      $options  = is_array($setting["options"] ?? null) ? $setting["options"] : [];
      $selected = is_array($value) ? $value : [];
      $html = '<div class="settingMulti settingSegmented flex-wrap justify-content-end" data-key="'.$k.'">';
      // A list of values, or a value => label map
      $labelled = !array_is_list($options);
      foreach ($options as $optKey => $optLabel) {
        $opt   = $labelled ? (string) $optKey : (string) $optLabel;
        $optId = $id . "-" . preg_replace('/[^a-z0-9_-]/i', '', $opt ?: "x") . "-" . substr(md5($opt), 0, 4);
        $html .= '<input type="checkbox" class="btn-check multiOpt" id="'.$optId.'" value="'.settingsEsc($opt).'"'.(in_array($opt, $selected, true) ? ' checked' : '').'>'
              .  '<label class="segBtn" for="'.$optId.'">'.settingsEsc($optLabel).'</label>';
      }
      return $html . '</div>';

    default:
      return '<input type="text" class="form-control settingInput" id="'.$id.'" data-key="'.$k.'" value="'.settingsEsc(is_array($value) ? implode(", ", $value) : $value).'">';
  }
}

# Build the rows per category
# Settings that change server-rendered markup or the song list: they need a page reload.
$settingsNeedReload = ["env", "music_folders", "allowed_types", "include_file_extension", "use_legacy_player", "playlist_nav", "show_upload"];

$categoryOf = [];
foreach ($settingsCategories as $catKey => $cat) {
  foreach ($cat["keys"] as $settingKey) $categoryOf[$settingKey] = $catKey;
}
$categoryRows = array_fill_keys(array_keys($settingsCategories), []);
$settingsAdmin = isAdmin();
$settingsHaveAccounts = currentUserId() > 0;
foreach (CONFIG as $key => $setting) {
  if (!is_array($setting)) continue;
  $global = !configIsUserScope($setting);
  if ($global && !$settingsAdmin) continue; // only admins see and change these
  $name   = $setting["name"] ?? $key;
  $desc   = $setting["description"] ?? "";
  $search = strtolower($name . " " . $desc . " " . $key);
  $when   = isset($settingsShowWhen[$key]) ? ' data-show-when="'.settingsEsc($settingsShowWhen[$key]).'"' : '';
  $reload = in_array($key, $settingsNeedReload, true);
  $wide   = ($setting["type"] ?? "") === "folders"; // control under the text, full width
  $categoryRows[$categoryOf[$key] ?? "other"][$key] = '
            <div class="settingRow'.($wide ? ' settingRowWide' : '').'" data-setting="'.settingsEsc($key).'" data-search="'.settingsEsc($search).'"'.$when.($reload ? ' data-reload="1"' : '').'>
              <div class="settingText">
                <div class="settingName" title="'.settingsEsc($key).'">'.settingsEsc($name).($global && $settingsHaveAccounts ? ' <span class="badge bg-secondary-lt settingScope" title="Applies to every user">All users</span>' : '').' <span class="settingSaved">'.icon("circle-check", 0.9, 0).'</span></div>
                <div class="settingDesc">'.settingsEsc($desc).($reload ? ' <span class="settingReloadNote">Requires reload</span>' : '').'</div>
              </div>
              <div class="settingControl">'.(($key === "auth_required" && envBool("AUTH_REQUIRED") !== null) ? '<span class="text-secondary small">Set by <code>AUTH_REQUIRED</code></span>' : renderSettingControl($key, $setting)).'</div>
            </div>';
}

$navHtml = "";
$sectionsHtml = "";
foreach ($settingsCategories as $catKey => $cat) {
  $rows  = $categoryRows[$catKey];
  $extra = isset($cat["extra"]) ? $cat["extra"]() : '';
  if (empty($rows) && $extra === '') continue;
  $ordered = [];
  foreach ($cat["keys"] as $settingKey) {
    if (isset($rows[$settingKey])) {
      $ordered[] = $rows[$settingKey];
      unset($rows[$settingKey]);
    }
  }
  $navHtml .= '<a href="#settings-'.$catKey.'" class="settingsNavLink" data-target="settings-'.$catKey.'">'.icon($cat["icon"], 1, 0).'<span>'.$cat["name"].'</span></a>';
  $sectionsHtml .= '
          <section class="settingsSection" id="settings-'.$catKey.'">
            <h2 class="settingsSectionTitle">'.$cat["name"].'</h2>
            '.($ordered || $rows ? '<div class="settingsCard">'.implode("", $ordered).implode("", $rows).'
            </div>' : '').$extra.'
          </section>';
}

echo '
<div class="modal fade settingsModal" id="configModal" tabindex="-1" aria-labelledby="configModalLabel" aria-hidden="true">
  <div class="modal-dialog modal-xl modal-dialog-scrollable modal-fullscreen-lg-down">
    <div class="modal-content">
      <div class="modal-header settingsHeader">
        <div class="w-100">
          <div class="d-flex align-items-center justify-content-between">
            <h1 class="settingsTitle" id="configModalLabel">Settings</h1>
            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
          </div>
          <div class="settingsSearch">
            '.icon("search", 1, 0).'
            <input type="search" class="settingsSearchInput" placeholder="Search settings" aria-label="Search settings" autocomplete="off">
          </div>
        </div>
      </div>
      <div class="modal-body settingsBody">
        <div class="settingsLayout">
          <nav class="settingsNav" aria-label="Settings sections">'.$navHtml.'</nav>
          <div class="settingsContent">
            <div class="alert alert-warning settingsReloadAlert d-flex align-items-center gap-2" role="status" hidden>
              '.icon("info", 1, 0).'
              <span class="me-auto">Some changes need a page reload to apply.</span>
              <button type="button" class="btn btn-sm btn-warning" onclick="window.location.reload()">Reload</button>
            </div>'.$sectionsHtml.'
            <div class="settingsEmpty text-secondary" style="display:none;">No settings match your search.</div>
            <div class="settingsFile text-secondary small">'.($settingsHaveAccounts ? 'Settings marked “All users” are saved to <code>'.settingsEsc(CONFIG_FILE).'</code>; the rest are saved to your account.' : 'Saved to <code>'.settingsEsc(CONFIG_FILE).'</code>').'</div>
          </div>
        </div>
      </div>
    </div>
  </div>
</div>
';
?>

<!-- # NOTE: Profile: listening statistics and history (history.js) -->
<?php $profileUser = currentUser(); if ($profileUser && (int) $profileUser['id'] > 0): ?>
<div class="modal fade profileModal" id="profileModal" tabindex="-1" aria-labelledby="profileModalLabel" aria-hidden="true">
  <div class="modal-dialog modal-xl modal-dialog-scrollable modal-fullscreen-lg-down">
    <div class="modal-content">
      <div class="modal-header">
        <button type="button" class="avatarBtn" data-avatar="choose" title="Choose or drop an image" aria-label="Change profile image"><?= userAvatarHtml($profileUser, 'myAvatar profileAvatar') ?><span class="avatarEdit"><?= icon('image') ?></span></button>
        <div class="profileWho">
          <h1 class="modal-title text-truncate" id="profileModalLabel"><?= htmlspecialchars(userDisplayName($profileUser), ENT_QUOTES, 'UTF-8') ?></h1>
          <div class="text-secondary small profileSince"></div>
        </div>
        <button type="button" class="btn btn-sm btn-outline-secondary btn-pill profileEditBtn" aria-expanded="false" aria-controls="profileEdit"><?= icon('pencil', 0.9, 1) ?>Edit</button>
        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
      </div>
      <div class="modal-body profileBody">
        <form class="profileEdit" id="profileEdit" hidden>
          <div class="profileEditName">
            <label class="form-label" for="profileName">Display name</label>
            <input type="text" class="form-control" id="profileName" maxlength="<?= AUTH_DISPLAY_MAX ?>" autocomplete="off" required>
            <div class="form-hint">Other users see your name and image in the Activity panel and listening sessions.</div>
          </div>
          <div>
            <div class="form-label">Profile image</div>
            <?= avatarButtonsHtml($profileUser) ?>
          </div>
          <div class="profileEditActions">
            <button type="button" class="btn btn-outline-secondary btn-pill profileEditCancel">Cancel</button>
            <button type="submit" class="btn btn-success btn-pill">Save</button>
          </div>
        </form>
        <div class="profileOff" hidden>
          <div><strong>Listening history is off.</strong> Turn it on to count what you play from now on. Only you can see it, and you can clear it at any time.</div>
          <button type="button" class="btn btn-success btn-pill profileTurnOn">Turn on listening history</button>
        </div>
        <div class="btn-group profileRange" role="group" aria-label="Period">
<?php foreach (['7d' => '7 days', '30d' => '30 days', '12m' => '12 months', 'all' => 'All time'] as $rangeKey => $rangeName): ?>
          <input type="radio" class="btn-check" name="profileRange" id="profileRange-<?= $rangeKey ?>" value="<?= $rangeKey ?>" autocomplete="off"<?= $rangeKey === '30d' ? ' checked' : '' ?>>
          <label class="btn btn-sm" for="profileRange-<?= $rangeKey ?>"><?= $rangeName ?></label>
<?php endforeach; ?>
        </div>
        <div class="profileStats" aria-live="polite"><p class="text-secondary">Loading…</p></div>
        <section class="profileRecent" hidden>
          <h2 class="profileHeading">Recently played</h2>
          <div class="profileHistory"></div>
          <button type="button" class="btn btn-sm btn-outline-secondary btn-pill profileMore" hidden>Load more</button>
        </section>
      </div>
    </div>
  </div>
</div>
<?php endif; ?>

<!-- # NOTE: What's new (CHANGELOG.md, loaded by js.php when opened) -->
<div class="modal fade" id="changelogModal" tabindex="-1" aria-labelledby="changelogModalLabel" aria-hidden="true">
  <div class="modal-dialog modal-lg modal-dialog-scrollable modal-fullscreen-sm-down">
    <div class="modal-content">
      <div class="modal-header">
        <h1 class="modal-title" id="changelogModalLabel">What's new</h1>
        <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
      </div>
      <div class="modal-body changelogBody">
        <p class="text-secondary">Loading…</p>
      </div>
      <div class="modal-footer">
        <a class="btn btn-outline-secondary btn-pill me-auto" href="<?= htmlspecialchars(ENV['URL'], ENT_QUOTES, 'UTF-8') ?>" target="_blank" rel="noopener">
          <?php if (preg_match('~^https?://(www\.)?github\.com(/|$)~i', ENV['URL'])): // Lucide has no brand icons ?>
          <svg class="me-2" width="18" height="18" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" focusable="false"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z"/></svg>
          <?php else: ?>
          <?= icon('external-link', 1.25) ?>
          <?php endif; ?>
          Project page
        </a>
        <button type="button" class="btn btn-primary" data-bs-dismiss="modal">Close</button>
      </div>
    </div>
  </div>
</div>
