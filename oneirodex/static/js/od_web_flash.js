/** Starts Ruffle on the movie named by this script's own tag. */
(function () {
  'use strict';

  var movie = document.currentScript.dataset.movie;
  var player = window.RufflePlayer.newest().createPlayer();
  player.id = 'game';
  document.body.appendChild(player);
  player.ruffle().load({ url: movie, base: movie.slice(0, movie.lastIndexOf('/') + 1) });
  player.focus();
})();
