'use strict';

(function () {
  const { api, escapeHtml, showToast, confirmAction } = window.LMS;

  let currentPage = 1;
  let currentSearch = '';
  let currentCategory = '';
  let debounceTimer = null;
  let categories = [];
  let loadedBooks = [];

  /* ---- DOM refs ---- */
  const searchInput     = document.getElementById('searchInput');
  const categoryFilter  = document.getElementById('categoryFilter');
  const tableLoading    = document.getElementById('tableLoading');
  const emptyState      = document.getElementById('emptyState');
  const tableWrap       = document.getElementById('tableWrap');
  const tableBody       = document.getElementById('tableBody');
  const paginationEl    = document.getElementById('pagination');
  const bookCountLabel  = document.getElementById('bookCountLabel');

  /* ---- Modal refs ---- */
  const bookModal       = document.getElementById('bookModal');
  const bookModalTitle  = document.getElementById('bookModalTitle');
  const bookForm        = document.getElementById('bookForm');
  const bookId          = document.getElementById('bookId');
  const bookTitle       = document.getElementById('bookTitle');
  const bookAuthor      = document.getElementById('bookAuthor');
  const bookIsbn        = document.getElementById('bookIsbn');
  const bookPublisher   = document.getElementById('bookPublisher');
  const bookCategory    = document.getElementById('bookCategory');
  const bookQty         = document.getElementById('bookQty');
  const bookSaveBtn     = document.getElementById('bookSaveBtn');
  const bookSaveLabel   = bookSaveBtn.querySelector('.btn-label');

  /* ---- Category modal refs ---- */
  const manageCatBtn    = document.getElementById('manageCategoriesBtn');
  const catModal        = document.getElementById('categoryModal');
  const catForm         = document.getElementById('categoryForm');
  const catId           = document.getElementById('catId');
  const catName         = document.getElementById('catName');
  const catDesc         = document.getElementById('catDesc');
  const catSaveBtn      = document.getElementById('catSaveBtn');
  const catCancelBtn    = document.getElementById('catCancelEditBtn');
  const catTableBody    = document.getElementById('categoryTableBody');

  document.addEventListener('DOMContentLoaded', init);
  document.addEventListener('lms:user-loaded', e => {
    if (manageCatBtn && e.detail && (e.detail.role || 'admin') === 'admin') {
      manageCatBtn.classList.remove('hidden');
    }
  });

  async function init() {
    await loadCategories();
    loadBooks();
    bindEvents();
  }

  function bindEvents() {
    searchInput.addEventListener('input', () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        currentSearch = searchInput.value.trim();
        currentPage = 1;
        loadBooks();
      }, 350);
    });

    categoryFilter.addEventListener('change', () => {
      currentCategory = categoryFilter.value;
      currentPage = 1;
      loadBooks();
    });

    document.getElementById('addBookBtn').addEventListener('click', () => openModal());
    document.getElementById('emptyAddBtn').addEventListener('click', () => openModal());
    document.getElementById('bookModalClose').addEventListener('click', closeModal);
    document.getElementById('bookCancelBtn').addEventListener('click', closeModal);
    bookModal.addEventListener('click', e => { if (e.target === bookModal) closeModal(); });

    if (manageCatBtn) {
      manageCatBtn.addEventListener('click', openCatModal);
    }
    if (catModal) {
      document.getElementById('categoryModalClose').addEventListener('click', closeCatModal);
      catModal.addEventListener('click', e => { if (e.target === catModal) closeCatModal(); });
      catForm.addEventListener('submit', handleCatSave);
      catCancelBtn.addEventListener('click', resetCatForm);
    }

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        closeModal();
        closeCatModal();
      }
    });

    bookForm.addEventListener('submit', handleSave);
  }

  async function loadCategories() {
    try {
      const data = await api('/api/books/categories');
      categories = data.categories || [];

      const selectedFilter = categoryFilter.value;
      const options = categories.map(c =>
        `<option value="${c.id}">${escapeHtml(c.name)}</option>`
      ).join('');
      categoryFilter.innerHTML = '<option value="">All Categories</option>' + options;
      categoryFilter.value = selectedFilter;
      bookCategory.innerHTML = '<option value="">— Select category —</option>' + options;
      renderCategoryTable();
    } catch (_) { /* non-fatal */ }
  }

  function renderCategoryTable() {
    if (!catTableBody) return;
    if (!categories.length) {
      catTableBody.innerHTML = '<tr><td colspan="3" style="text-align:center;color:var(--muted)">No categories yet.</td></tr>';
      return;
    }
    catTableBody.innerHTML = categories.map(c => `
      <tr>
        <td>
          <div class="cell-main">${escapeHtml(c.name)}</div>
          ${c.description ? `<div class="cell-sub">${escapeHtml(c.description)}</div>` : ''}
        </td>
        <td><span class="badge badge--neutral">${Number(c.book_count || 0)}</span></td>
        <td>
          <div class="action-btns">
            <button type="button" class="btn btn-ghost btn-sm" data-cat-action="edit" data-id="${c.id}">Edit</button>
            <button type="button" class="btn btn-sm btn-danger-ghost" data-cat-action="delete" data-id="${c.id}" data-name="${escapeHtml(c.name)}">Delete</button>
          </div>
        </td>
      </tr>
    `).join('');
  }

  function openCatModal() {
    resetCatForm();
    renderCategoryTable();
    catModal.classList.add('is-open');
    catName.focus();
  }

  function closeCatModal() {
    if (catModal) catModal.classList.remove('is-open');
  }

  function resetCatForm() {
    catForm.reset();
    catId.value = '';
    catSaveBtn.textContent = 'Add Category';
    catCancelBtn.classList.add('hidden');
  }

  async function handleCatSave(e) {
    e.preventDefault();
    const name = catName.value.trim();
    const description = catDesc.value.trim() || null;
    if (!name) {
      showToast('Category name is required.', 'error');
      return;
    }

    const editingId = catId.value;
    try {
      if (editingId) {
        await api(`/api/books/categories/${editingId}`, { method: 'PUT', body: { name, description } });
        showToast(`Category "${name}" updated.`, 'success');
      } else {
        await api('/api/books/categories', { method: 'POST', body: { name, description } });
        showToast(`Category "${name}" added.`, 'success');
      }
      resetCatForm();
      await loadCategories();
      loadBooks();
    } catch (err) {
      showToast(err.message, 'error', 'Category save failed');
    }
  }

  async function loadBooks() {
    setLoading(true);

    const params = new URLSearchParams({
      page:  currentPage,
      limit: 20,
      ...(currentSearch   && { search:   currentSearch }),
      ...(currentCategory && { category: currentCategory })
    });

    try {
      const data = await api(`/api/books?${params}`);
      loadedBooks = data.books || [];
      renderBooks(loadedBooks, data.pagination);
    } catch (err) {
      showToast(err.message, 'error', 'Could not load books');
      setLoading(false);
      showEmpty('Could not load books', 'Make sure the server is running and try refreshing.');
    }
  }

  function setLoading(on) {
    tableLoading.classList.toggle('hidden', !on);
    tableWrap.classList.add('hidden');
    emptyState.classList.add('hidden');
    paginationEl.classList.add('hidden');
  }

  function showEmpty(title, text) {
    tableLoading.classList.add('hidden');
    tableWrap.classList.add('hidden');
    emptyState.classList.remove('hidden');
    document.getElementById('emptyTitle').textContent = title;
    document.getElementById('emptyText').textContent  = text;
  }

  function renderBooks(books, pagination) {
    tableLoading.classList.add('hidden');

    if (!books.length) {
      showEmpty('No books found', currentSearch || currentCategory
        ? 'Try adjusting your search or filter.'
        : 'Add your first book using the button above.');
      bookCountLabel.textContent = '0 books';
      return;
    }

    const total = pagination ? pagination.total : books.length;
    bookCountLabel.textContent = `${total.toLocaleString('en-IN')} ${total === 1 ? 'book' : 'books'}`;

    tableBody.innerHTML = books.map(book => {
      const available = Number(book.available_quantity);
      const total_qty  = Number(book.total_quantity);
      const avBadge = available === 0
        ? `<span class="badge badge--overdue">Out of stock</span>`
        : available <= 1
          ? `<span class="badge badge--issued">${available}</span>`
          : `<span class="badge badge--returned">${available}</span>`;

      return `
        <tr>
          <td>
            <div class="cell-main">${escapeHtml(book.title)}</div>
            <div class="cell-sub">${escapeHtml(book.author)}</div>
          </td>
          <td class="cell-mono">${escapeHtml(book.isbn)}</td>
          <td>${book.category_name ? `<span class="badge badge--neutral">${escapeHtml(book.category_name)}</span>` : '<span class="text-muted">—</span>'}</td>
          <td class="cell-num">${total_qty}</td>
          <td>${avBadge}</td>
          <td>
            <div class="action-btns">
              <button class="btn btn-ghost btn-sm" data-action="qr" data-id="${book.id}" title="View QR Label">QR</button>
              <button class="btn btn-ghost btn-sm" data-action="edit" data-id="${book.id}" title="Edit">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>
                Edit
              </button>
              <button class="btn btn-sm btn-danger-ghost" data-action="delete" data-id="${book.id}" data-title="${escapeHtml(book.title)}" title="Delete">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
              </button>
            </div>
          </td>
        </tr>`;
    }).join('');

    tableWrap.classList.remove('hidden');
    renderPagination(pagination);
  }

  function renderPagination(p) {
    if (!p || p.pages <= 1) { paginationEl.classList.add('hidden'); return; }

    let html = `<div class="page-info">Page ${p.page} of ${p.pages} &nbsp;·&nbsp; ${p.total.toLocaleString('en-IN')} total</div><div class="page-btns">`;
    html += `<button class="btn btn-ghost btn-sm" data-pg="${p.page - 1}" ${p.page <= 1 ? 'disabled' : ''}>← Prev</button>`;

    const start = Math.max(1, p.page - 2);
    const end   = Math.min(p.pages, p.page + 2);
    for (let i = start; i <= end; i++) {
      html += `<button class="btn btn-sm ${i === p.page ? 'btn-primary' : 'btn-ghost'}" data-pg="${i}">${i}</button>`;
    }

    html += `<button class="btn btn-ghost btn-sm" data-pg="${p.page + 1}" ${p.page >= p.pages ? 'disabled' : ''}>Next →</button>`;
    html += '</div>';

    paginationEl.innerHTML = html;
    paginationEl.classList.remove('hidden');

    paginationEl.querySelectorAll('[data-pg]').forEach(btn => {
      btn.addEventListener('click', () => {
        currentPage = Number(btn.dataset.pg);
        loadBooks();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });
  }

  /* ---- Table & category row actions ---- */
  document.addEventListener('click', async e => {
    const catBtn = e.target.closest('[data-cat-action]');
    if (catBtn) {
      const id = catBtn.dataset.id;
      if (catBtn.dataset.catAction === 'edit') {
        const found = categories.find(c => String(c.id) === String(id));
        if (found) {
          catId.value = found.id;
          catName.value = found.name;
          catDesc.value = found.description || '';
          catSaveBtn.textContent = 'Update Category';
          catCancelBtn.classList.remove('hidden');
          catName.focus();
        }
      } else if (catBtn.dataset.catAction === 'delete') {
        const name = catBtn.dataset.name;
        const ok = await confirmAction({
          title: `Delete category "${name}"?`,
          message: 'Categories with assigned books cannot be deleted.',
          confirmText: 'Delete',
          danger: true
        });
        if (!ok) return;
        try {
          await api(`/api/books/categories/${id}`, { method: 'DELETE' });
          showToast(`Category "${name}" deleted.`, 'success');
          await loadCategories();
        } catch (err) {
          showToast(err.message, 'error', 'Delete failed');
        }
      }
      return;
    }

    const btn = e.target.closest('[data-action]');
    if (!btn) return;

    if (btn.dataset.action === 'qr') {
      const book = loadedBooks.find(b => String(b.id) === String(btn.dataset.id));
      if (book && window.LMS_QR) {
        window.LMS_QR.openQrModal({
          title: book.title,
          subtitle: `${book.author} · ISBN ${book.isbn}`,
          code: `LMS:BOOK:${book.isbn}`,
          meta: 'Scan this QR code on Issue / Return pages'
        });
      }
    }

    if (btn.dataset.action === 'edit') {
      await openModal(btn.dataset.id);
    }

    if (btn.dataset.action === 'delete') {
      const title = btn.dataset.title;
      const ok = await confirmAction({
        title: `Delete "${title}"?`,
        message: 'This will permanently remove the book from the catalogue. This cannot be undone.',
        confirmText: 'Delete Book',
        danger: true
      });
      if (!ok) return;
      try {
        await api(`/api/books/${btn.dataset.id}`, { method: 'DELETE' });
        showToast(`"${title}" deleted.`, 'success', 'Book deleted');
        loadBooks();
      } catch (err) {
        showToast(err.message, 'error', 'Delete failed');
      }
    }
  });

  /* ---- Modal ---- */
  async function openModal(id = null) {
    bookForm.reset();
    bookId.value = '';
    bookSaveLabel.textContent = 'Save Book';
    bookModalTitle.textContent = id ? 'Edit Book' : 'Add Book';

    if (id) {
      try {
        const data = await api(`/api/books/${id}`);
        const b = data.book;
        bookId.value       = b.id;
        bookTitle.value    = b.title;
        bookAuthor.value   = b.author;
        bookIsbn.value     = b.isbn;
        bookPublisher.value= b.publisher || '';
        bookCategory.value = b.category_id || '';
        bookQty.value      = b.total_quantity;
        bookSaveLabel.textContent = 'Update Book';
      } catch (err) {
        showToast(err.message, 'error', 'Could not load book');
        return;
      }
    }

    bookModal.classList.add('is-open');
    bookTitle.focus();
  }

  function closeModal() {
    bookModal.classList.remove('is-open');
  }

  async function handleSave(e) {
    e.preventDefault();

    const isEdit = !!bookId.value;
    const payload = {
      title:          bookTitle.value.trim(),
      author:         bookAuthor.value.trim(),
      isbn:           bookIsbn.value.trim(),
      publisher:      bookPublisher.value.trim() || null,
      category_id:    bookCategory.value || null,
      total_quantity: Number(bookQty.value)
    };

    bookSaveBtn.disabled = true;
    bookSaveBtn.classList.add('is-loading');

    try {
      if (isEdit) {
        await api(`/api/books/${bookId.value}`, { method: 'PUT', body: payload });
        showToast(`"${payload.title}" updated successfully.`, 'success', 'Book updated');
      } else {
        await api('/api/books', { method: 'POST', body: payload });
        showToast(`"${payload.title}" added to the catalogue.`, 'success', 'Book added');
      }
      closeModal();
      loadBooks();
    } catch (err) {
      showToast(err.message, 'error', isEdit ? 'Update failed' : 'Add failed');
    } finally {
      bookSaveBtn.disabled = false;
      bookSaveBtn.classList.remove('is-loading');
    }
  }
})();
