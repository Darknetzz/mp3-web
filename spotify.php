<?php
// Where Spotify sends the browser back after signing in (spotifyapi.php).
// This page's address is the app's redirect URI.
require_once('_includes.php');
requireLogin();
header('Cache-Control: no-store');
header('Referrer-Policy: no-referrer'); // the address has the sign-in code
header('Location: index.php?spotify=' . spotifyCallback($_GET));
