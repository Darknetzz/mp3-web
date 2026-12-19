<?php 
require_once('_includes.php');
requireLogin(); // sends to setup.php / login.php when needed
$theme = themeSetup();
$me = currentUser();
?>

<!DOCTYPE html>
<html lang="en"<?= $theme["attributes"] ?>>
  <head>

    <meta charset="utf-8">
    <link rel="icon" href="favicon.ico?v=<?= @filemtime(__DIR__ . '/favicon.ico') ?>" type="image/x-icon">
    <link rel="apple-touch-icon" href="assets/branding/apple-touch-icon.png">
    <meta name="theme-color" content="#2fb344">
    <title><?= getConfig("site_title") ?></title>
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <script src="https://code.jquery.com/jquery-4.1.0.min.js" integrity="sha384-UGSi5euAzE1p4sK41+yKs3vtdPcidmaW6fY2NUITZkjIPyMVUUYB/BV4A5Oa8uu2" crossorigin="anonymous"></script>

    <script src="https://cdn.jsdelivr.net/npm/@tabler/core@1.8.4/dist/js/tabler.min.js" integrity="sha384-N/fjpVdsc0ozKU5ZhJwvVGDvKPDt5qYyHUsJK7CQ52qHUPv2aXpDIruH0PRR78ak" crossorigin="anonymous"></script>
    <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@tabler/core@1.8.4/dist/css/tabler.min.css" integrity="sha384-gshLz5eAQtwUlZfDSwboFHhHku0RgNjy7FdHZRXdOEjqSDVHzEa+evUK4cQDhj0o" crossorigin="anonymous">

    <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/datatables.net-bs5@3.1.8/css/dataTables.bootstrap5.min.css" integrity="sha384-OZKa6QSlaaq/LGR1sBFkYhC0c/nacIFh1chsblhDUxggC9Zb0XLEEMs95i1Kydnt" crossorigin="anonymous">
    <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/datatables.net-buttons-bs5@4.1.4/css/buttons.bootstrap5.min.css" integrity="sha384-ys2qCyYVNhn8VsCr+WK5mt1Q9u/v8xEwSANgSdv34gDwFq1GjCLL56QiAKzXpzXk" crossorigin="anonymous">
    <script src="https://cdn.jsdelivr.net/npm/datatables.net@3.1.8/js/dataTables.min.js" integrity="sha384-db9oumPM423EegB6BjeUhpz9Z4frvJn1awTYn6d+g4tWBZR2yCZJapTLThWOLHCd" crossorigin="anonymous"></script>
    <script src="https://cdn.jsdelivr.net/npm/datatables.net-bs5@3.1.8/js/dataTables.bootstrap5.min.js" integrity="sha384-2JCJ65zPWIsFF9Flk2ZSwukEbtRkZygX6+sTerFFqbL7dwPDVsMf2FR3r3XDAub0" crossorigin="anonymous"></script>
    <script src="https://cdn.jsdelivr.net/npm/datatables.net-buttons@4.1.4/js/dataTables.buttons.min.js" integrity="sha384-RlrRYdhbKJjszH4xMfbJwGszbO+bM6ptOYW1lqORYh+g2JZaxA8D+CwxSVq/zyi+" crossorigin="anonymous"></script>
    <script src="https://cdn.jsdelivr.net/npm/datatables.net-buttons-bs5@4.1.4/js/buttons.bootstrap5.min.js" integrity="sha384-hHInxvsn5D3K6vnAgjuiSpnXcnLKxNnMDzSqfgEIbLWrwbx+hG5C+wBEGARfUeSU" crossorigin="anonymous"></script>
    <script src="songtable.js?v=<?= @filemtime(__DIR__ . '/songtable.js') ?>"></script>
    <link rel="stylesheet" href="assets/icons/table.css?v=<?= @filemtime(__DIR__ . '/assets/icons/table.css') ?>">

    <script src="https://unpkg.com/dropzone@6.3.5/dist/dropzone-min.js" integrity="sha384-wHTterC8uaPhGVKg8kmSlqcmI8CCFkOI+Mn51O3udobTBX0vQLs6a18vJqh0AnW3" crossorigin="anonymous"></script>
    <link rel="stylesheet" href="https://unpkg.com/dropzone@6.3.5/dist/dropzone.css" integrity="sha384-asD8pW//1IYJd67ZZn/Eyo31U/YtixrhsNyn90jnZTEIgTpYfE2mkwGYVWHwg2vD" crossorigin="anonymous">

    <link rel="stylesheet" href="style.css?v=<?= @filemtime(__DIR__ . '/style.css') ?>">
    <link rel="stylesheet" href="themes.css?v=<?= @filemtime(__DIR__ . '/themes.css') ?>">
    <style id="themeVars"><?= $theme["css"] ?></style>
    <?= $theme["script"] ?>
  </head>
