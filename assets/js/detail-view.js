(function () {
    'use strict';
    var uid = new URLSearchParams(location.search).get('uid');
    if (uid && uid.trim()) document.documentElement.classList.add('is-detail-view');
})();
