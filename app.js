// GANTI SUPABASE_URL & SUPABASE_KEY sesuai proyek Supabase Anda
const SUPABASE_URL = 'https://azrzmfceaqxcgrrfxafa.supabase.co';
const SUPABASE_KEY = 'sb_publishable_X1SZgRTSVjri36d6Q9gR9w_fV1EqLZp';
const RT_SLUG = 'rt-01-rw-13-tambora';
const SIGNATURE_BUCKET = 'signatures';

let accessToken = localStorage.getItem('rt_token') || null;
let userId = localStorage.getItem('rt_uid') || null;
let userDisplayLabel = localStorage.getItem('rt_label') || null;
let userRole = 'publik'; // 'publik' | 'warga' | 'ketua' | 'bendahara' | 'administrator'
let activeTab = 'ringkasan'; // 'ringkasan' | 'transaksi' | 'master' | 'akun' | 'tarif' | 'pengumuman'
let wargaKeyword = '';
let searchQuery = '';
let semuaTransaksi = [];
let masterWargaList = [];
let daftarPengumumanList = [];
let tarifMaster = { dansos: 5000, denda: 20000 };

let sigHasStroke = false;
let sigDrawing = false;

function getBulanBerjalanKey() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

let selectedMonth = getBulanBerjalanKey();

const formatRp = (n) => new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  maximumFractionDigits: 0
}).format(n);

const escapeHtml = (str) => String(str ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

function initSignaturePad() {
  const canvas = document.getElementById('sigCanvas');
  if (!canvas || canvas.dataset.ready) return;
  canvas.dataset.ready = '1';

  const ctx = canvas.getContext('2d');
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#0f172a';

  const getPos = (evt) => {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / (rect.width || 1);
    const scaleY = canvas.height / (rect.height || 1);
    return {
      x: (evt.clientX - rect.left) * scaleX,
      y: (evt.clientY - rect.top) * scaleY
    };
  };

  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    sigDrawing = true;
    const pos = getPos(e);
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!sigDrawing) return;
    e.preventDefault();
    const pos = getPos(e);
    ctx.lineTo(pos.x, pos.y);
    ctx.stroke();
    sigHasStroke = true;
    document.getElementById('sigStatus').innerText = 'Tanda tangan terdeteksi.';
  });

  const endStroke = (e) => {
    if (!sigDrawing) return;
    sigDrawing = false;
    ctx.closePath();
    try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}
  };

  canvas.addEventListener('pointerup', endStroke);
  canvas.addEventListener('pointercancel', endStroke);
}

function clearSignature() {
  const canvas = document.getElementById('sigCanvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  sigHasStroke = false;
  const status = document.getElementById('sigStatus');
  if (status) status.innerText = 'Gunakan jari atau mouse untuk menandatangani.';
}

function exportSignatureDataUrl() {
  const canvas = document.getElementById('sigCanvas');
  if (!canvas || !sigHasStroke) return '';
  return canvas.toDataURL('image/png');
}

function exportSignatureBlob() {
  return new Promise((resolve) => {
    const canvas = document.getElementById('sigCanvas');
    if (!canvas || !sigHasStroke) return resolve(null);
    canvas.toBlob((blob) => resolve(blob || null), 'image/png');
  });
}

async function uploadSignatureToStorage(blob) {
  if (!blob) return '';
  const filePath = `${RT_SLUG}/ttd-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.png`;
  try {
    const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${SIGNATURE_BUCKET}/${filePath}`, {
      method: 'POST',
      headers: {
        'apikey': SUPABASE_KEY,
        ...(accessToken ? { 'Authorization': `Bearer ${accessToken}` } : {}),
        'Content-Type': 'image/png',
        'x-upsert': 'true'
      },
      body: blob
    });
    if (!res.ok) return '';
    return `${SUPABASE_URL}/storage/v1/object/public/${SIGNATURE_BUCKET}/${filePath}`;
  } catch (_) {
    return '';
  }
}

function toLoginIdentifier(rawInput) {
  const clean = String(rawInput || '').trim().toLowerCase();
  if (!clean) return '';
  if (clean.includes('@')) return clean;
  const slug = clean.replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '') || 'warga';
  return `${slug}@rt01.local`;
}

function toMonthKey(dateStr) {
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function formatMonthLabel(monthKey) {
  if (monthKey === 'ALL') return 'Semua Bulan';
  const [y, m] = monthKey.split('-').map(Number);
  const d = new Date(y, (m || 1) - 1, 1);
  return d.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
}

function isAdminRole() {
  return ['administrator', 'ketua', 'bendahara'].includes(String(userRole || '').toLowerCase());
}

function canManageAccounts() {
  return ['administrator', 'ketua'].includes(String(userRole || '').toLowerCase());
}

function canManageTarifMaster() {
  return ['ketua', 'administrator'].includes(String(userRole || '').toLowerCase());
}

function canManageAnnouncements() {
  return ['ketua', 'administrator'].includes(String(userRole || '').toLowerCase());
}

function switchTab(tabName) {
  if (!isAdminRole()) {
    tabName = 'ringkasan';
  } else if (tabName === 'akun' && !canManageAccounts()) {
    tabName = 'ringkasan';
  } else if (tabName === 'tarif' && !canManageTarifMaster()) {
    tabName = 'ringkasan';
  } else if (tabName === 'pengumuman' && !canManageAnnouncements()) {
    tabName = 'ringkasan';
  }

  activeTab = tabName;

  document.getElementById('tabRingkasan').classList.toggle('active', tabName === 'ringkasan');
  document.getElementById('tabTransaksi').classList.toggle('active', tabName === 'transaksi');
  document.getElementById('tabMaster').classList.toggle('active', tabName === 'master');
  document.getElementById('tabAkunWarga').classList.toggle('active', tabName === 'akun');
  document.getElementById('tabTarif').classList.toggle('active', tabName === 'tarif');
  document.getElementById('tabPengumuman').classList.toggle('active', tabName === 'pengumuman');

  document.getElementById('pageRingkasan').classList.toggle('hidden', tabName !== 'ringkasan');
  document.getElementById('pageTransaksi').classList.toggle('hidden', tabName !== 'transaksi');
  document.getElementById('pageMaster').classList.toggle('hidden', tabName !== 'master');
  document.getElementById('pageAkunWarga').classList.toggle('hidden', tabName !== 'akun');
  document.getElementById('pageTarif').classList.toggle('hidden', tabName !== 'tarif');
  document.getElementById('pagePengumuman').classList.toggle('hidden', tabName !== 'pengumuman');

  if (tabName !== 'transaksi') {
    document.getElementById('dropdownWarga').classList.add('hidden');
  } else {
    initSignaturePad();
  }
  if (tabName === 'pengumuman' && canManageAnnouncements()) {
    renderDaftarPengumuman();
  }
  renderDashboard();
}

function applyRoleVisibility() {
  const admin = isAdminRole();
  const canAkun = canManageAccounts();
  const canTarif = canManageTarifMaster();
  const canAnn = canManageAnnouncements();

  document.getElementById('adminNav').classList.toggle('hidden', !admin);
  document.getElementById('tabAkunWarga').classList.toggle('hidden', !canAkun);
  document.getElementById('tabTarif').classList.toggle('hidden', !canTarif);
  document.getElementById('tabPengumuman').classList.toggle('hidden', !canAnn);
  document.getElementById('riwayatPublikWargaCard').classList.toggle('hidden', admin);

  if (!admin) {
    activeTab = 'ringkasan';
    document.getElementById('pageRingkasan').classList.remove('hidden');
    document.getElementById('pageTransaksi').classList.add('hidden');
    document.getElementById('pageMaster').classList.add('hidden');
    document.getElementById('pageAkunWarga').classList.add('hidden');
    document.getElementById('pageTarif').classList.add('hidden');
    document.getElementById('pagePengumuman').classList.add('hidden');
  } else {
    if (activeTab === 'akun' && !canAkun) activeTab = 'ringkasan';
    if (activeTab === 'tarif' && !canTarif) activeTab = 'ringkasan';
    if (activeTab === 'pengumuman' && !canAnn) activeTab = 'ringkasan';
    switchTab(activeTab || 'ringkasan');
  }
}

function getHeaders(withJson = false) {
  const h = { 'apikey': SUPABASE_KEY };
  if (accessToken) h['Authorization'] = `Bearer ${accessToken}`;
  if (withJson) h['Content-Type'] = 'application/json';
  return h;
}

function toggleLogin() {
  document.getElementById('loginBox').classList.toggle('hidden');
}

function ubahModeForm() {
  const jenis = document.getElementById('jenis').value;
  document.getElementById('modeIuran').classList.toggle('hidden', jenis !== 'pemasukan');
  document.getElementById('modeKeluar').classList.toggle('hidden', jenis === 'pemasukan');
  if (jenis !== 'pemasukan') {
    document.getElementById('dropdownWarga').classList.add('hidden');
    initSignaturePad();
  }
}

function sinkronInputTarifMaster() {
  const inDansos = document.getElementById('inDansos');
  const inDenda = document.getElementById('inDenda');
  const mDansos = document.getElementById('mDansos');
  const mDenda = document.getElementById('mDenda');
  const tarifDansosInput = document.getElementById('tarifDansosInput');
  const tarifDendaInput = document.getElementById('tarifDendaInput');

  if (tarifDansosInput) tarifDansosInput.value = String(tarifMaster.dansos);
  if (tarifDendaInput) tarifDendaInput.value = String(tarifMaster.denda);

  if (!isDansosAktif() && inDansos) inDansos.value = String(tarifMaster.dansos);
  if (!isDendaAktif() && inDenda) inDenda.value = String(tarifMaster.denda);
  if (!document.getElementById('mDansosYa').checked && mDansos) mDansos.value = String(tarifMaster.dansos);
  if (!document.getElementById('mDendaYa').checked && mDenda) mDenda.value = String(tarifMaster.denda);
}

async function muatTarifMaster() {
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/pos_tarif_master?rt_slug=eq.${encodeURIComponent(RT_SLUG)}&select=*`,
      { headers: getHeaders() }
    );
    const rows = await res.json().catch(() => []);
    if (res.ok && Array.isArray(rows) && rows.length > 0) {
      tarifMaster = {
        dansos: Number(rows[0].dansos_default ?? 5000),
        denda: Number(rows[0].denda_default ?? 20000)
      };
      sinkronInputTarifMaster();
    }
  } catch (err) {
    console.error('Gagal memuat tarif master:', err);
  }
}

