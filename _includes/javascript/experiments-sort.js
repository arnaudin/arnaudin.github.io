// Sort control for /experiments/: Shuffle (the default, a new order on every
// visit and every press), Newest (by each card's data-sort-date) and
// Alphabetical. The cards ship in file order, newest first, which is what a
// visitor without JavaScript sees. This runs inline right after the grid, so
// it reveals the control and shuffles before the cards first paint.
(function () {
  var list = document.querySelector('[data-sort-list]');
  var control = document.querySelector('[data-sort-control]');
  if (!list || !control) return;

  var cards = [].slice.call(list.children);
  var fileOrder = cards.slice();

  // Same-day entries (and same titles) fall back to their order in the file.
  function byFileOrder(a, b) {
    return fileOrder.indexOf(a) - fileOrder.indexOf(b);
  }

  var orders = {
    shuffle: function (items) {
      // Fisher-Yates
      for (var i = items.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1));
        var swap = items[i];
        items[i] = items[j];
        items[j] = swap;
      }
      return items;
    },
    newest: function (items) {
      return items.sort(function (a, b) {
        var da = a.getAttribute('data-sort-date') || '';
        var db = b.getAttribute('data-sort-date') || '';
        if (da !== db) return da > db ? -1 : 1;
        return byFileOrder(a, b);
      });
    },
    alphabetical: function (items) {
      return items.sort(function (a, b) {
        var ta = a.getAttribute('data-sort-title') || '';
        var tb = b.getAttribute('data-sort-title') || '';
        return ta.localeCompare(tb, undefined, { sensitivity: 'base', numeric: true }) ||
          byFileOrder(a, b);
      });
    }
  };

  var buttons = [].slice.call(control.querySelectorAll('[data-sort]'));

  function apply(name) {
    if (!orders[name]) return;
    var items = orders[name](cards.slice());
    items.forEach(function (card) { list.appendChild(card); });
    buttons.forEach(function (button) {
      button.setAttribute('aria-checked', button.getAttribute('data-sort') === name ? 'true' : 'false');
    });
    // Whichever card lands first gets its thumbnail fetched right away.
    var firstImage = items.length ? items[0].querySelector('img') : null;
    if (firstImage) firstImage.removeAttribute('loading');
  }

  control.addEventListener('click', function (e) {
    var button = e.target.closest ? e.target.closest('[data-sort]') : null;
    if (button) apply(button.getAttribute('data-sort'));
  });

  // Arrow keys move and select within the radiogroup, like the footer's
  // Mode control.
  control.addEventListener('keydown', function (e) {
    var delta = (e.key === 'ArrowRight' || e.key === 'ArrowDown') ? 1 :
                (e.key === 'ArrowLeft' || e.key === 'ArrowUp') ? -1 : 0;
    if (!delta) return;
    var index = buttons.indexOf(e.target);
    if (index === -1) return;
    e.preventDefault();
    var next = buttons[(index + delta + buttons.length) % buttons.length];
    next.focus();
    apply(next.getAttribute('data-sort'));
  });

  control.hidden = false;
  apply('shuffle');
})();
