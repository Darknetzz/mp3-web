<?php

/* ────────────────────────────────────────────────────────────────────────── */
/*                                 Configuration                              */
/* ────────────────────────────────────────────────────────────────────────── */
# The defaults and definitions for every setting. Don't edit this file to change
# settings: use the settings dialog, or override values in config.local.php.
# Only "value" is read from config.local.php / config.php; everything else
# (name, description, type, options, attributes) always comes from here.

$config = [

    /* ─────────────────────────────── General ──────────────────────────────── */
    # Settings are per user (each account keeps its own value, starting from the
    # value here) unless marked "scope" => "global".
    "auth_required" => [
        "scope"       => "global",
        "name"        => "Require sign-in",
        "description" => "Everyone needs an account to use the player. Off: anyone who can reach the server acts as the first admin. AUTH_REQUIRED in the environment overrides this.",
        "value"       => true,
        "type"        => "bool",
    ],
    "site_title" => [
        "scope"       => "global", // same for everyone; only admins change it
        "name"        => "Site title",
        "description" => "Shown in the header and the browser tab.",
        "value"       => "Music Player",
        "type"        => "string",
    ],
    "env" => [
        "scope"       => "global", // same for everyone; only admins change it
        "name"        => "Environment",
        "description" => "Demo disables uploads, deletes and settings changes.",
        "value"       => "dev",
        "type"        => "selection",
        "options"     => [
            "dev"  => "Development",
            "prod" => "Production",
            "demo" => "Demo",
        ],
    ],
    "no_song_text" => [
        "scope"       => "global", // same for everyone; only admins change it
        "name"        => "No song text",
        "description" => "Shown in the player when nothing is selected.",
        "value"       => "No song selected",
        "type"        => "string",
    ],

    /* ─────────────────────────────── Library ──────────────────────────────── */
    "music_folders" => [
        "scope"       => "global", // same for everyone; only admins change it
        "name"        => "Music folders",
        "description" => "Folders with your audio files. Uploads go to the first one.",
        "value"       => [["path" => "music", "recursive" => true]],
        "type"        => "folders",
    ],
    "allowed_types" => [
        "scope"       => "global", // same for everyone; only admins change it
        "name"        => "File types",
        "description" => "Extensions that are listed and accepted for upload.",
        "value"       => ["mp3", "ogg", "opus", "wav"],
        "type"        => "array",
        "audio_only"  => true, // only audio extensions are kept (see AUDIO_WHITELIST)
    ],
    "include_file_extension" => [
        "name"        => "Show file extensions",
        "description" => "Show .mp3 and friends in song names.",
        "value"       => true,
        "type"        => "bool",
    ],
    "default_sort" => [
        "name"        => "Sort songs by",
        "description" => "How the song list is ordered when the page loads.",
        "value"       => "none",
        "type"        => "selection",
        "options"     => [
            "none"     => "Folder order",
            "name"     => "Name",
            "duration" => "Duration",
            "size"     => "Size",
            "date"     => "Date added",
        ],
    ],
    "default_sort_order" => [
        "name"        => "Sort direction",
        "description" => "Ascending or descending.",
        "value"       => "asc",
        "type"        => "selection",
        "options"     => [
            "asc"  => "Ascending",
            "desc" => "Descending",
        ],
    ],
    "default_table_cols" => [
        "name"        => "Default table columns",
        "description" => "Columns shown in the song table until you pick others in its column menu.",
        "value"       => ["title", "duration", "lyrics", "queue"],
        "type"        => "multiselect",
        "options"     => ["#", "name", "filename", "folder", "title", "artist", "album", "year", "duration", "lyrics", "size", "date", "queue", "download", "delete"],
    ],

    "spotify_client_id" => [
        "scope"       => "global", // same for everyone; only admins change it
        "name"        => "Spotify Client ID",
        "description" => "Lets users import their Spotify playlists. Create an app at developer.spotify.com, choose Web API, and paste its Client ID here. No client secret is needed.",
        "value"       => "",
        "type"        => "string",
    ],
    "online_metadata" => [
        "scope"       => "global", // same for everyone; only admins change it
        "name"        => "Online song info",
        "description" => "Look songs up on MusicBrainz, Wikipedia and ListenBrainz when you open the song info card: release details, artist bio, similar artists and a cover for songs without one.",
        "value"       => true,
        "type"        => "bool",
    ],
    "acoustid_key" => [
        "scope"       => "global", // same for everyone; only admins change it
        "name"        => "AcoustID API key",
        "description" => "Optional. Identifies badly tagged songs by their sound. Needs fpcalc (Chromaprint) on the server; get a free key at acoustid.org.",
        "value"       => "",
        "type"        => "string",
    ],

    /* ─────────────────────────────── Playback ─────────────────────────────── */
    "default_volume" => [
        "name"        => "Default volume",
        "description" => "Starting volume. The last volume you used is remembered per browser.",
        "value"       => 0.5,
        "type"        => "range",
        "attributes"  => ["min" => 0, "max" => 1, "step" => 0.05, "format" => "percent"],
    ],
    "loudness_equalization" => [
        "name"        => "Loudness equalization",
        "description" => "Even out the volume between quiet and loud songs (and within them) with a compressor. Applies to this browser only, not while casting.",
        "value"       => false,
        "type"        => "bool",
    ],
    "autoplay_next" => [
        "name"        => "Play the next song automatically",
        "description" => "Default for the autoplay button in the playbar (each browser remembers its own choice). When off, playback stops at the end of each song.",
        "value"       => true,
        "type"        => "bool",
    ],
    "seek_step" => [
        "name"        => "Seek step",
        "description" => "How far the ← and → keys and media seek buttons jump.",
        "value"       => 5,
        "type"        => "number",
        "attributes"  => ["min" => 1, "max" => 60, "step" => 1, "unit" => "sec"],
    ],
    "start_shuffle" => [
        "name"        => "Start with shuffle on",
        "description" => "Turn shuffle on when the page loads.",
        "value"       => false,
        "type"        => "bool",
    ],
    "start_repeat" => [
        "name"        => "Start with repeat",
        "description" => "Repeat mode when the page loads. When off, playback stops after the last song.",
        "value"       => "off",
        "type"        => "selection",
        "options"     => [
            "off"      => "Off",
            "playlist" => "Repeat playlist",
            "song"     => "Repeat song",
        ],
    ],
    "remember_position" => [
        "name"        => "Remember where I was",
        "description" => "Restore the song, position, repeat and shuffle after a refresh.",
        "value"       => true,
        "type"        => "bool",
    ],
    "auto_scroll" => [
        "name"        => "Scroll to the playing song",
        "description" => "Keep the current song in view in the list.",
        "value"       => true,
        "type"        => "bool",
    ],
    "auto_scroll_on_end" => [
        "name"        => "Scroll when a song ends",
        "description" => "Also scroll to the next song when it starts because the last one finished.",
        "value"       => false,
        "type"        => "bool",
    ],
    "use_legacy_player" => [
        "name"        => "Legacy player",
        "description" => "Use the browser's built-in audio controls.",
        "value"       => false,
        "type"        => "bool",
    ],
    "cast_end_action" => [
        "name"        => "When casting stops",
        "description" => "What this device does with a song that was playing on the speaker.",
        "value"       => "continue",
        "type"        => "selection",
        "options"     => [
            "continue" => "Keep playing here",
            "pause"    => "Pause",
        ],
    ],

    /* ────────────────────────────── Appearance ────────────────────────────── */
    "player_theme" => [
        "name"        => "Theme",
        "description" => "Auto follows your device's light or dark appearance.",
        "value"       => "dark",
        "type"        => "selection",
        "options"     => [
            "auto"     => "Follow system",
            "light"    => "Light",
            "arctic"   => "Arctic",
            "dark"     => "Dark",
            "oled"     => "OLED black",
            "midnight" => "Midnight",
            "forest"   => "Forest",
            "sunset"   => "Sunset",
            "custom"   => "Custom colors",
        ],
    ],
    "accent_color" => [
        "name"        => "Accent color",
        "description" => "Colors the song title, play button, waveform and playing row.",
        "value"       => "green",
        "type"        => "selection",
        "options"     => [
            "green"  => "Green",
            "blue"   => "Blue",
            "purple" => "Purple",
            "pink"   => "Pink",
            "orange" => "Orange",
            "red"    => "Red",
            "teal"   => "Teal",
            "yellow" => "Yellow",
            "custom" => "Custom",
        ],
    ],
    "custom_accent" => [
        "name"        => "Custom accent",
        "description" => "Used when the accent color is Custom.",
        "value"       => "#1db954",
        "type"        => "color",
    ],
    "custom_base" => [
        "name"        => "Custom theme base",
        "description" => "Whether your custom colors build on the light or dark look.",
        "value"       => "dark",
        "type"        => "selection",
        "options"     => [
            "dark"  => "Dark",
            "light" => "Light",
        ],
    ],
    "custom_background" => [
        "name"        => "Background color",
        "description" => "Page background for the Custom theme.",
        "value"       => "#121212",
        "type"        => "color",
    ],
    "custom_surface" => [
        "name"        => "Surface color",
        "description" => "Cards, the player and dialogs for the Custom theme.",
        "value"       => "#1e1e1e",
        "type"        => "color",
    ],
    "custom_text" => [
        "name"        => "Text color",
        "description" => "Main text color for the Custom theme.",
        "value"       => "#f0f0f0",
        "type"        => "color",
    ],
    "background_image" => [
        "name"        => "Background image",
        "description" => "Optional image URL (https://… or a path like img/bg.jpg).",
        "value"       => "",
        "type"        => "string",
    ],
    "background_dim" => [
        "name"        => "Background dimming",
        "description" => "Darkens the background image so text stays readable.",
        "value"       => 0.6,
        "type"        => "range",
        "attributes"  => ["min" => 0, "max" => 1, "step" => 0.05, "format" => "percent"],
    ],
    "background_blur" => [
        "name"        => "Background blur",
        "description" => "Softens the background image.",
        "value"       => 0,
        "type"        => "range",
        "attributes"  => ["min" => 0, "max" => 20, "step" => 1, "format" => "px"],
    ],
    "player_position" => [
        "name"        => "Player position",
        "description" => "Where the player bar sits.",
        "value"       => "bottom",
        "type"        => "selection",
        "options"     => [
            "bottom" => "Bottom",
            "top"    => "Top",
        ],
    ],
    "playlist_nav" => [
        "name"        => "Playlist list",
        "description" => "Where All songs and your playlists are listed. Small screens always show them above the songs.",
        "value"       => "sidebar",
        "type"        => "selection",
        "options"     => [
            "sidebar" => "Left sidebar",
            "top"     => "Above the songs",
        ],
    ],
    "side_column" => [
        "name"        => "Panel with its own column",
        "description" => "With the queue, lyrics and song info all open, this one gets a full-height column. Needs a wide window.",
        "value"       => "queue",
        "type"        => "selection",
        "options"     => [
            "queue"    => "Queue",
            "lyrics"   => "Lyrics",
            "songinfo" => "Song info",
        ],
    ],

    /* ────────────────────────────── Player bar ────────────────────────────── */
    "player_size" => [
        "name"        => "Player bar size",
        "description" => "Height of the player bar, its cover and its buttons.",
        "value"       => "normal",
        "type"        => "selection",
        "options"     => [
            "compact" => "Compact",
            "normal"  => "Normal",
            "large"   => "Large",
        ],
    ],
    "player_buttons" => [
        "name"        => "Player buttons",
        "description" => "Buttons shown in the player bar. Keyboard shortcuts work either way.",
        "value"       => ["shuffle", "stop", "prevnext", "repeat", "autoplay", "volume", "lyrics", "queue", "cast"],
        "type"        => "multiselect",
        "options"     => [
            "shuffle"  => "Shuffle",
            "stop"     => "Stop",
            "prevnext" => "Previous / Next",
            "repeat"   => "Repeat",
            "autoplay" => "Autoplay",
            "volume"   => "Volume",
            "lyrics"   => "Lyrics",
            "queue"    => "Queue",
            "cast"     => "Devices and cast",
        ],
    ],
    "player_show_cover" => [
        "name"        => "Cover art",
        "description" => "Show the song's cover in the player bar.",
        "value"       => true,
        "type"        => "bool",
    ],
    "player_progress" => [
        "name"        => "Progress bar",
        "description" => "Under the controls, or as a full-width line along the edge of the player bar.",
        "value"       => "center",
        "type"        => "selection",
        "options"     => [
            "center" => "Under the controls",
            "edge"   => "Full-width edge",
        ],
    ],
    "player_time_format" => [
        "name"        => "Time display",
        "description" => "Show the song's total length or the time left.",
        "value"       => "total",
        "type"        => "selection",
        "options"     => [
            "total"     => "Elapsed / total",
            "remaining" => "Elapsed / remaining",
        ],
    ],
        "description" => "Animated bars that follow the music.",
    "show_waveform" => [
        "name"        => "Waveform",
        "description" => "Animated bars that follow the music.",
        "value"       => true,
        "type"        => "bool",
    ],
    "waveform_placement" => [
        "name"        => "Waveform placement",
        "description" => "Next to the song title, or across the whole player bar behind the controls.",
        "value"       => "inline",
        "type"        => "selection",
        "options"     => [
            "inline"     => "Next to the title",
            "background" => "Player bar background",
        ],
    ],
    "waveform_style" => [
        "name"        => "Waveform style",
        "description" => "How the levels are drawn.",
        "value"       => "bars",
        "type"        => "selection",
        "options"     => [
            "bars"   => "Bars",
            "bottom" => "Bars from bottom",
            "line"   => "Wave",
        ],
    ],
    "waveform_bars" => [
        "name"        => "Waveform detail",
        "description" => "Number of bars (or wave points). Auto uses 20 next to the title and 64 as background.",
        "value"       => 0,
        "type"        => "range",
        "attributes"  => ["min" => 0, "max" => 96, "step" => 4, "format" => "count"],
    ],
    "waveform_color" => [
        "name"        => "Waveform color",
        "description" => "The accent color, the text color, or a color of your own.",
        "value"       => "accent",
        "type"        => "selection",
        "options"     => [
            "accent" => "Accent",
            "text"   => "Text",
            "custom" => "Custom",
        ],
    ],
    "waveform_custom_color" => [
        "name"        => "Custom waveform color",
        "description" => "Used when the waveform color is Custom.",
        "value"       => "#2fb344",
        "type"        => "color",
    ],
    "waveform_opacity" => [
        "name"        => "Background waveform opacity",
        "description" => "Keep it low so the controls stay readable.",
        "value"       => 0.3,
        "type"        => "range",
        "attributes"  => ["min" => 0.05, "max" => 1, "step" => 0.05, "format" => "percent"],
    ],
    "waveform_sensitivity" => [
        "name"        => "Waveform sensitivity",
        "description" => "Makes the bars react more (or less) to the music.",
        "value"       => 1,
        "type"        => "range",
        "attributes"  => ["min" => 0.5, "max" => 2, "step" => 0.1, "format" => "percent"],
    ],

    /* ─────────────────────────────── Layout ───────────────────────────────── */
    "show_upload" => [
        "name"        => "Upload box",
        "description" => "Show the drag-and-drop upload area.",
        "value"       => true,
        "type"        => "bool",
    ],
    "hold_song_menu" => [
        "name"        => "Hold a song to open its menu",
        "description" => "On touch screens, in the song list. The ⋯ button opens the same menu.",
        "value"       => false,
        "type"        => "bool",
    ],
    "compact_rows" => [
        "name"        => "Compact song list",
        "description" => "Tighter rows so more songs fit on screen.",
        "value"       => false,
        "type"        => "bool",
    ],
    "fluid-container" => [
        "name"        => "Full-width layout",
        "description" => "Use the whole window width.",
        "value"       => false,
        "type"        => "bool",
    ],
];

?>