async function simpanTarifMaster(e) {
  e.preventDefault();
  if (!canManageTarifMaster()) {
    alert('Hanya Ketua atau Administrator yang dapat mengubah tarif default Dansos & Denda.');
    return;
  }

  const dansosDefault = Number(document.getElementById('tarifDansosInput').value || 0);
  const dendaDefault = Number(document.getElementById('tarifDendaInput').value || 0);
  const btn = document.getElementById('btnSimpanTarif');
  const box = document.getElementById('hasilSimpanTarif');

  btn.disabled = true;
  btn.innerText = 'Menyimpan...';
  box.className = 'info-box hidden';

  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/pos_tarif_master?rt_slug=eq.${encodeURIComponent(RT_SLUG)}`,
      {
        method: 'PATCH',
        headers: { ...getHeaders(true), 'Prefer': 'return=minimal' },
        body: JSON.stringify({
          dansos_default: dansosDefault,
          denda_default: dendaDefault,
          updated_at: new Date().toISOString()
        })
      }
    );

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      box.className = 'info-box info-error';
      box.innerHTML = `<strong>Gagal menyimpan tarif:</strong> ${escapeHtml(err.message || 'Pastikan akun Anda memiliki role ketua/administrator dan RLS sudah diatur.')}`;
    } else {
      tarifMaster = { dansos: dansosDefault, denda: dendaDefault };
      sinkronInputTarifMaster();
      box.className = 'info-box info-success';
      box.innerHTML = `
        <strong>Tarif default berhasil diperbarui!</strong><br/>
        Dansos Default: <strong>${escapeHtml(formatRp(dansosDefault))}</strong><br/>
        Denda Default: <strong>${escapeHtml(formatRp(dendaDefault))}</strong>
      `;
    }
  } catch (err) {
    box.className = 'info-box info-error';
    box.innerHTML = `<strong>Error koneksi:</strong> ${escapeHtml(err.message)}`;
  }

  btn.disabled = false;
  btn.innerText = 'Simpan Tarif Default';
}

async function muatPengumuman() {
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/announcements?rt_slug=eq.${encodeURIComponent(RT_SLUG)}&select=*&order=created_at.desc`,
      { headers: getHeaders() }
    );
    const data = await res.json().catch(() => []);
    if (res.ok && Array.isArray(data)) {
      daftarPengumumanList = data;
      renderPengumumanBanner();
      if (canManageAnnouncements()) renderDaftarPengumuman();
    }
  } catch (err) {
    console.error('Gagal memuat pengumuman:', err);
  }
}

function renderPengumumanBanner() {
  const banner = document.getElementById('pengumumanBanner');
  if (!banner) return;
  const aktif = daftarPengumumanList.filter(p => p.is_active);
  if (!aktif.length) {
    banner.classList.add('hidden');
    banner.innerHTML = '';
    return;
  }
  const top = aktif[0];
  const tgl = new Date(top.updated_at || top.created_at).toLocaleDateString('id-ID', {
    day: 'numeric', month: 'short', year: 'numeric'
  });
  banner.innerHTML = `
    <div class="announcement-head">
      <span class="announcement-tag">📢 Pengumuman RT</span>
      <span style="font-size: 11px; color: #92400e;">${escapeHtml(tgl)}${aktif.length > 1 ? ` • +${aktif.length - 1} lainnya` : ''}</span>
    </div>
    <p class="announcement-title">${escapeHtml(top.title)}</p>
    <p class="announcement-body">${escapeHtml(top.body)}</p>
  `;
  banner.classList.remove('hidden');
}