<?php
# Player bar look (see "Player bar" in the settings); js.php previews changes live.
$playerClasses = [
  getConfig('player_position') === 'top' ? 'player-top' : 'player-bottom',
  getConfig('playlist_nav') === 'top' ? 'nav-top' : 'nav-sidebar',
  'player-size-' . preg_replace('/[^a-z]/', '', (string) getConfig('player_size')),
  'player-progress-' . preg_replace('/[^a-z]/', '', (string) getConfig('player_progress')),
];
if (!getConfig('player_show_cover')) $playerClasses[] = 'player-no-cover';
$shownButtons = (array) getConfig('player_buttons');
foreach (array_keys(getConfig('player_buttons', 'options')) as $btn) {
  if (!in_array($btn, $shownButtons, true)) $playerClasses[] = 'hide-pbtn-' . $btn;
}
?>
<body class="<?= htmlspecialchars(implode(' ', $playerClasses), ENT_QUOTES, 'UTF-8') ?>">
<?php


$musicFiles = musicLibrary(); // song key => absolute path, from every music folder

$columns = [
  "id" => [
    "class"    => "text-muted",
    "name"     => "#",
    "sortable" => true,
    "sort"     => "number",
    "field"    => "id",
    "visible"  => false,
    "align"    => null,
  ],
  "cover" => [
    "class"    => "coverCell",
    "name"       => "",
    "field"      => "cover",
    "visible"    => true,
    "align"      => "center",
    "switchable" => false,
    "searchable" => false,
    "width"      => 48,
    "formatter" => "coverFormatter",
  ],
  "name" => [
    "class"    => "cursor-pointer",
    "name"          => "Name",
    "sortable"      => true,
    "field"         => "name",
    "visible"       => true,
    "align"         => null,
    "formatter" => "nameFormatter",
  ],
  "filename" => [
    "name"     => "Filename",
    "sortable" => true,
    "field"    => "filename",
    "visible"  => false,
    "align"    => null,
  ],
  "folder" => [
    "name"     => "Folder",
    "sortable" => true,
    "field"    => "folder",
    "visible"  => false,
    "align"    => null,
  ],
  "title" => [
    "name"     => "Title",
    "sortable" => true,
    "field"    => "title",
    "visible"  => false,
    "align"    => null,
  ],
  "artist" => [
    "name"     => "Artist",
    "sortable" => true,
    "field"    => "artist",
    "visible"  => false,
    "align"    => null,
  ],
  "album" => [
    "name"     => "Album",
    "sortable" => true,
    "field"    => "album",
    "visible"  => false,
    "align"    => null,
  ],
  "year" => [
    "name"     => "Year",
    "sortable" => true,
    "field"    => "year",
    "visible"  => false,
    "align"    => null,
  ],
  "duration" => [
    "class"    => "durationCol",
    "name"     => "Duration",
    "sortable" => true,
    "field"    => "duration",
    "sort"     => "duration",
    "visible"  => true,
    "align"    => null,
  ],
  "size" => [
    "class"    => "sizeCol",
    "name"     => "Size",
    "sortable" => true,
    "field"    => "size",
    "sort"     => "number",
    "visible"  => false,
    "align"    => null,
  ],
  "date" => [
    "class"    => "dateCol",
    "name"     => "Date",
    "sortable" => true,
    "field"    => "date",
    "visible"  => false,
    "align"    => null,
  ],
  "favorite" => [
    "name"      => "",
    "field"     => "favorite",
    "visible"   => true,
    "align"     => "center",
    "formatter" => "favoriteFormatter",
    "searchable" => false,
    "switchable" => false,
    "width"      => 44,
  ],
  "queue" => [
    "class"   => "action",
    "searchable" => false,
    "name"    => "Queue",
    "field"   => "queue",
    "visible" => true,
    "align"   => "center",
  ],
  "more" => [
    "name"      => "",
    "field"     => "more",
    "visible"   => true,
    "align"     => "center",
    "formatter" => "moreFormatter",
    "searchable" => false,
    "switchable" => false,
    "width"      => 44,
  ],
  "download" => [
    "class"   => "action",
    "searchable" => false,
    "name"    => "Download",
    "field"   => "download",
    "visible" => false,
    "align"   => "center",
  ],
  "delete" => [
    "class"   => "action",
    "searchable" => false,
    "name"    => "Delete",
    "field"   => "delete",
    "visible" => false,
    "align"   => "center",
  ],
];
if (!isAdmin()) unset($columns["delete"]); // only admins delete songs

