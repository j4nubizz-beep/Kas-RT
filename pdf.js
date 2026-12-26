/**
 * Modul cetak & unduh bukti PDF (kwitansi iuran warga & bukti pengeluaran kas).
 * Mendukung tanda tangan dari URL Supabase Storage (`signature_url`) maupun fallback base64 (`signature_data`).
 */

function getSignatureSource(details) {
  if (!details || typeof details !== 'object') return '';
  return String(details.signature_url || details.signature_data || '').trim();
}

async function fetchImageAsDataUrl(url) {
  if (!url) return '';
  if (url.startsWith('data:image/')) return url;
  try {
    const res = await fetch(url);
    if (!res.ok) return '';
    const blob = await res.blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result || ''));
      reader.onerror = () => resolve('');
      reader.readAsDataURL(blob);
    });
  } catch (_) {
    return '';
  }
}

function canPrintExpenseReceipt() {
  return typeof isAdminRole === 'function' && isAdminRole();
}

function cetakBuktiPdf(id) {
  const item = semuaTransaksi.find(t => String(t.id) === String(id));
  if (!item) return alert('Data transaksi tidak ditemukan.');

  const isKeluar = String(item.type || '').toLowerCase() === 'pengeluaran';
  if (isKeluar && !canPrintExpenseReceipt()) {
    return alert('Akses ditolak: bukti pengeluaran dan tanda tangan hanya untuk pengurus.');
  }
  const d = getRincianPosTransaksi(item);
  const sigSrc = getSignatureSource(d);
  const amt = Number(item.amount || 0);
  const tglLengkap = new Date(item.created_at).toLocaleString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
  const noKwitansi = `${isKeluar ? 'KK' : 'KW'}-RT01-${String(item.id || '').slice(0, 8).toUpperCase() || 'TRX'}`;
  const namaPihak = isKeluar
    ? (d.penerima || 'Penerima Pengeluaran')
    : (userDisplayLabel || wargaKeyword || 'Warga RT 01').trim();

  const barisRincian = isKeluar
    ? [[`${item.title || 'Pengeluaran Kas'} (${item.category || 'Kas RT'})`, amt]]
    : [
        ['Kas RT', d.kas],
        ['Sampah', d.sampah],
        ['Sinoman', d.sinoman],
        ['Arisan', d.arisan],
        [d.dansos_ket ? `Dansos (${d.dansos_ket})` : 'Dansos', d.dansos],
        [d.denda_ket ? `Denda (${d.denda_ket})` : 'Denda', d.denda]
      ].filter(([, nilai]) => nilai > 0);

  const win = window.open('', '_blank', 'width=680,height=780');
  if (!win) {
    alert('Popup diblokir browser. Izinkan popup atau gunakan tombol "⬇ PDF".');
    return;
  }

  const rowsHtml = barisRincian.length
    ? barisRincian.map(([pos, nom]) => `
        <tr>
          <td>${escapeHtml(pos)}</td>
          <td style="text-align:right; font-weight:600;">${escapeHtml(formatRp(nom))}</td>
        </tr>`).join('')
    : `
        <tr>
          <td>${escapeHtml(item.category || 'Iuran Bulanan')}</td>
          <td style="text-align:right; font-weight:600;">${escapeHtml(formatRp(amt))}</td>
        </tr>`;

  const sigBlockHtml = isKeluar
    ? `
      <div class="sig-area">
        <div class="meta-label">Tanda Tangan Penerima / Bukti Pengeluaran</div>
        ${sigSrc
          ? `<img src="${escapeHtml(sigSrc)}" alt="Tanda tangan penerima" class="sig-img" />`
          : `<div class="sig-empty">Tidak ada tanda tangan digital tercatat</div>`
        }
        <div class="sig-name">${escapeHtml(namaPihak)}</div>
      </div>`
    : '';

  win.document.write(`
    <!DOCTYPE html>
    <html lang="id">
    <head>
      <meta charset="UTF-8" />
      <title>Bukti Transaksi - ${escapeHtml(noKwitansi)}</title>
      <style>
        * { box-sizing: border-box; font-family: system-ui, -apple-system, sans-serif; }
        body { background: #f1f5f9; padding: 24px; color: #0f172a; }
        .kwitansi { max-width: 560px; margin: 0 auto; background: #fff; border: 2px solid ${isKeluar ? '#be123c' : '#047857'}; border-radius: 12px; padding: 24px; }
        .kop { border-bottom: 2px dashed #cbd5e1; padding-bottom: 14px; margin-bottom: 16px; display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
        .kop h1 { font-size: 17px; color: ${isKeluar ? '#be123c' : '#047857'}; margin: 0 0 4px; }
        .kop p { font-size: 12px; color: #475569; margin: 0; }
        .badge-lunas { background: ${isKeluar ? '#fff1f2' : '#ecfdf5'}; color: ${isKeluar ? '#be123c' : '#047857'}; border: 1px solid ${isKeluar ? '#fda4af' : '#10b981'}; padding: 5px 10px; border-radius: 999px; font-size: 11px; font-weight: 800; letter-spacing: 0.5px; }
        .meta-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 16px; font-size: 12px; margin-bottom: 16px; }
        .meta-label { color: #64748b; font-size: 11px; }
        .meta-val { font-weight: 600; color: #0f172a; margin-top: 2px; }
        table { width: 100%; border-collapse: collapse; margin: 12px 0 16px; font-size: 13px; }
        th, td { padding: 9px 10px; border-bottom: 1px solid #e2e8f0; }
        th { background: #f8fafc; text-align: left; font-size: 11px; text-transform: uppercase; color: #475569; }
        .total-row td { border-top: 2px solid #0f172a; border-bottom: none; font-size: 15px; font-weight: 800; color: ${isKeluar ? '#be123c' : '#047857'}; padding-top: 12px; }
        .sig-area { margin: 14px 0 16px; padding: 12px; border: 1px solid #e2e8f0; border-radius: 10px; background: #f8fafc; text-align: center; }
        .sig-img { max-height: 110px; max-width: 100%; object-fit: contain; margin: 8px auto; display: block; }
        .sig-empty { padding: 24px 8px; color: #94a3b8; font-size: 12px; font-style: italic; }
        .sig-name { font-size: 12px; font-weight: 700; color: #0f172a; border-top: 1px solid #cbd5e1; display: inline-block; padding-top: 4px; min-width: 180px; }
        .footer-note { font-size: 11px; color: #64748b; border-top: 1px solid #e2e8f0; padding-top: 12px; display: flex; justify-content: space-between; gap: 12px; }
        .aksi-cetak { max-width: 560px; margin: 16px auto 0; display: flex; gap: 8px; justify-content: flex-end; }
        button { padding: 9px 14px; border-radius: 8px; border: none; font-size: 12px; font-weight: 700; cursor: pointer; }
        .btn-print { background: ${isKeluar ? '#be123c' : '#047857'}; color: #fff; }
        .btn-close { background: #e2e8f0; color: #1e293b; }
        @media print {
          body { background: #fff; padding: 0; }
          .aksi-cetak { display: none; }
          .kwitansi { border: 1px solid ${isKeluar ? '#be123c' : '#047857'}; max-width: 100%; }
        }
      </style>
    </head>
    <body>
      <div class="kwitansi">
        <div class="kop">
          <div>
            <h1>${isKeluar ? 'BUKTI PENGELUARAN KAS' : 'BUKTI PEMBAYARAN IURAN WARGA'}</h1>
            <p>RT 01 RW 13 Perum TAMBORA</p>
          </div>
          <span class="badge-lunas">${isKeluar ? 'KELUAR / TERCATAT' : 'LUNAS / TERCATAT'}</span>
        </div>

        <div class="meta-grid">
          <div>
            <div class="meta-label">No. Bukti</div>
            <div class="meta-val">${escapeHtml(noKwitansi)}</div>
          </div>
          <div>
            <div class="meta-label">Tanggal Transaksi</div>
            <div class="meta-val">${escapeHtml(tglLengkap)}</div>
          </div>
          <div>
            <div class="meta-label">Keterangan Transaksi</div>
            <div class="meta-val">${escapeHtml(item.title || (isKeluar ? 'Pengeluaran Kas' : 'Pembayaran Iuran'))}</div>
          </div>
          <div>
            <div class="meta-label">${isKeluar ? 'Penerima' : 'Akun Warga Login'}</div>
            <div class="meta-val">${escapeHtml(namaPihak)}</div>
          </div>
        </div>

        <table>
          <thead>
            <tr>
              <th>${isKeluar ? 'Uraian / Pos Dana' : 'Pos Iuran / Keterangan'}</th>
              <th style="text-align:right;">Nominal</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
            <tr class="total-row">
              <td>${isKeluar ? 'Total Keluar' : 'Total Dibayar'}</td>
              <td style="text-align:right;">${escapeHtml(formatRp(amt))}</td>
            </tr>
          </tbody>
        </table>

        ${sigBlockHtml}

        <div class="footer-note">
          <span>Kategori: ${escapeHtml(item.category || (isKeluar ? 'Kas RT' : 'Iuran Bulanan'))}</span>
          <span>Dokumen sah catatan kas RT 01</span>
        </div>
      </div>

      <div class="aksi-cetak">
        <button class="btn-close" onclick="window.close()">Tutup</button>
        <button class="btn-print" onclick="window.print()">🖨️ Cetak / Simpan PDF</button>
      </div>
    </body>
    </html>
  `);
  win.document.close();
  win.focus();
  setTimeout(() => {
    try { win.print(); } catch (_) {}
  }, 350);
}