function resetPengumumanForm() {
  document.getElementById('pengumumanEditId').value = '';
  document.getElementById('pJudul').value = '';
  document.getElementById('pIsi').value = '';
  document.getElementById('pAktif').checked = true;
  document.getElementById('btnSimpanPengumuman').innerText = 'Simpan Pengumuman';
  document.getElementById('btnBatalEditPengumuman').classList.add('hidden');
}

function editPengumuman(id) {
  const p = daftarPengumumanList.find(item => String(item.id) === String(id));
  if (!p) return;
  document.getElementById('pengumumanEditId').value = p.id;
  document.getElementById('pJudul').value = p.title || '';
  document.getElementById('pIsi').value = p.body || '';
  document.getElementById('pAktif').checked = Boolean(p.is_active);
  document.getElementById('btnSimpanPengumuman').innerText = 'Perbarui Pengumuman';
  document.getElementById('btnBatalEditPengumuman').classList.remove('hidden');
}

function renderDaftarPengumuman() {
  const wrap = document.getElementById('daftarPengumuman');
  if (!wrap) return;
  if (!daftarPengumumanList.length) {
    wrap.innerHTML = '<p style="font-size: 12px; color: #64748b; padding: 8px 0;">Belum ada pengumuman.</p>';
    return;
  }
  wrap.innerHTML = daftarPengumumanList.map(p => `
    <div class="announcement-item">
      <div>
        <p class="dropdown-name">${escapeHtml(p.title)} <span class="announcement-tag">${p.is_active ? 'Aktif' : 'Nonaktif'}</span></p>
        <p class="dropdown-sub" style="white-space: pre-line;">${escapeHtml(p.body)}</p>
      </div>
      <div style="white-space: nowrap;">
        <button type="button" onclick="editPengumuman('${escapeHtml(p.id)}')" class="btn-sm-edit">Edit</button>
        <button type="button" onclick="hapusPengumuman('${escapeHtml(p.id)}')" class="btn-sm-del">Hapus</button>
      </div>
    </div>
  `).join('');
}

async function simpanPengumuman(e) {
  e.preventDefault();
  if (!canManageAnnouncements()) return alert('Hanya Ketua atau Administrator yang dapat mengelola pengumuman.');

  const editId = document.getElementById('pengumumanEditId').value.trim();
  const payload = {
    rt_slug: RT_SLUG,
    title: document.getElementById('pJudul').value.trim(),
    body: document.getElementById('pIsi').value.trim(),
    is_active: document.getElementById('pAktif').checked,
    updated_at: new Date().toISOString(),
    ...(editId ? {} : { created_by: userId })
  };

  const url = editId
    ? `${SUPABASE_URL}/rest/v1/announcements?id=eq.${encodeURIComponent(editId)}`
    : `${SUPABASE_URL}/rest/v1/announcements`;
  const method = editId ? 'PATCH' : 'POST';

  const res = await fetch(url, {
    method,
    headers: { ...getHeaders(true), 'Prefer': 'return=minimal' },
    body: JSON.stringify(payload)
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    return alert('Gagal menyimpan pengumuman: ' + (err.message || 'Periksa RLS'));
  }
  resetPengumumanForm();
  await muatPengumuman();
}

async function hapusPengumuman(id) {
  if (!canManageAnnouncements()) return;
  if (!confirm('Hapus pengumuman ini?')) return;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/announcements?id=eq.${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: getHeaders()
  });
  if (!res.ok) return alert('Gagal menghapus pengumuman.');
  await muatPengumuman();
}

function isDansosAktif() {
  return document.getElementById('dansosYa').checked;
}

function toggleDansosInput() {
  const aktif = isDansosAktif();
  const wrap = document.getElementById('kolomDansosWrap');
  const inputDansos = document.getElementById('inDansos');
  const inputDansosKet = document.getElementById('inDansosKet');
  wrap.classList.toggle('hidden', !aktif);
  if (aktif && (!inputDansos.value || Number(inputDansos.value) <= 0)) {
    inputDansos.value = String(tarifMaster.dansos);
  }
  if (!aktif && inputDansosKet) {
    inputDansosKet.value = '';
  }
  hitungTotalIuran();
}

function isDendaAktif() {
  return document.getElementById('dendaYa').checked;
}

function toggleDendaInput() {
  const aktif = isDendaAktif();
  const wrap = document.getElementById('kolomDendaWrap');
  const inputDenda = document.getElementById('inDenda');
  const inputDendaKet = document.getElementById('inDendaKet');
  wrap.classList.toggle('hidden', !aktif);
  if (aktif && (!inputDenda.value || Number(inputDenda.value) <= 0)) {
    inputDenda.value = String(tarifMaster.denda);
  }
  if (!aktif && inputDendaKet) {
    inputDendaKet.value = '';
  }
  hitungTotalIuran();
}

function toggleMasterDansos() {
  const aktif = document.getElementById('mDansosYa').checked;
  const wrap = document.getElementById('mDansosWrap');
  const inputDansos = document.getElementById('mDansos');
  wrap.classList.toggle('hidden', !aktif);
  if (aktif && (!inputDansos.value || Number(inputDansos.value) <= 0)) {
    inputDansos.value = String(tarifMaster.dansos);
  }
}

function toggleMasterDenda() {
  const aktif = document.getElementById('mDendaYa').checked;
  const wrap = document.getElementById('mDendaWrap');
  const inputDenda = document.getElementById('mDenda');
  wrap.classList.toggle('hidden', !aktif);
  if (aktif && (!inputDenda.value || Number(inputDenda.value) <= 0)) {
    inputDenda.value = String(tarifMaster.denda);
  }
}

