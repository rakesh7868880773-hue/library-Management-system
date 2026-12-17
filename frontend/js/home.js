'use strict';

(function () {
  const grid = document.getElementById('pubBooksGrid');
  const empty = document.getElementById('pubBooksEmpty');
  const searchInput = document.getElementById('pubSearchInput');
  const categorySelect = document.getElementById('pubCategoryFilter');
  const onlyAvail = document.getElementById('pubOnlyAvailable');
  const navAuthBtn = document.getElementById('navAuthBtn');

  let debounceTimer = null;
  let categoriesLoaded = false;

  function esc(val) {
    return String(val ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  async function checkSession() {
    try {
      const res = await fetch('/api/auth/me', { headers: { Accept: 'application/json' } });
      if (!res.ok) return;
      const data = await res.json();
      if (data.role === 'student') {
        navAuthBtn.href = '/student-portal.html';
        navAuthBtn.textContent = 'My Student Portal';
      } else if (data.admin) {
        navAuthBtn.href = '/dashboard.html';
        navAuthBtn.textContent = 'Go to Console';
      }
    } catch (_) { /* ignore */ }
  }

  async function loadPublicCatalog() {
    const params = new URLSearchParams({
      limit: 12,
      ...(searchInput.value.trim() && { search: searchInput.value.trim() }),
      ...(categorySelect.value && { category: categorySelect.value }),
      ...(onlyAvail.checked && { available: 'true' })
    });

    try {
      const res = await fetch(`/api/public/books?${params}`, { headers: { Accept: 'application/json' } });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to load books');

      if (data.stats) {
        document.getElementById('pubTotalTitles').textContent = Number(data.stats.totalTitles || 0).toLocaleString('en-IN');
        document.getElementById('pubAvailableCopies').textContent = Number(data.stats.availableCopies || 0).toLocaleString('en-IN');
        document.getElementById('pubTotalCategories').textContent = Number(data.stats.totalCategories || 0).toLocaleString('en-IN');
      }

      if (!categoriesLoaded && Array.isArray(data.categories)) {
        categoriesLoaded = true;
        categorySelect.innerHTML = '<option value="">All Categories</option>' +
          data.categories.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
      }

      const books = data.books || [];
      if (!books.length) {
        grid.innerHTML = '';
        empty.classList.remove('hidden');
        return;
      }

      empty.classList.add('hidden');
      grid.innerHTML = books.map(b => {
        const avail = Number(b.available_quantity || 0);
        const badge = avail > 0
          ? `<span class="badge badge--returned">${avail} of ${b.total_quantity} available</span>`
          : `<span class="badge badge--overdue">Out of stock</span>`;
        return `
          <article class="pub-book-card">
            <h3>${esc(b.title)}</h3>
            <div class="pub-book-meta">By ${esc(b.author)}</div>
            <div class="pub-book-meta">ISBN: <code>${esc(b.isbn)}</code></div>
            <div class="pub-book-foot">
              <span class="badge badge--neutral">${esc(b.category_name || 'General')}</span>
              ${badge}
            </div>
          </article>`;
      }).join('');
    } catch (_) {
      grid.innerHTML = '';
      empty.classList.remove('hidden');
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    checkSession();
    loadPublicCatalog();

    searchInput.addEventListener('input', () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(loadPublicCatalog, 300);
    });
    categorySelect.addEventListener('change', loadPublicCatalog);
    onlyAvail.addEventListener('change', loadPublicCatalog);
  });
})();
