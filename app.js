const WORKER_MANIFEST_URL = 'https://portfolio-manifest.adamw43081.workers.dev';

const VIEWS = ['cover', 'portfolio', 'album', 'about', 'contact'];

const ALBUM_SECTIONS = {
  people: {
    label: 'People & Events',
    emptyText: 'No shoots yet.',
    folderGridId: 'peopleFolderGrid'
  },
  graduations: {
    label: 'Graduations',
    emptyText: 'No graduations yet.',
    folderGridId: 'gradFolderGrid'
  }
};

let allPhotos = [];
let manifestLoaded = false;
let currentView = 'cover';
let activeAlbum = null; // { sectionKey, slug }

let lightboxPhotos = [];
let currentLightboxIdx = 0;
let touchStartX = 0;
let touchStartY = 0;
let touchEndX = 0;
let touchEndY = 0;

document.addEventListener('DOMContentLoaded', async () => {
  document.getElementById('footerYear').textContent = new Date().getFullYear();
  initPondSimulation();
  setupEventListeners();
  routeFromHash(false);

  if (WORKER_MANIFEST_URL) {
    try {
      const response = await fetch(WORKER_MANIFEST_URL);
      if (response.ok) {
        const livePhotos = await response.json();
        if (Array.isArray(livePhotos)) {
          allPhotos = livePhotos;
        }
      }
    } catch (err) {
      console.warn('Worker fetch failed:', err);
    }
  }

  manifestLoaded = true;
  renderAlbumFolders('people');
  renderAlbumFolders('graduations');
  renderTravelSection();
  routeFromHash(false);
});

function setActiveView(viewName) {
  const targetView = VIEWS.includes(viewName) ? viewName : 'cover';
  currentView = targetView;

  VIEWS.forEach(v => {
    const el = document.getElementById(`view-${v}`);
    if (el) el.classList.toggle('hidden', v !== targetView);
  });

  const footer = document.getElementById('siteFooter');
  if (footer) {
    footer.classList.toggle('hidden', targetView === 'cover');
  }

  const activeNavKey = targetView === 'album' ? 'portfolio' : targetView;
  document.querySelectorAll('[data-nav]').forEach(el => {
    el.classList.toggle('active', el.getAttribute('data-nav') === activeNavKey);
  });

  if (typeof pondController !== 'undefined' && pondController) {
    if (targetView === 'cover') {
      pondController.start();
    } else {
      pondController.stop();
    }
  }
}

function navigateTo(viewName, event, subSectionId = null) {
  if (event) event.preventDefault();
  closeMenusAndLightbox();

  const targetView = VIEWS.includes(viewName) ? viewName : 'cover';
  if (targetView !== 'album') {
    activeAlbum = null;
  }
  setActiveView(targetView);

  let nextHash = '';
  if (subSectionId) {
    nextHash = `#${subSectionId}`;
  } else if (targetView !== 'cover') {
    nextHash = `#${targetView}`;
  }

  if (nextHash) {
    if (window.location.hash !== nextHash) {
      history.pushState(null, '', nextHash);
    }
  } else if (window.location.hash) {
    history.pushState(null, '', window.location.pathname + window.location.search);
  }

  if (subSectionId) {
    requestAnimationFrame(() => {
      const targetEl = document.getElementById(subSectionId);
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'smooth' });
      }
    });
  } else {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}