async function buatAkunWarga(e) {
  e.preventDefault();
  if (!canManageAccounts()) return alert('Hanya Ketua atau Administrator yang boleh membuat akun.');

  const usernameWarga = document.getElementById('wargaUsername').value.trim();
  const fullName = document.getElementById('wargaFullName').value.trim();
  const blokRumah = document.getElementById('wargaBlok').value.trim();
  const selectedRole = document.getElementById('wargaRole').value;
  const passwordWarga = document.getElementById('wargaPassword').value;

  const btn = document.getElementById('btnBuatAkunWarga');
  const box = document.getElementById('hasilBuatAkun');
  btn.disabled = true;
  btn.innerText = 'Membuat Akun...';
  box.className = 'info-box hidden';

  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/smooth-processor`, {
      method: 'POST',
      headers: getHeaders(true),
      body: JSON.stringify({
        username: usernameWarga,
        full_name: fullName,
        blok_rumah: blokRumah,
        role: selectedRole,
        password: passwordWarga
      })
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      box.className = 'info-box info-error';
      box.innerHTML = `<strong>Gagal membuat akun:</strong> ${escapeHtml(data.error || data.message || 'Periksa Edge Function smooth-processor')}`;
    } else {
      box.className = 'info-box info-success';
      box.innerHTML = `
        <strong>Akun berhasil dibuat!</strong><br/>
        Username Login: <strong>${escapeHtml(usernameWarga)}</strong><br/>
        Nama Warga: ${escapeHtml(fullName)}${blokRumah ? ` (${escapeHtml(blokRumah)})` : ''}<br/>
        Role: <strong>${escapeHtml(selectedRole)}</strong>
      `;
      document.getElementById('wargaUsername').value = '';
      document.getElementById('wargaFullName').value = '';
      document.getElementById('wargaBlok').value = '';
      document.getElementById('wargaRole').value = 'warga';
      document.getElementById('wargaPassword').value = '';
    }
  } catch (err) {
    box.className = 'info-box info-error';
    box.innerHTML = `<strong>Error koneksi:</strong> ${escapeHtml(err.message)}`;
  }

  btn.disabled = false;
  btn.innerText = 'Buat Akun Warga';
}

function resetMasterForm() {
  document.getElementById('masterEditId').value = '';
  document.getElementById('mNamaWarga').value = '';
  document.getElementById('mKas').value = '10000';
  document.getElementById('mSampah').value = '15000';
  document.getElementById('mSinoman').value = '5000';
  document.getElementById('mArisan').value = '5000';
  document.getElementById('mDansosTidak').checked = true;
  document.getElementById('mDansos').value = String(tarifMaster.dansos);
  toggleMasterDansos();
  document.getElementById('mDendaTidak').checked = true;
  document.getElementById('mDenda').value = String(tarifMaster.denda);
  toggleMasterDenda();
  document.getElementById('btnSimpanMaster').innerText = 'Simpan Master Warga';
  document.getElementById('btnBatalEditMaster').classList.add('hidden');
}

function editMasterWarga(id) {
  const w = masterWargaList.find(item => String(item.id) === String(id));
  if (!w) return;
  document.getElementById('masterEditId').value = w.id;
  document.getElementById('mNamaWarga').value = w.nama_warga || '';
  document.getElementById('mKas').value = Number(w.kas || 0);
  document.getElementById('mSampah').value = Number(w.sampah || 0);
  document.getElementById('mSinoman').value = Number(w.sinoman || 0);
  document.getElementById('mArisan').value = Number(w.arisan || 0);

  const dVal = Number(w.dansos || 0);
  const aktifDansos = Boolean(w.dansos_aktif) || dVal > 0;
  document.getElementById('mDansosYa').checked = aktifDansos;
  document.getElementById('mDansosTidak').checked = !aktifDansos;
  document.getElementById('mDansos').value = aktifDansos ? (dVal > 0 ? dVal : tarifMaster.dansos) : tarifMaster.dansos;
  toggleMasterDansos();

  const pnVal = Number(w.denda || 0);
  const aktifDenda = Boolean(w.denda_aktif) || pnVal > 0;
  document.getElementById('mDendaYa').checked = aktifDenda;
  document.getElementById('mDendaTidak').checked = !aktifDenda;
  document.getElementById('mDenda').value = aktifDenda ? (pnVal > 0 ? pnVal : tarifMaster.denda) : tarifMaster.denda;
  toggleMasterDenda();

  document.getElementById('btnSimpanMaster').innerText = 'Perbarui Master Warga';
  document.getElementById('btnBatalEditMaster').classList.remove('hidden');
  document.getElementById('mNamaWarga').focus();
}

async function muatMasterWarga() {
  if (!isAdminRole()) {
    masterWargaList = [];
    return;
  }
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/warga_master?select=*&order=nama_warga.asc`, {
      headers: getHeaders()
    });
    const data = await res.json().catch(() => []);
    if (res.ok && Array.isArray(data)) {
      masterWargaList = data;
      renderDaftarMaster();
    }
  } catch (err) {
    console.error('Gagal memuat master warga:', err);
  }
}

function renderDaftarMaster() {
  const wrap = document.getElementById('daftarMasterWarga');
  const q = (document.getElementById('cariMasterWarga').value || '').trim().toLowerCase();
  const list = q
    ? masterWargaList.filter(w => String(w.nama_warga || '').toLowerCase().includes(q))
    : masterWargaList;

  if (!list.length) {
    wrap.innerHTML = '<p style="font-size: 12px; color: #64748b; padding: 10px 0;">Belum ada data master warga.</p>';
    return;
  }

  wrap.innerHTML = list.map(w => {
    const kas = Number(w.kas || 0);
    const sampah = Number(w.sampah || 0);
    const sinoman = Number(w.sinoman || 0);
    const arisan = Number(w.arisan || 0);
    const dansos = (w.dansos_aktif || Number(w.dansos || 0) > 0) ? Number(w.dansos || tarifMaster.dansos) : 0;
    const denda = (w.denda_aktif || Number(w.denda || 0) > 0) ? Number(w.denda || tarifMaster.denda) : 0;
    const total = kas + sampah + sinoman + arisan + dansos + denda;

    return `
      <div class="master-item">
        <div>
          <p class="dropdown-name">${escapeHtml(w.nama_warga)}</p>
          <p class="dropdown-sub">Kas ${formatRp(kas)} • Sampah ${formatRp(sampah)} • Sinoman ${formatRp(sinoman)} • Arisan ${formatRp(arisan)}${dansos > 0 ? ` • Dansos ${formatRp(dansos)}` : ''}${denda > 0 ? ` • Denda ${formatRp(denda)}` : ''} • <strong>Total ${formatRp(total)}</strong></p>
        </div>
        <div style="white-space: nowrap;">
          <button type="button" onclick="editMasterWarga('${escapeHtml(w.id)}')" class="btn-sm-edit">Edit</button>
          <button type="button" onclick="hapusMasterWarga('${escapeHtml(w.id)}')" class="btn-sm-del">Hapus</button>
        </div>
      </div>`;
  }).join('');
}

async function simpanMasterWarga(e) {
  e.preventDefault();
  if (!isAdminRole()) return;

  const editId = document.getElementById('masterEditId').value.trim();
  const nama = document.getElementById('mNamaWarga').value.trim();
  if (!nama) return alert('Nama warga / blok wajib diisi.');

  const dansosAktif = document.getElementById('mDansosYa').checked;
  const dansosNom = dansosAktif ? Number(document.getElementById('mDansos').value || tarifMaster.dansos) : 0;
  const dendaAktif = document.getElementById('mDendaYa').checked;
  const dendaNom = dendaAktif ? Number(document.getElementById('mDenda').value || tarifMaster.denda) : 0;

  const payload = {
    rt_slug: RT_SLUG,
    nama_warga: nama,
    kas: Number(document.getElementById('mKas').value || 0),
    sampah: Number(document.getElementById('mSampah').value || 0),
    sinoman: Number(document.getElementById('mSinoman').value || 0),
    arisan: Number(document.getElementById('mArisan').value || 0),
    dansos_aktif: dansosAktif,
    dansos: dansosNom,
    denda_aktif: dendaAktif,
    denda: dendaNom,
    updated_at: new Date().toISOString()
  };

  const btn = document.getElementById('btnSimpanMaster');
  btn.disabled = true;
  btn.innerText = 'Menyimpan...';

  try {
    const url = editId
      ? `${SUPABASE_URL}/rest/v1/warga_master?id=eq.${encodeURIComponent(editId)}`
      : `${SUPABASE_URL}/rest/v1/warga_master`;
    const method = editId ? 'PATCH' : 'POST';

    const res = await fetch(url, {
      method,
      headers: { ...getHeaders(true), 'Prefer': 'return=minimal' },
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      alert('Gagal menyimpan master warga: ' + (err.message || 'Periksa tabel & RLS'));
    } else {
      resetMasterForm();
      await muatMasterWarga();
    }
  } catch (err) {
    alert('Error: ' + err.message);
  }

  btn.disabled = false;
  btn.innerText = editId ? 'Perbarui Master Warga' : 'Simpan Master Warga';
}

async function hapusMasterWarga(id) {
  if (!isAdminRole()) return;
  if (!confirm('Hapus warga ini dari master data?')) return;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/warga_master?id=eq.${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: getHeaders()
  });
  if (!res.ok) {
    alert('Gagal menghapus master warga.');
    return;
  }
  await muatMasterWarga();
}