/* ──────────────────────────────────── Reload ─────────────────────────────── */
if (isset($_GET['reload'])) {
  ?>
      <script>
          localStorage.clear();
          var url = new URL(window.location.href);
          url.search = '';
          window.history.replaceState({}, document.title, url.toString());
          setTimeout(function() {
          location.reload();
          }, 2000);
      </script>
  <?php 
      exit(alert("Applying changes", "Please wait..."));
  }

/* ─────────────────────────────── apiResponse ────────────────────────────── */
echo '
  <div id="apiResponse" class="toast-container position-fixed top-0 end-0 p-3">
    <!-- Response from API will be displayed here -->
  </div>
';

if (getConfig('fluid-container')) {
  echo '<div class="container-fluid">';
} else {
  echo '<div class="container">';
}

// if (getConfig('env') != 'demo') {
//   echo '<div class="alert alert-danger">Please run <code>composer install</code> to install the required dependencies.</div>';
// }

echo '
<div class="audio-player-container" role="region" aria-label="Player">
  <div class="playerBar">
    <div class="playerLeft">
      <span class="coverThumb playerCover playerSongInfo" role="button" tabindex="0" aria-controls="songInfoPanel" aria-expanded="false" aria-label="Song info (I)" title="Song info (I)"><img id="playerCoverImg" class="coverImg" alt="" hidden></span>
      <div class="playerTitle">
        <div class="playerTitleRow">
          <h3 id="songtitle" class="playerSongInfo m-0 text-success">'.htmlspecialchars(getConfig("no_song_text")).'</h3>
          <button type="button" class="playerFavBtn" style="display:none;" title="Add to Favorites" aria-label="Add to Favorites" aria-pressed="false">'.icon("heart", 1.2, 0).'</button>
        </div>
        <div id="songartist" class="playerArtist playerSongInfo text-secondary" hidden></div>
        <small class="castStatus text-muted" style="display:none;"></small>
        <small class="deviceStatus text-primary" style="display:none;"></small>
        <div class="sessionStatus text-muted small" style="display:none;"></div>
      </div>
      <canvas class="waveform" aria-hidden="true"'.(getConfig('show_waveform') ? '' : ' hidden').'></canvas>
    </div>

    <div class="playerMini">
      <button type="button" class="btn btn-pill btn-success ctrlBtn playPauseBtn" onclick="toggleSong()" disabled aria-label="Play or pause">'.icon("play", filled: true).'</button>
      <button type="button" class="btn btn-pill btn-ghost-secondary ctrlBtn" onclick="nextSong()" disabled aria-label="Next song">'.icon("skip-forward", filled: true).'</button>
      <button type="button" class="btn btn-pill btn-ghost-secondary playerExpandBtn" aria-expanded="false" aria-controls="playerCenter playerRight" aria-label="More player controls" title="More controls">'.icon("chevron-up").'</button>
    </div>

    <div class="playerCenter" id="playerCenter">
      <div class="playerControls">
        <button type="button" class="btn btn-icon btn-pill btn-ghost-secondary toggleShuffleBtn" data-pbtn="shuffle" onclick="toggleShuffle()" title="Shuffle (S)" aria-label="Shuffle">'.icon('shuffle', margin: 0).'</button>
        <button type="button" class="btn btn-icon btn-pill btn-ghost-secondary ctrlBtn stopBtn" data-pbtn="stop" onclick="stopSong()" disabled title="Stop" aria-label="Stop">'.icon('square', filled: true, margin: 0).'</button>
        <button type="button" class="btn btn-icon btn-pill btn-ghost-secondary ctrlBtn" data-pbtn="prevnext" onclick="prevSong()" disabled title="Previous (Shift+←)" aria-label="Previous song">'.icon('skip-back', filled: true, margin: 0).'</button>
        <button type="button" class="btn btn-icon btn-pill btn-success ctrlBtn playPauseBtn playMain" onclick="toggleSong()" disabled title="Play/pause (Space)" aria-label="Play or pause">'.icon("play", filled: true).'</button>
        <button type="button" class="btn btn-icon btn-pill btn-ghost-secondary ctrlBtn" data-pbtn="prevnext" onclick="nextSong()" disabled title="Next (Shift+→)" aria-label="Next song">'.icon('skip-forward', filled: true, margin: 0).'</button>
        <button type="button" class="btn btn-icon btn-pill btn-ghost-secondary toggleLoopBtn" data-pbtn="repeat" onclick="toggleLoop()" title="Repeat (L)" aria-label="Repeat">'.icon('repeat', margin: 0).'</button>
        <button type="button" class="btn btn-icon btn-pill btn-ghost-secondary toggleAutoplayBtn" data-pbtn="autoplay" onclick="toggleAutoplay()" aria-label="Autoplay next song">'.icon('list-end', margin: 0).'</button>
      </div>
      <audio controls style="'.(getConfig('use_legacy_player') ? '' : 'display:none').';width:100%">
        <source id="audioSource" src="" type="audio/mpeg">
        Your browser does not support the audio element.
      </audio>';
      if (!getConfig('use_legacy_player')) {
        echo '
      <div class="playerProgress">
        <span class="audioCurrentTime">0:00</span>
        <input type="range" class="form-range audioSlider" min="0" max="0" step="1" value="0" aria-label="Seek">
        <span class="audioDuration">0:00</span>
      </div>';
      }