function routeFromHash(smoothScroll = true) {
  const rawHash = window.location.hash;
  if (!rawHash || rawHash === '#' || rawHash === '#cover') {
    activeAlbum = null;
    setActiveView('cover');
    window.scrollTo({ top: 0, behavior: smoothScroll ? 'smooth' : 'auto' });
    return;
  }

  if (rawHash === '#about' || rawHash === '#contact') {
    activeAlbum = null;
    setActiveView(rawHash.slice(1));
    window.scrollTo({ top: 0, behavior: smoothScroll ? 'smooth' : 'auto' });
    return;
  }

  if (rawHash === '#portfolio') {
    activeAlbum = null;
    setActiveView('portfolio');
    window.scrollTo({ top: 0, behavior: smoothScroll ? 'smooth' : 'auto' });
    return;
  }

  if (rawHash === '#people' || rawHash === '#graduations' || rawHash === '#travel') {
    const sectionId = rawHash.slice(1);
    activeAlbum = null;
    setActiveView('portfolio');
    requestAnimationFrame(() => {
      const el = document.getElementById(sectionId);
      if (el) el.scrollIntoView({ behavior: smoothScroll ? 'smooth' : 'auto' });
    });
    return;
  }

  for (const sectionKey of Object.keys(ALBUM_SECTIONS)) {
    const prefix = `#${sectionKey}=`;
    if (rawHash.startsWith(prefix)) {
      const slug = decodeURIComponent(rawHash.slice(prefix.length));
      openAlbum(sectionKey, slug, false);
      return;
    }
  }

  if (rawHash.startsWith('#shoot=')) {
    const slug = decodeURIComponent(rawHash.slice('#shoot='.length));
    if (!manifestLoaded) {
      openAlbum('people', slug, false);
      return;
    }
    for (const sectionKey of Object.keys(ALBUM_SECTIONS)) {
      if (getAlbumGroups(sectionKey).some(a => a.slug === slug)) {
        openAlbum(sectionKey, slug, false);
        return;
      }
    }
    setActiveView('portfolio');
    return;
  }

  activeAlbum = null;
  setActiveView('cover');
}

function groupByAlbum(photos, fallbackSlug) {
  const map = new Map();
  photos.forEach(photo => {
    const slug = photo.album || fallbackSlug;
    if (!map.has(slug)) {
      map.set(slug, {
        slug,
        title: photo.albumTitle || slug,
        cover: photo.src,
        photos: []
      });
    }
    map.get(slug).photos.push(photo);
  });
  return Array.from(map.values());
}

function normalizeSection(section) {
  if (section === 'shoots') return 'people';
  return section || 'people';
}

function getAlbumGroups(sectionKey) {
  return groupByAlbum(allPhotos.filter(p => normalizeSection(p.section) === sectionKey), 'general');
}

function createPhotoItem(photo, onClickFn) {
  const item = document.createElement('div');
  item.className = 'photo-item';
  item.onclick = onClickFn;

  const img = document.createElement('img');
  img.src = photo.src;
  img.alt = photo.title || '';
  img.loading = 'lazy';
  img.decoding = 'async';

  item.appendChild(img);
  return item;
}

function renderAlbumFolders(sectionKey) {
  const cfg = ALBUM_SECTIONS[sectionKey];
  if (!cfg) return;

  const albums = getAlbumGroups(sectionKey);
  const folderGrid = document.getElementById(cfg.folderGridId);
  folderGrid.innerHTML = '';

  if (albums.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'empty-state';
    empty.textContent = cfg.emptyText;
    folderGrid.appendChild(empty);
    return;
  }

  albums.forEach(album => {
    const card = document.createElement('div');
    card.className = 'folder-card';
    card.onclick = () => openAlbum(sectionKey, album.slug, true);

    const thumb = document.createElement('div');
    thumb.className = 'folder-thumb';
    const img = document.createElement('img');
    img.src = album.cover;
    img.alt = album.title;
    img.loading = 'lazy';
    thumb.appendChild(img);

    const meta = document.createElement('div');
    meta.className = 'folder-meta';
    const title = document.createElement('span');
    title.className = 'folder-title';
    title.textContent = album.title;
    const count = document.createElement('span');
    meta.append(title, count);

    card.append(thumb, meta);
    folderGrid.appendChild(card);
  });
}