function onInputNamaWarga() {
  const input = document.getElementById('namaWarga');
  const dropdown = document.getElementById('dropdownWarga');
  const q = input.value.trim().toLowerCase();

  if (!q || !masterWargaList.length) {
    dropdown.classList.add('hidden');
    dropdown.innerHTML = '';
    return;
  }

  const matches = masterWargaList
    .filter(w => String(w.nama_warga || '').toLowerCase().includes(q))
    .slice(0, 8);

  if (!matches.length) {
    dropdown.classList.add('hidden');
    dropdown.innerHTML = '';
    return;
  }

  dropdown.innerHTML = matches.map(w => {
    const kas = Number(w.kas || 0);
    const sampah = Number(w.sampah || 0);
    const sinoman = Number(w.sinoman || 0);
    const arisan = Number(w.arisan || 0);
    const dansos = (w.dansos_aktif || Number(w.dansos || 0) > 0) ? Number(w.dansos || tarifMaster.dansos) : 0;
    const denda = (w.denda_aktif || Number(w.denda || 0) > 0) ? Number(w.denda || tarifMaster.denda) : 0;
    const total = kas + sampah + sinoman + arisan + dansos + denda;

    return `
      <div class="dropdown-item" onmousedown="pilihWargaMaster('${escapeHtml(w.id)}')">
        <div>
          <p class="dropdown-name">${escapeHtml(w.nama_warga)}</p>
          <p class="dropdown-sub">Kas ${formatRp(kas)} • Sampah ${formatRp(sampah)} • Sinoman ${formatRp(sinoman)} • Arisan ${formatRp(arisan)}${dansos > 0 ? ` • Dansos ${formatRp(dansos)}` : ''}${denda > 0 ? ` • Denda ${formatRp(denda)}` : ''}</p>
        </div>
        <span class="dropdown-total">${formatRp(total)}</span>
      </div>`;
  }).join('');

  dropdown.classList.remove('hidden');
}

function pilihWargaMaster(id) {
  const w = masterWargaList.find(item => String(item.id) === String(id));
  if (!w) return;

  document.getElementById('namaWarga').value = w.nama_warga || '';
  document.getElementById('inKas').value = Number(w.kas || 0);
  document.getElementById('inSampah').value = Number(w.sampah || 0);
  document.getElementById('inSinoman').value = Number(w.sinoman || 0);
  document.getElementById('inArisan').value = Number(w.arisan || 0);

  const dVal = Number(w.dansos || 0);
  const aktifDansos = Boolean(w.dansos_aktif) || dVal > 0;
  document.getElementById('dansosYa').checked = aktifDansos;
  document.getElementById('dansosTidak').checked = !aktifDansos;
  document.getElementById('inDansos').value = aktifDansos ? (dVal > 0 ? dVal : tarifMaster.dansos) : tarifMaster.dansos;
  toggleDansosInput();

  const pnVal = Number(w.denda || 0);
  const aktifDenda = Boolean(w.denda_aktif) || pnVal > 0;
  document.getElementById('dendaYa').checked = aktifDenda;
  document.getElementById('dendaTidak').checked = !aktifDenda;
  document.getElementById('inDenda').value = aktifDenda ? (pnVal > 0 ? pnVal : tarifMaster.denda) : tarifMaster.denda;
  toggleDendaInput();

  document.getElementById('dropdownWarga').classList.add('hidden');
  hitungTotalIuran();
}

document.addEventListener('click', (e) => {
  const wrap = document.getElementById('autocompleteContainer');
  if (wrap && !wrap.contains(e.target)) {
    document.getElementById('dropdownWarga').classList.add('hidden');
  }
});

function hitungTotalIuran() {
  const dansosVal = isDansosAktif() ? Number(document.getElementById('inDansos').value || 0) : 0;
  const dendaVal = isDendaAktif() ? Number(document.getElementById('inDenda').value || 0) : 0;
  const total =
    Number(document.getElementById('inKas').value || 0) +
    Number(document.getElementById('inSampah').value || 0) +
    Number(document.getElementById('inSinoman').value || 0) +
    Number(document.getElementById('inArisan').value || 0) +
    dansosVal +
    dendaVal;
  document.getElementById('previewTotal').innerText = formatRp(total);
}

function populateMonthFilter(transactions) {
  const select = document.getElementById('filterBulan');
  const currentKey = getBulanBerjalanKey();
  const monthSet = new Set([currentKey]);

  for (const item of transactions) {
    const key = toMonthKey(item.created_at);
    if (key) monthSet.add(key);
  }

  const sortedMonths = Array.from(monthSet).sort((a, b) => b.localeCompare(a));
  if (selectedMonth !== 'ALL' && !sortedMonths.includes(selectedMonth)) {
    selectedMonth = currentKey;
  }

  const options = [
    `<option value="ALL">Semua Bulan</option>`,
    ...sortedMonths.map(m => {
      const suffix = m === currentKey ? ' (Bulan Ini)' : '';
      return `<option value="${m}">${escapeHtml(formatMonthLabel(m) + suffix)}</option>`;
    })
  ];

  select.innerHTML = options.join('');
  select.value = selectedMonth;
}

function updatePeriodeLabels() {
  const label = formatMonthLabel(selectedMonth);
  document.querySelectorAll('.label-bulan-badge').forEach(el => { el.innerText = label; });
  document.getElementById('labelSaldoBulan').innerText = `💼 Saldo Kas (${label})`;
  document.getElementById('labelMasukBulan').innerText = `📈 Saldo Pemasukan (${label})`;
  document.getElementById('labelKeluarBulan').innerText = `📉 Saldo Pengeluaran (${label})`;

  const riwayatTitle = userRole === 'warga'
    ? (selectedMonth === 'ALL' ? 'Riwayat Pembayaran Anda (Semua Bulan)' : `Riwayat Pembayaran Anda • ${label}`)
    : (selectedMonth === 'ALL' ? 'Riwayat Mutasi (Semua Bulan)' : `Riwayat Mutasi • ${label}`);

  document.getElementById('judulRiwayatPublik').innerText = riwayatTitle;
  document.getElementById('judulRiwayatAdmin').innerText = riwayatTitle;
}