echo '
    </div>

    <div class="playerRight" id="playerRight">';
      if (!getConfig('use_legacy_player')) {
        echo '
      <div class="volumeGroup" data-pbtn="volume">
        <label for="volumeSlider" class="volumeIcon form-label mb-0">'.icon("volume-1", 2).'</label>
        <input type="range" class="form-range" id="volumeSlider" min="0" max="1" step="0.01" value="'.getConfig('default_volume').'" aria-label="Volume">
      </div>';
      }
echo '
      <button type="button" class="btn btn-icon btn-pill btn-ghost-secondary lyricsToggleBtn" data-pbtn="lyrics" aria-controls="lyricsPanel" aria-expanded="false" aria-label="Lyrics" title="Lyrics (Y)">'.icon('mic-vocal', margin: 0).'</button>
      <button type="button" class="btn btn-icon btn-pill btn-ghost-secondary queueToggleBtn" data-pbtn="queue" aria-controls="queuePanel" aria-expanded="false" aria-label="Queue" title="Queue (Q)">'.icon('list-music', margin: 0).'</button>
      <button type="button" class="btn btn-icon btn-pill btn-ghost-secondary devicesBtn" aria-haspopup="menu" aria-label="Devices" title="Your devices" hidden>'.icon('monitor-speaker', margin: 0).'</button>
      <span class="castGroup" data-pbtn="cast" style="display:none;">
        <button type="button" class="btn btn-icon btn-pill btn-ghost-secondary castBtn" title="Cast to a speaker" aria-label="Cast">'.icon('cast', margin: 0).'</button>
      </span>
    </div>
  </div>
</div>
';