function openAlbum(sectionKey, slug, pushHistory = true) {
  const cfg = ALBUM_SECTIONS[sectionKey];
  if (!cfg) return;

  closeMenusAndLightbox();

  const albums = getAlbumGroups(sectionKey);
  const album = albums.find(a => a.slug === slug);

  if (manifestLoaded && !album) {
    activeAlbum = null;
    setActiveView('portfolio');
    return;
  }

  activeAlbum = { sectionKey, slug };

  const backBtn = document.getElementById('albumBackBtn');
  backBtn.innerHTML = `&larr; ${cfg.label}`;

  const titleEl = document.getElementById('albumDetailTitle');
  const masonry = document.getElementById('albumMasonryGrid');
  masonry.innerHTML = '';

  if (album) {
    titleEl.textContent = album.title;
    album.photos.forEach((photo, idx) => {
      masonry.appendChild(createPhotoItem(photo, () => openLightbox(album.photos, idx)));
    });
  } else {
    titleEl.textContent = '';
  }

  setActiveView('album');

  if (pushHistory) {
    const nextHash = `#${sectionKey}=${encodeURIComponent(slug)}`;
    if (window.location.hash !== nextHash) {
      history.pushState(null, '', nextHash);
    }
  }

  window.scrollTo({ top: 0, behavior: 'auto' });
}

function returnFromAlbum(event) {
  const targetSection = activeAlbum ? activeAlbum.sectionKey : null;
  navigateTo('portfolio', event, targetSection);
}


function renderTravelSection() {
  const allTravelPhotos = allPhotos.filter(p => p.section === 'travel');
  const masonry = document.getElementById('travelMasonryGrid');

  masonry.innerHTML = '';

  if (allTravelPhotos.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'empty-state';
    empty.textContent = 'No travel photos yet.';
    masonry.appendChild(empty);
    return;
  }

  allTravelPhotos.forEach((photo, idx) => {
    masonry.appendChild(createPhotoItem(photo, () => openLightbox(allTravelPhotos, idx)));
  });
}

// Lightbox
function openLightbox(photoList, index) {
  if (!photoList || index < 0 || index >= photoList.length) return;
  lightboxPhotos = photoList;
  currentLightboxIdx = index;
  updateLightboxContent();

  document.getElementById('lightbox').classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

function closeLightbox() {
  document.getElementById('lightbox').classList.add('hidden');
  document.body.style.overflow = '';
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  }
}

function updateLightboxContent() {
  const photo = lightboxPhotos[currentLightboxIdx];
  if (!photo) return;

  const img = document.getElementById('lbImage');
  img.style.opacity = '0.35';
  img.onload = () => { img.style.opacity = '1'; };
  img.src = photo.src;
  img.alt = photo.title || '';
  if (img.complete) { img.style.opacity = '1'; }

  document.getElementById('lbCounter').textContent = `${currentLightboxIdx + 1} / ${lightboxPhotos.length}`;
  const caption = [photo.albumTitle, photo.title].filter(Boolean).join(' — ');
  document.getElementById('lbTitle').textContent = caption;
  preloadAdjacentPhotos();
}

function nextPhoto() {
  if (!lightboxPhotos.length) return;
  currentLightboxIdx = (currentLightboxIdx + 1) % lightboxPhotos.length;
  updateLightboxContent();
}

function prevPhoto() {
  if (!lightboxPhotos.length) return;
  currentLightboxIdx = (currentLightboxIdx - 1 + lightboxPhotos.length) % lightboxPhotos.length;
  updateLightboxContent();
}

function preloadAdjacentPhotos() {
  if (!lightboxPhotos.length) return;
  const nextIdx = (currentLightboxIdx + 1) % lightboxPhotos.length;
  const prevIdx = (currentLightboxIdx - 1 + lightboxPhotos.length) % lightboxPhotos.length;
  new Image().src = lightboxPhotos[nextIdx].src;
  new Image().src = lightboxPhotos[prevIdx].src;
}

function handleLightboxBackdropClick(event) {
  if (event.target.id === 'lbStage') {
    closeLightbox();
  }
}