function onFilterBulanChange() {
  selectedMonth = document.getElementById('filterBulan').value;
  renderDashboard();
}

function onSearchWargaChange() {
  searchQuery = document.getElementById('searchWarga').value.trim().toLowerCase();
  renderDashboard();
}

function buildWargaKeyword(profileData, fallbackLabel) {
  const rawName = (
    (profileData && (profileData.full_name || profileData.username || profileData.nama_warga || profileData.name)) ||
    fallbackLabel ||
    ''
  ).trim();

  const tanpaEmail = rawName.includes('@')
    ? rawName.split('@')[0].replace(/[._-]+/g, ' ')
    : rawName;

  const tanpaKurung = tanpaEmail.replace(/\([^)]*\)/g, ' ');
  return tanpaKurung.trim().toLowerCase();
}

async function cekSesi() {
  userRole = 'publik';
  wargaKeyword = '';
  searchQuery = '';
  document.getElementById('searchWarga').value = '';

  await Promise.all([muatTarifMaster(), muatPengumuman()]);

  try {
    if (accessToken && userId) {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}&select=*`, {
        headers: getHeaders()
      });
      if (res.status === 401) {
        handleLogout(false);
      } else {
        const data = await res.json().catch(() => []);
        const profile = Array.isArray(data) && data.length > 0 ? data[0] : null;
        userRole = (profile && profile.role) ? String(profile.role).toLowerCase() : 'warga';

        const labelNama = ((profile && (profile.full_name || profile.username)) || userDisplayLabel || 'Pengguna').trim();

        if (isAdminRole()) {
          activeTab = 'ringkasan';
          document.getElementById('statusUserAdmin').innerText = `Login: ${labelNama} (${userRole})`;
          await muatMasterWarga();
        } else {
          userRole = 'warga';
          wargaKeyword = buildWargaKeyword(profile, userDisplayLabel);
          document.getElementById('statusUserPublik').innerText = `Warga: ${labelNama}`;
        }

        document.getElementById('authArea').innerHTML =
          `<button onclick="handleLogout()" class="btn-login">👤 ${escapeHtml(labelNama)} • Keluar</button>`;
      }
    } else {
      document.getElementById('authArea').innerHTML = `<button onclick="toggleLogin()" class="btn-login">Login</button>`;
      document.getElementById('statusUserPublik').innerText = 'Mode Publik';
    }
  } catch (e) {
    console.error('Error cek sesi:', e);
    document.getElementById('authArea').innerHTML = `<button onclick="toggleLogin()" class="btn-login">Login</button>`;
    document.getElementById('statusUserPublik').innerText = 'Mode Publik';
  }

  applyRoleVisibility();
  updatePeriodeLabels();
  hitungTotalIuran();
  await muatData();
}

async function handleLogin(e) {
  e.preventDefault();
  const btn = document.getElementById('btnMasuk');
  btn.disabled = true;
  btn.innerText = 'Memproses...';
  try {
    const rawUserInput = document.getElementById('usernameLogin').value.trim();
    const authIdentifier = toLoginIdentifier(rawUserInput);

    const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { 'apikey': SUPABASE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: authIdentifier,
        password: document.getElementById('password').value
      })
    });
    const result = await res.json().catch(() => ({}));
    if (!res.ok) {
      alert('Login gagal: ' + (result.error_description || result.msg || 'Periksa username dan kata sandi'));
    } else {
      accessToken = result.access_token;
      userId = result.user.id;
      userDisplayLabel = rawUserInput;
      localStorage.setItem('rt_token', accessToken);
      localStorage.setItem('rt_uid', userId);
      localStorage.setItem('rt_label', userDisplayLabel);
      document.getElementById('loginBox').classList.add('hidden');
      document.getElementById('password').value = '';
      await cekSesi();
    }
  } catch (err) {
    alert('Gagal terhubung: ' + err.message);
  }
  btn.disabled = false;
  btn.innerText = 'Login';
}

function handleLogout(reload = true) {
  localStorage.removeItem('rt_token');
  localStorage.removeItem('rt_uid');
  localStorage.removeItem('rt_label');
  accessToken = null;
  userId = null;
  userDisplayLabel = null;
  userRole = 'publik';
  wargaKeyword = '';
  if (reload) location.reload();
}

function cocokDenganWarga(item) {
  if (!wargaKeyword) return true;

  const judulTransaksi = String(item.title || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9\s]+/g, ' ')
    .trim();

  const stopWords = [
    'bpk', 'bapak', 'ibu', 'sdr', 'sdri',
    'blok', 'jl', 'jalan', 'gang', 'gg', 'no', 'rt', 'rw',
    'iuran', 'bulanan', 'warga'
  ];

  const kataNamaWarga = String(wargaKeyword)
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .split(/\s+/)
    .filter(tok => tok.length >= 2 && !stopWords.includes(tok));

  if (!kataNamaWarga.length) return false;

  return kataNamaWarga.every(tok => judulTransaksi.includes(tok));
}

function getRincianPosTransaksi(item) {
  const amt = Number(item.amount || 0);
  if (item.details && typeof item.details === 'object') {
    return {
      kas: Number(item.details.kas || 0),
      sampah: Number(item.details.sampah || 0),
      sinoman: Number(item.details.sinoman || 0),
      arisan: Number(item.details.arisan || 0),
      dansos: Number(item.details.dansos || 0),
      dansos_ket: String(item.details.dansos_ket || '').trim(),
      denda: Number(item.details.denda || 0),
      denda_ket: String(item.details.denda_ket || '').trim(),
      penerima: String(item.details.penerima || '').trim(),
      signature_url: String(item.details.signature_url || '').trim(),
      signature_data: String(item.details.signature_data || '').trim()
    };
  }
  return {
    kas: amt,
    sampah: 0,
    sinoman: 0,
    arisan: 0,
    dansos: 0,
    dansos_ket: '',
    denda: 0,
    denda_ket: '',
    penerima: '',
    signature_url: '',
    signature_data: ''
  };
}

function renderTransaksiHtml(items, emptyMessage, showDelete, showPdfForWarga = false) {
  if (!items || items.length === 0) {
    return `<p style="padding: 24px; text-align: center; color: #94a3b8; font-size: 14px;">${escapeHtml(emptyMessage)}</p>`;
  }

  return items.map(item => {
    const amt = Number(item.amount || 0);
    const isMasuk = String(item.type || '').toLowerCase() === 'pemasukan';
    const tgl = new Date(item.created_at).toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
    const tombolHapus = showDelete
      ? `<button onclick="hapusData('${escapeHtml(item.id)}')" class="btn-hapus">Hapus</button>`
      : '';

    const showPdf = (showPdfForWarga && isMasuk) || (showDelete && !isMasuk);
    const tombolPdf = showPdf
      ? `
        <button type="button" onclick="cetakBuktiPdf('${escapeHtml(item.id)}')" class="btn-pdf" title="Cetak bukti PDF">🖨️ Cetak PDF</button>
        <button type="button" onclick="unduhBuktiPdf('${escapeHtml(item.id)}')" class="btn-pdf-alt" title="Unduh langsung file PDF">⬇ PDF</button>
      `
      : '';

    let badges = '';
    if (isMasuk && item.details) {
      const d = item.details;
      const dansosNominal = Number(d.dansos || 0);
      const dansosKet = String(d.dansos_ket || '').trim();
      const dendaNominal = Number(d.denda || 0);
      const dendaKet = String(d.denda_ket || '').trim();
      badges = `<div class="badge-wrap">
        ${d.kas > 0 ? `<span class="badge">Kas: ${formatRp(d.kas)}</span>` : ''}
        ${d.sampah > 0 ? `<span class="badge">Sampah: ${formatRp(d.sampah)}</span>` : ''}
        ${d.sinoman > 0 ? `<span class="badge">Sinoman: ${formatRp(d.sinoman)}</span>` : `<span class="badge" style="color:#94a3b8;">Non-Sinoman</span>`}
        ${d.arisan > 0 ? `<span class="badge">Arisan: ${formatRp(d.arisan)}</span>` : `<span class="badge" style="color:#94a3b8;">Non-Arisan</span>`}
        ${dansosNominal > 0 ? `<span class="badge">Dansos: ${formatRp(dansosNominal)}${dansosKet ? ` (${escapeHtml(dansosKet)})` : ''}</span>` : ''}
        ${dendaNominal > 0 ? `<span class="badge">Denda: ${formatRp(dendaNominal)}${dendaKet ? ` (${escapeHtml(dendaKet)})` : ''}</span>` : ''}
      </div>`;
    } else if (!isMasuk && item.details && showDelete) {
      const d = item.details;
      const penerima = String(d.penerima || '').trim();
      const hasSig = Boolean(d.signature_url || d.signature_data);
      if (penerima || hasSig) {
        badges = `<div class="badge-wrap">
          ${penerima ? `<span class="badge">Penerima: ${escapeHtml(penerima)}</span>` : ''}
          ${hasSig ? `<span class="badge badge-sig">✓ Bertanda tangan</span>` : `<span class="badge" style="color:#94a3b8;">Tanpa TTD</span>`}
        </div>`;
      }
    }

    return `
      <div class="item">
        <div class="item-main">
          <p class="item-title">${escapeHtml(item.title)}</p>
          <p class="item-meta">${escapeHtml(tgl)} • ${escapeHtml(item.category)}</p>
          ${badges}
        </div>
        <div class="item-side">
          <div style="text-align: right; white-space: nowrap;">
            <span style="font-weight: 600; font-size: 14px;" class="${isMasuk ? 'text-blue' : 'text-red'}">
              ${isMasuk ? '+' : '-'} ${formatRp(amt)}
            </span>
            ${tombolHapus}
          </div>
          ${tombolPdf}
        </div>
      </div>`;
  }).join('');
}

function renderDashboard() {
  updatePeriodeLabels();

  let globalMasuk = 0, globalKeluar = 0;
  for (const item of semuaTransaksi) {
    const amt = Number(item.amount || 0);
    if (String(item.type || '').toLowerCase() === 'pemasukan') globalMasuk += amt;
    else globalKeluar += amt;
  }

  const monthItems = selectedMonth === 'ALL'
    ? semuaTransaksi
    : semuaTransaksi.filter(item => toMonthKey(item.created_at) === selectedMonth);

  let periodeMasuk = 0, periodeKeluar = 0;
  let posPeriode = { kas: 0, sampah: 0, sinoman: 0, arisan: 0, dansos: 0, denda: 0 };
  let keluarPeriode = { kas: 0, sampah: 0, sinoman: 0, arisan: 0, dansos: 0, denda: 0 };

  for (const item of monthItems) {
    const amt = Number(item.amount || 0);
    if (String(item.type || '').toLowerCase() === 'pemasukan') {
      periodeMasuk += amt;
      if (item.details) {
        posPeriode.kas += Number(item.details.kas || 0);
        posPeriode.sampah += Number(item.details.sampah || 0);
        posPeriode.sinoman += Number(item.details.sinoman || 0);
        posPeriode.arisan += Number(item.details.arisan || 0);
        posPeriode.dansos += Number(item.details.dansos || 0);
        posPeriode.denda += Number(item.details.denda || 0);
      } else {
        posPeriode.kas += amt;
      }
    } else {
      periodeKeluar += amt;
      const cat = String(item.category || '').toLowerCase();
      if (cat.includes('sampah')) keluarPeriode.sampah += amt;
      else if (cat.includes('sinoman')) keluarPeriode.sinoman += amt;
      else if (cat.includes('arisan')) keluarPeriode.arisan += amt;
      else if (cat.includes('dansos')) keluarPeriode.dansos += amt;
      else if (cat.includes('denda')) keluarPeriode.denda += amt;
      else keluarPeriode.kas += amt;
    }
  }

  document.getElementById('saldoGlobal').innerText = formatRp(globalMasuk - globalKeluar);
  document.getElementById('saldoBulanIni').innerText = formatRp(periodeMasuk - periodeKeluar);
  document.getElementById('masukBulanIni').innerText = formatRp(periodeMasuk);
  document.getElementById('keluarBulanIni').innerText = formatRp(periodeKeluar);

  document.getElementById('rekapKas').innerText = formatRp(posPeriode.kas);
  document.getElementById('rekapSampah').innerText = formatRp(posPeriode.sampah);
  document.getElementById('rekapSinoman').innerText = formatRp(posPeriode.sinoman);
  document.getElementById('rekapArisan').innerText = formatRp(posPeriode.arisan);
  document.getElementById('rekapDansos').innerText = formatRp(posPeriode.dansos);
  document.getElementById('rekapDenda').innerText = formatRp(posPeriode.denda);

  const posKeys = ['kas', 'sampah', 'sinoman', 'arisan', 'dansos', 'denda'];
  const capMap = { kas: 'Kas', sampah: 'Sampah', sinoman: 'Sinoman', arisan: 'Arisan', dansos: 'Dansos', denda: 'Denda' };
  for (const k of posKeys) {
    const cap = capMap[k];
    const keluarEl = document.getElementById(`keluarPos${cap}`);
    const sisaEl = document.getElementById(`sisaPos${cap}`);
    if (keluarEl) keluarEl.innerText = formatRp(keluarPeriode[k]);
    if (sisaEl && k !== 'denda') {
      const sisa = posPeriode[k] - keluarPeriode[k];
      sisaEl.innerText = `Sisa: ${formatRp(sisa)}`;
      sisaEl.style.color = sisa < 0 ? '#be123c' : '#64748b';
    }
  }

  if (isAdminRole()) {
    const adminItems = searchQuery
      ? monthItems.filter(item => {
          const d = item.details || {};
          const hay = `${item.title || ''} ${item.category || ''} ${d.dansos_ket || ''} ${d.denda_ket || ''} ${d.penerima || ''}`.toLowerCase();
          return hay.includes(searchQuery);
        })
      : monthItems;
    const emptyMsg = searchQuery
      ? `Tidak ditemukan transaksi untuk pencarian "${searchQuery}".`
      : (selectedMonth !== 'ALL' ? `Tidak ada transaksi pada ${formatMonthLabel(selectedMonth)}.` : 'Belum ada catatan transaksi.');
    document.getElementById('listTransaksiAdmin').innerHTML = renderTransaksiHtml(adminItems, emptyMsg, true, false);
  } else {
    const isWargaLoggedIn = userRole === 'warga';
    const targetItems = isWargaLoggedIn
      ? monthItems.filter(item => String(item.type || '').toLowerCase() === 'pemasukan' && cocokDenganWarga(item))
      : monthItems;
    const emptyMsg = isWargaLoggedIn
      ? `Belum ada catatan pembayaran atas nama Anda pada ${formatMonthLabel(selectedMonth)}.`
      : (selectedMonth !== 'ALL' ? `Tidak ada transaksi pada ${formatMonthLabel(selectedMonth)}.` : 'Belum ada catatan kas.');
    document.getElementById('listTransaksiPublik').innerHTML = renderTransaksiHtml(targetItems, emptyMsg, false, isWargaLoggedIn);
  }
}

async function muatData() {
  const targetEl = isAdminRole()
    ? document.getElementById('listTransaksiAdmin')
    : document.getElementById('listTransaksiPublik');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);

  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/transactions?select=*&order=created_at.desc`, {
      headers: getHeaders(),
      signal: controller.signal
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      targetEl.innerHTML = `<p style="padding: 24px; text-align: center; color: #e11d48; font-size: 13px;">Error (${res.status}): ${escapeHtml(data.message || data.hint || 'Gagal mengambil data')}</p>`;
      return;
    }

    semuaTransaksi = Array.isArray(data) ? data : [];
    populateMonthFilter(semuaTransaksi);
    renderDashboard();
  } catch (err) {
    const pesan = err.name === 'AbortError'
      ? 'Waktu tunggu habis (10 detik). Periksa koneksi internet atau status proyek Supabase.'
      : `Koneksi gagal: ${err.message}`;
    targetEl.innerHTML = `<p style="padding: 24px; text-align: center; color: #e11d48; font-size: 13px;">${escapeHtml(pesan)}</p>`;
  } finally {
    clearTimeout(timer);
  }
}