echo '
<aside id="queuePanel" class="queuePanel card" aria-label="Queue" hidden>
  <div class="queuePanelHead">
    <h3 class="m-0">Queue</h3>
    <button type="button" class="btn btn-sm btn-pill btn-ghost-secondary queuePanelClose" aria-label="Close the queue" title="Close (Q)">'.icon('x', margin: 0).'</button>
  </div>
  <div class="queuePanelBody">
    <section class="qpSection" aria-labelledby="qpNowTitle">
      <h4 id="qpNowTitle" class="qpTitle">Now playing</h4>
      <ul class="qpList" id="qpNow"></ul>
    </section>
    <section class="qpSection qpQueueSection" aria-labelledby="qpQueueTitle">
      <div class="qpTitleRow">
        <h4 id="qpQueueTitle" class="qpTitle">Next in queue</h4>
        <button type="button" class="btn btn-sm btn-pill btn-ghost-secondary qpClear">Clear</button>
      </div>
      <ul class="qpList" id="qpQueue"></ul>
    </section>
    <section class="qpSection" aria-labelledby="qpContextTitle">
      <h4 id="qpContextTitle" class="qpTitle">Next from: <span class="qpContextName"></span></h4>
      <p class="qpHint text-secondary small" hidden></p>
      <ul class="qpList" id="qpContext"></ul>
    </section>
  </div>
</aside>
';

echo '
<aside id="lyricsPanel" class="queuePanel lyricsPanel card" aria-label="Lyrics" hidden>
  <div class="queuePanelHead">
    <div class="lyricsHeadText">
      <h3 class="m-0">Lyrics</h3>
      <div class="lyricsSource text-secondary small"></div>
    </div>
    <button type="button" class="btn btn-sm btn-pill btn-ghost-secondary lyricsPanelClose" aria-label="Close the lyrics" title="Close (Y)">'.icon('x', margin: 0).'</button>
  </div>
  <div class="queuePanelBody lyricsBody" tabindex="-1" aria-live="polite"></div>
</aside>
';

echo '
<aside id="songInfoPanel" class="queuePanel songInfoPanel card" aria-label="Song info" hidden>
  <div class="queuePanelHead">
    <h3 class="m-0 songInfoHeading">Song info</h3>
    <button type="button" class="btn btn-sm btn-pill btn-ghost-secondary songInfoClose" aria-label="Close the song info" title="Close (I)">'.icon('x', margin: 0).'</button>
  </div>
  <div class="queuePanelBody songInfoBody"></div>
</aside>
';

$navSidebar = getConfig('playlist_nav') !== 'top';
$showUpload = getConfig('show_upload') && isAdmin();
echo '<div class="appLayout">';
if ($navSidebar) {
  echo '
<aside class="sideNav card m-3" aria-label="Playlists">
  <div class="sideNavTitle">Your library</div>
  <div id="playlistBar" class="playlistBar"></div>
</aside>';
}
echo '
<div class="card m-3 mainCard">
  <div class="card-header d-flex justify-content-between mainHeader">
      <div class="mainTitle">
        <h2><span class="siteTitle">'.getConfig("site_title").'</span> <small class="text-muted m-2"><a href="#" data-bs-toggle="modal" data-bs-target="#changelogModal" title="What\'s new">'.ENV['VERSION'].'</a></small></h2>
      </div>
      <div class="d-flex align-items-center gap-2 mainHeaderButtons">
      <div class="btn-group quickButtons"'.(getConfig('show_quick_buttons') ? '' : ' style="display:none;"').'>
        <button type="button" class="btn btn-sm btn-pill btn-outline-success" onclick="playFirst()" title="Play the first song">'.icon('play', filled: true).'<span class="d-none d-md-inline">Play first</span></button>
        <button type="button" class="btn btn-sm btn-pill btn-outline-success" onclick="randomSong(true)" title="Play a random song">'.icon('dice-'.mt_rand(1,6)).'<span class="d-none d-md-inline">Random</span></button>
      </div>
      <div class="btn-group">'.($showUpload ? '
        <button type="button" class="btn btn-sm btn-pill btn-primary uploadToggleBtn" data-bs-toggle="collapse" data-bs-target="#uploadCollapse" aria-expanded="false" aria-controls="uploadCollapse" title="Upload music" aria-label="Upload music">
          '.icon("plus").'
        </button>' : '').'
        <button type="button" class="btn btn-sm btn-pill btn-primary configBtn" data-bs-toggle="modal" data-bs-target="#configModal">
          '.icon("settings").'
        </button>
        <button type="button" class="btn btn-sm btn-pill btn-primary" data-bs-toggle="modal" data-bs-target="#sessionModal" title="Listen together">
          '.icon("users").'
          <span class="badge bg-green text-green-fg sessionBadge ms-1" style="display:none;"></span>
        </button>
      </div>'.(isSignedIn() ? userMenusHtml($me) : androidAppLink('btn btn-sm btn-pill btn-outline-primary')).'
    </div>
  </div>