function toggleFullscreen() {
  if (!document.fullscreenElement) {
    document.getElementById('lightbox').requestFullscreen().catch(() => {});
  } else {
    document.exitFullscreen();
  }
}

function toggleMobileMenu(forceState) {
  const drawer = document.getElementById('mobileNav');
  const btn = document.getElementById('mobileMenuBtn');
  const icon = document.getElementById('mobileMenuIcon');
  if (!drawer || !btn) return;
  const isOpen = typeof forceState === 'boolean'
    ? forceState
    : !drawer.classList.contains('open');
  drawer.classList.toggle('open', isOpen);
  btn.setAttribute('aria-expanded', String(isOpen));
  btn.setAttribute('aria-label', isOpen ? 'Close menu' : 'Open menu');
  if (icon) {
    icon.innerHTML = isOpen
      ? '<path d="M6 6l12 12M18 6L6 18" />'
      : '<path d="M4 7h16M4 12h16M4 17h16" />';
  }
}

function closeMenusAndLightbox() {
  closeLightbox();
  toggleMobileMenu(false);
}

function setupEventListeners() {
  if (!document.fullscreenEnabled) {
    const fsBtn = document.getElementById('lbFullscreenBtn');
    if (fsBtn) fsBtn.classList.add('hidden');
  }

  window.addEventListener('hashchange', () => routeFromHash(true));

  document.addEventListener('click', (e) => {
    const header = document.getElementById('siteHeader');
    if (header && !header.contains(e.target)) {
      toggleMobileMenu(false);
    }
  });

  document.addEventListener('keydown', (e) => {
    const modal = document.getElementById('lightbox');
    if (!modal.classList.contains('hidden')) {
      if (e.key === 'Escape') closeLightbox();
      if (e.key === 'ArrowRight') nextPhoto();
      if (e.key === 'ArrowLeft') prevPhoto();
      if (e.key === 'f' || e.key === 'F') toggleFullscreen();
    } else if (e.key === 'Escape') {
      toggleMobileMenu(false);
    }
  });

  const lb = document.getElementById('lightbox');
  lb.addEventListener('touchstart', (e) => {
    touchStartX = e.changedTouches[0].screenX;
    touchStartY = e.changedTouches[0].screenY;
  }, { passive: true });
  lb.addEventListener('touchend', (e) => {
    touchEndX = e.changedTouches[0].screenX;
    touchEndY = e.changedTouches[0].screenY;
    handleSwipeGesture();
  }, { passive: true });
}

function handleSwipeGesture() {
  const dx = touchEndX - touchStartX;
  const dy = touchEndY - touchStartY;
  if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) {
    if (dx < 0) nextPhoto();
    else prevPhoto();
  }
}

async function handleContactSubmit(event) {
  event.preventDefault();
  const form = event.target;
  const btn = document.getElementById('contactSubmitBtn');
  const status = document.getElementById('contactStatus');
  const accessKey = form.querySelector('input[name="access_key"]')?.value || '';

  status.className = 'form-status hidden';

  if (!accessKey || accessKey === 'YOUR_ACCESS_KEY_HERE') {
    status.textContent = 'Form needs a Web3Forms access key — you can DM @adamwang.photo on Instagram in the meantime.';
    status.className = 'form-status error';
    return;
  }

  btn.disabled = true;
  btn.textContent = 'Sending...';

  try {
    const res = await fetch(form.action, {
      method: form.method,
      body: new FormData(form),
      headers: { 'Accept': 'application/json' }
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.success === false) {
      throw new Error('Submission failed');
    }
    status.textContent = "Thanks for reaching out! I'll be in touch soon.";
    status.className = 'form-status';
    form.reset();
  } catch (err) {
    status.textContent = 'Something went wrong sending the form — feel free to DM @adamwang.photo on Instagram.';
    status.className = 'form-status error';
  } finally {
    btn.disabled = false;
    btn.textContent = 'Send message';
  }
}