async function unduhBuktiPdf(id) {
  const item = semuaTransaksi.find(t => String(t.id) === String(id));
  if (!item) return alert('Data transaksi tidak ditemukan.');

  const isKeluar = String(item.type || '').toLowerCase() === 'pengeluaran';
  if (isKeluar && !canPrintExpenseReceipt()) {
    return alert('Akses ditolak: bukti pengeluaran dan tanda tangan hanya untuk pengurus.');
  }

  if (!window.jspdf || !window.jspdf.jsPDF) {
    cetakBuktiPdf(id);
    return;
  }
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'mm', format: 'a5' });
  const d = getRincianPosTransaksi(item);
  const sigSrc = getSignatureSource(d);
  const amt = Number(item.amount || 0);
  const tglStr = new Date(item.created_at).toLocaleString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
  const noKwitansi = `${isKeluar ? 'KK' : 'KW'}-RT01-${String(item.id || '').slice(0, 8).toUpperCase() || 'TRX'}`;
  const namaPihak = isKeluar
    ? (d.penerima || 'Penerima Pengeluaran')
    : (userDisplayLabel || wargaKeyword || 'Warga RT 01').trim();

  if (isKeluar) doc.setFillColor(190, 18, 60);
  else doc.setFillColor(4, 120, 87);
  doc.rect(0, 0, 148, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(isKeluar ? 'BUKTI PENGELUARAN KAS' : 'BUKTI PEMBAYARAN IURAN WARGA', 12, 11);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text('RT 01 RW 13 Perum TAMBORA', 12, 18);

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(9);
  let y = 33;
  doc.setFont('helvetica', 'bold');
  doc.text('No. Bukti:', 12, y);
  doc.setFont('helvetica', 'normal');
  doc.text(noKwitansi, 45, y);

  y += 6;
  doc.setFont('helvetica', 'bold');
  doc.text('Tanggal:', 12, y);
  doc.setFont('helvetica', 'normal');
  doc.text(tglStr, 45, y);

  y += 6;
  doc.setFont('helvetica', 'bold');
  doc.text('Keterangan:', 12, y);
  doc.setFont('helvetica', 'normal');
  doc.text(String(item.title || (isKeluar ? 'Pengeluaran Kas' : 'Pembayaran Iuran')), 45, y, { maxWidth: 91 });

  y += 6;
  doc.setFont('helvetica', 'bold');
  doc.text(isKeluar ? 'Penerima:' : 'Warga Login:', 12, y);
  doc.setFont('helvetica', 'normal');
  doc.text(namaPihak, 45, y, { maxWidth: 91 });

  y += 8;
  doc.setDrawColor(203, 213, 225);
  doc.line(12, y, 136, y);

  y += 6;
  doc.setFont('helvetica', 'bold');
  doc.text(isKeluar ? 'Uraian' : 'Pos Iuran', 12, y);
  doc.text('Nominal', 136, y, { align: 'right' });

  y += 3;
  doc.line(12, y, 136, y);

  const rincian = isKeluar
    ? [[`${item.title || 'Pengeluaran Kas'} (${item.category || 'Kas RT'})`, amt]]
    : [
        ['Kas RT', d.kas],
        ['Sampah', d.sampah],
        ['Sinoman', d.sinoman],
        ['Arisan', d.arisan],
        [d.dansos_ket ? `Dansos (${d.dansos_ket})` : 'Dansos', d.dansos],
        [d.denda_ket ? `Denda (${d.denda_ket})` : 'Denda', d.denda]
      ].filter(([, val]) => val > 0);

  doc.setFont('helvetica', 'normal');
  if (rincian.length) {
    for (const [labelPos, valPos] of rincian) {
      y += 6;
      doc.text(labelPos, 12, y, { maxWidth: 88 });
      doc.text(formatRp(valPos), 136, y, { align: 'right' });
    }
  } else {
    y += 6;
    doc.text(String(item.category || 'Iuran Bulanan'), 12, y);
    doc.text(formatRp(amt), 136, y, { align: 'right' });
  }

  y += 5;
  if (isKeluar) doc.setDrawColor(190, 18, 60);
  else doc.setDrawColor(4, 120, 87);
  doc.line(12, y, 136, y);

  y += 7;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  if (isKeluar) doc.setTextColor(190, 18, 60);
  else doc.setTextColor(4, 120, 87);
  doc.text(isKeluar ? 'Total Keluar' : 'Total Dibayar', 12, y);
  doc.text(formatRp(amt), 136, y, { align: 'right' });

  if (isKeluar) {
    y += 12;
    doc.setTextColor(71, 85, 105);
    doc.setFontSize(9);
    doc.setFont('helvetica', 'bold');
    doc.text('Tanda Tangan Penerima:', 12, y);
    y += 3;
    doc.setDrawColor(203, 213, 225);
    doc.rect(12, y, 124, 34);

    if (sigSrc) {
      try {
        const dataUrl = await fetchImageAsDataUrl(sigSrc);
        if (dataUrl) {
          doc.addImage(dataUrl, 'PNG', 22, y + 2, 104, 24);
        }
      } catch (_) {}
    } else {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(8);
      doc.text('Tidak ada tanda tangan digital tercatat', 74, y + 18, { align: 'center' });
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text(namaPihak, 74, y + 32, { align: 'center' });
  }

  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8);
  doc.text('Bukti resmi catatan kas RT 01 RW 13 Perum TAMBORA.', 12, 192);

  const safeSlug = String(item.title || (isKeluar ? 'bukti-pengeluaran' : 'bukti-pembayaran'))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'bukti-transaksi';
  doc.save(`${safeSlug}-${noKwitansi}.pdf`);
}