<div class="card-body">
';

if ($showUpload) {
  // Hidden behind the + button in the header; dragging files onto the page opens it.
  echo '
<div class="collapse" id="uploadCollapse">
<div id="musicDropzone" class="border border-secondary align-items-center p-3">
      <h3>Upload Music</h3>
      <a href="javascript:void(0);" class="dropzoneSelect text-muted">Drag and drop audio files here or click to upload.</a>
</div>
<div id="dropzoneResponse" class="my-3">
  <!-- Response from Dropzone will be displayed here -->
</div>
</div>
';
}

$sortColumn = getConfig('default_sort');
$sortAttrs  = '';
if (in_array($sortColumn, ['name', 'duration', 'size', 'date'], true)) {
  $sortAttrs = ' data-sort-name="'.$sortColumn.'" data-sort-order="'.(getConfig('default_sort_order') === 'desc' ? 'desc' : 'asc').'"';
}



if (empty($musicFiles)) {
    echo '<p>No music files found.</p>';
    echo '<p>Add a music folder in Settings → Library, or upload some music files.</p>';
}
if (!$navSidebar) {
  echo '<div id="playlistBar" class="playlistBar" aria-label="Playlists"></div>';
}
echo '
<div id="playlistHeader" class="playlistHeader" style="display:none;"></div>
<table id="playlistTable" class="table table-striped'.(getConfig('compact_rows') ? ' table-sm' : '').'"'.$sortAttrs.'>
  <thead id="playlistHead">
  <tr>';
  $tableColumns = []; // read by songtable.js
  foreach ($columns as $key => $column) {
    $tableColumns[] = [
      'field'      => $key,
      'visible'    => !empty($column['visible']),
      'sortable'   => !empty($column['sortable']),
      'searchable' => $column['searchable'] ?? true,
      'switchable' => $column['switchable'] ?? true,
      'width'      => $column['width'] ?? null,
      'className'  => trim(($column['class'] ?? '').(($column['align'] ?? '') === 'center' ? ' text-center' : '')),
      'sort'       => $column['sort'] ?? null,
      'formatter'  => $column['formatter'] ?? null,
    ];
    echo '<th data-field="'.$key.'">'.htmlspecialchars($column['name'] ?? '').'</th>';
  }
  echo '</tr>
  </thead>
  <tbody id="playlistBody">
  ';
