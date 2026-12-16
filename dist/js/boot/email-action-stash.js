// Loaded synchronously as the first script in <head>, before analytics.
// Email action links carry one-time codes in the query. Move the Firebase
// parameters out of the URL before anything else loads so they can never
// reach analytics pageviews, referrers, or third-party requests. js/auth.js
// reads them back from sessionStorage. Non-Firebase params stay in place.
// Kept as an external file (not inline) so the Content-Security-Policy can
// forbid inline scripts.
  (function () {
    if (!location.search) return;
    var FIREBASE_PARAMS = ['mode', 'oobCode', 'apiKey', 'lang', 'continueUrl'];
    var params = new URLSearchParams(location.search);
    var stashed = new URLSearchParams();
    var moved = false;
    FIREBASE_PARAMS.forEach(function (name) {
      var value = params.get(name);
      if (value !== null) { stashed.set(name, value); params.delete(name); moved = true; }
    });
    if (!moved) return;
    try { sessionStorage.setItem('marketmind.email-action', stashed.toString()); } catch (e) { return; }
    var rest = params.toString();
    history.replaceState(null, '', location.pathname + (rest ? '?' + rest : '') + location.hash);
  })();