async function tambahTransaksi(e) {
  e.preventDefault();
  if (!isAdminRole()) return alert('Hanya Ketua atau Bendahara yang dapat mencatat transaksi.');

  const jenis = document.getElementById('jenis').value;
  const btn = document.getElementById('btnSimpan');
  btn.disabled = true;
  btn.innerText = 'Menyimpan...';

  let payload = { rt_slug: RT_SLUG, type: jenis, recorded_by: userId };

  if (jenis === 'pemasukan') {
    const nama = document.getElementById('namaWarga').value.trim();
    if (!nama) {
      btn.disabled = false;
      btn.innerText = 'Simpan ke Buku Kas';
      return alert('Isi nama warga terlebih dahulu!');
    }
    const dansosAktif = isDansosAktif();
    const dendaAktif = isDendaAktif();
    const dansosNominal = dansosAktif ? Number(document.getElementById('inDansos').value || 0) : 0;
    const dendaNominal = dendaAktif ? Number(document.getElementById('inDenda').value || 0) : 0;
    const dansosKet = dansosAktif ? document.getElementById('inDansosKet').value.trim() : '';
    const dendaKet = dendaAktif ? document.getElementById('inDendaKet').value.trim() : '';

    const details = {
      kas: Number(document.getElementById('inKas').value || 0),
      sampah: Number(document.getElementById('inSampah').value || 0),
      sinoman: Number(document.getElementById('inSinoman').value || 0),
      arisan: Number(document.getElementById('inArisan').value || 0),
      dansos: dansosNominal,
      dansos_ket: dansosKet,
      denda: dendaNominal,
      denda_ket: dendaKet
    };
    const total = details.kas + details.sampah + details.sinoman + details.arisan + details.dansos + details.denda;
    if (total <= 0) {
      btn.disabled = false;
      btn.innerText = 'Simpan ke Buku Kas';
      return alert('Total nominal harus lebih dari 0');
    }

    payload.title = `Iuran: ${nama}`;
    payload.amount = total;
    payload.category = 'Iuran Bulanan';
    payload.details = details;
  } else {
    const judul = document.getElementById('judulKeluar').value.trim();
    const nom = Number(document.getElementById('nominalKeluar').value || 0);
    const penerima = document.getElementById('penerimaKeluar').value.trim();
    if (!judul || nom <= 0) {
      btn.disabled = false;
      btn.innerText = 'Simpan ke Buku Kas';
      return alert('Lengkapi keterangan dan nominal pengeluaran!');
    }

    let signatureUrl = '';
    let signatureData = '';
    if (sigHasStroke) {
      const sigBlob = await exportSignatureBlob();
      if (sigBlob) {
        signatureUrl = await uploadSignatureToStorage(sigBlob);
      }
      if (!signatureUrl) {
        signatureData = exportSignatureDataUrl();
      }
    }

    payload.title = judul;
    payload.amount = nom;
    payload.category = document.getElementById('kategoriKeluar').value;
    payload.details = {
      penerima,
      ...(signatureUrl ? { signature_url: signatureUrl } : {}),
      ...(signatureData ? { signature_data: signatureData } : {})
    };
  }

  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/transactions`, {
      method: 'POST',
      headers: { ...getHeaders(true), 'Prefer': 'return=minimal' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      alert('Gagal menyimpan: ' + (err.message || 'Akses ditolak'));
    } else {
      document.getElementById('namaWarga').value = '';
      document.getElementById('judulKeluar').value = '';
      document.getElementById('nominalKeluar').value = '';
      document.getElementById('penerimaKeluar').value = '';
      document.getElementById('inDansosKet').value = '';
      document.getElementById('inDendaKet').value = '';
      clearSignature();
      document.getElementById('dansosTidak').checked = true;
      document.getElementById('inDansos').value = String(tarifMaster.dansos);
      toggleDansosInput();
      document.getElementById('dendaTidak').checked = true;
      document.getElementById('inDenda').value = String(tarifMaster.denda);
      toggleDendaInput();
      await muatData();
    }
  } catch (err) {
    alert('Error: ' + err.message);
  }
  btn.disabled = false;
  btn.innerText = 'Simpan ke Buku Kas';
}

async function hapusData(id) {
  if (!isAdminRole()) return alert('Hanya Ketua atau Bendahara yang dapat menghapus transaksi.');
  if (!confirm('Hapus catatan transaksi ini?')) return;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/transactions?id=eq.${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: getHeaders()
  });
  if (!res.ok) {
    alert('Gagal menghapus data. Periksa hak akses pengurus.');
    return;
  }
  muatData();
}

initSignaturePad();
cekSesi();