$i = 1;
foreach ($musicFiles as $file => $filePath) {
    $urlFilename = urlencode($file);
    $folder      = dirname($file) === '.' ? '' : dirname($file);

    if (!getConfig("include_file_extension")) {
      $audioName = pathinfo($file, PATHINFO_FILENAME);
    } else {
      $audioName = pathinfo($file, PATHINFO_FILENAME) . "." . pathinfo($file, PATHINFO_EXTENSION);
    }
    # Cover thumbnails are fetched lazily from cover.php; nothing is extracted here.
    $mtime    = filemtime($filePath);
    $meta     = getSongMeta($filePath);  # ID3 tags + duration, cached in cache/meta/
    $coverSrc = 'cover.php?file='.rawurlencode($file).'&amp;size=sm&amp;v='.songCoverVersion($filePath);
    # TODO: Fix `data-value` attribute
    echo '
    <tr class="songrow hover-pointer" data-filename="'.htmlspecialchars($audioName, ENT_QUOTES, 'UTF-8').'">
      <td class="text-muted">
        '.($i).'
      </td>
      <td class="coverCell"><span class="coverThumb"><img class="coverImg" src="'.$coverSrc.'" alt="" width="40" height="40" loading="lazy" decoding="async" onerror="this.hidden=true"><span class="coverPlay" aria-hidden="true">'.icon('play', margin: 0, filled: true).icon('pause', margin: 0, filled: true).'</span></span></td>
      <td>
        '.htmlspecialchars($audioName).'
      </td>
      <td>
        '.$urlFilename.'
      </td>
      <td>'.htmlspecialchars($folder).'</td>
      <td>'.htmlspecialchars($meta['title']).'</td>
      <td>'.htmlspecialchars($meta['artist']).'</td>
      <td>'.htmlspecialchars($meta['album']).'</td>
      <td>'.htmlspecialchars($meta['year']).'</td>
      <td class="durationCol">'.$meta['duration'].'</td>
      <td class="sizeCol">'.round(filesize($filePath) / 1024 / 1024).'MB</td>
      <td class="dateCol">'.date("Y-m-d H:i:s", $mtime).'</td>
      <td class="action"></td>
      <td class="action"><a href="javascript:void(0);" data-filename="' . $urlFilename . '" class="link-primary queueBtn">'.icon('circle-plus', margin: 0).'</a></td>
      <td class="action"></td>
      <td class="action"><a href="javascript:void(0);" data-filename="' . $urlFilename . '" class="link-success downloadBtn">'.icon('download', margin: 0).'</a></td>
      '.(isAdmin() ? '<td class="action"><a href="javascript:void(0);" data-filename="' . $urlFilename . '" class="link-danger deleteBtn">'.icon('trash-2', margin: 0).'</a></td>' : '').'
    </tr>';
    $i++;
}
echo '</tbody></table>';
echo '<script>window.songColumns = '.json_encode($tableColumns).';</script>';
echo '</div></div>';
echo '</div>'; // .appLayout
?>


</div>
</body>

<?php require_once('modals.php'); ?>
<?php require_once('js.php'); ?>
<script src="audiograph.js?v=<?= @filemtime(__DIR__ . '/audiograph.js') ?>"></script>
<script src="waveform.js?v=<?= @filemtime(__DIR__ . '/waveform.js') ?>"></script>
<script src="cast.js?v=<?= @filemtime(__DIR__ . '/cast.js') ?>"></script>
<script src="https://cdn.jsdelivr.net/npm/qrcode-generator@2.0.4/dist/qrcode.js" integrity="sha384-e9EFD6BGC90bkW9aDV5xbbBfzwN7G8YImHao2lfLVKV/hPB0E0go+H3I64h7oHtA" crossorigin="anonymous"></script>
<script src="session.js?v=<?= @filemtime(__DIR__ . '/session.js') ?>"></script>
<script src="playersync.js?v=<?= @filemtime(__DIR__ . '/playersync.js') ?>"></script>
<script src="dnd.js?v=<?= @filemtime(__DIR__ . '/dnd.js') ?>"></script>
<script src="imagecrop.js?v=<?= @filemtime(__DIR__ . '/imagecrop.js') ?>"></script>
<script src="playlists.js?v=<?= @filemtime(__DIR__ . '/playlists.js') ?>"></script>
<script src="queue.js?v=<?= @filemtime(__DIR__ . '/queue.js') ?>"></script>
<script src="lyrics.js?v=<?= @filemtime(__DIR__ . '/lyrics.js') ?>"></script>
<script src="songinfo.js?v=<?= @filemtime(__DIR__ . '/songinfo.js') ?>"></script>
<?php if (isAdmin()): ?><script src="songedit.js?v=<?= @filemtime(__DIR__ . '/songedit.js') ?>"></script><?php endif; ?>
<script src="account.js?v=<?= @filemtime(__DIR__ . '/account.js') ?>"></script>
<script src="activity.js?v=<?= @filemtime(__DIR__ . '/activity.js') ?>"></script>
<script src="history.js?v=<?= @filemtime(__DIR__ . '/history.js') ?>"></script>
<script src="https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1" async></script>

</html>
