import React, { useState, useEffect, useCallback } from 'react';
import { 
  Home, User, Users, CalendarCheck, BookOpen, FolderOpen, Award, 
  Download, AlertCircle, CheckCircle2, Lock,
  Edit2, Trash2, Upload, Image as ImageIcon, Settings, LogOut, Menu, X, Check,
  Zap, Bell, ChevronRight, CheckSquare, Folder, ChevronDown, ExternalLink, Shield,
  TrendingUp, Eye, EyeOff, FileText,
  GraduationCap, Star, ClipboardList, BarChart3, MessageSquare, Filter, Save, ClipboardCheck, Plus
} from 'lucide-react';
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously, onAuthStateChanged } from 'firebase/auth';
import { getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, onSnapshot, doc, setDoc, updateDoc, deleteDoc, getDoc, getDocs, query, where } from 'firebase/firestore';

// ==========================================
// KONFIGURASI FIREBASE
// ==========================================
const firebaseConfig = {
  apiKey: "AIzaSyCDyImhC_veVkfXNAv-zuEfBxfsgz4fbxc",
  authDomain: "aplikasi-siap-guru.firebaseapp.com",
  projectId: "aplikasi-siap-guru",
  storageBucket: "aplikasi-siap-guru.firebasestorage.app",
  messagingSenderId: "898399806241",
  appId: "1:898399806241:web:9eec6b69a113ab368c9460"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
// Cache lokal (IndexedDB): membuka/me-refresh aplikasi dalam waktu dekat hanya mengunduh dokumen yang BERUBAH,
// bukan seluruh data lagi -> jumlah reads Firestore turun. Bila gagal (browser tidak mendukung), pakai mode biasa.
const db = (() => {
  try {
    return initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
  } catch (e) {
    return getFirestore(app);
  }
})();

const MAPEL_OPTIONS = [
  'Pendidikan Pancasila', 'Bahasa Indonesia', 'Matematika', 
  'IPAS', 'Seni Budaya', 'Bahasa Madura'
];

const KELAS_OPTIONS = ['Kelas 1', 'Kelas 2', 'Kelas 3', 'Kelas 4', 'Kelas 5', 'Kelas 6'];

const TAHUN_OPTIONS = [
  '2025/2026','2026/2027','2027/2028','2028/2029','2029/2030','2030/2031'
];

// Guru mapel khusus (PAI, PJOK, Bahasa Inggris) - beda tampilan
const GURU_MAPEL_LIST = [
  'Guru PAI',
  'Guru PJOK',
  'Guru Bahasa Inggris',
];

const isGuruMapel = (loggedInKelas) => GURU_MAPEL_LIST.includes(loggedInKelas);

// Kelas 5 & 6 (mis. 'Kelas 5', 'Kelas 6A') — dipakai Buku Induk untuk mapel Koding & KA
const isKelasAtas = (k) => { const m = String(k || '').match(/^Kelas\s*(\d)/); return !!m && (m[1] === '5' || m[1] === '6'); };

// ==========================================
// MAPEL PER KELAS (diatur Admin → tab "Mapel per Kelas"): daftar mapel & urutannya untuk Rekap Nilai, rapor, Buku Induk
// ==========================================
const KODING_KEY = 'Koding dan Kecerdasan Artifisial';
const MAPEL_KELAS_CFG = {};   // { 'Kelas 1': ['PAI', 'Pendidikan Pancasila', ...] } — kosong = pakai standar
const kelasNomor = (k) => { const m = String(k || '').match(/^Kelas\s*(\d)/); return m ? parseInt(m[1], 10) : 0; };
// Standar: IPAS mulai kelas 3, Koding & KA untuk kelas 5 dan 6
const mapelStandarKeys = (kelas) => {
  const n = kelasNomor(kelas);
  const keys = BUKU_INDUK_MAPEL.map(m => m.key).filter(k => !(k === 'IPAS' && n > 0 && n <= 2));
  if (n >= 5) keys.push(KODING_KEY);
  return keys;
};
const mapelKelasKeys = (kelas) => { const c = MAPEL_KELAS_CFG[kelas]; return (Array.isArray(c) && c.length) ? c : mapelStandarKeys(kelas); };
const mapelBukuInduk = (kelas) => {
  const semua = [...BUKU_INDUK_MAPEL, { key: KODING_KEY, label: KODING_KEY }];
  return mapelKelasKeys(kelas).map(k => semua.find(m => m.key === k)).filter(Boolean);
};
const mapelGuruKelas = (kelas) => mapelBukuInduk(kelas).filter(m => !m.external).map(m => m.key);   // diajar guru kelas
const kelasUntukMapel = (mapelKey) => KELAS_OPTIONS.filter(k => mapelKelasKeys(k).includes(mapelKey)); // kelas yang punya mapel ini
const mapelKelasSig = (kelas) => (MAPEL_KELAS_CFG[kelas] || []).join('|');
const mapelUntukJadwal = (kelas) => {
  const kandidat = new Set([...BUKU_INDUK_MAPEL.map(m => m.key), KODING_KEY]);
  const ok = new Set(mapelKelasKeys(kelas));
  const dasar = MAPEL_OPTIONS_AK.filter(k => !kandidat.has(k) || ok.has(k));
  return ok.has(KODING_KEY) ? [...dasar, KODING_KEY] : dasar;
};

// ==========================================
// ADMIN — identitas sekolah & kepala sekolah (satu sumber untuk semua akun)
// ==========================================
const ADMIN_DB_ID = 'db_admin';
const ADMIN_DEFAULT_PASSWORD = 'admin123';
const dbIdOf = (nama) => `db_${String(nama).replace(/\s+/g, '_').toLowerCase()}`;
// Akun guru yang diatur dari menu Admin (password bawaan sama dengan aturan di layar login)
const GURU_AKUN = [
  ...KELAS_OPTIONS.map(k => ({ nama: k, id: dbIdOf(k), passBawaan: `guru${k.split(' ')[1]}` })),
  ...GURU_MAPEL_LIST.map(g => ({ nama: g, id: dbIdOf(g), passBawaan: `guru${g.replace('Guru ', '').replace(/\s+/g, '').toLowerCase()}` })),
];
const SEKOLAH_FIELDS = ['namaSekolah', 'npsn', 'alamat', 'kotaTandatangan', 'logoUrl', 'logoKabUrl', 'kopBaris1', 'kopBaris2', 'emailSekolah'];
const SEKOLAH_EMPTY = { namaSekolah: '', npsn: '', alamat: '', kotaTandatangan: '', logoUrl: '', logoKabUrl: '', kopBaris1: '', kopBaris2: '', emailSekolah: '' };
// Data Admin menimpa data lama hanya bila sudah diisi
const mergeSekolah = (base, adm) => {
  const out = { ...base };
  SEKOLAH_FIELDS.forEach(k => { if (adm && adm[k]) out[k] = adm[k]; });
  return out;
};
const mergeKepsekGuru = (profile, adm) => ({
  ...profile,
  namaKepalaSekolah: (adm && adm.nama) || profile.namaKepalaSekolah || '',
  nipKepalaSekolah: (adm && adm.nip) || profile.nipKepalaSekolah || '',
});
// Nama & NIP guru dari Admin (per tahun ajaran). Mulai semester Genap boleh guru pengganti (genapNama/genapNip).
const mergeGuruAdmin = (profile, g, semester) => {
  if (!g) return profile;
  if (semester === 'Genap' && g.genapNama) return { ...profile, nama: g.genapNama, nip: g.genapNip || '' };
  return { ...profile, nama: g.nama || profile.nama || '', nip: g.nip || profile.nip || '' };
};
// Hook: baca data Admin (menunggu Auth anonim siap)
const useAdminData = (tahun) => {
  const [sekolah, setSekolah] = useState({});
  const [kepsek, setKepsek] = useState({});
  const [guru, setGuru] = useState({});
  const [cfgVer, setCfgVer] = useState(0);
  const tahunKey = String(tahun || '').replace('/', '_');
  useEffect(() => {
    let unsubs = [];
    const err = (e) => console.log('Admin data:', e && e.message);
    const stop = onAuthStateChanged(auth, user => {
      unsubs.forEach(u => u()); unsubs = [];
      if (!user) return;
      unsubs.push(onSnapshot(doc(db, 'users', ADMIN_DB_ID, 'data', 'sekolah'), snap => setSekolah(snap.exists() ? snap.data() : {}), err));
      unsubs.push(onSnapshot(doc(db, 'users', ADMIN_DB_ID, 'data', `kepsek_${tahunKey}`), snap => setKepsek(snap.exists() ? snap.data() : {}), err));
      unsubs.push(onSnapshot(doc(db, 'users', ADMIN_DB_ID, 'data', `guru_${tahunKey}`), snap => setGuru(snap.exists() ? snap.data() : {}), err));
      // Mapel per kelas (diatur Admin) -> diterapkan ke seluruh aplikasi, lalu memicu render ulang
      unsubs.push(onSnapshot(doc(db, 'users', ADMIN_DB_ID, 'data', 'mapelKelas'), snap => {
        Object.keys(MAPEL_KELAS_CFG).forEach(k => { delete MAPEL_KELAS_CFG[k]; });
        if (snap.exists()) Object.entries(snap.data().kelas || {}).forEach(([k, v]) => { if (Array.isArray(v)) MAPEL_KELAS_CFG[k] = v; });
        setCfgVer(v => v + 1);
      }, err));
    });
    return () => { stop(); unsubs.forEach(u => u()); };
  }, [tahunKey]);
  return { sekolah, kepsek, guru, cfgVer };
};

// ==========================================
// PENGATURAN PER SEMESTER (bobot sumatif/SAS, jumlah sumatif, daftar TP)
// Disimpan di dokumen "<nama>__<Semester>". Jika dokumen semester itu belum ada, dipakai dokumen lama
// (sebelum dipisah per semester) agar data lama tidak hilang. Mengubah satu semester TIDAK memengaruhi semester lain.
// ==========================================
const semDocRef = (dbId, baseName, sem) => doc(db, 'users', dbId, 'data', `${baseName}__${sem}`);
const subscribeSemDoc = (dbId, baseName, sem, cb) => {
  let legacy, own;
  const emit = () => { if (own === undefined || legacy === undefined) return; cb(own || legacy || null); };
  const u1 = onSnapshot(doc(db, 'users', dbId, 'data', baseName), snap => { legacy = snap.exists() ? snap.data() : null; emit(); });
  const u2 = onSnapshot(semDocRef(dbId, baseName, sem), snap => { own = snap.exists() ? snap.data() : null; emit(); });
  return () => { u1(); u2(); };
};
const NS_DEFAULT = { jumlahS: 4, bobotS: 70, bobotSAS: 30 };
const nsFromDoc = (d) => d ? { jumlahS: d.jumlahS ?? 4, bobotS: d.bobotS ?? 70, bobotSAS: d.bobotSAS ?? 30, modeTP: d.modeTP || null } : { ...NS_DEFAULT };

const resizeLogo = (file, max = 256) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onerror = () => reject(new Error('read'));
  reader.onload = () => {
    const img = new window.Image();
    img.onerror = () => reject(new Error('img'));
    img.onload = () => {
      const r = Math.min(max / img.width, max / img.height, 1);
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * r); c.height = Math.round(img.height * r);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/png'));
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
});


// ==========================================
// ROLE KEPALA SEKOLAH — Konfigurasi
// ==========================================
const KEPSEK_DB_ID = 'db_kepala_sekolah';
const KEPSEK_DEFAULT_PASSWORD = 'kepsek123';

// Roster seluruh akun Guru (kelas + guru mapel) yang datanya dipantau Kepala Sekolah.
// dbId dibuat dengan rumus yang SAMA PERSIS dengan yang dipakai saat login Guru,
// supaya Kepala Sekolah membaca database Firestore yang benar-benar sama.
const KEPSEK_ROSTER = [
  ...KELAS_OPTIONS.map(k => ({
    key: k, label: `Guru ${k}`, kelasLabel: k,
    dbId: `db_${k.replace(/\s+/g, '_').toLowerCase()}`, jenis: 'kelas'
  })),
  ...GURU_MAPEL_LIST.map(g => ({
    key: g, label: g, kelasLabel: g.replace('Guru ', ''),
    dbId: `db_${g.replace(/\s+/g, '_').toLowerCase()}`, jenis: 'mapel'
  })),
];

// ==========================================
// UTILITIES
// ==========================================
const getTodayDate = () => new Date().toISOString().split('T')[0];
const generateId = () => Math.random().toString(36).substr(2, 9);

const loadXLSX = async () => {
  if (window.XLSX) return window.XLSX;
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
    script.onload = () => resolve(window.XLSX);
    script.onerror = () => reject(new Error("Gagal memuat library Excel"));
    document.head.appendChild(script);
  });
};

const exportToExcel = async (data, filename, showToast) => {
  if (!data || !data.length) {
    showToast("Tidak ada data untuk diexport", "error");
    return;
  }
  try {
    const XLSX = await loadXLSX();
    const worksheet = XLSX.utils.json_to_sheet(data);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Data");
    XLSX.writeFile(workbook, `${filename}.xlsx`);
    showToast(`File ${filename}.xlsx berhasil diunduh!`, "success");
  } catch (error) {
    console.error(error);
    showToast("Gagal mengekspor file Excel.", "error");
  }
};

const loadJsPDF = async () => {
  if (window.jspdf) return window.jspdf.jsPDF;
  if (window.jsPDF) return window.jsPDF;
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
    script.onload = () => {
      const JsPDF = window.jspdf ? window.jspdf.jsPDF : window.jsPDF;
      if (JsPDF) resolve(JsPDF);
      else reject(new Error("Gagal memuat jsPDF"));
    };
    script.onerror = () => reject(new Error("Gagal memuat library PDF"));
    document.head.appendChild(script);
  });
};

const loadAutoTable = async () => {
  if (window.jspdf && window.jspdf.jsPDF.API && window.jspdf.jsPDF.API.autoTable) return;
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Gagal memuat autoTable"));
    document.head.appendChild(script);
  });
};

// ==========================================
// ERROR BOUNDARY
// ==========================================
class ErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { hasError: false, error: null }; }
  static getDerivedStateFromError(error) { return { hasError: true, error }; }
  componentDidCatch(error, info) { console.error('🔴 ErrorBoundary caught:', error, info); }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 p-6">
          <div className="bg-white rounded-2xl shadow-lg border border-red-100 p-8 max-w-lg w-full">
            <div className="w-12 h-12 bg-red-100 rounded-xl flex items-center justify-center mb-4">
              <span className="text-red-500 text-2xl">⚠</span>
            </div>
            <h2 className="text-lg font-black text-slate-800 mb-2">Terjadi Kesalahan</h2>
            <p className="text-slate-500 text-sm mb-4">Aplikasi mengalami error. Silakan refresh halaman.</p>
            <pre className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-red-600 overflow-auto max-h-40 mb-4">
              {this.state.error?.toString()}
            </pre>
            <button onClick={() => window.location.reload()} className="w-full bg-purple-700 text-white font-bold py-2.5 rounded-xl hover:bg-purple-800 transition">
              Refresh Halaman
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// ==========================================
// MODAL COMPONENT (reusable)
// ==========================================
const Modal = ({ isOpen, onClose, title, children }) => {
  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-[9998] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose}></div>
      <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-md max-h-[90vh] overflow-y-auto animate-fade-in">
        <div className="flex items-center justify-between p-5 border-b border-slate-100 sticky top-0 bg-white rounded-t-2xl z-10">
          <h3 className="font-black text-slate-800 text-lg">{title}</h3>
          <button onClick={onClose} className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition">
            <X size={20}/>
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
};

// ==========================================
// REKAP DOWNLOAD MODAL — jendela mengambang untuk unduh rekap
// (pilih bulan, tahun, lalu unduh PDF / XLSX)
// ==========================================
const RekapDownloadModal = ({ isOpen, onClose, title = 'Download Rekap', month, setMonth, year, setYear, extra, onPdf, onXlsx, note }) => {
  const [busy, setBusy] = React.useState('');
  const run = async (key, fn) => {
    if (!fn || busy) return;
    setBusy(key);
    try { await fn(); } finally { setBusy(''); }
  };
  const selCls = 'w-full bg-slate-50 border border-slate-200 p-2.5 rounded-xl text-sm font-bold outline-none focus:ring-2 focus:ring-purple-500';
  return (
    <Modal isOpen={isOpen} onClose={onClose} title={title}>
      <div className="space-y-4">
        {extra}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-1">Bulan</label>
            <select value={month} onChange={e => setMonth(e.target.value)} className={selCls}>
              {Array.from({ length: 12 }, (_, i) => {
                const m = (i + 1).toString().padStart(2, '0');
                return <option key={m} value={m}>{new Date(2000, i, 1).toLocaleString('id-ID', { month: 'long' })}</option>;
              })}
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-1">Tahun</label>
            <select value={year} onChange={e => setYear(e.target.value)} className={selCls}>
              {[2025, 2026, 2027, 2028, 2029, 2030, 2031].map(y => <option key={y} value={String(y)}>{y}</option>)}
            </select>
          </div>
        </div>
        <div className={`grid gap-2 ${onXlsx ? 'grid-cols-2' : 'grid-cols-1'}`}>
          <button onClick={() => run('pdf', onPdf)} disabled={!!busy}
            className="flex items-center justify-center gap-1.5 bg-purple-700 text-white font-bold py-2.5 rounded-xl text-sm hover:bg-purple-800 transition shadow-md disabled:opacity-60">
            <Download size={15}/> {busy === 'pdf' ? 'Memproses…' : 'Unduh PDF'}
          </button>
          {onXlsx && (
            <button onClick={() => run('xlsx', onXlsx)} disabled={!!busy}
              className="flex items-center justify-center gap-1.5 bg-emerald-600 text-white font-bold py-2.5 rounded-xl text-sm hover:bg-emerald-700 transition shadow-md disabled:opacity-60">
              <Download size={15}/> {busy === 'xlsx' ? 'Memproses…' : 'Unduh XLSX'}
            </button>
          )}
        </div>
        {note && <p className="text-[11px] text-slate-400 leading-relaxed">{note}</p>}
      </div>
    </Modal>
  );
};


// ==========================================
// KOMPONEN UTAMA: RaporView (FINAL REVISI)
// ==========================================
const RaporView = ({ ctx, students, grades, attendance, settings, profile, showToast }) => {
  const [activeSubMenu, setActiveSubMenu] = React.useState('daftar'); // 'daftar' | 'tp' | 'kokurikuler'
  const [tpData, setTpData]               = React.useState({});
  const [raporData, setRaporData]         = React.useState({});
  const [loadingTP, setLoadingTP]         = React.useState(true);
  const [loadingRapor, setLoadingRapor]   = React.useState(true);
  const [loadingRubrik, setLoadingRubrik] = React.useState(true);

  // State rubrik kokurikuler
  const [rubrikKokurikuler, setRubrikKokurikuler] = React.useState([]);
  const [rubrikForm, setRubrikForm] = React.useState({
    dimensi: 'Beriman, Bertakwa kepada Tuhan YME, dan Berakhlak Mulia',
    aspek: '',
    sangatBaik: '',
    baik: '',
    cukup: '',
    kurang: ''
  });
  const [rubrikEditId, setRubrikEditId] = React.useState(null);
  const [showRubrikModal, setShowRubrikModal] = React.useState(false);

  // Form tambah TP
  const [tpForm, setTpForm]   = React.useState({ mapel: MAPEL_OPTIONS[0], sKey: 's1', deskripsiTP: '' });
  const [tpEditIdx, setTpEditIdx] = React.useState(null);

  // Pilih siswa dan modal
  const [selectedSiswa, setSelectedSiswa] = React.useState(null);
  const [showPreviewModal, setShowPreviewModal] = React.useState(false);
  const [showEkstraModal, setShowEkstraModal] = React.useState(false);
  const [showKokurikulerModal, setShowKokurikulerModal] = React.useState(false);
  const [ekstraForm, setEkstraForm] = React.useState({ nama: '', predikat: 'A', kompetensi: '' });
  const [ekstraEditIdx, setEkstraEditIdx] = React.useState(null);

  const sKeyOptions = ['s1','s2','s3','s4','s5','s6','s7','s8'];
  const DIMENSI_P5 = [
    'Beriman, Bertakwa kepada Tuhan YME, dan Berakhlak Mulia',
    'Berkebinekaan Global',
    'Bergotong Royong',
    'Mandiri',
    'Bernalar Kritis',
    'Kreatif'
  ];
  const PREDIKAT_OPTIONS = ['A', 'B', 'C', 'D'];
  const KOKUR_PREDIKAT_OPTIONS = ['Sangat Baik', 'Baik', 'Cukup', 'Kurang'];

  // Firestore paths
  const pathTP    = `rapor_tp_${ctx.loggedInKelas}_${ctx.activeSemester}_${ctx.activeTahun}`.replace(/[^a-zA-Z0-9_]/g,'_');
  const pathRapor = `rapor_data_${ctx.loggedInKelas}_${ctx.activeSemester}_${ctx.activeTahun}`.replace(/[^a-zA-Z0-9_]/g,'_');
  const pathRubrik = `rapor_kokurikuler_rubrik_${ctx.loggedInKelas}_${ctx.activeSemester}_${ctx.activeTahun}`.replace(/[^a-zA-Z0-9_]/g,'_');

  // Fetch data
  React.useEffect(() => {
    setLoadingTP(true);
    const unsub1 = onSnapshot(doc(db,'raporTP', pathTP), snap => {
      setTpData(snap.exists() ? (snap.data().tpData || {}) : {});
      setLoadingTP(false);
    });
    setLoadingRapor(true);
    const unsub2 = onSnapshot(doc(db,'raporData', pathRapor), snap => {
      setRaporData(snap.exists() ? (snap.data() || {}) : {});
      setLoadingRapor(false);
    });
    return () => { unsub1(); unsub2(); };
  }, [ctx.loggedInKelas, ctx.activeSemester, ctx.activeTahun]);

  React.useEffect(() => {
    setLoadingRubrik(true);
    const unsub = onSnapshot(doc(db, 'raporKokurikulerRubrik', pathRubrik), snap => {
      if (snap.exists()) {
        setRubrikKokurikuler(snap.data().dimensi || []);
      } else {
        setRubrikKokurikuler([]);
      }
      setLoadingRubrik(false);
    });
    return () => unsub();
  }, [ctx.loggedInKelas, ctx.activeSemester, ctx.activeTahun]);

  const saveTP = async (newTpData) => {
    await setDoc(doc(db,'raporTP', pathTP), { tpData: newTpData, updatedAt: new Date().toISOString() });
  };
  const saveRaporData = async (newData) => {
    await setDoc(doc(db,'raporData', pathRapor), { ...newData, updatedAt: new Date().toISOString() });
  };
  const saveRubrik = async (newDimensi) => {
    await setDoc(doc(db, 'raporKokurikulerRubrik', pathRubrik), {
      dimensi: newDimensi,
      updatedAt: new Date().toISOString()
    });
  };

  // ---- HELPER ----
  const getNilaiAkhirMapel = (siswaId, mapel) => {
    const rec = grades.find(g => (g.siswaId === siswaId || g.id === siswaId) && g.mapel === mapel);
    if (!rec) return null;
    const sKeys = ['s1','s2','s3','s4','s5','s6','s7','s8'];
    const vals = sKeys.map(k => parseFloat(rec[k])).filter(v => !isNaN(v));
    if (!vals.length) return null;
    const rata = vals.reduce((a,b)=>a+b,0) / vals.length;
    const akhir = parseFloat(rec.akhir);
    if (!isNaN(akhir)) return (rata + akhir) / 2;
    return rata;
  };
  const getGradeObjMapel = (siswaId, mapel) => {
    return grades.find(g => (g.siswaId === siswaId || g.id === siswaId) && g.mapel === mapel) || {};
  };
  const daftarMapel = ctx.guruMapelMode
    ? [ctx.loggedInKelas.replace('Guru ','')]
    : MAPEL_OPTIONS;
  const getAbsensi = (siswaId) => {
    const recs = attendance.filter(a => a.siswaId === siswaId);
    return {
      hadir: recs.filter(a=>a.status==='Hadir').length,
      sakit: recs.filter(a=>a.status==='Sakit').length,
      izin:  recs.filter(a=>a.status==='Izin').length,
      alpha: recs.filter(a=>a.status==='Alpha').length,
    };
  };
  const buildDeskripsiMapel = (namaDepan, tpMapel, gradeObj) => {
    if (!tpMapel || tpMapel.length === 0) return '-';
    const pasangan = tpMapel
      .map(tp => ({ sKey: tp.sKey, deskripsi: tp.deskripsiTP, nilai: parseFloat(gradeObj[tp.sKey]) }))
      .filter(p => !isNaN(p.nilai));
    if (pasangan.length === 0) return '-';
    const tertinggi = pasangan.reduce((a, b) => a.nilai >= b.nilai ? a : b);
    const terendah  = pasangan.reduce((a, b) => a.nilai <= b.nilai ? a : b);
    if (tertinggi.sKey === terendah.sKey || pasangan.length === 1) {
      return `Ananda ${namaDepan} menunjukkan kemampuan yang baik dalam ${tertinggi.deskripsi}.`;
    } else {
      return `Ananda ${namaDepan} sangat baik dalam ${tertinggi.deskripsi}.\nNamun perlu peningkatan dalam ${terendah.deskripsi}.`;
    }
  };

  // ---- HANDLER TP ----
  const handleSaveTP = async () => {
    if (!tpForm.deskripsiTP.trim()) { showToast('Deskripsi TP tidak boleh kosong','error'); return; }
    const curr = tpData[tpForm.mapel] || [];
    let updated;
    if (tpEditIdx !== null && tpEditIdx.mapel === tpForm.mapel) {
      updated = curr.map((t,i) => i === tpEditIdx.idx ? { sKey: tpForm.sKey, deskripsiTP: tpForm.deskripsiTP } : t);
    } else {
      updated = [...curr, { sKey: tpForm.sKey, deskripsiTP: tpForm.deskripsiTP }];
    }
    const newTpData = { ...tpData, [tpForm.mapel]: updated };
    await saveTP(newTpData);
    showToast('TP berhasil disimpan!','success');
    setTpEditIdx(null);
    setTpForm(f => ({ ...f, deskripsiTP: '' }));
  };
  const handleDeleteTP = async (mapel, idx) => {
    const updated = (tpData[mapel]||[]).filter((_,i)=>i!==idx);
    const newTpData = { ...tpData, [mapel]: updated };
    await saveTP(newTpData);
    showToast('TP dihapus','success');
  };

  // ---- HANDLER RUBRIK ----
  const handleSaveRubrik = async () => {
    if (!rubrikForm.aspek || !rubrikForm.sangatBaik || !rubrikForm.baik || !rubrikForm.cukup || !rubrikForm.kurang) {
      showToast('Semua field harus diisi', 'error');
      return;
    }
    const newDimensi = [...rubrikKokurikuler];
    if (rubrikEditId !== null) {
      const idx = newDimensi.findIndex(d => d.id === rubrikEditId);
      if (idx !== -1) newDimensi[idx] = { id: rubrikEditId, ...rubrikForm };
    } else {
      const id = generateId();
      newDimensi.push({ id, ...rubrikForm });
    }
    await saveRubrik(newDimensi);
    showToast('Rubrik berhasil disimpan', 'success');
    setShowRubrikModal(false);
    setRubrikForm({ dimensi: DIMENSI_P5[0], aspek: '', sangatBaik: '', baik: '', cukup: '', kurang: '' });
    setRubrikEditId(null);
  };
  const handleDeleteRubrik = async (id) => {
    const newDimensi = rubrikKokurikuler.filter(d => d.id !== id);
    await saveRubrik(newDimensi);
    showToast('Rubrik dihapus', 'success');
  };

  // ---- HANDLER EKSTRA ----
  const handleSaveEkstra = async () => {
    if (!selectedSiswa) return;
    if (!ekstraForm.nama || !ekstraForm.kompetensi) {
      showToast('Nama dan kompetensi wajib diisi', 'error');
      return;
    }
    const siswaData = raporData[selectedSiswa.id] || {};
    const currentEkstra = siswaData.ekstrakurikuler || [];
    let newEkstra;
    if (ekstraEditIdx !== null) {
      newEkstra = currentEkstra.map((e, i) => i === ekstraEditIdx ? ekstraForm : e);
    } else {
      newEkstra = [...currentEkstra, ekstraForm];
    }
    const newRaporData = {
      ...raporData,
      [selectedSiswa.id]: { ...siswaData, ekstrakurikuler: newEkstra }
    };
    await saveRaporData(newRaporData);
    showToast('Ekstrakurikuler disimpan', 'success');
    setShowEkstraModal(false);
    setEkstraForm({ nama: '', predikat: 'A', kompetensi: '' });
    setEkstraEditIdx(null);
  };
  const handleDeleteEkstra = async (siswaId, idx) => {
    const siswaData = raporData[siswaId] || {};
    const newEkstra = (siswaData.ekstrakurikuler || []).filter((_, i) => i !== idx);
    const newRaporData = {
      ...raporData,
      [siswaId]: { ...siswaData, ekstrakurikuler: newEkstra }
    };
    await saveRaporData(newRaporData);
    showToast('Ekstrakurikuler dihapus', 'success');
  };

  // ---- HANDLER KOKURIKULER ----
  const handleSaveKokurikuler = async () => {
    if (!selectedSiswa) return;
    const newRaporData = {
      ...raporData,
      [selectedSiswa.id]: {
        ...(raporData[selectedSiswa.id] || {}),
        kokurikuler: selectedSiswa.kokurikulerTemp
      }
    };
    await saveRaporData(newRaporData);
    showToast('Penilaian kokurikuler disimpan', 'success');
    setShowKokurikulerModal(false);
  };

  const handleSaveCatatan = async (siswaId, catatan) => {
    const newData = { ...raporData, [siswaId]: { ...(raporData[siswaId]||{}), catatanGuru: catatan } };
    await saveRaporData(newData);
  };

  const getDeskripsiEkstra = (predikat, kompetensi) => {
    const predText = { 'A':'Sangat baik', 'B':'Baik', 'C':'Cukup', 'D':'Kurang' }[predikat] || '';
    return `${predText} dalam ${kompetensi}.`;
  };

  const generateDeskripsiKokurikuler = (nilaiSiswa, rubrik, namaDepan) => {
    if (!rubrik.length) return 'Belum ada rubrik penilaian kokurikuler.';
    const deskripsi = [];
    rubrik.forEach(r => {
      const predikat = nilaiSiswa?.[r.dimensi];
      if (!predikat) return;
      let teks = '';
      if (predikat === 'Sangat Baik') teks = r.sangatBaik;
      else if (predikat === 'Baik') teks = r.baik;
      else if (predikat === 'Cukup') teks = r.cukup;
      else if (predikat === 'Kurang') teks = r.kurang;
      if (teks) deskripsi.push(`Dalam dimensi ${r.dimensi}, Ananda ${namaDepan} ${teks}`);
    });
    return deskripsi.join(' ') || 'Belum ada penilaian kokurikuler.';
  };

  // ---- CETAK PDF (REVISI FINAL) ----
  const handleCetakPDF = async (siswa) => {
    try {
      showToast('Menyiapkan PDF...','success');
      const JsPDF = await loadJsPDF();
      await loadAutoTable();
      const pdf = new JsPDF({ orientation:'portrait', unit:'mm', format:'a4' });
      const W = 210; const M = 15;
      const namaSekolah  = settings?.namaSekolah || 'SD NEGERI';
      const namaGuru     = profile?.namaGuru || profile?.nama || '-';
      const nipGuru      = profile?.nip || '-';
      const namaKepsek   = settings?.namaKepsek || profile?.namaKepalaSekolah || '-';
      const nipKepsek    = settings?.nipKepsek  || profile?.nipKepalaSekolah  || '-';
      const kota         = settings?.kotaTandatangan || '';
      const today        = new Date().toLocaleDateString('id-ID',{day:'numeric',month:'long',year:'numeric'});
      const namaDepan    = siswa.nama.split(' ')[0];
      const absensi      = getAbsensi(siswa.id);
      let y = M;

      // KOP — logo kabupaten (kiri), teks di tengah, logo sekolah (kanan)
      const logoSize = 22;
      if (settings?.logoKabUrl) {
        try { pdf.addImage(settings.logoKabUrl,'PNG', M, y, logoSize, logoSize); } catch(e) {}
      }
      if (settings?.logoUrl) {
        try { pdf.addImage(settings.logoUrl,'PNG', W-M-logoSize, y, logoSize, logoSize); } catch(e) {}
      }
      const kopCenterX = W/2;
      const kopTop = y;
      pdf.setFontSize(11); pdf.setFont('helvetica','normal'); pdf.setTextColor(15,30,80);
      let ky = y + 4;
      const kopInstansi = [settings?.kopBaris1 || 'PEMERINTAH KABUPATEN PAMEKASAN', settings?.kopBaris2 || 'DINAS PENDIDIKAN DAN KEBUDAYAAN'];
      kopInstansi.forEach(t => { pdf.text(String(t).toUpperCase(), kopCenterX, ky, {align:'center'}); ky += 5; });
      pdf.setFontSize(15); pdf.setFont('helvetica','bold');
      pdf.text(namaSekolah.toUpperCase(), kopCenterX, ky + 2, {align:'center'});
      let ly = ky + 2;
      pdf.setFontSize(10); pdf.setFont('helvetica','normal'); pdf.setTextColor(60,60,60);
      const kopLines = [];
      pdf.splitTextToSize(String(settings?.alamat || 'Jl. Raya Pasean Kec. Pasean-Pamekasan (69356)'), W - 2*M - 2*logoSize - 6).forEach(t => kopLines.push(t));
      kopLines.push('email: ' + (settings?.emailSekolah || 'sdnegeribindang2@gmail.com'));
      kopLines.forEach(t => { ly += 5; pdf.text(t, kopCenterX, ly, {align:'center'}); });
      y = Math.max(ly + 4, kopTop + 30);
      pdf.setLineWidth(1); pdf.setDrawColor(15,30,80);
      pdf.line(M, y, W-M, y);
      pdf.setLineWidth(0.3);
      pdf.line(M, y+1.5, W-M, y+1.5);
      y += 6;

      // JUDUL
      pdf.setFontSize(11); pdf.setFont('helvetica','bold'); pdf.setTextColor(15,30,80);
      pdf.text('LAPORAN HASIL BELAJAR (RAPOR)', W/2, y, {align:'center'});
      y += 8;

      // IDENTITAS
      pdf.setFillColor(240,245,255);
      pdf.setDrawColor(190,205,240); pdf.setLineWidth(0.3);
      pdf.rect(M, y, W-M*2, 30, 'FD');
      pdf.setFontSize(8.5); pdf.setTextColor(30,30,30);
      const iL = M+3; const iV = 65; const iL2 = 115; const iV2 = 158;
      const idRows = [
        ['Nama Peserta Didik', siswa.nama,                'Kelas',          ctx.loggedInKelas],
        ['NIS / NISN',         `${siswa.nis||'-'} / ${siswa.nisn||'-'}`, 'Semester', ctx.activeSemester],
        ['Tahun Pelajaran',    ctx.activeTahun,            'Jenis Kelamin',  siswa.jk==='L'?'Laki-laki':'Perempuan'],
        ['Nama Sekolah',       namaSekolah,                '',               ''],
      ];
      idRows.forEach((r,i) => {
        const ry = y + 5 + i*6.5;
        pdf.setFont('helvetica','bold');   pdf.text(r[0], iL, ry);
        pdf.setFont('helvetica','normal'); pdf.text(`: ${r[1]}`, iV, ry);
        if (r[2]) {
          pdf.setFont('helvetica','bold');   pdf.text(r[2], iL2, ry);
          pdf.setFont('helvetica','normal'); pdf.text(`: ${r[3]}`, iV2, ry);
        }
      });
      y += 34;

      // TABEL NILAI
      pdf.setFontSize(9); pdf.setFont('helvetica','bold'); pdf.setTextColor(15,30,80);
      pdf.text('A. NILAI HASIL BELAJAR', M, y); y += 4;

      const tableRows = daftarMapel.map((mapel, idx) => {
        const nilaiAkhir = getNilaiAkhirMapel(siswa.id, mapel);
        const gradeObj   = getGradeObjMapel(siswa.id, mapel);
        const tpMapel    = tpData[mapel] || [];
        const override   = raporData[siswa.id]?.mapelOverride?.[mapel]?.capaian;
        const deskripsi  = override || buildDeskripsiMapel(namaDepan, tpMapel, gradeObj);
        return [
          `${idx+1}`,
          mapel,
          nilaiAkhir !== null ? nilaiAkhir.toFixed(0) : '-',
          deskripsi === '-' ? 'TP belum diinput' : deskripsi,
        ];
      });

      pdf.autoTable({
        startY: y,
        head: [['No','Muatan Pelajaran','Nilai Akhir','Capaian Kompetensi']],
        body: tableRows,
        theme: 'grid',
        headStyles: { fillColor: [88,28,135], textColor: 255, fontSize: 8, fontStyle: 'bold', halign: 'center', cellPadding: 3 },
        bodyStyles: { fontSize: 7.5, textColor: [30,30,30], valign: 'top', cellPadding: 2.5 },
        columnStyles: { 0: { halign:'center', cellWidth: 9 }, 1: { cellWidth: 45 }, 2: { halign:'center', cellWidth: 20 }, 3: { cellWidth: 'auto' } },
        margin: { left: M, right: M },
        didParseCell: (data) => {
          if (data.column.index === 2 && data.section === 'body') {
            const val = parseFloat(data.cell.raw);
            if (!isNaN(val)) {
              if (val >= 91) data.cell.styles.textColor = [5,100,40];
              else if (val >= 81) data.cell.styles.textColor = [10,60,140];
              else if (val >= 71) data.cell.styles.textColor = [140,100,0];
              else data.cell.styles.textColor = [160,30,30];
              data.cell.styles.fontStyle = 'bold';
              data.cell.styles.fontSize = 9;
            }
          }
          if (data.column.index === 3 && data.section === 'body') {
            const raw = data.cell.raw;
            if (typeof raw === 'string' && raw.includes('\n')) {
              data.cell.text = raw.split('\n');
            }
          }
        },
      });
      y = pdf.lastAutoTable.finalY + 5;

      // KEHADIRAN
      pdf.setFontSize(9); pdf.setFont('helvetica','bold'); pdf.setTextColor(15,30,80);
      pdf.text('B. REKAP KEHADIRAN', M, y); y += 4;
      pdf.autoTable({
        startY: y,
        head: [['Hadir','Sakit','Izin','Alpha','Total Hari']],
        body: [[ `${absensi.hadir} hari`, `${absensi.sakit} hari`, `${absensi.izin} hari`, `${absensi.alpha} hari`, `${absensi.hadir+absensi.sakit+absensi.izin+absensi.alpha} hari` ]],
        theme: 'grid',
        headStyles: { fillColor:[88,28,135], textColor:255, fontSize:8, fontStyle:'bold', halign:'center' },
        bodyStyles: { fontSize:9, halign:'center', fontStyle:'bold' },
        margin: { left:M, right:M },
      });
      y = pdf.lastAutoTable.finalY + 5;

      // EKSTRAKURIKULER
      const ekstra = raporData[siswa.id]?.ekstrakurikuler || [];
      if (ekstra.length > 0) {
        pdf.setFontSize(9); pdf.setFont('helvetica','bold'); pdf.setTextColor(15,30,80);
        pdf.text('C. EKSTRAKURIKULER', M, y); y += 4;
        pdf.autoTable({
          startY: y,
          head: [['No', 'Kegiatan Ekstrakurikuler', 'Predikat', 'Deskripsi']],
          body: ekstra.map((e, idx) => [ idx+1, e.nama, e.predikat, getDeskripsiEkstra(e.predikat, e.kompetensi) ]),
          theme: 'grid',
          headStyles: { fillColor:[88,28,135], textColor:255, fontSize:8 },
          bodyStyles: { fontSize:8 },
          margin: { left:M, right:M },
        });
        y = pdf.lastAutoTable.finalY + 5;
      }

      // KOKURIKULER (dengan bingkai)
      const kokur = raporData[siswa.id]?.kokurikuler || {};
      if (Object.keys(kokur).length > 0 && rubrikKokurikuler.length > 0) {
        pdf.setFontSize(9); pdf.setFont('helvetica','bold'); pdf.setTextColor(15,30,80);
        pdf.text('D. KOKURIKULER', M, y); y += 4;
        const deskripsiKokur = generateDeskripsiKokurikuler(kokur, rubrikKokurikuler, namaDepan);
        const kokurLines = pdf.splitTextToSize(deskripsiKokur, W-M*2-12);
        const kokurH = Math.max(20, kokurLines.length * 5 + 12);
        pdf.setFillColor(245, 245, 255);
        pdf.setDrawColor(15, 30, 80);
        pdf.setLineWidth(0.5);
        pdf.rect(M, y, W-M*2, kokurH, 'FD');
        pdf.setFont('helvetica','normal'); pdf.setFontSize(8.5); pdf.setTextColor(30,30,30);
        pdf.text(kokurLines, M+6, y+8);
        y += kokurH + 8;
      }

      // CATATAN GURU
      const catatanGuru = raporData[siswa.id]?.catatanGuru || '';
      pdf.setFontSize(9); pdf.setFont('helvetica','bold'); pdf.setTextColor(15,30,80);
      pdf.text('E. CATATAN GURU / WALI KELAS', M, y); y += 4;
      const catText = catatanGuru || '...';
      const catLines = pdf.splitTextToSize(catText, W-M*2-6);
      const catH = Math.max(16, catLines.length * 5 + 8);
      pdf.setFillColor(255,252,235); pdf.setDrawColor(220,195,100); pdf.setLineWidth(0.3);
      pdf.rect(M, y, W-M*2, catH, 'FD');
      pdf.setFont('helvetica','normal'); pdf.setFontSize(8.5); pdf.setTextColor(50,50,50);
      pdf.text(catLines, M+3, y+6);
      y += catH + 8;

      // TTD
      const ttdL = M + 10;
      const ttdR = W - M - 44;
      pdf.setFontSize(8.5); pdf.setFont('helvetica','normal'); pdf.setTextColor(30,30,30);
      pdf.text(`${kota ? kota+', ' : ''}${today}`, W-M, y, {align:'right'});
      y += 5;
      pdf.text('Orang Tua / Wali Murid,', ttdL, y);
      pdf.text('Guru / Wali Kelas,',       ttdR, y);
      y += 20;
      pdf.text('(________________________)', ttdL, y);
      pdf.setFont('helvetica','bold');
      pdf.text(namaGuru, ttdR, y);
      y += 4;
      pdf.setFont('helvetica','normal');
      pdf.text('NIP. -',            ttdL, y);
      pdf.text(`NIP. ${nipGuru}`,   ttdR, y);
      y += 14;
      pdf.setFont('helvetica','normal'); pdf.setFontSize(8.5);
      pdf.text('Kepala Sekolah,', W/2, y, {align:'center'});
      y += 20;
      pdf.setFont('helvetica','bold');
      pdf.text(namaKepsek, W/2, y, {align:'center'});
      y += 4;
      pdf.setFont('helvetica','normal');
      pdf.text(`NIP. ${nipKepsek}`, W/2, y, {align:'center'});

      // FOOTER: nama/NISN + halaman
      const nPage = pdf.internal.getNumberOfPages();
      for (let i=1; i<=nPage; i++) {
        pdf.setPage(i);
        pdf.setFontSize(7); pdf.setTextColor(160,160,160);
        pdf.text(
          `${siswa.nama}  ·  ${siswa.nis || '-'}/${siswa.nisn || '-'}  ·  Hal. ${i}/${nPage}`,
          W/2, 292, {align:'center'}
        );
      }

      pdf.save(`Rapor_${siswa.nama.replace(/ /g,'_')}_${ctx.activeSemester}_${ctx.activeTahun}.pdf`);
      showToast(`✅ Rapor ${siswa.nama} berhasil diunduh!`,'success');
    } catch(err) {
      console.error(err);
      showToast('Gagal cetak PDF: '+err.message,'error');
    }
  };

  const handleCetakSemua = async () => {
    if (!students.length) { showToast('Belum ada siswa','error'); return; }
    showToast(`Mencetak ${students.length} rapor...`,'success');
    for (const s of students) {
      await handleCetakPDF(s);
      await new Promise(r=>setTimeout(r,500));
    }
  };

  // ===== RENDER =====
  const renderTPManager = () => (
    <div className="space-y-5">
      <div className="bg-purple-50 border border-purple-200 rounded-xl p-3 text-sm text-purple-800">
        💡 Input <strong>Tujuan Pembelajaran (TP)</strong> per mata pelajaran dan per sumatif (S1–S8).
      </div>
      <div className="bg-white border border-purple-200 rounded-2xl p-4 shadow-sm">
        <h3 className="font-semibold text-slate-700 mb-3">
          {tpEditIdx !== null ? '✏️ Edit Tujuan Pembelajaran' : '➕ Tambah Tujuan Pembelajaran'}
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
          <div>
            <label className="text-xs font-bold text-slate-500 block mb-1">Mata Pelajaran *</label>
            <select value={tpForm.mapel} onChange={e=>setTpForm(f=>({...f, mapel:e.target.value}))}
              className="w-full border border-slate-200 rounded-xl p-2.5 text-sm outline-none focus:ring-2 focus:ring-purple-400 bg-slate-50">
              {MAPEL_OPTIONS.map(m => <option key={m} value={m}>{m}</option>)}
            </select>
          </div>
          <div>
            <label className="text-xs font-bold text-slate-500 block mb-1">Sumatif *</label>
            <select value={tpForm.sKey} onChange={e=>setTpForm(f=>({...f, sKey:e.target.value}))}
              className="w-full border border-slate-200 rounded-xl p-2.5 text-sm outline-none focus:ring-2 focus:ring-purple-400 bg-slate-50">
              {sKeyOptions.map(k => <option key={k} value={k}>{k.toUpperCase()}</option>)}
            </select>
          </div>
          <div className="sm:col-span-1 flex items-end">
            <button onClick={handleSaveTP}
              className="w-full bg-purple-700 text-white px-4 py-2.5 rounded-xl text-sm font-bold hover:bg-purple-800 transition-all">
              {tpEditIdx !== null ? 'Update TP' : 'Simpan TP'}
            </button>
          </div>
        </div>
        <div>
          <label className="text-xs font-bold text-slate-500 block mb-1">Deskripsi Tujuan Pembelajaran *</label>
          <textarea value={tpForm.deskripsiTP}
            onChange={e=>setTpForm(f=>({...f, deskripsiTP:e.target.value}))}
            placeholder="Contoh: menyelesaikan operasi hitung penjumlahan dan pengurangan bilangan cacah"
            className="w-full border border-slate-200 rounded-xl p-3 text-sm resize-none h-20 outline-none focus:ring-2 focus:ring-purple-400 bg-slate-50" />
          <p className="text-xs text-slate-400 mt-1">Tulis dalam bentuk frasa.</p>
        </div>
        {tpEditIdx !== null && (
          <button onClick={()=>{setTpEditIdx(null);setTpForm(f=>({...f,deskripsiTP:''}));}}
            className="mt-2 text-xs text-slate-500 hover:text-red-500 underline">Batal edit</button>
        )}
      </div>
      {loadingTP ? (
        <div className="text-center py-6 text-slate-400">Memuat data TP...</div>
      ) : (
        <div className="space-y-4">
          {MAPEL_OPTIONS.map(mapel => {
            const tps = tpData[mapel] || [];
            return (
              <div key={mapel} className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
                <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 flex items-center justify-between">
                  <span className="font-bold text-slate-700 text-sm">{mapel}</span>
                  <span className="text-xs text-slate-400">{tps.length} TP</span>
                </div>
                {tps.length === 0 ? (
                  <p className="text-xs text-slate-400 italic px-4 py-3">Belum ada TP untuk mata pelajaran ini.</p>
                ) : (
                  <table className="w-full text-sm">
                    <thead className="bg-purple-50">
                      <tr>
                        <th className="text-left px-3 py-2 text-xs font-bold text-slate-600 w-16">Sumatif</th>
                        <th className="text-left px-3 py-2 text-xs font-bold text-slate-600">Deskripsi TP</th>
                        <th className="px-3 py-2 w-20 text-center text-xs font-bold text-slate-600">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {tps.map((tp, idx) => (
                        <tr key={idx} className="hover:bg-slate-50">
                          <td className="px-3 py-2">
                            <span className="bg-purple-100 text-purple-800 font-bold text-xs px-2 py-0.5 rounded-lg">{tp.sKey.toUpperCase()}</span>
                          </td>
                          <td className="px-3 py-2 text-slate-700 text-xs leading-relaxed">{tp.deskripsiTP}</td>
                          <td className="px-3 py-2 text-center">
                            <div className="flex justify-center gap-1">
                              <button onClick={()=>{setTpEditIdx({mapel,idx});setTpForm({mapel,sKey:tp.sKey,deskripsiTP:tp.deskripsiTP});}}
                                className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-purple-700 text-base">✏️</button>
                              <button onClick={()=>handleDeleteTP(mapel,idx)}
                                className="p-1 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-500 text-base">🗑️</button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  const renderDaftarRapor = () => (
    <div className="space-y-4">
      <div className="flex justify-end">
        <button onClick={handleCetakSemua} className="flex items-center gap-2 bg-purple-700 text-white px-5 py-2.5 rounded-xl text-sm font-bold hover:bg-purple-800 transition-all shadow-md shadow-purple-200">
          🖨️ Cetak Semua Rapor PDF
        </button>
      </div>
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-x-auto">
        <table className="w-full text-sm min-w-[700px]">
          <thead className="bg-slate-50 border-b border-slate-200">
            <tr>
              <th className="text-left p-3 text-xs font-bold text-slate-500 w-8">No</th>
              <th className="text-left p-3 text-xs font-bold text-slate-500">Nama Siswa</th>
              <th className="text-center p-3 text-xs font-bold text-slate-500">NIS</th>
              <th className="text-center p-3 text-xs font-bold text-slate-500">Mapel</th>
              <th className="text-center p-3 text-xs font-bold text-slate-500">Ekstra</th>
              <th className="text-center p-3 text-xs font-bold text-slate-500">P5</th>
              <th className="text-center p-3 text-xs font-bold text-slate-500">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {students.length === 0 ? (
              <tr><td colSpan={7} className="text-center py-10 text-slate-400 text-sm">Belum ada data siswa</td></tr>
            ) : students.map((s,idx) => {
              const mapelAdaNilai = daftarMapel.filter(m => getNilaiAkhirMapel(s.id,m) !== null).length;
              const ekstraCount = (raporData[s.id]?.ekstrakurikuler || []).length;
              const kokurCount = Object.keys(raporData[s.id]?.kokurikuler || {}).length;
              return (
                <tr key={s.id} className="hover:bg-slate-50 transition-colors">
                  <td className="p-3 text-slate-400 text-xs">{idx+1}</td>
                  <td className="p-3 font-semibold text-slate-800">{s.nama}</td>
                  <td className="p-3 text-center text-slate-500 text-xs">{s.nis||'-'}</td>
                  <td className="p-3 text-center">
                    <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                      mapelAdaNilai === daftarMapel.length ? 'bg-emerald-100 text-emerald-700' :
                      mapelAdaNilai > 0 ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-400'
                    }`}>{mapelAdaNilai}/{daftarMapel.length}</span>
                  </td>
                  <td className="p-3 text-center">
                    <button onClick={() => { setSelectedSiswa(s); setShowEkstraModal(true); }}
                      className={`text-xs font-bold px-2 py-1 rounded ${ekstraCount > 0 ? 'bg-purple-100 text-purple-700' : 'bg-slate-100 text-slate-500'}`}>
                      {ekstraCount} kegiatan
                    </button>
                  </td>
                  <td className="p-3 text-center">
                    <button onClick={() => { setSelectedSiswa({...s, kokurikulerTemp: raporData[s.id]?.kokurikuler || {}}); setShowKokurikulerModal(true); }}
                      className={`text-xs font-bold px-2 py-1 rounded ${kokurCount > 0 ? 'bg-cyan-100 text-cyan-700' : 'bg-slate-100 text-slate-500'}`}>
                      {kokurCount} dimensi
                    </button>
                  </td>
                  <td className="p-3 text-center">
                    <div className="flex justify-center gap-1.5">
                      <button onClick={() => { setSelectedSiswa(s); setShowPreviewModal(true); }}
                        className="text-xs bg-slate-100 hover:bg-slate-200 text-slate-700 px-3 py-1.5 rounded-lg font-medium">
                        👁 Preview
                      </button>
                      <button onClick={()=>handleCetakPDF(s)}
                        className="text-xs bg-purple-700 hover:bg-purple-800 text-white px-3 py-1.5 rounded-lg font-medium">
                        ⬇ PDF
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {students.length > 0 && (
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-5">
          <h3 className="font-bold text-slate-700 mb-1">📝 Catatan Guru / Wali Kelas</h3>
          <p className="text-xs text-slate-400 mb-4">Catatan ini akan tampil di bagian bawah rapor setiap siswa.</p>
          <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
            {students.map(s => (
              <div key={s.id} className="flex items-start gap-3">
                <div className="flex-shrink-0 w-40">
                  <p className="text-xs font-semibold text-slate-700 truncate">{s.nama}</p>
                  <p className="text-xs text-slate-400">{s.nis||'-'}</p>
                </div>
                <textarea
                  defaultValue={raporData[s.id]?.catatanGuru || ''}
                  onBlur={e=>handleSaveCatatan(s.id, e.target.value)}
                  placeholder="Tulis catatan perkembangan..."
                  className="flex-1 text-xs border border-slate-200 rounded-xl p-2.5 resize-none h-14 outline-none focus:ring-2 focus:ring-purple-300 bg-slate-50 hover:bg-white transition-colors" />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Modal Ekstrakurikuler */}
      {showEkstraModal && selectedSiswa && (
        <Modal isOpen={showEkstraModal} onClose={() => { setShowEkstraModal(false); setEkstraEditIdx(null); setEkstraForm({ nama: '', predikat: 'A', kompetensi: '' }); }} title={`Ekstrakurikuler - ${selectedSiswa.nama}`}>
          <div className="space-y-4">
            {raporData[selectedSiswa.id]?.ekstrakurikuler?.length > 0 && (
              <div className="space-y-2 mb-4">
                <p className="text-xs font-bold text-slate-500">Sudah Terdaftar:</p>
                {raporData[selectedSiswa.id].ekstrakurikuler.map((e, i) => (
                  <div key={i} className="flex justify-between items-center bg-slate-50 p-2 rounded-lg">
                    <div>
                      <span className="font-bold text-sm">{e.nama}</span>
                      <span className="ml-2 text-xs bg-purple-100 px-2 py-0.5 rounded">Predikat {e.predikat}</span>
                      <p className="text-xs text-slate-500 mt-0.5">{e.kompetensi}</p>
                    </div>
                    <div className="flex gap-1">
                      <button onClick={() => { setEkstraForm(e); setEkstraEditIdx(i); }} className="p-1 text-amber-500 hover:bg-amber-50 rounded">✏️</button>
                      <button onClick={() => handleDeleteEkstra(selectedSiswa.id, i)} className="p-1 text-red-500 hover:bg-red-50 rounded">🗑️</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div className="border-t pt-4">
              <p className="text-sm font-bold mb-3">{ekstraEditIdx !== null ? 'Edit Kegiatan' : 'Tambah Kegiatan Baru'}</p>
              <div className="space-y-3">
                <div><label className="block text-xs font-bold text-slate-500 mb-1">Nama Kegiatan</label><input type="text" value={ekstraForm.nama} onChange={e => setEkstraForm({...ekstraForm, nama: e.target.value})} className="w-full border p-2 rounded" /></div>
                <div><label className="block text-xs font-bold text-slate-500 mb-1">Predikat</label><select value={ekstraForm.predikat} onChange={e => setEkstraForm({...ekstraForm, predikat: e.target.value})} className="w-full border p-2 rounded">{PREDIKAT_OPTIONS.map(p => <option key={p} value={p}>{p} - {p==='A'?'Sangat Baik':p==='B'?'Baik':p==='C'?'Cukup':'Kurang'}</option>)}</select></div>
                <div><label className="block text-xs font-bold text-slate-500 mb-1">Kompetensi</label><textarea value={ekstraForm.kompetensi} onChange={e => setEkstraForm({...ekstraForm, kompetensi: e.target.value})} className="w-full border p-2 rounded h-20" /></div>
                <div className="flex gap-2">
                  {ekstraEditIdx !== null && <button onClick={() => { setEkstraEditIdx(null); setEkstraForm({ nama: '', predikat: 'A', kompetensi: '' }); }} className="flex-1 py-2 border rounded">Batal Edit</button>}
                  <button onClick={handleSaveEkstra} className="flex-1 py-2 bg-purple-700 text-white rounded">{ekstraEditIdx !== null ? 'Update' : 'Simpan'}</button>
                </div>
              </div>
            </div>
          </div>
        </Modal>
      )}

      {/* Modal Kokurikuler */}
      {showKokurikulerModal && selectedSiswa && (
        <Modal isOpen={showKokurikulerModal} onClose={() => setShowKokurikulerModal(false)} title={`Penilaian Kokurikuler - ${selectedSiswa.nama}`}>
          <div className="space-y-4">
            {rubrikKokurikuler.length === 0 ? (
              <p className="text-sm text-amber-600">Belum ada rubrik kokurikuler.</p>
            ) : (
              <>
                {rubrikKokurikuler.map(r => {
                  const currentVal = selectedSiswa.kokurikulerTemp?.[r.dimensi] || '';
                  return (
                    <div key={r.id} className="border-b pb-3">
                      <p className="font-bold text-sm mb-1">{r.dimensi}</p>
                      <p className="text-xs text-slate-500 mb-2">{r.aspek}</p>
                      <select value={currentVal} onChange={e => { const newKokur = { ...selectedSiswa.kokurikulerTemp, [r.dimensi]: e.target.value }; setSelectedSiswa({...selectedSiswa, kokurikulerTemp: newKokur}); }} className="w-full border p-2 rounded text-sm">
                        <option value="">-- Pilih Predikat --</option>
                        {KOKUR_PREDIKAT_OPTIONS.map(p => <option key={p} value={p}>{p}</option>)}
                      </select>
                      {currentVal && <p className="text-xs text-purple-700 mt-1 italic">{currentVal === 'Sangat Baik' ? r.sangatBaik : currentVal === 'Baik' ? r.baik : currentVal === 'Cukup' ? r.cukup : r.kurang}</p>}
                    </div>
                  );
                })}
                <div className="flex gap-2 pt-2">
                  <button onClick={() => setShowKokurikulerModal(false)} className="flex-1 py-2 border rounded">Batal</button>
                  <button onClick={handleSaveKokurikuler} className="flex-1 py-2 bg-purple-700 text-white rounded">Simpan</button>
                </div>
              </>
            )}
          </div>
        </Modal>
      )}
    </div>
  );

  const renderKokurikulerRubrik = () => (
    <div className="space-y-5">
      <div className="bg-white border border-purple-200 rounded-2xl p-5 shadow-sm">
        <div className="flex justify-between items-center mb-4">
          <h3 className="font-black text-slate-800">Rubrik Penilaian Kokurikuler (P5)</h3>
          <button onClick={() => { setRubrikForm({ dimensi: DIMENSI_P5[0], aspek: '', sangatBaik: '', baik: '', cukup: '', kurang: '' }); setRubrikEditId(null); setShowRubrikModal(true); }}
            className="bg-purple-700 text-white px-4 py-2 rounded-xl text-sm font-bold hover:bg-purple-800">+ Tambah Rubrik</button>
        </div>
        {loadingRubrik ? <div className="text-center py-6">Memuat...</div> : rubrikKokurikuler.length === 0 ? <div className="text-center py-8 text-slate-400">Belum ada rubrik.</div> : (
          <div className="space-y-4">
            {rubrikKokurikuler.map(r => (
              <div key={r.id} className="border p-4 rounded-xl">
                <div className="flex justify-between"><h4 className="font-bold text-purple-800">{r.dimensi}</h4><div className="flex gap-2"><button onClick={() => { setRubrikForm(r); setRubrikEditId(r.id); setShowRubrikModal(true); }} className="text-xs bg-amber-50 text-amber-600 px-2 py-1 rounded">✏️</button><button onClick={() => handleDeleteRubrik(r.id)} className="text-xs bg-red-50 text-red-500 px-2 py-1 rounded">🗑️</button></div></div>
                <p className="text-sm"><span className="font-bold">Aspek:</span> {r.aspek}</p>
                <div className="grid grid-cols-2 gap-2 text-xs mt-2"><div><span className="font-bold text-emerald-600">Sangat Baik:</span> {r.sangatBaik}</div><div><span className="font-bold text-blue-600">Baik:</span> {r.baik}</div><div><span className="font-bold text-amber-600">Cukup:</span> {r.cukup}</div><div><span className="font-bold text-red-600">Kurang:</span> {r.kurang}</div></div>
              </div>
            ))}
          </div>
        )}
      </div>
      {showRubrikModal && (
        <Modal isOpen={showRubrikModal} onClose={() => setShowRubrikModal(false)} title={rubrikEditId ? 'Edit Rubrik' : 'Tambah Rubrik'}>
          <div className="space-y-4">
            <div><label className="block text-xs font-bold mb-1">Dimensi</label><select value={rubrikForm.dimensi} onChange={e => setRubrikForm({...rubrikForm, dimensi: e.target.value})} className="w-full border p-2 rounded">{DIMENSI_P5.map(d => <option key={d} value={d}>{d}</option>)}</select></div>
            <div><label className="block text-xs font-bold mb-1">Aspek</label><input type="text" value={rubrikForm.aspek} onChange={e => setRubrikForm({...rubrikForm, aspek: e.target.value})} className="w-full border p-2 rounded" /></div>
            <div><label className="block text-xs font-bold mb-1">Sangat Baik</label><textarea value={rubrikForm.sangatBaik} onChange={e => setRubrikForm({...rubrikForm, sangatBaik: e.target.value})} className="w-full border p-2 rounded h-16" /></div>
            <div><label className="block text-xs font-bold mb-1">Baik</label><textarea value={rubrikForm.baik} onChange={e => setRubrikForm({...rubrikForm, baik: e.target.value})} className="w-full border p-2 rounded h-16" /></div>
            <div><label className="block text-xs font-bold mb-1">Cukup</label><textarea value={rubrikForm.cukup} onChange={e => setRubrikForm({...rubrikForm, cukup: e.target.value})} className="w-full border p-2 rounded h-16" /></div>
            <div><label className="block text-xs font-bold mb-1">Kurang</label><textarea value={rubrikForm.kurang} onChange={e => setRubrikForm({...rubrikForm, kurang: e.target.value})} className="w-full border p-2 rounded h-16" /></div>
            <div className="flex gap-2"><button onClick={() => setShowRubrikModal(false)} className="flex-1 py-2 border rounded">Batal</button><button onClick={handleSaveRubrik} className="flex-1 py-2 bg-purple-700 text-white rounded">Simpan</button></div>
          </div>
        </Modal>
      )}
    </div>
  );

  const renderPreviewModal = () => {
    if (!selectedSiswa) return null;
    const absensi = getAbsensi(selectedSiswa.id);
    return (
      <Modal isOpen={showPreviewModal} onClose={() => setShowPreviewModal(false)} title={`Preview Rapor — ${selectedSiswa.nama}`}>
        <div className="space-y-4 text-sm">
          <div className="grid grid-cols-2 gap-2 bg-slate-50 rounded-xl p-3 text-xs">
            {[['Nama',selectedSiswa.nama], ['Kelas',ctx.loggedInKelas], ['NIS/NISN',`${selectedSiswa.nis||'-'} / ${selectedSiswa.nisn||'-'}`], ['Semester',ctx.activeSemester]].map(([l,v])=><div key={l}><span className="text-slate-400 block">{l}</span><span className="font-semibold">{v}</span></div>)}
          </div>
          <div>
            <p className="text-xs font-bold mb-2">Nilai Hasil Belajar:</p>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border rounded-xl overflow-hidden">
                <thead className="bg-slate-800 text-white"><tr><th className="p-2">Mata Pelajaran</th><th className="p-2 text-center w-20">Nilai</th></tr></thead>
                <tbody className="divide-y">{daftarMapel.map(mapel => { const na = getNilaiAkhirMapel(selectedSiswa.id, mapel); return <tr key={mapel}><td className="p-2">{mapel}</td><td className="p-2 text-center font-bold">{na!==null?na.toFixed(0):'-'}</td></tr>; })}</tbody>
              </table>
            </div>
          </div>
          <div className="grid grid-cols-4 gap-2 text-center">{['Hadir','Sakit','Izin','Alpha'].map(st=><div key={st} className="bg-slate-50 border p-2 rounded"><p className="text-xs text-slate-400">{st}</p><p className="font-bold text-lg">{absensi[st.toLowerCase()]}</p></div>)}</div>
          <div className="flex justify-end gap-2"><button onClick={() => setShowPreviewModal(false)} className="px-4 py-2 border rounded-xl">Tutup</button><button onClick={() => { handleCetakPDF(selectedSiswa); setShowPreviewModal(false); }} className="px-4 py-2 bg-purple-700 text-white rounded-xl font-bold">⬇ Unduh PDF</button></div>
        </div>
      </Modal>
    );
  };

  // MAIN RENDER
  return (
    <div className="space-y-4 max-w-6xl mx-auto animate-fade-in">
      <div className="rounded-2xl p-3 md:p-4" style={{background:'linear-gradient(135deg,#5b21b6 0%,#6d28d9 55%,#4338ca 100%)'}}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-black text-white">📄 Rapor Peserta Didik</h2>
            <p className="text-purple-200 text-xs mt-0.5">{ctx.activeSemester} · {ctx.activeTahun} · {ctx.loggedInKelas} · {students.length} Siswa</p>
          </div>
          <div className="flex gap-1 bg-white/20 p-1 rounded-xl">
            {[{ id: 'daftar', label: '📋 Daftar Rapor' },{ id: 'tp', label: '🎯 Kelola TP' },{ id: 'kokurikuler', label: '🧩 Kokurikuler' }].map(tab => (
              <button key={tab.id} onClick={() => setActiveSubMenu(tab.id)} className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${activeSubMenu === tab.id ? 'bg-white text-purple-800 shadow-sm' : 'text-white/70 hover:text-white'}`}>{tab.label}</button>
            ))}
          </div>
        </div>
      </div>
      {activeSubMenu === 'daftar' && renderDaftarRapor()}
      {activeSubMenu === 'tp'     && renderTPManager()}
      {activeSubMenu === 'kokurikuler' && renderKokurikulerRubrik()}
      {renderPreviewModal()}
    </div>
  );
};

// ==========================================
// FITUR KALENDER AKADEMIK + JADWAL PELAJARAN
// ==========================================

const HARI_LIST = ['Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'];
const NAMA_BULAN = ['Januari','Februari','Maret','April','Mei','Juni',
                    'Juli','Agustus','September','Oktober','November','Desember'];
const MAPEL_OPTIONS_AK = ['Pendidikan Pancasila','Bahasa Indonesia','Matematika',
  'IPAS','Seni Budaya','Bahasa Madura','PAI','PJOK','Bahasa Inggris','Mulok','Kokurikuler','Upacara','Istirahat'];

// ─────────────────────────────────────────────────────────────
// Helper: generate semua tanggal dalam rentang
// ─────────────────────────────────────────────────────────────
function getDatesInRange(start, end) {
  const dates = [];
  let cur = new Date(start + 'T00:00:00');
  const endD = new Date(end + 'T00:00:00');
  while (cur <= endD) {
    dates.push(cur.toISOString().split('T')[0]);
    cur.setDate(cur.getDate() + 1);
  }
  return dates;
}
function getMonthsInRange(start, end) {
  const months = [];
  let cur = new Date(start + 'T00:00:00');
  const endD = new Date(end + 'T00:00:00');
  while (cur <= endD) {
    const key = `${cur.getFullYear()}-${String(cur.getMonth()+1).padStart(2,'0')}`;
    if (!months.includes(key)) months.push(key);
    cur.setMonth(cur.getMonth()+1);
  }
  return months;
}
function getDaysInMonth(yearMonth) {
  const [y, m] = yearMonth.split('-').map(Number);
  const days = [];
  const first = new Date(y, m-1, 1);
  const last  = new Date(y, m, 0);
  for (let d = 1; d <= last.getDate(); d++) {
    days.push(`${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`);
  }
  const startDow = first.getDay(); // 0=Sun
  return { days, startDow };
}

// ─────────────────────────────────────────────────────────────
// Komponen Utama AkademikView
// ─────────────────────────────────────────────────────────────
const AkademikView = ({ ctx, settings, profile, showToast }) => {
  const [activeMenu, setActiveMenu] = React.useState('kalender');
  const [showRentangModal, setShowRentangModal] = React.useState(false);

  // Daftar mapel jadwal mengikuti pengaturan "Mapel per Kelas" (Admin)
  const mapelOptionsJadwal = React.useMemo(() => mapelUntukJadwal(ctx.loggedInKelas), [ctx.loggedInKelas, mapelKelasSig(ctx.loggedInKelas)]);

  // ── State Kalender ──
  const [awal, setAwal]   = React.useState('');
  const [akhir, setAkhir] = React.useState('');
  const [hariMerah,       setHariMerah]       = React.useState({});
  const [hariFakultatif,  setHariFakultatif]  = React.useState({});
  const [selectedDate,    setSelectedDate]    = React.useState(null);
  const [labelInput,      setLabelInput]      = React.useState('');
  const [tipeInput,       setTipeInput]       = React.useState('merah');
  const [loading,         setLoading]         = React.useState(true);

  // ── State Jadwal ──
  const [activeHari,    setActiveHari]    = React.useState('Senin');
  const [jadwal,        setJadwal]        = React.useState(() => {
    const init = {};
    HARI_LIST.forEach(h => { init[h] = []; });
    return init;
  });
  const [copyFrom,      setCopyFrom]      = React.useState(''); // kept to avoid ref errors
  // Salin data jadwal dari semester/tahun lain
  const [salinModal,    setSalinModal]    = React.useState(false);
  const [salinTahun,    setSalinTahun]    = React.useState('');
  const [salinSemester, setSalinSemester] = React.useState('');
  const [salinLoading,  setSalinLoading]  = React.useState(false);
  // Modal tambah/edit sesi jadwal
  const [sesiModal,     setSesiModal]     = React.useState(false);
  const [sesiForm,      setSesiForm]      = React.useState({ jamMulai:'07:00', jamSelesai:'07:35', mapel:'', jp:'2', guru:'' });
  const [sesiEditIdx,   setSesiEditIdx]   = React.useState(null);

  // ── Firestore paths ──
  const semKey = `${ctx.activeSemester}${ctx.activeTahun}`.replace(/[^a-zA-Z0-9]/g,'');
  const pathAkademik = semKey || 'default';
  const pathJadwal   = semKey || 'default';

  React.useEffect(() => {
    if (!ctx.dbId) return;
    setLoading(true);
    let unsub1 = () => {}, unsub2 = () => {};
    try {
      unsub1 = onSnapshot(doc(db, 'users', ctx.dbId, 'akademik', pathAkademik), snap => {
        if (snap.exists()) {
          const d = snap.data();
          if (d.awal)            setAwal(d.awal);
          if (d.akhir)           setAkhir(d.akhir);
          if (d.hariMerah)       setHariMerah(d.hariMerah);
          if (d.hariFakultatif)  setHariFakultatif(d.hariFakultatif);
        }
        setLoading(false);
      }, () => setLoading(false));
      unsub2 = onSnapshot(doc(db, 'users', ctx.dbId, 'jadwal', pathJadwal), snap => {
        if (snap.exists() && snap.data().jadwal) {
          setJadwal(snap.data().jadwal);
        }
      }, () => {});
    } catch(e) {
      console.error('AkademikView load error:', e);
      setLoading(false);
    }
    return () => { unsub1(); unsub2(); };
  }, [ctx.dbId, ctx.activeSemester, ctx.activeTahun]);

  const saveKalender = async (newMerah, newFakultatif, newAwal, newAkhir) => {
    await setDoc(doc(db, 'users', ctx.dbId, 'akademik', pathAkademik), {
      awal: newAwal ?? awal, akhir: newAkhir ?? akhir,
      hariMerah: newMerah ?? hariMerah,
      hariFakultatif: newFakultatif ?? hariFakultatif,
      updatedAt: new Date().toISOString(),
    });
  };
  const saveJadwal = async (newJadwal) => {
    await setDoc(doc(db, 'users', ctx.dbId, 'jadwal', pathJadwal), {
      jadwal: newJadwal, updatedAt: new Date().toISOString(),
    });
  };

  // ── Rekap Kalender ──
  const rekapKalender = React.useMemo(() => {
    if (!awal || !akhir) return null;
    const all = getDatesInRange(awal, akhir);
    let efektif = 0, merah = 0, minggu = 0, fakultatif = 0;
    all.forEach(d => {
      const dow = new Date(d + 'T00:00:00').getDay();
      if (dow === 0) { minggu++; return; }
      if (hariMerah[d])      { merah++; return; }
      if (hariFakultatif[d]) { fakultatif++; return; }
      efektif++;
    });
    return { total: all.length, efektif, merah, minggu, fakultatif };
  }, [awal, akhir, hariMerah, hariFakultatif]);

  // ── Handler Klik Tanggal ──
  const handleClickDate = (date) => {
    setSelectedDate(date);
    setLabelInput(hariMerah[date] || hariFakultatif[date] || '');
    setTipeInput(hariMerah[date] ? 'merah' : hariFakultatif[date] ? 'fakultatif' : 'merah');
  };
  const handleSaveDate = async () => {
    if (!labelInput.trim()) { showToast('Isi keterangan terlebih dahulu', 'error'); return; }
    const newMerah = { ...hariMerah };
    const newFak   = { ...hariFakultatif };
    delete newMerah[selectedDate];
    delete newFak[selectedDate];
    if (tipeInput === 'merah') newMerah[selectedDate] = labelInput.trim();
    else newFak[selectedDate] = labelInput.trim();
    setHariMerah(newMerah);
    setHariFakultatif(newFak);
    await saveKalender(newMerah, newFak, null, null);
    showToast('Tanggal berhasil ditandai', 'success');
    setSelectedDate(null); setLabelInput('');
  };
  const handleHapusDate = async () => {
    const newMerah = { ...hariMerah };
    const newFak   = { ...hariFakultatif };
    delete newMerah[selectedDate];
    delete newFak[selectedDate];
    setHariMerah(newMerah);
    setHariFakultatif(newFak);
    await saveKalender(newMerah, newFak, null, null);
    showToast('Penanda dihapus', 'success');
    setSelectedDate(null);
  };

  // ── Handler Jadwal ──
  const openAddSesi = () => {
    setSesiForm({ jamMulai:'07:00', jamSelesai:'07:35', mapel:'', jp:'2', guru:'' });
    setSesiEditIdx(null);
    setSesiModal(true);
  };
  const openEditSesi = (idx) => {
    const s = (jadwal[activeHari]||[])[idx];
    setSesiForm({ jamMulai: s.jamMulai||'07:00', jamSelesai: s.jamSelesai||'07:35', mapel: s.mapel||'', jp: s.jp||'2', guru: s.guru||'' });
    setSesiEditIdx(idx);
    setSesiModal(true);
  };
  const handleSaveSesiModal = () => {
    if (!sesiForm.mapel) { showToast('Pilih mata pelajaran', 'error'); return; }
    const arr = [...(jadwal[activeHari]||[])];
    if (sesiEditIdx !== null) {
      arr[sesiEditIdx] = { ...sesiForm };
    } else {
      arr.push({ ...sesiForm });
    }
    const newJ = { ...jadwal, [activeHari]: arr };
    setJadwal(newJ); saveJadwal(newJ);
    setSesiModal(false);
    showToast(sesiEditIdx !== null ? 'Sesi diperbarui' : 'Sesi ditambahkan', 'success');
  };
  const deleteSesi = (idx) => {
    const arr = (jadwal[activeHari]||[]).filter((_,i) => i !== idx);
    const newJ = { ...jadwal, [activeHari]: arr };
    setJadwal(newJ); saveJadwal(newJ);
    showToast('Sesi dihapus', 'success');
  };
  const handleCopyJadwal = () => {
    if (!copyFrom || copyFrom === activeHari) return;
    const newJ = { ...jadwal, [activeHari]: JSON.parse(JSON.stringify(jadwal[copyFrom]||[])) };
    setJadwal(newJ); saveJadwal(newJ);
    showToast(`Jadwal ${copyFrom} berhasil disalin ke ${activeHari}`, 'success');
    setCopyFrom('');
  };

  // ── Salin data jadwal dari tahun ajaran / semester lain ──
  const openSalinModal = () => {
    setSalinTahun(ctx.activeTahun);
    setSalinSemester(ctx.activeSemester === 'Ganjil' ? 'Genap' : 'Ganjil');
    setSalinModal(true);
  };
  const handleSalinJadwal = async () => {
    const srcKey = `${salinSemester}${salinTahun}`.replace(/[^a-zA-Z0-9]/g,'');
    if (srcKey === (semKey || 'default')) { showToast('Sumber sama dengan semester aktif', 'error'); return; }
    setSalinLoading(true);
    try {
      const snap = await getDoc(doc(db, 'users', ctx.dbId, 'jadwal', srcKey));
      const src = snap.exists() ? (snap.data().jadwal || {}) : {};
      const newJ = {};
      HARI_LIST.forEach(h => { newJ[h] = JSON.parse(JSON.stringify(src[h] || [])); });
      const total = HARI_LIST.reduce((a, h) => a + newJ[h].length, 0);
      if (total === 0) {
        showToast(`Belum ada data jadwal pada semester ${salinSemester} ${salinTahun}`, 'error');
        return;
      }
      setJadwal(newJ);
      await saveJadwal(newJ);
      showToast(`${total} sesi dari semester ${salinSemester} ${salinTahun} berhasil disalin`, 'success');
      setSalinModal(false);
    } catch (err) {
      console.error(err);
      showToast('Gagal menyalin jadwal: ' + err.message, 'error');
    } finally {
      setSalinLoading(false);
    }
  };


  // ── Cetak Jadwal PDF ──
  const handleCetakJadwalPDF = async () => {
    try {
      const JsPDF = await loadJsPDF();
      await loadAutoTable();
      const pdf = new JsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      const W = 297; const M = 12;
      let y = M;

      // KOP
      pdf.setFontSize(13); pdf.setFont('helvetica','bold'); pdf.setTextColor(15,30,80);
      pdf.text('JADWAL PELAJARAN', W/2, y, {align:'center'}); y += 6;
      pdf.setFontSize(10); pdf.setFont('helvetica','normal'); pdf.setTextColor(60,60,60);
      pdf.text(`${settings?.namaSekolah||'SD NEGERI'}  ·  ${ctx.activeSemester} ${ctx.activeTahun}  ·  ${ctx.loggedInKelas}`, W/2, y, {align:'center'}); y += 8;
      pdf.setLineWidth(0.5); pdf.setDrawColor(15,30,80);
      pdf.line(M, y, W-M, y); y += 5;

      // Tabel per hari
      const cols = ['No','Jam','Mata Pelajaran','Guru/Pengajar'];
      HARI_LIST.forEach((hari, hi) => {
        const sesi = jadwal[hari] || [];
        if (!sesi.length) return;
        if (y > 170) { pdf.addPage(); y = M; }
        pdf.setFontSize(9); pdf.setFont('helvetica','bold'); pdf.setTextColor(15,30,80);
        pdf.text(hari.toUpperCase(), M, y); y += 3;
        pdf.autoTable({
          startY: y,
          head: [cols],
          body: sesi.map((s,i) => [`${i+1}`, `${s.jamMulai} – ${s.jamSelesai}`, s.mapel||'-', s.guru||'-']),
          theme: 'grid',
          headStyles: { fillColor:[88,28,135], textColor:255, fontSize:8, fontStyle:'bold', halign:'center', cellPadding:2 },
          bodyStyles: { fontSize:8, cellPadding:2 },
          columnStyles: { 0:{halign:'center',cellWidth:8}, 1:{cellWidth:28}, 2:{cellWidth:60}, 3:{cellWidth:'auto'} },
          margin: { left:M, right:M },
        });
        y = pdf.lastAutoTable.finalY + 6;
      });

      // Footer
      const today = new Date().toLocaleDateString('id-ID',{day:'numeric',month:'long',year:'numeric'});
      pdf.setFontSize(7); pdf.setTextColor(160,160,160);
      pdf.text(`Dicetak: ${today}`, W/2, 200, {align:'center'});
      pdf.save(`JadwalPelajaran-${ctx.loggedInKelas}-${ctx.activeSemester}${ctx.activeTahun}.pdf`);
      showToast('Jadwal berhasil diunduh!', 'success');
    } catch(e) {
      showToast('Gagal cetak PDF: ' + e.message, 'error');
    }
  };

  // ── Cetak Kalender PDF ──
  const handleCetakKalenderPDF = async () => {
    if (!awal || !akhir) { showToast('Set rentang semester dulu', 'error'); return; }
    try {
      const JsPDF = await loadJsPDF();
      await loadAutoTable();
      const pdf = new JsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const W = 210; const M = 15;
      let y = M;
      pdf.setFontSize(13); pdf.setFont('helvetica','bold'); pdf.setTextColor(15,30,80);
      pdf.text('KALENDER AKADEMIK', W/2, y, {align:'center'}); y += 6;
      pdf.setFontSize(9); pdf.setFont('helvetica','normal'); pdf.setTextColor(60,60,60);
      pdf.text(`${settings?.namaSekolah||'SD NEGERI'}  ·  ${ctx.activeSemester} ${ctx.activeTahun}`, W/2, y, {align:'center'}); y += 5;
      pdf.text(`Periode: ${awal} s.d. ${akhir}`, W/2, y, {align:'center'}); y += 6;
      pdf.setLineWidth(0.5); pdf.setDrawColor(15,30,80);
      pdf.line(M, y, W-M, y); y += 5;

      // Rekap
      if (rekapKalender) {
        pdf.autoTable({
          startY: y,
          head: [['Hari Efektif','Hari Merah','Hari Minggu','Efektif Fakultatif','Total Hari']],
          body: [[rekapKalender.efektif, rekapKalender.merah, rekapKalender.minggu, rekapKalender.fakultatif, rekapKalender.total]],
          theme: 'grid',
          headStyles: { fillColor:[88,28,135], textColor:255, fontSize:8, fontStyle:'bold', halign:'center' },
          bodyStyles: { fontSize:10, halign:'center', fontStyle:'bold' },
          margin: { left:M, right:M },
        });
        y = pdf.lastAutoTable.finalY + 6;
      }

      // Daftar hari merah
      const daftarMerah = Object.entries(hariMerah).sort(([a],[b])=>a.localeCompare(b));
      const daftarFak   = Object.entries(hariFakultatif).sort(([a],[b])=>a.localeCompare(b));
      if (daftarMerah.length) {
        pdf.setFontSize(9); pdf.setFont('helvetica','bold'); pdf.setTextColor(15,30,80);
        pdf.text('HARI LIBUR / MERAH', M, y); y += 3;
        pdf.autoTable({
          startY: y,
          head: [['Tanggal','Hari','Keterangan']],
          body: daftarMerah.map(([d,l]) => {
            const dt = new Date(d+'T00:00:00');
            return [d, ['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'][dt.getDay()], l];
          }),
          theme: 'grid',
          headStyles: { fillColor:[180,0,0], textColor:255, fontSize:8, fontStyle:'bold' },
          bodyStyles: { fontSize:8 },
          margin: { left:M, right:M },
        });
        y = pdf.lastAutoTable.finalY + 6;
      }
      if (daftarFak.length) {
        if (y > 240) { pdf.addPage(); y = M; }
        pdf.setFontSize(9); pdf.setFont('helvetica','bold'); pdf.setTextColor(15,30,80);
        pdf.text('HARI EFEKTIF FAKULTATIF', M, y); y += 3;
        pdf.autoTable({
          startY: y,
          head: [['Tanggal','Hari','Keterangan']],
          body: daftarFak.map(([d,l]) => {
            const dt = new Date(d+'T00:00:00');
            return [d, ['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'][dt.getDay()], l];
          }),
          theme: 'grid',
          headStyles: { fillColor:[180,120,0], textColor:255, fontSize:8, fontStyle:'bold' },
          bodyStyles: { fontSize:8 },
          margin: { left:M, right:M },
        });
      }
      const today = new Date().toLocaleDateString('id-ID',{day:'numeric',month:'long',year:'numeric'});
      pdf.setFontSize(7); pdf.setTextColor(160,160,160);
      pdf.text(`Dicetak: ${today}`, W/2, 290, {align:'center'});
      pdf.save(`KalenderAkademik-${ctx.activeSemester}${ctx.activeTahun}.pdf`);
      showToast('Kalender berhasil diunduh!', 'success');
    } catch(e) {
      showToast('Gagal cetak: ' + e.message, 'error');
    }
  };

  
  // ─────────────────────────────────────────────────────────────
  // RENDER KALENDER
  // ─────────────────────────────────────────────────────────────
  const renderKalender = () => {
    const months = (awal && akhir) ? getMonthsInRange(awal, akhir) : [];
    return (
      <div className="space-y-5">

        {/* Modal Rentang Semester */}
        <Modal isOpen={showRentangModal} onClose={() => setShowRentangModal(false)} title="⚙ Atur Rentang Semester">
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1">Tanggal Mulai Semester</label>
              <input type="date" value={awal} onChange={e => { setAwal(e.target.value); saveKalender(null, null, e.target.value, null); }}
                className="w-full border border-slate-200 bg-slate-50 rounded-xl p-2.5 text-sm outline-none focus:ring-2 focus:ring-purple-400" />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1">Tanggal Akhir Semester</label>
              <input type="date" value={akhir} onChange={e => { setAkhir(e.target.value); saveKalender(null, null, null, e.target.value); }}
                className="w-full border border-slate-200 bg-slate-50 rounded-xl p-2.5 text-sm outline-none focus:ring-2 focus:ring-purple-400" />
            </div>
            {awal && akhir && (
              <p className="text-xs text-slate-500 bg-slate-50 rounded-xl px-3 py-2">
                {awal} s.d. {akhir}
              </p>
            )}
            <button onClick={() => setShowRentangModal(false)} className="w-full bg-purple-700 text-white py-2.5 rounded-xl font-bold text-sm hover:bg-purple-800 transition">
              Simpan
            </button>
          </div>
        </Modal>

        {/* Grid Kalender */}
        {months.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {months.map(ym => {
              const [y2, m2] = ym.split('-').map(Number);
              const { days, startDow } = getDaysInMonth(ym);
              const dow0 = startDow === 0 ? 7 : startDow; // 1=Sen ... 7=Min
              const blanks = dow0 - 1;
              return (
                <div key={ym} className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                  <div className="bg-purple-700 text-white text-center py-1.5 font-black text-xs">
                    {NAMA_BULAN[m2-1]} {y2}
                  </div>
                  <div className="p-1.5">
                    <div className="grid grid-cols-7 mb-0.5">
                      {['S','S','R','K','J','S','M'].map((d,i) => (
                        <div key={i} className="text-center text-[9px] font-bold text-slate-400 py-0.5">{d}</div>
                      ))}
                    </div>
                    <div className="grid grid-cols-7 gap-px">
                      {Array(blanks).fill(null).map((_,i) => <div key={'b'+i}></div>)}
                      {days.map(date => {
                        const dt    = new Date(date + 'T00:00:00');
                        const dow   = dt.getDay(); // 0=Sun
                        const inRange = awal && akhir && date >= awal && date <= akhir;
                        const isMinggu = dow === 0;
                        const isMerah  = !!hariMerah[date];
                        const isFak    = !!hariFakultatif[date];
                        let bg = 'bg-slate-100 text-slate-300 cursor-default';
                        if (inRange) {
                          if (isMinggu)   bg = 'bg-blue-100 text-blue-500 cursor-default';
                          else if (isMerah) bg = 'bg-red-500 text-white cursor-pointer hover:bg-red-600';
                          else if (isFak)   bg = 'bg-amber-400 text-white cursor-pointer hover:bg-amber-500';
                          else              bg = 'bg-emerald-100 text-emerald-700 cursor-pointer hover:bg-emerald-200';
                        }
                        const isSelected = selectedDate === date;
                        return (
                          <button key={date}
                            onClick={() => inRange && !isMinggu && handleClickDate(date)}
                            className={`relative w-full aspect-square rounded text-[9px] font-bold flex flex-col items-center justify-center transition-all
                              ${bg} ${isSelected ? 'ring-1 ring-purple-500 ring-offset-0' : ''}
                            `}
                            title={hariMerah[date] || hariFakultatif[date] || ''}
                          >
                            {dt.getDate()}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Rekap horizontal + Legenda warna — di bawah kalender */}
        {rekapKalender && months.length > 0 && (
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            {/* Legend warna */}
            <div className="border-t border-slate-100 px-4 py-2 flex flex-wrap gap-x-4 gap-y-1.5 bg-slate-50">
              {[
                { dot:'bg-emerald-100 border border-emerald-300', txt:'Hari Efektif' },
                { dot:'bg-red-500',    txt:'Hari Merah / Libur' },
                { dot:'bg-amber-400',  txt:'Efektif Fakultatif' },
                { dot:'bg-blue-100 border border-blue-300',  txt:'Hari Minggu' },
                { dot:'bg-slate-100 border border-slate-300', txt:'Luar Rentang' },
              ].map(l => (
                <div key={l.txt} className="flex items-center gap-1.5">
                  <span className={`w-3 h-3 rounded-sm shrink-0 ${l.dot}`}></span>
                  <span className="text-[10px] text-slate-600 font-medium">{l.txt}</span>
                </div>
              ))}
            </div>
            {/* Rekap teks kecil */}
            <div className="border-t border-slate-100 px-4 py-2 bg-white flex flex-wrap gap-x-5 gap-y-1">
              <span className="text-[10px] text-slate-500">Hari Efektif {ctx.activeSemester} {ctx.activeTahun} = <b className="text-emerald-700">{rekapKalender.efektif} hari</b></span>
              <span className="text-[10px] text-slate-500">Hari Merah = <b className="text-red-600">{rekapKalender.merah} hari</b></span>
              <span className="text-[10px] text-slate-500">Hari Minggu = <b className="text-blue-600">{rekapKalender.minggu} hari</b></span>
              <span className="text-[10px] text-slate-500">Efektif Fakultatif = <b className="text-amber-600">{rekapKalender.fakultatif} hari</b></span>
              <span className="text-[10px] text-slate-500">Total = <b className="text-slate-700">{rekapKalender.total} hari</b></span>
            </div>
          </div>
        )}

        {!awal || !akhir ? (
          <div className="text-center py-12 text-slate-400 font-medium">
            Atur rentang semester di atas untuk menampilkan kalender akademik.
          </div>
        ) : null}

        {/* Modal tandai tanggal */}
        {selectedDate && (
          <div className="fixed inset-0 z-[9998] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setSelectedDate(null)}></div>
            <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6 animate-fade-in">
              <h3 className="font-black text-slate-800 mb-1">Tandai Tanggal</h3>
              <p className="text-sm text-slate-500 mb-4">
                {new Date(selectedDate+'T00:00:00').toLocaleDateString('id-ID',{weekday:'long',day:'numeric',month:'long',year:'numeric'})}
              </p>
              <div className="mb-3">
                <label className="block text-xs font-bold text-slate-500 mb-1">Jenis</label>
                <div className="flex gap-2">
                  {[{v:'merah',label:'🔴 Hari Merah / Libur'},{v:'fakultatif',label:'🟡 Efektif Fakultatif'}].map(t => (
                    <button key={t.v} onClick={() => setTipeInput(t.v)}
                      className={`flex-1 py-2 rounded-xl text-xs font-bold border transition-all ${tipeInput===t.v ? 'bg-purple-700 text-white border-purple-700' : 'bg-slate-50 text-slate-600 border-slate-200'}`}>
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="mb-4">
                <label className="block text-xs font-bold text-slate-500 mb-1">Keterangan</label>
                <input type="text" value={labelInput} onChange={e => setLabelInput(e.target.value)}
                  placeholder="cth: Hari Raya Idul Fitri / Penilaian Akhir Semester"
                  className="w-full border border-slate-200 bg-slate-50 rounded-xl p-2.5 text-sm outline-none focus:ring-2 focus:ring-purple-400" />
              </div>
              <div className="flex gap-2">
                {(hariMerah[selectedDate] || hariFakultatif[selectedDate]) && (
                  <button onClick={handleHapusDate}
                    className="flex-1 py-2.5 rounded-xl border border-red-200 text-red-500 text-sm font-bold hover:bg-red-50">
                    Hapus Penanda
                  </button>
                )}
                <button onClick={handleSaveDate}
                  className="flex-1 py-2.5 rounded-xl bg-purple-700 text-white text-sm font-bold hover:bg-purple-800">
                  Simpan
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Tombol PDF Kalender */}
        {awal && akhir && (
          <div className="flex justify-end">
            <button onClick={handleCetakKalenderPDF}
              className="flex items-center gap-1.5 bg-purple-700 text-white px-4 py-2 rounded-xl text-sm font-bold hover:bg-purple-800 shadow-md shadow-purple-200">
              ⬇ PDF
            </button>
          </div>
        )}
      </div>
    );
  };

  // ─────────────────────────────────────────────────────────────
  // RENDER JADWAL
  // ─────────────────────────────────────────────────────────────
  const HARI_COLORS = {
    Senin:  { bg:'bg-blue-500',   light:'bg-blue-50',   border:'border-blue-200',   text:'text-blue-700',   badge:'bg-blue-100 text-blue-700' },
    Selasa: { bg:'bg-violet-500', light:'bg-violet-50', border:'border-violet-200', text:'text-violet-700', badge:'bg-violet-100 text-violet-700' },
    Rabu:   { bg:'bg-emerald-500',light:'bg-emerald-50',border:'border-emerald-200',text:'text-emerald-700',badge:'bg-emerald-100 text-emerald-700' },
    Kamis:  { bg:'bg-amber-500',  light:'bg-amber-50',  border:'border-amber-200',  text:'text-amber-700',  badge:'bg-amber-100 text-amber-700' },
    Jumat:  { bg:'bg-rose-500',   light:'bg-rose-50',   border:'border-rose-200',   text:'text-rose-700',   badge:'bg-rose-100 text-rose-700' },
    Sabtu:  { bg:'bg-teal-500',   light:'bg-teal-50',   border:'border-teal-200',   text:'text-teal-700',   badge:'bg-teal-100 text-teal-700' },
  };

  const renderJadwal = () => (
    <div className="space-y-4">
      {/* Tab Hari */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {/* Tab Header */}
        <div className="flex overflow-x-auto border-b border-slate-100">
          {HARI_LIST.map(h => {
            const col = HARI_COLORS[h];
            const active = activeHari === h;
            return (
              <button key={h} onClick={() => setActiveHari(h)}
                className={`px-5 py-3 text-sm font-bold shrink-0 transition-all border-b-2 flex items-center gap-1.5 ${
                  active ? `border-current ${col.text} bg-white` : 'border-transparent text-slate-400 hover:text-slate-600'
                }`}>
                <span className={`w-2 h-2 rounded-full ${active ? col.bg : 'bg-slate-200'}`}></span>
                {h}
                {(jadwal[h]||[]).length > 0 && (
                  <span className={`text-xs px-1.5 py-0.5 rounded-full font-bold ${active ? col.badge : 'bg-slate-100 text-slate-400'}`}>
                    {jadwal[h].length}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="p-4 space-y-3">
          <div className="flex justify-between items-center">
            <div className="text-xs text-slate-400 font-medium">
              {(jadwal[activeHari]||[]).length} sesi · {(jadwal[activeHari]||[]).reduce((a,s) => a + (parseInt(s.jp)||0), 0)} JP
            </div>
            <div className="flex items-center gap-2 flex-wrap justify-end">
              <button onClick={openSalinModal}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-purple-700 bg-purple-50 border border-purple-200 hover:bg-purple-100 transition-all">
                📋 Salin Data
              </button>
              <button onClick={openAddSesi}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-white transition-all ${HARI_COLORS[activeHari].bg} hover:opacity-90 shadow-sm`}>
                + Tambah Sesi {activeHari}
              </button>
            </div>
          </div>

          {/* Tabel Sesi — bersih, tanpa inline edit */}
          {(jadwal[activeHari]||[]).length === 0 ? (
            <div className="text-center py-10 text-slate-300">
              <div className="text-4xl mb-2">📭</div>
              <p className="text-sm font-medium">Belum ada sesi untuk hari {activeHari}</p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-100">
              <table className="w-full text-xs">
                <thead>
                  <tr className={`${HARI_COLORS[activeHari].bg} text-white`}>
                    <th className="px-3 py-2.5 text-center w-8 font-bold">No</th>
                    <th className="px-3 py-2.5 text-left font-bold">Mulai</th>
                    <th className="px-3 py-2.5 text-left font-bold">Selesai</th>
                    <th className="px-3 py-2.5 text-left font-bold">Mata Pelajaran</th>
                    <th className="px-3 py-2.5 text-center w-14 font-bold">JP</th>
                    <th className="px-3 py-2.5 text-left font-bold">Guru / Pengajar</th>
                    <th className="px-3 py-2.5 text-center w-16 font-bold">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50">
                  {(jadwal[activeHari]||[]).map((sesi, idx) => (
                    <tr key={idx} className={`${idx%2===0 ? 'bg-white' : HARI_COLORS[activeHari].light} hover:brightness-95 transition-all`}>
                      <td className="px-3 py-2.5 text-center font-black text-slate-400">{idx+1}</td>
                      <td className="px-3 py-2.5 font-semibold text-slate-700">{sesi.jamMulai}</td>
                      <td className="px-3 py-2.5 font-semibold text-slate-700">{sesi.jamSelesai}</td>
                      <td className="px-3 py-2.5">
                        <span className={`font-bold ${HARI_COLORS[activeHari].text}`}>{sesi.mapel||<span className="text-slate-300 italic">—</span>}</span>
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        <span className={`font-black text-sm px-2 py-0.5 rounded-lg ${HARI_COLORS[activeHari].badge}`}>{sesi.jp||'—'}</span>
                      </td>
                      <td className="px-3 py-2.5 text-slate-500">{sesi.guru||<span className="italic text-slate-300">—</span>}</td>
                      <td className="px-3 py-2.5 text-center">
                        <div className="flex justify-center gap-1">
                          <button onClick={() => openEditSesi(idx)}
                            className="w-6 h-6 rounded-md bg-slate-100 hover:bg-purple-100 text-slate-400 hover:text-purple-700 flex items-center justify-center text-xs font-bold transition-all" title="Edit">✏</button>
                          <button onClick={() => deleteSesi(idx)}
                            className="w-6 h-6 rounded-md bg-slate-100 hover:bg-red-100 text-slate-400 hover:text-red-500 flex items-center justify-center text-xs transition-all" title="Hapus">✕</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

        </div>
      </div>

      {/* Rekap Jadwal Mingguan — grid 3×2 card */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
          <h3 className="font-black text-slate-700 text-sm flex items-center gap-2">
            <span className="w-6 h-6 rounded-lg bg-purple-100 text-purple-700 flex items-center justify-center text-xs">📋</span>
            Rekap Jadwal Mingguan
          </h3>
          <span className="text-xs text-slate-400">
            {HARI_LIST.reduce((a,h)=>a+(jadwal[h]||[]).reduce((b,s)=>b+(parseInt(s.jp)||0),0),0)} JP/minggu
          </span>
        </div>
        <div className="p-4 grid grid-cols-3 gap-3">
          {HARI_LIST.map(h => {
            const col = HARI_COLORS[h];
            const sesis = jadwal[h] || [];
            const totalJP = sesis.reduce((a,s) => a+(parseInt(s.jp)||0), 0);
            return (
              <div key={h} className={`rounded-xl border ${col.border} overflow-hidden`}>
                {/* Header */}
                <div className={`${col.bg} text-white px-3 py-2 flex items-center justify-between`}>
                  <span className="font-black text-xs">{h}</span>
                  <span className="text-[10px] bg-white/20 px-1.5 py-0.5 rounded-full font-bold">{totalJP}JP</span>
                </div>
                {/* Isi sesi */}
                <div className={`p-2 space-y-1 min-h-[60px] ${col.light}`}>
                  {sesis.length === 0
                    ? <p className="text-[10px] text-slate-300 italic text-center py-2">Kosong</p>
                    : sesis.map((s,i) => (
                        <div key={i} className="flex items-start gap-1">
                          <span className={`w-1 h-1 rounded-full mt-1.5 shrink-0 ${col.bg.replace('bg-','bg-')}`}></span>
                          <div>
                            <p className={`text-[10px] font-bold leading-tight ${col.text}`}>{s.mapel||'—'}</p>
                            <p className="text-[9px] text-slate-400">{s.jamMulai}–{s.jamSelesai} · {s.jp||'?'}JP</p>
                          </div>
                        </div>
                      ))
                  }
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Tombol PDF Jadwal */}
      <div className="flex justify-end">
        <button onClick={handleCetakJadwalPDF}
          className="flex items-center gap-1.5 bg-purple-700 text-white px-4 py-2 rounded-xl text-sm font-bold hover:bg-purple-800 shadow-md shadow-purple-200">
          ⬇ PDF
        </button>
      </div>
    </div>
  );

  // ─────────────────────────────────────────────────────────────
  // MAIN RENDER
  // ─────────────────────────────────────────────────────────────
  return (
    <div className="space-y-4 max-w-6xl mx-auto animate-fade-in">
      {/* Header */}
      <div className="rounded-2xl p-3 md:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2" style={{background:'linear-gradient(135deg,#5b21b6 0%,#6d28d9 55%,#4338ca 100%)'}}>
          <div>
            <h2 className="text-base font-black text-white">🗓️ Kalender & Jadwal Akademik</h2>
            <p className="text-purple-200 text-xs mt-0.5">{ctx.activeSemester} · {ctx.activeTahun} · {ctx.loggedInKelas}</p>
          </div>
          <div className="flex items-center gap-2">
            {activeMenu === 'kalender' && (
              <button onClick={() => setShowRentangModal(true)}
                className="flex items-center gap-1 bg-white/20 border border-white/30 text-white px-2.5 py-1.5 rounded-xl font-bold text-xs hover:bg-white/30 transition">
                ⚙ Rentang
              </button>
            )}
            <div className="flex gap-1 bg-white/20 p-1 rounded-xl">
              {[{id:'kalender',label:'📅 Kalender'},{id:'jadwal',label:'📚 Jadwal'}].map(tab => (
                <button key={tab.id} onClick={() => setActiveMenu(tab.id)}
                  className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all ${
                    activeMenu===tab.id ? 'bg-white text-purple-800 shadow-sm' : 'text-white/70 hover:text-white'
                  }`}>{tab.label}</button>
              ))}
            </div>
          </div>
      </div>

      {loading ? (
        <div className="text-center py-12 text-slate-400 font-medium">Memuat data...</div>
      ) : (
        <>
          {activeMenu === 'kalender' && renderKalender()}
          {activeMenu === 'jadwal'   && renderJadwal()}
        </>
      )}

      {/* Modal Salin Data Jadwal — di luar renderJadwal agar tidak re-mount */}
      {salinModal && (() => {
        const totalSaatIni = HARI_LIST.reduce((a, h) => a + (jadwal[h] || []).length, 0);
        const sumberSama = `${salinSemester}${salinTahun}`.replace(/[^a-zA-Z0-9]/g,'') === (semKey || 'default');
        return (
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => !salinLoading && setSalinModal(false)}></div>
            <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 animate-fade-in">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="font-black text-slate-800">Salin Data Jadwal</h3>
                  <p className="text-xs font-bold mt-0.5 text-purple-700">Tujuan: Semester {ctx.activeSemester} · {ctx.activeTahun}</p>
                </div>
                <button onClick={() => !salinLoading && setSalinModal(false)} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100">✕</button>
              </div>
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-500 mb-1">Dari Tahun Ajaran</label>
                    <select value={salinTahun} onChange={e => setSalinTahun(e.target.value)}
                      className="w-full border border-slate-200 bg-slate-50 rounded-xl p-2.5 text-sm font-bold outline-none focus:ring-2 focus:ring-purple-400">
                      {!TAHUN_OPTIONS.includes(ctx.activeTahun) && <option value={ctx.activeTahun}>{ctx.activeTahun}</option>}
                      {TAHUN_OPTIONS.map(t => <option key={t} value={t}>{t}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 mb-1">Semester</label>
                    <select value={salinSemester} onChange={e => setSalinSemester(e.target.value)}
                      className="w-full border border-slate-200 bg-slate-50 rounded-xl p-2.5 text-sm font-bold outline-none focus:ring-2 focus:ring-purple-400">
                      <option value="Ganjil">Ganjil</option>
                      <option value="Genap">Genap</option>
                    </select>
                  </div>
                </div>
                {sumberSama && (
                  <p className="text-xs font-bold text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2">
                    Sumber sama dengan semester yang sedang aktif. Pilih tahun ajaran atau semester yang berbeda.
                  </p>
                )}
                {!sumberSama && totalSaatIni > 0 && (
                  <p className="text-xs font-bold text-amber-700 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2">
                    ⚠ Jadwal saat ini ({totalSaatIni} sesi) akan diganti dengan jadwal dari semester {salinSemester} {salinTahun}.
                  </p>
                )}
                <p className="text-[11px] text-slate-400">Seluruh sesi dari hari Senin–Sabtu akan disalin ke semester yang sedang aktif.</p>
              </div>
              <div className="flex gap-2 mt-6">
                <button onClick={() => setSalinModal(false)} disabled={salinLoading}
                  className="flex-1 py-2.5 rounded-xl border border-slate-200 text-slate-600 text-sm font-bold hover:bg-slate-50 disabled:opacity-50">
                  Batal
                </button>
                <button onClick={handleSalinJadwal} disabled={salinLoading || sumberSama}
                  className="flex-1 py-2.5 rounded-xl text-white text-sm font-bold transition-all bg-purple-700 hover:bg-purple-800 disabled:opacity-50">
                  {salinLoading ? 'Menyalin…' : '📋 Salin Jadwal'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}


      {/* Modal Tambah/Edit Sesi — di luar renderJadwal agar tidak re-mount */}
      {sesiModal && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setSesiModal(false)}></div>
          <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 animate-fade-in">
            <div className="flex items-center justify-between mb-5">
              <div>
                <h3 className="font-black text-slate-800">{sesiEditIdx !== null ? 'Edit Sesi' : 'Tambah Sesi'}</h3>
                <p className={`text-xs font-bold mt-0.5 ${HARI_COLORS[activeHari].text}`}>📅 {activeHari}</p>
              </div>
              <button onClick={() => setSesiModal(false)} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100">✕</button>
            </div>

            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-500 mb-1">Jam Mulai</label>
                  <input type="time" value={sesiForm.jamMulai}
                    onChange={e => setSesiForm(f => ({...f, jamMulai: e.target.value}))}
                    className="w-full border border-slate-200 bg-slate-50 rounded-xl p-2.5 text-sm outline-none focus:ring-2 focus:ring-purple-400" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 mb-1">Jam Selesai</label>
                  <input type="time" value={sesiForm.jamSelesai}
                    onChange={e => setSesiForm(f => ({...f, jamSelesai: e.target.value}))}
                    className="w-full border border-slate-200 bg-slate-50 rounded-xl p-2.5 text-sm outline-none focus:ring-2 focus:ring-purple-400" />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1">Mata Pelajaran</label>
                <select value={sesiForm.mapel}
                  onChange={e => setSesiForm(f => ({...f, mapel: e.target.value}))}
                  className="w-full border border-slate-200 bg-slate-50 rounded-xl p-2.5 text-sm outline-none focus:ring-2 focus:ring-purple-400">
                  <option value="">-- Pilih Mata Pelajaran --</option>
                  {mapelOptionsJadwal.map(m => <option key={m} value={m}>{m}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-500 mb-1">Jumlah JP</label>
                  <input type="number" min="1" max="12" value={sesiForm.jp}
                    onChange={e => setSesiForm(f => ({...f, jp: e.target.value}))}
                    className="w-full border border-slate-200 bg-slate-50 rounded-xl p-2.5 text-sm outline-none focus:ring-2 focus:ring-purple-400" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 mb-1">Guru / Pengajar</label>
                  <input type="text" value={sesiForm.guru}
                    onChange={e => setSesiForm(f => ({...f, guru: e.target.value}))}
                    placeholder="Nama guru"
                    className="w-full border border-slate-200 bg-slate-50 rounded-xl p-2.5 text-sm outline-none focus:ring-2 focus:ring-purple-400" />
                </div>
              </div>
            </div>

            <div className="flex gap-2 mt-6">
              <button onClick={() => setSesiModal(false)}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 text-slate-600 text-sm font-bold hover:bg-slate-50">
                Batal
              </button>
              <button onClick={handleSaveSesiModal}
                className={`flex-1 py-2.5 rounded-xl text-white text-sm font-bold transition-all ${HARI_COLORS[activeHari].bg} hover:opacity-90`}>
                {sesiEditIdx !== null ? '✓ Perbarui' : '+ Simpan Sesi'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ==========================================
// LIVE CLOCK COMPONENT
// ==========================================
const LiveClock = () => {
  const [time, setTime] = React.useState(new Date());
  React.useEffect(() => {
    const timer = setInterval(() => setTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);
  const h = time.getHours().toString().padStart(2,'0');
  const m = time.getMinutes().toString().padStart(2,'0');
  return <p className="text-base font-black text-purple-700 leading-none">{h}:{m}</p>;
};

// ==========================================
// ADMIN: Cetak Rapor & Buku Induk per kelas (memakai tampilan yang sama dengan menu guru)
// ==========================================
const AdminCetakPanel = ({ showToast, settings, aktif }) => {
  const [kelas, setKelas] = useState(KELAS_OPTIONS[0]);
  const [tahun, setTahun] = useState((aktif && aktif.tahun) || TAHUN_OPTIONS[0]);
  const [semester, setSemester] = useState((aktif && aktif.semester) || 'Ganjil');
  const awalRef = React.useRef(!!(aktif && aktif.tahun));
  useEffect(() => { if (aktif && aktif.tahun && !awalRef.current) { awalRef.current = true; setTahun(aktif.tahun); setSemester(aktif.semester || 'Ganjil'); } }, [aktif]);
  const [students, setStudents] = useState([]);
  const [gradesAll, setGradesAll] = useState([]);
  const [attAll, setAttAll] = useState([]);
  const [profileBase, setProfileBase] = useState({});
  const [kepsek, setKepsek] = useState({});
  const [guruAdm, setGuruAdm] = useState({});
  const dbId = dbIdOf(kelas);
  const tahunKey = tahun.replace('/', '_');

  useEffect(() => {
    setStudents([]); setGradesAll([]); setAttAll([]);
    const col = (nm, setter) => onSnapshot(query(collection(db, 'users', dbId, nm), where('tahun', '==', tahun)),
      snap => setter(snap.docs.map(d => ({ id: d.id, ...d.data() }))), () => {});
    const unsubs = [
      col('students', setStudents), col('grades', setGradesAll), col('attendance', setAttAll),
      onSnapshot(doc(db, 'users', dbId, 'data', `profile_${tahunKey}`), snap => setProfileBase(snap.exists() ? snap.data() : {}), () => {}),
      onSnapshot(doc(db, 'users', ADMIN_DB_ID, 'data', `kepsek_${tahunKey}`), snap => setKepsek(snap.exists() ? snap.data() : {}), () => {}),
      onSnapshot(doc(db, 'users', ADMIN_DB_ID, 'data', `guru_${tahunKey}`), snap => setGuruAdm(snap.exists() ? snap.data() : {}), () => {}),
    ];
    return () => unsubs.forEach(u => u());
  }, [dbId, tahun]);

  const profile = mergeGuruAdmin(mergeKepsekGuru(profileBase, kepsek), guruAdm[dbId], semester);
  const classStudents = students.filter(s => s.tahun === tahun).sort((a, b) => a.nama.localeCompare(b.nama));
  const ctx = { dbId, loggedInKelas: kelas, activeTahun: tahun, activeSemester: semester };
  const selCls = "bg-slate-50 border border-slate-200 p-2.5 rounded-xl text-sm font-bold outline-none";

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4 space-y-3">
        <h3 className="font-black text-slate-800">Cetak Rapor &amp; Buku Induk</h3>
        <p className="text-[11px] text-slate-500">Pilih kelas, tahun ajaran, dan semester. Tampilan dan hasil cetak sama dengan menu Rapor dan Buku Induk milik guru kelas.</p>
        <div className="flex flex-wrap gap-3">
          <div><label className="block text-xs font-bold text-slate-500 mb-1">Kelas</label>
            <select value={kelas} onChange={e => setKelas(e.target.value)} className={selCls}>{KELAS_OPTIONS.map(k => <option key={k} value={k}>{k}</option>)}</select></div>
          <div><label className="block text-xs font-bold text-slate-500 mb-1">Tahun Ajaran</label>
            <select value={tahun} onChange={e => setTahun(e.target.value)} className={selCls}>{[...new Set([tahun, ...TAHUN_OPTIONS])].map(t => <option key={t} value={t}>{t}</option>)}</select></div>
          <div><label className="block text-xs font-bold text-slate-500 mb-1">Semester</label>
            <select value={semester} onChange={e => setSemester(e.target.value)} className={selCls}><option value="Ganjil">Ganjil</option><option value="Genap">Genap</option></select></div>
        </div>
      </div>
      <BukuIndukSection key={`${dbId}|${tahun}|${semester}`}
        students={classStudents}
        grades={gradesAll.filter(g => g.semester === semester)}
        attendance={attAll.filter(a => a.semester === semester)}
        gradesTahun={gradesAll} attendanceTahun={attAll}
        ctx={ctx} showToast={showToast} profile={profile} settings={settings} />
    </div>
  );
};

// ==========================================
// PORTAL ADMIN (masuk: klik logo di layar login 5x, lalu password admin)
// Tidak ada pengaturan kelas/rombel — daftar kelas tetap Kelas 1–6.
// ==========================================
const AdminPortal = ({ onLogout }) => {
  const [tab, setTab] = useState('sekolah');
  const [toasts, setToasts] = useState([]);
  const showToast = useCallback((message, type = 'success') => {
    const id = generateId();
    setToasts(prev => [...prev, { id, message, type }]);
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 3000);
  }, []);
  const inputCls = "w-full bg-slate-50 border border-slate-200 p-2.5 rounded-xl text-sm outline-none focus:ring-2 focus:ring-purple-500";
  const lbl = "block text-xs font-bold text-slate-500 mb-1";

  // ---------- Identitas Sekolah ----------
  const [sekolahForm, setSekolahForm] = useState(SEKOLAH_EMPTY);
  useEffect(() => onSnapshot(doc(db, 'users', ADMIN_DB_ID, 'data', 'sekolah'),
    snap => setSekolahForm({ ...SEKOLAH_EMPTY, ...(snap.exists() ? snap.data() : {}) })), []);

  const handleLogo = async (field, e) => {
    const f = e.target.files[0]; if (!f) return;
    try { const url = await resizeLogo(f); setSekolahForm(p => ({ ...p, [field]: url })); }
    catch (err) { showToast('Gagal memproses logo', 'error'); }
    e.target.value = '';
  };
  const saveSekolah = async () => {
    if (!sekolahForm.namaSekolah.trim()) return showToast('Nama sekolah wajib diisi', 'error');
    try {
      await setDoc(doc(db, 'users', ADMIN_DB_ID, 'data', 'sekolah'), sekolahForm, { merge: true });
      localStorage.setItem('sg_schoolName', sekolahForm.namaSekolah);
      localStorage.setItem('appLogoSekolah', sekolahForm.logoUrl || '');
      showToast('Identitas sekolah tersimpan');
    } catch (err) { showToast('Gagal menyimpan', 'error'); }
  };
  const importSekolah = async () => {
    try {
      let src = {};
      for (const nm of KELAS_OPTIONS) {
        const s = await getDoc(doc(db, 'users', dbIdOf(nm), 'data', 'settings'));
        if (s.exists() && s.data().namaSekolah) { src = s.data(); break; }
      }
      if (!src.namaSekolah) {
        const k = await getDoc(doc(db, 'users', KEPSEK_DB_ID, 'data', 'settings'));
        if (k.exists()) src = k.data();
      }
      if (!src.namaSekolah && !src.logoUrl) return showToast('Belum ada data lama yang bisa diambil', 'error');
      setSekolahForm(p => ({ ...p, namaSekolah: p.namaSekolah || src.namaSekolah || '', kotaTandatangan: p.kotaTandatangan || src.kotaTandatangan || '', logoUrl: p.logoUrl || src.logoUrl || '' }));
      showToast('Data lama diambil. Periksa lalu klik Simpan.');
    } catch (err) { showToast('Gagal mengambil data', 'error'); }
  };

  // ---------- Kepala Sekolah (per tahun ajaran) ----------
  const [tahun, setTahun] = useState(TAHUN_OPTIONS[0]);
  const [tahunCustom, setTahunCustom] = useState('');
  const tahunKey = tahun.replace('/', '_');
  const [semester, setSemester] = useState('Ganjil');
  const [aktif, setAktif] = useState(null);
  const aktifAwalRef = React.useRef(false);
  useEffect(() => onSnapshot(doc(db, 'users', ADMIN_DB_ID, 'data', 'aktif'), snap => {
    const d = snap.exists() ? snap.data() : null;
    setAktif(d);
    if (d && d.tahun && !aktifAwalRef.current) { aktifAwalRef.current = true; setTahun(d.tahun); setSemester(d.semester || 'Ganjil'); }
  }), []);
  const tetapkanAktif = async () => {
    try {
      await setDoc(doc(db, 'users', ADMIN_DB_ID, 'data', 'aktif'), { tahun, semester }, { merge: true });
      showToast(`Aktif: ${tahun} · ${semester}. Guru & Kepala Sekolah otomatis memakainya saat login.`);
    } catch (err) { showToast('Gagal menyimpan', 'error'); }
  };
  const [kepsekForm, setKepsekForm] = useState({ nama: '', nip: '' });
  useEffect(() => onSnapshot(doc(db, 'users', ADMIN_DB_ID, 'data', `kepsek_${tahunKey}`),
    snap => setKepsekForm({ nama: '', nip: '', ...(snap.exists() ? snap.data() : {}) })), [tahunKey]);
  const saveKepsek = async () => {
    try {
      await setDoc(doc(db, 'users', ADMIN_DB_ID, 'data', `kepsek_${tahunKey}`), { nama: kepsekForm.nama || '', nip: kepsekForm.nip || '' }, { merge: true });
      showToast(`Data kepala sekolah ${tahun} tersimpan`);
    } catch (err) { showToast('Gagal menyimpan', 'error'); }
  };
  const importKepsek = async () => {
    try {
      for (const nm of KELAS_OPTIONS) {
        const s = await getDoc(doc(db, 'users', dbIdOf(nm), 'data', `profile_${tahunKey}`));
        if (s.exists() && s.data().namaKepalaSekolah) {
          setKepsekForm({ nama: s.data().namaKepalaSekolah || '', nip: s.data().nipKepalaSekolah || '' });
          return showToast('Data lama diambil. Periksa lalu klik Simpan.');
        }
      }
      showToast(`Belum ada data kepala sekolah lama untuk ${tahun}`, 'error');
    } catch (err) { showToast('Gagal mengambil data', 'error'); }
  };
  const pakaiTahunCustom = () => {
    const v = tahunCustom.trim();
    if (!/^\d{4}\/\d{4}$/.test(v)) return showToast('Format tahun: 2031/2032', 'error');
    setTahun(v); setTahunCustom('');
  };

  // ---------- Mapel per kelas (daftar & urutan di Rekap Nilai, rapor, Buku Induk) ----------
  const [mkKelas, setMkKelas] = useState(KELAS_OPTIONS[0]);
  const [mkDraft, setMkDraft] = useState({});
  const [mkSalin, setMkSalin] = useState([]);
  useEffect(() => onSnapshot(doc(db, 'users', ADMIN_DB_ID, 'data', 'mapelKelas'), snap => setMkDraft(snap.exists() ? (snap.data().kelas || {}) : {})), []);
  const semuaMapel = [...BUKU_INDUK_MAPEL, { key: KODING_KEY, label: KODING_KEY }];
  const mkAktifKeys = (k) => (mkDraft[k] && mkDraft[k].length ? mkDraft[k] : mapelStandarKeys(k));
  const mkSet = (k, arr) => setMkDraft(prev => ({ ...prev, [k]: arr }));
  const mkToggle = (key) => { const cur = mkAktifKeys(mkKelas); mkSet(mkKelas, cur.includes(key) ? cur.filter(x => x !== key) : [...cur, key]); };
  const mkGeser = (key, dir) => {
    const cur = [...mkAktifKeys(mkKelas)]; const i = cur.indexOf(key); const j = i + dir;
    if (i < 0 || j < 0 || j >= cur.length) return;
    [cur[i], cur[j]] = [cur[j], cur[i]]; mkSet(mkKelas, cur);
  };
  const mkReset = () => setMkDraft(prev => { const n = { ...prev }; delete n[mkKelas]; return n; });
  const mkSalinKe = () => {
    if (!mkSalin.length) return showToast('Pilih kelas tujuan dulu', 'error');
    const cur = mkAktifKeys(mkKelas);
    setMkDraft(prev => { const n = { ...prev }; mkSalin.forEach(k => { n[k] = [...cur]; }); return n; });
    showToast(`Pengaturan ${mkKelas} disalin ke ${mkSalin.join(', ')}. Klik Simpan.`);
    setMkSalin([]);
  };
  const simpanMapelKelas = async () => {
    try {
      const out = {}; KELAS_OPTIONS.forEach(k => { out[k] = mkAktifKeys(k); });
      await setDoc(doc(db, 'users', ADMIN_DB_ID, 'data', 'mapelKelas'), { kelas: out });
      showToast('Mapel per kelas tersimpan');
    } catch (err) { showToast('Gagal menyimpan', 'error'); }
  };

  // ---------- Guru (nama, NIP, guru pengganti Genap, reset password) ----------
  const [guruDraft, setGuruDraft] = useState({});
  const [resetId, setResetId] = useState(null);
  const [resetPw, setResetPw] = useState('');
  const [hapusFoto, setHapusFoto] = useState(true);
  useEffect(() => onSnapshot(doc(db, 'users', ADMIN_DB_ID, 'data', `guru_${tahunKey}`),
    snap => setGuruDraft(snap.exists() ? snap.data() : {})), [tahunKey]);
  const ubahGuru = (id, field, val) => setGuruDraft(prev => ({ ...prev, [id]: { ...(prev[id] || {}), [field]: val } }));
  const simpanGuru = async () => {
    try {
      await setDoc(doc(db, 'users', ADMIN_DB_ID, 'data', `guru_${tahunKey}`), guruDraft);
      showToast(`Data guru ${tahun} tersimpan`);
    } catch (err) { showToast('Gagal menyimpan', 'error'); }
  };
  const importGuru = async () => {
    try {
      const baru = { ...guruDraft }; let n = 0;
      for (const a of GURU_AKUN) {
        const sn = await getDoc(doc(db, 'users', a.id, 'data', `profile_${tahunKey}`));
        if (sn.exists() && (sn.data().nama || sn.data().nip)) {
          const cur = baru[a.id] || {};
          baru[a.id] = { ...cur, nama: cur.nama || sn.data().nama || '', nip: cur.nip || sn.data().nip || '' };
          n++;
        }
      }
      setGuruDraft(baru);
      showToast(n ? `${n} akun terisi dari data lama. Periksa lalu klik Simpan.` : `Belum ada data guru lama untuk ${tahun}`, n ? 'success' : 'error');
    } catch (err) { showToast('Gagal mengambil data', 'error'); }
  };
  const resetPasswordGuru = async (a) => {
    const pass = resetPw.trim() || a.passBawaan;
    if (pass.length < 4) return showToast('Password minimal 4 karakter', 'error');
    try {
      await setDoc(doc(db, 'users', a.id, 'data', 'settings'), { password: pass }, { merge: true });
      if (hapusFoto) await setDoc(doc(db, 'users', a.id, 'data', `profile_${tahunKey}`), { foto: '' }, { merge: true });
      showToast(`Password ${a.nama} direset ke "${pass}"`);
      setResetId(null); setResetPw('');
    } catch (err) { showToast('Gagal mereset password', 'error'); }
  };

  // ---------- Akun Admin ----------
  const [pw, setPw] = useState({ lama: '', baru: '', konfirmasi: '' });
  const gantiPassword = async (e) => {
    e.preventDefault();
    try {
      const ref = doc(db, 'users', ADMIN_DB_ID, 'data', 'settings');
      const snap = await getDoc(ref);
      const current = (snap.exists() && snap.data().password) || ADMIN_DEFAULT_PASSWORD;
      if (pw.lama !== current) return showToast('Password lama salah', 'error');
      if (!pw.baru || pw.baru.length < 4) return showToast('Password baru minimal 4 karakter', 'error');
      if (pw.baru !== pw.konfirmasi) return showToast('Konfirmasi password tidak cocok', 'error');
      await setDoc(ref, { password: pw.baru }, { merge: true });
      setPw({ lama: '', baru: '', konfirmasi: '' });
      showToast('Password Admin berhasil diubah');
    } catch (err) { showToast('Gagal mengubah password', 'error'); }
  };

  const tabs = [
    { id: 'sekolah', label: '🏫 Identitas Sekolah' },
    { id: 'mapelkelas', label: '📋 Mapel per Kelas' },
    { id: 'kepsek', label: '👤 Kepala Sekolah' },
    { id: 'guru', label: '👩‍🏫 Guru' },
    { id: 'cetak', label: '🖨 Cetak Rapor & Buku Induk' },
    { id: 'akun', label: '🔒 Akun Admin' },
  ];
  const logoBox = (field, label, hint) => (
    <div className="flex items-center gap-4">
      <div className="w-16 h-16 rounded-xl bg-slate-100 border border-slate-200 overflow-hidden flex items-center justify-center shrink-0">
        {sekolahForm[field] ? <img src={sekolahForm[field]} alt={label} className="w-full h-full object-contain" /> : <BookOpen className="text-slate-300" />}
      </div>
      <div className="space-y-1">
        <p className="text-xs font-bold text-slate-600">{label}</p>
        <p className="text-[11px] text-slate-400">{hint}</p>
        <div className="flex items-center gap-2">
          <label className="bg-white border border-slate-200 text-slate-600 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer hover:bg-slate-50">
            Upload<input type="file" accept="image/*" className="hidden" onChange={e => handleLogo(field, e)} />
          </label>
          {sekolahForm[field] && <button onClick={() => setSekolahForm(p => ({ ...p, [field]: '' }))} className="text-xs font-bold text-red-500">Hapus</button>}
        </div>
      </div>
    </div>
  );

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-slate-50 pb-10">
        <div className="fixed top-3 right-3 z-[9999] space-y-2">
          {toasts.map(t => (
            <div key={t.id} className={`px-4 py-2.5 rounded-xl text-sm font-bold shadow-lg text-white ${t.type === 'error' ? 'bg-red-500' : 'bg-emerald-600'}`}>{t.message}</div>
          ))}
        </div>

        <div className="px-4 py-3 flex items-center justify-between" style={{ background: 'linear-gradient(135deg,#1e0533 0%,#3b0764 55%,#4c1d95 100%)' }}>
          <div>
            <h1 className="text-white font-black text-base">SIAP GURU — Admin</h1>
            <p className="text-purple-200 text-xs">Identitas sekolah, logo kop, dan kepala sekolah</p>
          </div>
          <button onClick={onLogout} className="flex items-center gap-1.5 bg-white/15 border border-white/25 text-white px-3 py-1.5 rounded-xl text-xs font-bold hover:bg-white/25 transition">
            <LogOut size={14} /> Keluar
          </button>
        </div>

        <div className="max-w-3xl mx-auto px-4 mt-4 space-y-4">
          <div className="flex flex-wrap gap-1.5 bg-white border border-slate-200 rounded-2xl p-1.5 shadow-sm">
            {tabs.map(t => (
              <button key={t.id} onClick={() => setTab(t.id)}
                className={`px-3 py-2 rounded-xl text-xs font-bold transition ${tab === t.id ? 'bg-purple-700 text-white shadow' : 'text-slate-500 hover:bg-slate-50'}`}>{t.label}</button>
            ))}
          </div>

          {tab === 'sekolah' && (
            <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-black text-slate-800">Identitas Sekolah</h3>
                <button onClick={importSekolah} className="text-xs font-bold text-purple-700 bg-purple-50 hover:bg-purple-100 px-3 py-1.5 rounded-lg">Ambil dari data yang sudah ada</button>
              </div>
              <p className="text-[11px] text-slate-500 bg-slate-50 border border-slate-100 rounded-lg p-2">Berlaku untuk semua guru dan Kepala Sekolah. Selama kolom di sini kosong, aplikasi tetap memakai data lama.</p>
              <div className="space-y-3 p-3 rounded-xl border border-slate-100 bg-slate-50/50">
                <p className="text-[11px] font-bold text-slate-500">Logo pada Kop Dokumen — logo kabupaten di sebelah kiri, logo sekolah di sebelah kanan</p>
                {logoBox('logoKabUrl', 'Logo Kabupaten (kiri kop)', 'Format PNG/JPG, latar transparan lebih baik.')}
                {logoBox('logoUrl', 'Logo Sekolah (kanan kop)', 'Juga tampil di layar login dan header aplikasi.')}
              </div>
              <div><label className={lbl}>Nama Sekolah</label><input className={inputCls} value={sekolahForm.namaSekolah} onChange={e => setSekolahForm({ ...sekolahForm, namaSekolah: e.target.value })} /></div>
              <div><label className={lbl}>NPSN</label><input className={inputCls} value={sekolahForm.npsn} onChange={e => setSekolahForm({ ...sekolahForm, npsn: e.target.value })} /></div>
              <div><label className={lbl}>Alamat Sekolah</label><textarea rows={2} className={inputCls} value={sekolahForm.alamat} onChange={e => setSekolahForm({ ...sekolahForm, alamat: e.target.value })} /></div>
              <div><label className={lbl}>Kota Penandatanganan</label><input className={inputCls} value={sekolahForm.kotaTandatangan} onChange={e => setSekolahForm({ ...sekolahForm, kotaTandatangan: e.target.value })} /></div>
              <div className="pt-3 border-t border-slate-100 space-y-3">
                <h4 className="font-black text-slate-700 text-sm">Kop Surat (Rapor)</h4>
                <p className="text-[11px] text-slate-500">Kop memakai logo, nama sekolah, dan alamat di atas. Baris instansi dan email boleh dikosongkan (kosong = memakai tulisan bawaan kop).</p>
                <div><label className={lbl}>Baris Instansi 1</label><input className={inputCls} placeholder="mis. PEMERINTAH KABUPATEN ..." value={sekolahForm.kopBaris1} onChange={e => setSekolahForm({ ...sekolahForm, kopBaris1: e.target.value })} /></div>
                <div><label className={lbl}>Baris Instansi 2</label><input className={inputCls} placeholder="mis. DINAS PENDIDIKAN DAN KEBUDAYAAN" value={sekolahForm.kopBaris2} onChange={e => setSekolahForm({ ...sekolahForm, kopBaris2: e.target.value })} /></div>
                <div><label className={lbl}>Email Sekolah</label><input className={inputCls} value={sekolahForm.emailSekolah} onChange={e => setSekolahForm({ ...sekolahForm, emailSekolah: e.target.value })} /></div>
              </div>
              <button onClick={saveSekolah} className="w-full bg-purple-700 text-white font-bold py-3 rounded-xl hover:bg-purple-800 transition">Simpan Identitas Sekolah</button>
            </div>
          )}

          {tab === 'kepsek' && (
            <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-black text-slate-800">Tahun Ajaran, Semester &amp; Kepala Sekolah</h3>
                <button onClick={importKepsek} className="text-xs font-bold text-purple-700 bg-purple-50 hover:bg-purple-100 px-3 py-1.5 rounded-lg">Ambil dari data yang sudah ada</button>
              </div>
              <div className="flex flex-wrap items-end gap-2">
                <div>
                  <label className={lbl}>Tahun Ajaran</label>
                  <select value={TAHUN_OPTIONS.includes(tahun) ? tahun : '__lain__'} onChange={e => { if (e.target.value !== '__lain__') setTahun(e.target.value); }} className="bg-slate-50 border border-slate-200 p-2.5 rounded-xl text-sm font-bold outline-none">
                    {TAHUN_OPTIONS.map(t => <option key={t} value={t}>{t}</option>)}
                    {!TAHUN_OPTIONS.includes(tahun) && <option value="__lain__">{tahun}</option>}
                  </select>
                </div>
                <div>
                  <label className={lbl}>Semester</label>
                  <select value={semester} onChange={e => setSemester(e.target.value)} className="bg-slate-50 border border-slate-200 p-2.5 rounded-xl text-sm font-bold outline-none">
                    <option value="Ganjil">Ganjil</option>
                    <option value="Genap">Genap</option>
                  </select>
                </div>
                <div className="flex gap-1.5">
                  <input value={tahunCustom} onChange={e => setTahunCustom(e.target.value)} placeholder="Tahun lain: 2031/2032" className="bg-slate-50 border border-slate-200 p-2.5 rounded-xl text-sm outline-none w-44" />
                  <button onClick={pakaiTahunCustom} className="px-3 bg-slate-100 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200">Pakai</button>
                </div>
              </div>
              <div className="rounded-xl border border-purple-100 bg-purple-50/60 p-3 space-y-2">
                <p className="text-xs font-bold text-purple-800">Tahun ajaran &amp; semester aktif</p>
                <p className="text-sm text-slate-700">Saat ini: <b>{aktif && aktif.tahun ? `${aktif.tahun} · ${aktif.semester}` : 'belum ditetapkan'}</b></p>
                <p className="text-[11px] text-slate-500 leading-relaxed">Guru dan Kepala Sekolah otomatis masuk ke tahun ajaran &amp; semester yang ditetapkan saat login. Mereka tetap bisa memilih tahun atau semester lain secara manual untuk melihat data lama.</p>
                <button onClick={tetapkanAktif} className="w-full bg-purple-700 text-white font-bold py-2.5 rounded-xl hover:bg-purple-800 transition text-sm">Tetapkan {tahun} · {semester} sebagai Aktif</button>
              </div>
              <div><label className={lbl}>Nama Kepala Sekolah</label><input className={inputCls} value={kepsekForm.nama} onChange={e => setKepsekForm({ ...kepsekForm, nama: e.target.value })} /></div>
              <div><label className={lbl}>NIP Kepala Sekolah</label><input className={inputCls} value={kepsekForm.nip} onChange={e => setKepsekForm({ ...kepsekForm, nip: e.target.value })} /></div>
              <p className="text-[11px] text-slate-500">Jika tahun ajaran ini belum diisi di sini, aplikasi memakai data kepala sekolah lama untuk tahun tersebut.</p>
              <button onClick={saveKepsek} className="w-full bg-purple-700 text-white font-bold py-3 rounded-xl hover:bg-purple-800 transition">Simpan Data Kepala Sekolah {tahun}</button>
            </div>
          )}

          {tab === 'mapelkelas' && (
            <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-5 space-y-4">
              <h3 className="font-black text-slate-800">Mapel per Kelas &amp; Nomor Urut</h3>
              <p className="text-[11px] text-slate-500 bg-slate-50 border border-slate-100 rounded-lg p-2.5 leading-relaxed">
                Pilih mapel yang tampil untuk tiap kelas dan atur urutannya. Nomor urut di sini dipakai di <b>Rekap Nilai, rapor, dan Buku Induk</b>.
                Mapel yang dimatikan tidak muncul untuk kelas itu (mis. <b>IPAS belum ada di Kelas 1 dan 2</b>); data nilai yang sudah ada tidak dihapus.
              </p>
              <div className="flex flex-wrap gap-2">
                {KELAS_OPTIONS.map(k => (
                  <button key={k} onClick={() => setMkKelas(k)} className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${mkKelas === k ? 'bg-purple-700 text-white shadow' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>{k}</button>
                ))}
              </div>
              {(() => {
                const aktifKeys = mkAktifKeys(mkKelas);
                const nonaktif = semuaMapel.filter(m => !aktifKeys.includes(m.key));
                return (
                  <div className="space-y-1.5">
                    <p className="text-xs font-bold text-slate-600">Tampil di {mkKelas} ({aktifKeys.length} mapel)</p>
                    {aktifKeys.map((key, i) => {
                      const m = semuaMapel.find(x => x.key === key); if (!m) return null;
                      return (
                        <div key={key} className="flex items-center gap-2 border border-slate-200 rounded-xl px-3 py-2">
                          <span className="w-6 text-center text-xs font-black text-purple-700">{i + 1}</span>
                          <input type="checkbox" checked onChange={() => mkToggle(key)} className="accent-purple-700 w-4 h-4" />
                          <span className="flex-1 text-sm font-semibold text-slate-800">{m.label}</span>
                          <span className="text-[10px] text-slate-400">{m.external ? 'guru mapel' : 'guru kelas'}</span>
                          <button onClick={() => mkGeser(key, -1)} className="px-2 py-1 text-xs rounded bg-slate-100 text-slate-500 hover:bg-slate-200">▲</button>
                          <button onClick={() => mkGeser(key, 1)} className="px-2 py-1 text-xs rounded bg-slate-100 text-slate-500 hover:bg-slate-200">▼</button>
                        </div>
                      );
                    })}
                    {nonaktif.length > 0 && <p className="text-xs font-bold text-slate-400 pt-2">Tidak ditampilkan di {mkKelas}</p>}
                    {nonaktif.map(m => (
                      <div key={m.key} className="flex items-center gap-2 border border-dashed border-slate-200 rounded-xl px-3 py-2 bg-slate-50">
                        <span className="w-6 text-center text-xs text-slate-300">–</span>
                        <input type="checkbox" checked={false} onChange={() => mkToggle(m.key)} className="accent-purple-700 w-4 h-4" />
                        <span className="flex-1 text-sm text-slate-400">{m.label}</span>
                      </div>
                    ))}
                  </div>
                );
              })()}
              <div className="rounded-xl border border-slate-200 p-3 space-y-2">
                <p className="text-xs font-bold text-slate-600">Salin pengaturan {mkKelas} ke kelas lain</p>
                <div className="flex flex-wrap gap-2">
                  {KELAS_OPTIONS.filter(k => k !== mkKelas).map(k => (
                    <label key={k} className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-bold cursor-pointer ${mkSalin.includes(k) ? 'bg-purple-50 border-purple-300 text-purple-800' : 'bg-white border-slate-200 text-slate-500'}`}>
                      <input type="checkbox" checked={mkSalin.includes(k)} onChange={() => setMkSalin(p => p.includes(k) ? p.filter(x => x !== k) : [...p, k])} className="accent-purple-700" /> {k}
                    </label>
                  ))}
                </div>
                <div className="flex gap-2">
                  <button onClick={mkSalinKe} className="px-3 py-1.5 bg-indigo-600 text-white rounded-lg text-xs font-bold hover:bg-indigo-700">Salin</button>
                  <button onClick={mkReset} className="px-3 py-1.5 bg-slate-100 text-slate-600 rounded-lg text-xs font-bold hover:bg-slate-200">Kembalikan {mkKelas} ke standar</button>
                </div>
              </div>
              <button onClick={simpanMapelKelas} className="w-full bg-purple-700 text-white font-bold py-3 rounded-xl hover:bg-purple-800 transition">Simpan Mapel per Kelas</button>
            </div>
          )}

          {tab === 'guru' && (
            <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-5 space-y-4">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3 className="font-black text-slate-800">Guru Kelas &amp; Guru Mapel</h3>
                <button onClick={importGuru} className="text-xs font-bold text-purple-700 bg-purple-50 hover:bg-purple-100 px-3 py-1.5 rounded-lg">Ambil dari data yang sudah ada</button>
              </div>
              <div>
                <label className={lbl}>Tahun Ajaran</label>
                <select value={TAHUN_OPTIONS.includes(tahun) ? tahun : '__lain__'} onChange={e => { if (e.target.value !== '__lain__') setTahun(e.target.value); }} className="bg-slate-50 border border-slate-200 p-2.5 rounded-xl text-sm font-bold outline-none">
                  {TAHUN_OPTIONS.map(t => <option key={t} value={t}>{t}</option>)}
                  {!TAHUN_OPTIONS.includes(tahun) && <option value="__lain__">{tahun}</option>}
                </select>
              </div>
              <p className="text-[11px] text-slate-500 bg-slate-50 border border-slate-100 rounded-lg p-2.5 leading-relaxed">
                Nama dan NIP dipakai di rapor, Buku Induk, dan tanda tangan, serta disimpan <b>per tahun ajaran</b>. Bila guru berganti di tengah tahun,
                isi bagian <b>"Guru berbeda mulai Semester Genap"</b>: rapor Ganjil tetap memakai guru lama, rapor Genap memakai guru baru.
              </p>
              {GURU_AKUN.map(a => {
                const g = guruDraft[a.id] || {};
                return (
                  <div key={a.id} className="border border-slate-200 rounded-xl p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-bold text-sm text-slate-800">{a.nama}</p>
                      <button onClick={() => { setResetId(resetId === a.id ? null : a.id); setResetPw(''); }} className="text-xs font-bold text-rose-600 bg-rose-50 hover:bg-rose-100 px-2.5 py-1 rounded-lg">Reset Password</button>
                    </div>
                    <div className="grid sm:grid-cols-2 gap-2">
                      <div><label className={lbl}>Nama Guru</label><input className={inputCls} value={g.nama || ''} onChange={e => ubahGuru(a.id, 'nama', e.target.value)} /></div>
                      <div><label className={lbl}>NIP</label><input className={inputCls} value={g.nip || ''} onChange={e => ubahGuru(a.id, 'nip', e.target.value)} /></div>
                    </div>
                    <details className="text-xs" open={!!(g.genapNama || g.genapNip)}>
                      <summary className="cursor-pointer font-bold text-slate-500">Guru berbeda mulai Semester Genap (opsional)</summary>
                      <div className="grid sm:grid-cols-2 gap-2 mt-2">
                        <div><label className={lbl}>Nama Guru Pengganti</label><input className={inputCls} value={g.genapNama || ''} onChange={e => ubahGuru(a.id, 'genapNama', e.target.value)} /></div>
                        <div><label className={lbl}>NIP Pengganti</label><input className={inputCls} value={g.genapNip || ''} onChange={e => ubahGuru(a.id, 'genapNip', e.target.value)} /></div>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-1">Kosongkan bila tidak ada pergantian.</p>
                    </details>
                    {resetId === a.id && (
                      <div className="rounded-lg border border-rose-200 bg-rose-50 p-2.5 space-y-2">
                        <p className="text-[11px] text-rose-800">Password akun <b>{a.nama}</b> akan diganti. Kosongkan kolom di bawah untuk memakai password bawaan (<b>{a.passBawaan}</b>).</p>
                        <input type="text" className={inputCls} placeholder="Password baru (opsional)" value={resetPw} onChange={e => setResetPw(e.target.value)} />
                        <label className="flex items-center gap-2 text-[11px] font-bold text-slate-700 cursor-pointer"><input type="checkbox" checked={hapusFoto} onChange={e => setHapusFoto(e.target.checked)} /> Hapus foto profil guru lama (tahun {tahun})</label>
                        <div className="flex gap-2">
                          <button onClick={() => { setResetId(null); setResetPw(''); }} className="px-3 py-1.5 border border-slate-200 bg-white rounded-lg text-xs font-bold text-slate-600">Batal</button>
                          <button onClick={() => resetPasswordGuru(a)} className="px-3 py-1.5 bg-rose-600 text-white rounded-lg text-xs font-bold hover:bg-rose-700">Reset Sekarang</button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
              <button onClick={simpanGuru} className="w-full bg-purple-700 text-white font-bold py-3 rounded-xl hover:bg-purple-800 transition">Simpan Data Guru {tahun}</button>
            </div>
          )}

          {tab === 'cetak' && <AdminCetakPanel showToast={showToast} settings={sekolahForm} aktif={aktif} />}

          {tab === 'akun' && (
            <form onSubmit={gantiPassword} className="bg-white rounded-2xl border border-slate-100 shadow-sm p-5 space-y-3">
              <h3 className="font-black text-slate-800">Ubah Password Admin</h3>
              <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-100 rounded-lg p-2 font-semibold">Sebaiknya ganti password bawaan (admin123) setelah login pertama.</p>
              <div><label className={lbl}>Password Lama</label><input type="password" className={inputCls} value={pw.lama} onChange={e => setPw({ ...pw, lama: e.target.value })} required /></div>
              <div><label className={lbl}>Password Baru</label><input type="password" className={inputCls} value={pw.baru} onChange={e => setPw({ ...pw, baru: e.target.value })} required /></div>
              <div><label className={lbl}>Konfirmasi Password Baru</label><input type="password" className={inputCls} value={pw.konfirmasi} onChange={e => setPw({ ...pw, konfirmasi: e.target.value })} required /></div>
              <button type="submit" className="w-full bg-purple-700 text-white font-bold py-3 rounded-xl hover:bg-purple-800 transition">Ubah Password</button>
            </form>
          )}
        </div>
      </div>
    </ErrorBoundary>
  );
};

export default function App() {
  const [isEntered, setIsEntered] = useState(() => !!(localStorage.getItem('sg_session_loggedInKelas') || ['kepsek', 'admin'].includes(localStorage.getItem('sg_session_role'))));
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  // Peran aktif sesi ini: 'guru' (default, tidak mengubah alur lama) atau 'kepsek'
  const [role, setRole] = useState(() => {
    if (localStorage.getItem('sg_session_role') === 'kepsek') return 'kepsek';
    if (localStorage.getItem('sg_session_role') === 'admin') return 'admin';
    if (localStorage.getItem('sg_session_loggedInKelas')) return 'guru';
    return '';
  });
  const [activeTab, setActiveTab] = useState('dashboard');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [toasts, setToasts] = useState([]);

  // Login Credentials States
  const [loginKelas, setLoginKelas] = useState('Kelas 1');
  // Tab cepat di layar login: 'guru' (default, tampilkan dropdown kelas seperti biasa)
  // atau 'kepsek' (langsung tanpa dropdown, karena akun Kepala Sekolah cuma satu).
  const [loginMode, setLoginMode] = useState('guru');
  const [loginUser, setLoginUser] = useState('');
  const [loginPass, setLoginPass] = useState('');
  const [showPass, setShowPass] = useState(false);

  // Sesi Aktif (Setelah Login)
  const [loggedInKelas, setLoggedInKelas] = useState(() => localStorage.getItem('sg_session_loggedInKelas') || '');
  const [dbId, setDbId] = useState(() => localStorage.getItem('sg_session_dbId') || ''); // Contoh: 'db_kelas_1'

  // Global Context Dropdowns (Kelas dihilangkan dari dropdown karena sudah fix per guru)
  const [activeTahun, setActiveTahun] = useState('2025/2026');
  const [activeSemester, setActiveSemester] = useState('Ganjil');
  const [showTahunInput, setShowTahunInput] = useState(false);
  const [customTahunInput, setCustomTahunInput] = useState('');

  // Data States
  const [settingsBase, setSettings] = useState({ 
    logoUrl: '', 
    namaSekolah: 'SD NEGERI NUSANTARA',
    kotaTandatangan: '',
    username: '',
    password: ''
  });
  const [profileBase, setProfile] = useState({ nama: '', nip: '', foto: '', namaKepalaSekolah: '', nipKepalaSekolah: '' });
  // Data Admin (identitas sekolah, logo, kepala sekolah per tahun) menimpa data lama hanya bila sudah diisi Admin
  const admin = useAdminData(activeTahun);
  const settings = React.useMemo(() => mergeSekolah(settingsBase, admin.sekolah), [settingsBase, admin.sekolah]);
  const profile = React.useMemo(() => mergeGuruAdmin(mergeKepsekGuru(profileBase, admin.kepsek), admin.guru && admin.guru[dbId], activeSemester), [profileBase, admin.kepsek, admin.guru, dbId, activeSemester]);
  // Klik logo di layar login 5x (jeda antar klik maks. 2 detik) -> mode Admin
  const logoTapRef = React.useRef({ n: 0, t: 0 });
  const handleLogoTap = () => {
    const now = Date.now(); const r = logoTapRef.current;
    r.n = (now - r.t < 2000) ? r.n + 1 : 1; r.t = now;
    if (r.n >= 5) { r.n = 0; setLoginMode('admin'); setLoginKelas('Administrator'); setLoginPass(''); }
  };
  const [students, setStudents] = useState([]);
  const [allStudentsByKelas, setAllStudentsByKelas] = useState({}); // untuk guru mapel
  const [allAttendanceByKelas, setAllAttendanceByKelas] = useState({}); // untuk guru mapel
  const [attendance, setAttendance] = useState([]);
  const [journals, setJournals] = useState([]);
  const [tools, setTools] = useState([]);
  const [grades, setGrades] = useState([]);
  const [jadwalData, setJadwalData] = useState({});
  const [kalenderData, setKalenderData] = useState({ hariMerah:{}, hariFakultatif:{}, awal:'', akhir:'' });

  const showToast = useCallback((message, type = 'success') => {
    const id = generateId();
    setToasts(prev => [...prev, { id, message, type }]);
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 3000);
  }, []);

  // Inisialisasi Auth Anonim Firebase (Hanya untuk akses sistem)
  useEffect(() => {
    signInAnonymously(auth).catch((error) => console.log("Auth error:", error));
    
    // Sync Local Settings for Login Page awal (sebelum narik DB)
    const savedSchool = localStorage.getItem('sg_schoolName') || 'SD NEGERI NUSANTARA';
    const savedLogo = localStorage.getItem('appLogoSekolah') || '';
    setSettings(prev => ({...prev, namaSekolah: savedSchool, logoUrl: savedLogo}));
  }, []);

  // Fetch Data HANYA JIKA SUDAH LOGIN & dbId TERSEDIA
  // Pengaturan akun & tahun/semester tersimpan (tidak perlu dibaca ulang saat ganti tahun/semester)
  useEffect(() => {
    if (!isEntered || !dbId) return;

    const unsubSettings = onSnapshot(doc(db, 'users', dbId, 'data', 'settings'), (doc) => {
      if (doc.exists()) {
        const data = doc.data();
        setSettings(prev => ({...prev, ...data}));
        if(data.namaSekolah) localStorage.setItem('sg_schoolName', data.namaSekolah);
        if(data.logoUrl) localStorage.setItem('appLogoSekolah', data.logoUrl);
      }
    });
    const unsubTahunSemester = onSnapshot(doc(db, 'users', dbId, 'data', 'tahunSemester'), (snap) => {
      if (snap.exists()) {
        const d = snap.data();
        if (d.tahun) setActiveTahun(d.tahun);
        if (d.semester) setActiveSemester(d.semester);
      }
    });
    return () => { unsubSettings(); unsubTahunSemester(); };
  }, [isEntered, dbId]);

  // Data utama HANYA untuk tahun ajaran aktif (hemat reads). Ganti semester tidak membaca ulang.
  useEffect(() => {
    if (!isEntered || !dbId) return;

    const unsubProfile = onSnapshot(doc(db, 'users', dbId, 'data', `profile_${activeTahun.replace('/', '_')}`), (snap) => {
      if (snap.exists()) setProfile(snap.data());
      else setProfile({ nama: '', nip: '', foto: '' });
    });
    const unsubStudents = onSnapshot(query(collection(db, 'users', dbId, 'students'), where('tahun', '==', activeTahun)), (snap) => {
      setStudents(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    });
    const unsubAttendance = onSnapshot(query(collection(db, 'users', dbId, 'attendance'), where('tahun', '==', activeTahun)), (snap) => {
      setAttendance(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    });
    const unsubJournals = onSnapshot(query(collection(db, 'users', dbId, 'journals'), where('tahun', '==', activeTahun)), (snap) => {
      setJournals(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    });
    const unsubTools = onSnapshot(query(collection(db, 'users', dbId, 'tools'), where('tahun', '==', activeTahun)), (snap) => {
      setTools(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    });
    const unsubGrades = onSnapshot(query(collection(db, 'users', dbId, 'grades'), where('tahun', '==', activeTahun)), (snap) => {
      setGrades(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    });

    return () => {
      unsubProfile();
      unsubStudents();
      unsubAttendance();
      unsubJournals();
      unsubTools();
      unsubGrades();
    };
  }, [isEntered, dbId, activeTahun]);

  // Jadwal & kalender akademik per semester
  useEffect(() => {
    if (!isEntered || !dbId) return;

    // === SUBSCRIPTION JADWAL ===
    const semKey = `${activeSemester}${activeTahun}`.replace(/[^a-zA-Z0-9]/g, '');
    const unsubJadwal = onSnapshot(
      doc(db, 'users', dbId, 'jadwal', semKey),
      (snap) => {
        if (snap.exists() && snap.data().jadwal) {
          setJadwalData(snap.data().jadwal);
        } else {
          setJadwalData({});
        }
      },
      (error) => {
        console.error('Gagal memuat jadwal:', error);
        setJadwalData({});
      }
    );

    // === SUBSCRIPTION KALENDER AKADEMIK ===
    const unsubKalender = onSnapshot(
      doc(db, 'users', dbId, 'akademik', semKey || 'default'),
      (snap) => {
        if (snap.exists()) {
          const d = snap.data();
          setKalenderData({
            hariMerah: d.hariMerah || {},
            hariFakultatif: d.hariFakultatif || {},
            awal: d.awal || '',
            akhir: d.akhir || '',
          });
        }
      },
      () => {}
    );

    return () => { unsubJadwal(); unsubKalender(); };
  }, [isEntered, dbId, activeTahun, activeSemester]);

  // Fetch semua siswa dan absensi dari kelas 1-6 untuk guru mapel
  useEffect(() => {
    if (!isEntered || !isGuruMapel(loggedInKelas)) return;
    const unsubs = [];
    KELAS_OPTIONS.forEach(kelas => {
      const kelasDbId = `db_${kelas.replace(' ', '_').toLowerCase()}`;
      unsubs.push(onSnapshot(query(collection(db, 'users', kelasDbId, 'students'), where('tahun', '==', activeTahun)), (snap) => {
        const siswa = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        setAllStudentsByKelas(prev => ({ ...prev, [kelas]: siswa }));
      }));
      unsubs.push(onSnapshot(query(collection(db, 'users', kelasDbId, 'attendance'), where('tahun', '==', activeTahun)), (snap) => {
        const att = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        setAllAttendanceByKelas(prev => ({ ...prev, [kelas]: att }));
      }));
    });
    return () => unsubs.forEach(u => u());
  }, [isEntered, loggedInKelas, activeTahun]);

  // Saat login: pakai tahun ajaran & semester aktif yang ditetapkan Admin (bisa diganti manual setelah masuk)
  const terapkanAktifAdmin = async (targetDbId) => {
    try {
      const a = await getDoc(doc(db, 'users', ADMIN_DB_ID, 'data', 'aktif'));
      if (a.exists() && a.data().tahun && a.data().semester) {
        const { tahun, semester } = a.data();
        await setDoc(doc(db, 'users', targetDbId, 'data', 'tahunSemester'), { tahun, semester }, { merge: true });
        setActiveTahun(tahun); setActiveSemester(semester);
      }
    } catch (err) { console.log('Gagal menerapkan tahun/semester aktif:', err && err.message); }
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setIsLoggingIn(true);

    try {
      // ROLE ADMIN — alur login terpisah
      if (loginKelas === 'Administrator') {
        const adminRef = doc(db, 'users', ADMIN_DB_ID, 'data', 'settings');
        const adminSnap = await getDoc(adminRef);
        let adminValid = false;
        if (adminSnap.exists() && adminSnap.data().password) {
          adminValid = adminSnap.data().password === loginPass;
        } else if (loginPass === ADMIN_DEFAULT_PASSWORD) {
          adminValid = true;
          await setDoc(adminRef, { password: ADMIN_DEFAULT_PASSWORD }, { merge: true });
        }
        if (adminValid) {
          setRole('admin');
          setIsEntered(true);
          localStorage.setItem('sg_session_role', 'admin');
          showToast('Berhasil masuk sebagai Admin');
        } else {
          showToast('Password salah!', 'error');
        }
        return;
      }

      // ROLE KEPALA SEKOLAH — alur login terpisah, tidak menyentuh logika login Guru di bawah
      if (loginKelas === 'Kepala Sekolah') {
        const kepsekSettingsRef = doc(db, 'users', KEPSEK_DB_ID, 'data', 'settings');
        const kepsekSnap = await getDoc(kepsekSettingsRef);
        let kepsekValid = false;
        if (kepsekSnap.exists()) {
          const kdata = kepsekSnap.data();
          if ((kdata.password || KEPSEK_DEFAULT_PASSWORD) === loginPass) kepsekValid = true;
        } else if (loginPass === KEPSEK_DEFAULT_PASSWORD) {
          kepsekValid = true;
          await setDoc(kepsekSettingsRef, { password: KEPSEK_DEFAULT_PASSWORD, namaSekolah: settings.namaSekolah }, { merge: true });
        }
        if (kepsekValid) {
          await terapkanAktifAdmin(KEPSEK_DB_ID);
          setRole('kepsek');
          setIsEntered(true);
          localStorage.setItem('sg_session_role', 'kepsek');
          showToast('Berhasil masuk sebagai Kepala Sekolah');
        } else {
          showToast('Password salah!', 'error');
        }
        return;
      }

      // Buat ID Database berdasarkan kelas/mapel yang dipilih
      const targetDbId = `db_${loginKelas.replace(/\s+/g, '_').toLowerCase()}`;
      const settingsRef = doc(db, 'users', targetDbId, 'data', 'settings');
      const docSnap = await getDoc(settingsRef);

      let isLoginValid = false;
      // Default password: guru1..guru6 untuk guru kelas, gurupai/gurupjok/gurubahasainggris untuk guru mapel
      const defaultPass = isGuruMapel(loginKelas)
        ? `guru${loginKelas.replace('Guru ','').replace(/\s+/g,'').toLowerCase()}`
        : `guru${loginKelas.split(' ')[1]}`;

      if (docSnap.exists()) {
        const data = docSnap.data();
        if (data.password === loginPass) {
          isLoginValid = true;
        }
      } else {
        // Jika belum pernah disetting, gunakan password default
        if (loginPass === defaultPass) {
          isLoginValid = true;
          await setDoc(settingsRef, {
             password: defaultPass,
             namaSekolah: settings.namaSekolah
          }, { merge: true });
        }
      }

      if (isLoginValid) {
        await terapkanAktifAdmin(targetDbId);
        setLoggedInKelas(loginKelas);
        setDbId(targetDbId);
        setIsEntered(true);
        localStorage.setItem('sg_session_loggedInKelas', loginKelas);
        localStorage.setItem('sg_session_dbId', targetDbId);
        showToast(`Berhasil masuk sebagai ${loginKelas}`);
      } else {
        showToast("Password salah!", "error");
      }
    } catch (error) {
      console.error(error);
      showToast("Terjadi kesalahan sistem", "error");
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = () => {
    setIsEntered(false);
    setLoginUser('');
    setLoginPass('');
    setLoggedInKelas('');
    setDbId('');
    localStorage.removeItem('sg_session_loggedInKelas');
    localStorage.removeItem('sg_session_dbId');
    setRole('');
    localStorage.removeItem('sg_session_role');
    setLoginMode('guru');
    setLoginKelas('Kelas 1');
    
    // Reset States supaya data tidak bocor ke login berikutnya
    setProfile({ nama: '', nip: '', foto: '' });
    setStudents([]);
    setAttendance([]);
    setJournals([]);
    setTools([]);
    setGrades([]);
    setActiveTab('dashboard');
    
    showToast("Berhasil keluar aplikasi");
  };

  const handleNavClick = (tabId) => {
    setActiveTab(tabId);
    setIsSidebarOpen(false);
  };

  if (!isEntered) {
    return (
      <ErrorBoundary>
      <div className="min-h-screen flex items-center justify-center p-4" style={{background:'linear-gradient(160deg,#1e0533 0%,#3b0764 55%,#4c1d95 100%)'}}>
        {/* Dekorasi blur background */}
        <div className="absolute top-0 left-0 w-96 h-96 rounded-full opacity-25 pointer-events-none" style={{background:'radial-gradient(circle,#a855f7,transparent)',filter:'blur(80px)'}}></div>
        <div className="absolute bottom-0 right-0 w-96 h-96 rounded-full opacity-15 pointer-events-none" style={{background:'radial-gradient(circle,#6d28d9,transparent)',filter:'blur(80px)'}}></div>

        <div className="bg-white p-8 rounded-3xl shadow-2xl w-full max-w-md text-center border border-purple-100 animate-fade-in relative overflow-hidden">
          <div className="absolute top-0 right-0 w-40 h-40 rounded-full pointer-events-none" style={{background:'radial-gradient(circle,#f5f3ff,transparent)',filter:'blur(30px)',marginRight:-40,marginTop:-40}}></div>

          {/* Logo */}
          <div className="flex justify-center mb-3 relative z-10 select-none cursor-default" onClick={handleLogoTap}>
            {settings.logoUrl ? (
              <img src={settings.logoUrl} alt="Logo Sekolah" className="w-20 h-20 object-contain" />
            ) : (
              <div className="w-20 h-20 flex items-center justify-center rounded-2xl" style={{background:'linear-gradient(135deg,#ede9fe,#ddd6fe)'}}>
                <BookOpen size={40} style={{color:'#5b21b6'}} />
              </div>
            )}
          </div>

          <p className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-1 relative z-10">{settings.namaSekolah}</p>
          <h1 className="text-3xl font-black mb-1 relative z-10" style={{color:'#4c1d95'}}>SIAP GURU</h1>
          <p className="text-slate-500 font-semibold mb-6 relative z-10 text-sm">Portal Manajemen Kelas Terpadu</p>

          {/* Pintasan cepat: Guru vs Kepala Sekolah — sengaja dibuat beda tampilan, bukan cuma opsi dropdown */}
          <div className="flex gap-1.5 p-1.5 rounded-2xl mb-5 relative z-10" style={{background:'#f5f3ff'}}>
            <button type="button" onClick={() => { setLoginMode('guru'); setLoginKelas('Kelas 1'); setLoginPass(''); }}
              className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl font-black text-xs transition-all ${loginMode === 'guru' ? 'bg-white shadow-md' : 'text-slate-400 hover:text-slate-500'}`}
              style={loginMode === 'guru' ? { color: '#5b21b6' } : {}}>
              <User size={15} /> Guru
            </button>
            <button type="button" onClick={() => { setLoginMode('kepsek'); setLoginKelas('Kepala Sekolah'); setLoginPass(''); }}
              className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl font-black text-xs transition-all ${loginMode === 'kepsek' ? 'bg-white shadow-md' : 'text-slate-400 hover:text-slate-500'}`}
              style={loginMode === 'kepsek' ? { color: '#b45309' } : {}}>
              <GraduationCap size={15} /> Kepala Sekolah
            </button>
          </div>

          <form onSubmit={handleLogin} className="space-y-4 relative z-10 text-left">
            {loginMode === 'guru' ? (
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1 ml-1">Masuk Sebagai</label>
                <div className="relative">
                  <Shield size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-purple-400 pointer-events-none" />
                  <select
                    value={loginKelas} onChange={(e)=>setLoginKelas(e.target.value)} required
                    className="w-full pl-10 pr-4 py-3 border rounded-xl font-bold outline-none focus:ring-2 cursor-pointer text-sm transition"
                    style={{background:'#f5f3ff',borderColor:'#ddd6fe',color:'#4c1d95','--tw-ring-color':'#7c3aed'}}
                  >
                    {KELAS_OPTIONS.map(k => <option key={k} value={k}>Guru {k}</option>)}
                    {GURU_MAPEL_LIST.map(g => <option key={g} value={g}>{g}</option>)}
                  </select>
                </div>
              </div>
            ) : loginMode === 'admin' ? (
              <div className="flex items-center gap-2.5 px-3.5 py-3 rounded-xl" style={{background:'#f0fdfa', border:'1px solid #99f6e4'}}>
                <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{background:'#99f6e4'}}>
                  <Settings size={16} style={{color:'#0f766e'}} />
                </div>
                <p className="text-xs font-bold" style={{color:'#115e59'}}>Masuk sebagai Admin — atur identitas sekolah, logo kop, dan kepala sekolah.</p>
              </div>
            ) : (
              <div className="flex items-center gap-2.5 px-3.5 py-3 rounded-xl" style={{background:'#fffbeb', border:'1px solid #fde68a'}}>
                <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{background:'#fde68a'}}>
                  <GraduationCap size={16} style={{color:'#b45309'}} />
                </div>
                <p className="text-xs font-bold" style={{color:'#92400e'}}>Masuk sebagai Kepala Sekolah — pantau kehadiran, jurnal, nilai, dan kinerja seluruh guru.</p>
              </div>
            )}

            <div className="relative">
              <Lock size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <input
                type={showPass ? 'text' : 'password'} value={loginPass} onChange={(e)=>setLoginPass(e.target.value)} required
                className="w-full pl-10 pr-11 py-3 bg-slate-50 border border-slate-200 rounded-xl font-medium outline-none focus:ring-2 text-sm transition"
                style={{'--tw-ring-color': loginMode === 'kepsek' ? '#d97706' : loginMode === 'admin' ? '#0f766e' : '#7c3aed'}}
                placeholder="Password"
              />
              <button type="button" onClick={() => setShowPass(v => !v)} className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 transition">
                {showPass ? <EyeOff size={17}/> : <Eye size={17}/>}
              </button>
            </div>

            <button
              type="submit" disabled={isLoggingIn}
              className="w-full text-white font-black py-3.5 rounded-xl transition-all flex items-center justify-center gap-2 mt-1 shadow-lg"
              style={loginMode === 'admin'
                ? { background: isLoggingIn ? '#115e59' : 'linear-gradient(135deg,#0f766e,#14b8a6)', boxShadow:'0 6px 20px rgba(15,118,110,0.40)' }
                : loginMode === 'kepsek'
                ? { background: isLoggingIn ? '#b45309' : 'linear-gradient(135deg,#d97706,#f59e0b)', boxShadow:'0 6px 20px rgba(217,119,6,0.40)' }
                : { background: isLoggingIn ? '#6d28d9' : 'linear-gradient(135deg,#5b21b6,#4f46e5)', boxShadow:'0 6px 20px rgba(109,40,217,0.40)' }}
            >
              {isLoggingIn ? (
                <><span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin"></span> Memverifikasi...</>
              ) : loginMode === 'admin' ? (<><Settings size={17}/> Masuk sebagai Admin</>) : loginMode === 'kepsek' ? (<><GraduationCap size={17}/> Masuk sebagai Kepala Sekolah</>) : 'Masuk Aplikasi'}
            </button>

            <div className="mt-4 text-center text-xs font-medium text-slate-400 bg-slate-50 p-3 rounded-xl border border-purple-50">
              Copyright &copy; 2026 Hairur Rahman
            </div>
          </form>
        </div>
      </div>
      </ErrorBoundary>
    );
  }

  // ROLE ADMIN — portal terpisah
  if (role === 'admin') {
    return <AdminPortal onLogout={handleLogout} />;
  }

  // ROLE KEPALA SEKOLAH — tampilkan portal terpisah, tidak memengaruhi render Guru di bawah
  if (role === 'kepsek') {
    return <KepsekPortal onLogout={handleLogout} appSettings={settings} />;
  }

  const guruMapelMode = isGuruMapel(loggedInKelas);

  const mainNavItems = guruMapelMode
    ? [
        { id: 'dashboard',  icon: Home,         label: 'Dashboard' },
        { id: 'students',   icon: Users,         label: 'Data Siswa' },
        { id: 'attendance', icon: CalendarCheck, label: 'Absensi' },
        { id: 'akademik',   icon: CalendarCheck, label: 'Akademik' },
        { id: 'journal',    icon: BookOpen,      label: 'Jurnal Mengajar' },
        { id: 'grades',     icon: Award,         label: 'Rekap Nilai' },
        { id: 'statistik',  icon: TrendingUp,    label: 'Statistik' },
        { id: 'tools',      icon: FolderOpen,    label: 'Perangkat' },
      ]
    : [
        { id: 'dashboard',  icon: Home,         label: 'Dashboard' },
        { id: 'students',   icon: Users,         label: 'Data Siswa' },
        { id: 'attendance', icon: CalendarCheck, label: 'Absensi' },
        { id: 'akademik',   icon: CalendarCheck, label: 'Akademik' },
        { id: 'journal',    icon: BookOpen,      label: 'Jurnal Mengajar' },
        { id: 'grades',     icon: Award,         label: 'Rekap Nilai' },
        { id: 'statistik',  icon: TrendingUp,    label: 'Statistik' },
        { id: 'tools',      icon: FolderOpen,    label: 'Perangkat' },
        { id: 'bukuinduk',  icon: FileText,      label: 'Rapor dan Buku Induk' },
      ];

  // Siswa difilter dan DIURUTKAN SESUAI ABJAD
  const classStudents = students
    .filter(s => s.tahun === activeTahun)
    .sort((a, b) => a.nama.localeCompare(b.nama)); 

  const classAttendance = attendance.filter(a => a.tahun === activeTahun && a.semester === activeSemester);
  const classJournals = journals.filter(j => j.tahun === activeTahun && j.semester === activeSemester);
  const classTools = tools.filter(t => t.tahun === activeTahun && t.semester === activeSemester);
  const classGrades = grades.filter(g => g.tahun === activeTahun && g.semester === activeSemester);

  const filterCtx = { activeTahun, activeSemester, loggedInKelas, dbId, guruMapelMode };

  // Untuk guru mapel, mapelGuru = nama mapelnya saja (tanpa "Guru ")
  const mapelGuru = guruMapelMode ? loggedInKelas.replace('Guru ', '') : '';

  return (
    <ErrorBoundary>
    <div className="flex flex-col h-dvh text-slate-800 font-sans" style={{fontFamily:"'Inter',system-ui,sans-serif", background:'#f0ebfa'}}>
      {/* Toast Notifications */}
      <div className="fixed top-4 right-4 z-[9999] space-y-2 pointer-events-none">
        {toasts.map(t => (
          <div key={t.id} className={`flex items-center gap-2 px-4 py-3 rounded-xl shadow-lg font-bold text-sm pointer-events-auto transition-all animate-fade-in ${t.type === 'error' ? 'bg-red-500 text-white' : 'bg-purple-700 text-white'}`}>
            {t.type === 'error' ? <AlertCircle size={18} /> : <CheckCircle2 size={18} />}
            {t.message}
          </div>
        ))}
      </div>

      {/* Header Atas — Purple Gradient */}
      <header className="shrink-0 sticky top-0 z-20 px-4 pt-3 pb-4" style={{background:'linear-gradient(135deg,#5b21b6 0%,#6d28d9 50%,#4338ca 100%)', boxShadow:'0 4px 20px rgba(109,40,217,0.25)'}}>
        {/* Baris atas: hamburger + logo + jam */}
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            {/* hamburger hanya desktop sidebar — disembunyikan di mobile karena ada bottom nav */}
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 bg-white/20 rounded-lg flex items-center justify-center">
                {settings.logoUrl
                  ? <img src={settings.logoUrl} alt="Logo" className="w-6 h-6 object-contain" />
                  : <BookOpen size={16} className="text-white" />}
              </div>
              <span className="font-black text-white text-sm tracking-wide hidden sm:block">SIAP GURU</span>
            </div>
          </div>
          {/* Kotak Hari & Jam */}
          <div className="bg-white rounded-xl px-3 py-1.5 text-right shadow-sm">
            <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">{['MINGGU','SENIN','SELASA','RABU','KAMIS','JUMAT','SABTU'][new Date().getDay()]}</p>
            <LiveClock />
          </div>
        </div>

        {/* Baris bawah: profil guru + selector */}
        <div className="flex items-center gap-3">
          {/* Foto guru */}
          <div className="relative shrink-0">
            <div className="w-12 h-12 rounded-xl overflow-hidden border-2 border-white/40 bg-white/20 flex items-center justify-center">
              {profile?.foto
                ? <img src={profile.foto} alt="Profil" className="w-full h-full object-cover" />
                : <User size={22} className="text-white/70" />}
            </div>
            <span className="absolute bottom-0 right-0 w-3 h-3 bg-green-400 border-2 border-white rounded-full"></span>
          </div>
          {/* Nama & Sekolah */}
          <div className="flex-1 min-w-0">
            <p className="text-white font-black text-sm leading-tight truncate">{profile?.nama || loggedInKelas}</p>
            <p className="text-purple-200 text-[10px] font-semibold truncate">
              {guruMapelMode ? `Guru Mapel ${mapelGuru}` : `Guru ${loggedInKelas}`}
            </p>
            <p className="text-purple-300 text-[10px] truncate">{settings.namaSekolah || 'SIAP GURU'}</p>
          </div>
          {/* Selector Tahun & Semester */}
          <div className="flex flex-col gap-1 shrink-0">
            {showTahunInput ? (
              <div className="flex items-center gap-1">
                <input type="text" value={customTahunInput} onChange={e => setCustomTahunInput(e.target.value)} placeholder="2031/2032"
                  className="bg-white/20 border border-white/30 text-white placeholder-white/50 px-2 py-1 rounded-lg text-xs font-bold outline-none w-20" />
                <button onClick={() => { const val=customTahunInput.trim(); if(/^\d{4}\/\d{4}$/.test(val)){setActiveTahun(val);setDoc(doc(db,'users',dbId,'data','tahunSemester'),{tahun:val,semester:activeSemester},{merge:true});setShowTahunInput(false);setCustomTahunInput('');} }} className="bg-white text-purple-700 px-2 py-1 rounded-lg text-xs font-bold">✓</button>
                <button onClick={()=>{setShowTahunInput(false);setCustomTahunInput('');}} className="bg-white/20 text-white px-2 py-1 rounded-lg text-xs font-bold">✕</button>
              </div>
            ) : (
              <select value={activeTahun} onChange={(e)=>{ const val=e.target.value; if(val==='__custom__'){setShowTahunInput(true);return;} setActiveTahun(val); setDoc(doc(db,'users',dbId,'data','tahunSemester'),{tahun:val,semester:activeSemester},{merge:true}); }} className="bg-white/20 border border-white/30 text-white px-2 py-1 rounded-lg text-xs font-semibold outline-none">
                {!TAHUN_OPTIONS.includes(activeTahun)&&<option value={activeTahun}>{activeTahun}</option>}
                {TAHUN_OPTIONS.map(t=><option key={t} value={t} style={{background:'#5b21b6'}}>{t}</option>)}
                <option value="__custom__" style={{background:'#5b21b6'}}>+ Tahun Lain</option>
              </select>
            )}
            <select value={activeSemester} onChange={(e)=>{ const val=e.target.value; setActiveSemester(val); setDoc(doc(db,'users',dbId,'data','tahunSemester'),{tahun:activeTahun,semester:val},{merge:true}); }} className="bg-white/20 border border-white/30 text-white px-2 py-1 rounded-lg text-xs font-semibold outline-none">
              <option value="Ganjil" style={{background:'#5b21b6'}}>Ganjil</option>
              <option value="Genap" style={{background:'#5b21b6'}}>Genap</option>
            </select>
          </div>
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden relative">
        {/* Overlay untuk mobile saat sidebar terbuka */}
        {isSidebarOpen && (
          <div className="fixed inset-0 bg-black/40 z-20 md:hidden backdrop-blur-sm" onClick={() => setIsSidebarOpen(false)}></div>
        )}

        {/* Sidebar */}
        <aside className={`fixed md:relative inset-y-0 left-0 z-30 w-56 h-full flex flex-col transition-transform duration-300 ease-in-out ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full'} md:translate-x-0`} style={{background:'#faf7ff', borderRight:'1px solid #ede9fe'}}>
          <div className="flex items-center justify-between p-4 md:hidden border-b border-purple-100">
            <span className="font-black text-slate-800 text-sm">Menu</span>
            <button onClick={() => setIsSidebarOpen(false)} className="text-slate-400 p-1 bg-purple-50 rounded-lg"><X size={18}/></button>
          </div>
          
          <nav className="flex-1 overflow-y-auto py-3 px-2 space-y-0.5">
            {mainNavItems.map(item => (
              <button key={item.id} onClick={() => handleNavClick(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl font-semibold text-sm transition-all ${activeTab === item.id ? 'text-purple-800' : 'text-slate-500 hover:bg-purple-50 hover:text-slate-700'}`}
                style={activeTab === item.id ? {background:'linear-gradient(135deg,#ede9fe,#ddd6fe)'} : {}}>
                <item.icon size={16} className={activeTab === item.id ? 'text-purple-700' : 'text-slate-400'} />
                {item.label}
              </button>
            ))}
          </nav>
          <div className="p-2 space-y-0.5" style={{borderTop:'1px solid #ede9fe'}}>
            <button onClick={() => handleNavClick('settings')}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl font-semibold text-sm transition-all ${activeTab === 'settings' ? 'text-purple-800' : 'text-slate-500 hover:bg-purple-50 hover:text-slate-700'}`}
              style={activeTab === 'settings' ? {background:'linear-gradient(135deg,#ede9fe,#ddd6fe)'} : {}}>
              <Settings size={16} className={activeTab === 'settings' ? 'text-purple-700' : 'text-slate-400'} /> Pengaturan
            </button>
            <button onClick={handleLogout} className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl font-semibold text-sm text-red-400 hover:bg-red-50 hover:text-red-600 transition-all">
              <LogOut size={16} /> Keluar
            </button>
          </div>
        </aside>

        {/* Main Content */}
        <main className="flex-1 overflow-y-auto p-4 md:p-6 pb-24 md:pb-6" style={{background:'#f0ebfa'}}>
          {activeTab === 'dashboard' && <Dashboard profile={profile} students={guruMapelMode ? Object.values(allStudentsByKelas).flat().filter(s=>s.tahun===activeTahun) : classStudents} attendance={classAttendance} journals={classJournals} grades={classGrades} ctx={filterCtx} setActiveTab={setActiveTab} guruMapelMode={guruMapelMode} jadwalData={jadwalData} kalenderData={kalenderData} />}
          {activeTab === 'students' && !guruMapelMode && <StudentSection students={classStudents} ctx={filterCtx} showToast={showToast} />}
          {activeTab === 'students' && guruMapelMode && <StudentSectionGuruMapel allStudentsByKelas={allStudentsByKelas} ctx={filterCtx} />}
          {activeTab === 'attendance' && !guruMapelMode && <AttendanceSection students={classStudents} attendance={classAttendance} ctx={filterCtx} showToast={showToast} settings={settings} profile={profile} kalenderData={kalenderData} />}
          {activeTab === 'attendance' && guruMapelMode && <AttendanceSectionGuruMapel allStudentsByKelas={allStudentsByKelas} ctx={filterCtx} showToast={showToast} settings={settings} profile={profile} mapelGuru={mapelGuru} kalenderData={kalenderData}/>}
          {activeTab === 'journal' && !guruMapelMode && <JournalSection journals={classJournals} attendance={classAttendance} students={classStudents} ctx={filterCtx} showToast={showToast} settings={settings} profile={profile} />}
          {activeTab === 'journal' && guruMapelMode && <JournalSectionGuruMapel journals={classJournals} allStudentsByKelas={allStudentsByKelas} allAttendanceByKelas={allAttendanceByKelas} ctx={filterCtx} showToast={showToast} settings={settings} profile={profile} mapelGuru={mapelGuru} />}
          {activeTab === 'tools' && <ToolsSection tools={classTools} ctx={filterCtx} showToast={showToast} guruMapelMode={guruMapelMode} />}
          {activeTab === 'grades' && !guruMapelMode && <GradesSection students={classStudents} grades={classGrades} attendance={classAttendance} ctx={filterCtx} showToast={showToast} tpNilaiAktif={!!settings.tpNilaiAktif} />}
          {activeTab === 'grades' && guruMapelMode && <GradesSectionGuruMapel allStudentsByKelas={allStudentsByKelas} grades={classGrades} ctx={filterCtx} showToast={showToast} mapelGuru={mapelGuru} tpNilaiAktif={!!settings.tpNilaiAktif} />}
          {activeTab === 'bukuinduk' && !guruMapelMode && <BukuIndukSection students={classStudents} grades={classGrades} attendance={classAttendance} gradesTahun={grades.filter(g => g.tahun === activeTahun)} attendanceTahun={attendance.filter(a => a.tahun === activeTahun)} ctx={filterCtx} showToast={showToast} profile={profile} settings={settings} />}
          {activeTab === 'settings' && <SettingsSection settings={settings} profile={profile} ctx={filterCtx} showToast={showToast} />}
          {activeTab === 'akademik' && (
            <AkademikView
              ctx={filterCtx}
              settings={settings}
              profile={profile}
              showToast={showToast}
            />
          )}
          {activeTab === 'statistik' && (
            <StatistikView
              students={guruMapelMode ? Object.values(allStudentsByKelas).flat().filter(s=>s.tahun===activeTahun) : classStudents}
              allStudentsByKelas={allStudentsByKelas}
              attendance={classAttendance}
              grades={classGrades}
              journals={classJournals}
              ctx={filterCtx}
              guruMapelMode={guruMapelMode}
              mapelGuru={mapelGuru}
            />
          )}
        </main>
      </div>

      {/* ── BOTTOM NAVIGATION — Mobile Only ── */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 bg-white border-t border-purple-100 px-1 z-30"
        style={{boxShadow:'0 -4px 20px rgba(109,40,217,0.10)', paddingBottom:'env(safe-area-inset-bottom,0px)'}}>
        <div className="flex items-center justify-around py-1">
          {/* Beranda */}
          <button onClick={() => handleNavClick('dashboard')}
            className={`flex flex-col items-center gap-0.5 px-3 py-2 rounded-xl transition-all ${activeTab==='dashboard' ? 'text-purple-700' : 'text-slate-400'}`}>
            <Home size={20} strokeWidth={activeTab==='dashboard' ? 2.5 : 1.8}/>
            <span className="text-[9px] font-black tracking-wide">BERANDA</span>
          </button>

          {/* Profil */}
          <button onClick={() => handleNavClick('settings')}
            className={`flex flex-col items-center gap-0.5 px-3 py-2 rounded-xl transition-all ${activeTab==='settings' ? 'text-purple-700' : 'text-slate-400'}`}>
            <User size={20} strokeWidth={activeTab==='settings' ? 2.5 : 1.8}/>
            <span className="text-[9px] font-black tracking-wide">PROFIL</span>
          </button>

          {/* FAB Tengah */}
          <div className="relative flex flex-col items-center" style={{marginTop:'-22px'}}>
            <button onClick={() => handleNavClick('journal')}
              className="w-14 h-14 rounded-full flex items-center justify-center shadow-lg active:scale-95 transition-transform"
              style={{background:'linear-gradient(135deg,#2563eb,#4f46e5)', boxShadow:'0 4px 18px rgba(79,70,229,0.45)'}}>
              <span className="text-white text-3xl font-thin leading-none" style={{marginTop:'-2px'}}>+</span>
            </button>
          </div>

          {/* Statistik */}
          <button onClick={() => handleNavClick('statistik')}
            className={`flex flex-col items-center gap-0.5 px-3 py-2 rounded-xl transition-all ${activeTab==='statistik' ? 'text-purple-700' : 'text-slate-400'}`}>
            <TrendingUp size={20} strokeWidth={activeTab==='statistik' ? 2.5 : 1.8}/>
            <span className="text-[9px] font-black tracking-wide">STATISTIK</span>
          </button>

          {/* Keluar */}
          <button onClick={handleLogout}
            className="flex flex-col items-center gap-0.5 px-3 py-2 rounded-xl text-slate-400">
            <LogOut size={20} strokeWidth={1.8}/>
            <span className="text-[9px] font-black tracking-wide">KELUAR</span>
          </button>
        </div>
      </nav>
    </div>
    </ErrorBoundary>
  );
}

// ==========================================
// ==========================================
// KKTP CHART COMPONENT (dengan toggle Sumatif / Nilai Akhir)
// ==========================================
const KKTPChart = ({ grades, hasGrades, getIv, mapelGuru, allStudentsByKelas }) => {
  const KKTP_DEF = [
    { label:'Kurang', color:'#ef4444' },
    { label:'Memadai',      color:'#f59e0b' },
    { label:'Baik',           color:'#3b82f6' },
    { label:'Istimewa',           color:'#10b981' },
  ];
  // Guru mapel: satu mapel tapi tampil semua kelas 1-6 sekaligus
  // Guru kelas: semua mapel
  const MAPEL_LIST = mapelGuru
    ? [mapelGuru]
    : ['Pendidikan Pancasila','Bahasa Indonesia','Matematika','IPAS','Seni Budaya','Bahasa Madura'];

  // Guru mapel: daftar kelas dari allStudentsByKelas
  const KELAS_LIST_MAPEL = mapelGuru && allStudentsByKelas
    ? Object.keys(allStudentsByKelas).sort()
    : null;

  // filteredGrades: tidak difilter per kelas (semua kelas ditampilkan sekaligus)
  const filteredGrades = grades;

  // Hitung S_OPTIONS dinamis dari data grades
  const S_OPTIONS = React.useMemo(() => {
    const maxS = Math.max(0, ...grades.map(g => {
      let m = 0;
      for (let n = 1; n <= 8; n++) { if (g[`s${n}`] !== undefined && g[`s${n}`] !== '') m = n; }
      return m;
    }));
    const hasSas = grades.some(g => g.sas !== undefined && g.sas !== '');
    const opts = [];
    for (let i = 1; i <= Math.max(maxS, 1); i++) opts.push({ key: `s${i}`, label: `S${i}` });
    if (hasSas) opts.push({ key: 'sas', label: 'SAS' });
    return opts;
  }, [grades]);

  const [mode, setMode] = useState('akhir'); // 'akhir' | 'sumatif'
  // getVal sudah pakai filteredGrades via recs di mapelData // 'akhir' | 'sumatif'
  const [selectedS, setSelectedS] = useState('s1');

  // Reset selectedS kalau tidak ada di options
  React.useEffect(() => {
    if (S_OPTIONS.length && !S_OPTIONS.find(o => o.key === selectedS)) {
      setSelectedS(S_OPTIONS[0].key);
    }
  }, [S_OPTIONS]);

  const getKKTPIdx = (v, mp) => {
    const iv = getIv ? getIv(mp) : [40, 65, 85];
    if (v <= iv[0]) return 0;
    if (v <= iv[1]) return 1;
    if (v <= iv[2]) return 2;
    return 3;
  };

  const getVal = (g) => {
    if (mode === 'sumatif') {
      const v = parseFloat(g[selectedS]);
      return isNaN(v) ? null : v;
    }
    const sKeys = ['s1','s2','s3','s4','s5','s6','s7','s8'];
    const vs = sKeys.map(k => parseFloat(g[k])).filter(v => !isNaN(v));
    const avg = vs.length ? vs.reduce((a,b)=>a+b,0)/vs.length : 0;
    const akhir = parseFloat(g.sas ?? g.akhir);
    if (avg > 0 && !isNaN(akhir)) return (avg + akhir) / 2;
    if (avg > 0) return avg;
    if (!isNaN(akhir)) return akhir;
    return null;
  };

  // Guru mapel: data per kelas (tiap kelas jadi satu baris chart)
  // Guru kelas: data per mapel
  const mapelData = mapelGuru && KELAS_LIST_MAPEL
    ? KELAS_LIST_MAPEL.map(kelas => {
        const recs = filteredGrades.filter(g => g.mapel === mapelGuru && g.kelas === kelas);
        if (!recs.length) return null;
        const counts = [0,0,0,0];
        recs.forEach(g => { const v = getVal(g); if (v !== null) counts[getKKTPIdx(v, mapelGuru)]++; });
        const total = counts.reduce((a,b)=>a+b,0);
        if (!total) return null;
        return { mapel: kelas, counts, total };
      }).filter(Boolean)
    : MAPEL_LIST.map(m => {
        const recs = filteredGrades.filter(g => g.mapel === m);
        if (!recs.length) return null;
        const counts = [0,0,0,0];
        recs.forEach(g => { const v = getVal(g); if (v !== null) counts[getKKTPIdx(v, m)]++; });
        const total = counts.reduce((a,b)=>a+b,0);
        if (!total) return null;
        return { mapel: m.replace('Pendidikan ','Pend. ').replace('Bahasa ','B. '), counts, total };
      }).filter(Boolean);

  return (
    <div>
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
        <div>
          <h3 className="font-bold text-slate-700 text-sm flex items-center gap-2">
            <TrendingUp size={14} className="text-purple-600"/> Distribusi KKTP per Mata Pelajaran
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">{mapelGuru ? `${mapelGuru} · semua kelas` : 'Kurikulum Merdeka'}</p>
        </div>
        {/* Toggle mode */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex bg-slate-100 rounded-xl p-0.5">
            <button onClick={() => setMode('akhir')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${mode==='akhir'?'bg-white text-purple-800 shadow-sm':'text-slate-500 hover:text-slate-700'}`}>
              Nilai Akhir
            </button>
            <button onClick={() => setMode('sumatif')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${mode==='sumatif'?'bg-white text-purple-800 shadow-sm':'text-slate-500 hover:text-slate-700'}`}>
              Sumatif
            </button>
          </div>
          {mode === 'sumatif' && (
            <select value={selectedS} onChange={e => setSelectedS(e.target.value)}
              className="bg-white border border-slate-200 text-purple-800 px-2.5 py-1.5 rounded-xl text-xs font-bold outline-none focus:ring-2 focus:ring-purple-500">
              {S_OPTIONS.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
            </select>
          )}
        </div>
      </div>

      {!hasGrades || mapelData.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-10 text-slate-300">
          <Award size={32} className="mb-2"/>
          <p className="text-sm text-slate-400 font-medium">Belum ada data nilai.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {mapelData.map(({ mapel, counts, total }) => (
            <div key={mapel}>
              <div className="flex justify-between items-center mb-1.5">
                <span className="text-xs font-semibold text-slate-600">{mapel}</span>
                <span className="text-[10px] text-slate-400 font-medium">{total} siswa</span>
              </div>
              <div className="flex h-7 rounded-lg overflow-hidden w-full gap-px">
                {KKTP_DEF.map((k, i) => {
                  const pct = total > 0 ? (counts[i]/total)*100 : 0;
                  if (pct === 0) return null;
                  return (
                    <div key={k.label}
                      title={`${k.label}: ${counts[i]} siswa (${pct.toFixed(0)}%)`}
                      style={{width:`${pct}%`, background: k.color}}
                      className="flex items-center justify-center transition-all relative group/bar">
                      {pct > 8 && <span className="text-white text-[9px] font-black">{counts[i]}</span>}
                      <div className="absolute bottom-full mb-1 left-1/2 -translate-x-1/2 bg-slate-800 text-white text-[9px] font-semibold px-2 py-1 rounded-lg whitespace-nowrap opacity-0 group-hover/bar:opacity-100 transition pointer-events-none z-10">
                        {k.label}: {counts[i]} ({pct.toFixed(0)}%)
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="flex mt-1.5 gap-3 flex-wrap">
                {KKTP_DEF.map((k, i) => counts[i] > 0 && (
                  <span key={k.label} className="text-[9px] font-bold flex items-center gap-1" style={{color: k.color}}>
                    <span className="w-1.5 h-1.5 rounded-full inline-block" style={{background:k.color}}></span>
                    {k.label} {counts[i]}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

// ==========================================
// KEHADIRAN CHART — pilih bulan, tampil Sakit/Izin/Alpha dalam persen
// ==========================================
const KehadiranChart = ({ attendance }) => {
  const BULAN_ID = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agt','Sep','Okt','Nov','Des'];
  const ABSEN_STATUS = [
    { key:'sakit', label:'Sakit', color:'#f59e0b', bg:'#fffbeb', border:'#fde68a', textColor:'#92400e' },
    { key:'izin',  label:'Izin',  color:'#3b82f6', bg:'#eff6ff', border:'#bfdbfe', textColor:'#1e40af' },
    { key:'alpha', label:'Alpha', color:'#ef4444', bg:'#fef2f2', border:'#fecaca', textColor:'#991b1b' },
  ];

  // Kumpulkan semua bulan yang punya data
  const bulanData = {};
  (attendance || []).forEach(a => {
    if (!a.tanggal) return;
    const bKey = a.tanggal.substring(0,7);
    if (!bulanData[bKey]) bulanData[bKey] = { hadir:0, sakit:0, izin:0, alpha:0, siswaAbsen:{} };
    if (a.status==='Hadir') bulanData[bKey].hadir++;
    else if (a.status==='Sakit') { bulanData[bKey].sakit++; if(a.siswaId||a.nama){const id=a.siswaId||a.nama; if(!bulanData[bKey].siswaAbsen[id])bulanData[bKey].siswaAbsen[id]={nama:a.nama||a.siswaId,sakit:0,izin:0,alpha:0}; bulanData[bKey].siswaAbsen[id].sakit++;} }
    else if (a.status==='Izin')  { bulanData[bKey].izin++;  if(a.siswaId||a.nama){const id=a.siswaId||a.nama; if(!bulanData[bKey].siswaAbsen[id])bulanData[bKey].siswaAbsen[id]={nama:a.nama||a.siswaId,sakit:0,izin:0,alpha:0}; bulanData[bKey].siswaAbsen[id].izin++; } }
    else if (a.status==='Alpha') { bulanData[bKey].alpha++; if(a.siswaId||a.nama){const id=a.siswaId||a.nama; if(!bulanData[bKey].siswaAbsen[id])bulanData[bKey].siswaAbsen[id]={nama:a.nama||a.siswaId,sakit:0,izin:0,alpha:0}; bulanData[bKey].siswaAbsen[id].alpha++;} }
  });

  const bulanKeys = Object.keys(bulanData).sort();
  const [selectedBulan, setSelectedBulan] = useState(bulanKeys[bulanKeys.length-1] || '');

  if (bulanKeys.length === 0) return (
    <div className="bg-white p-5 rounded-2xl border border-slate-100" style={{boxShadow:'0 1px 3px rgba(0,0,0,0.06)'}}>
      <h3 className="font-bold text-slate-700 text-sm mb-3 flex items-center gap-2">
        <CalendarCheck size={14} className="text-emerald-500"/> Ketidakhadiran Bulanan
      </h3>
      <div className="flex flex-col items-center justify-center py-10 text-slate-300">
        <CalendarCheck size={32} className="mb-2"/>
        <p className="text-sm text-slate-400 font-medium">Belum ada data kehadiran.</p>
      </div>
    </div>
  );

  const d = bulanData[selectedBulan] || { hadir:0, sakit:0, izin:0, alpha:0 };
  const totalSiswaHari = d.hadir + d.sakit + d.izin + d.alpha;
  const pctSakit = totalSiswaHari > 0 ? ((d.sakit/totalSiswaHari)*100) : 0;
  const pctIzin  = totalSiswaHari > 0 ? ((d.izin /totalSiswaHari)*100) : 0;
  const pctAlpha = totalSiswaHari > 0 ? ((d.alpha/totalSiswaHari)*100) : 0;
  const pctHadir = totalSiswaHari > 0 ? ((d.hadir/totalSiswaHari)*100) : 0;
  const bulanLabel = selectedBulan ? `${BULAN_ID[parseInt(selectedBulan.split('-')[1])-1]} ${selectedBulan.substring(0,4)}` : '';

  return (
    <div className="bg-white p-5 rounded-2xl border border-slate-100" style={{boxShadow:'0 1px 3px rgba(0,0,0,0.06)'}}>
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="font-bold text-slate-700 text-sm flex items-center gap-2">
            <CalendarCheck size={14} className="text-emerald-500"/> Ketidakhadiran Siswa
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">Sakit · Izin · Alpha dalam persen</p>
        </div>
        <select value={selectedBulan} onChange={e => setSelectedBulan(e.target.value)}
          className="bg-slate-50 border border-slate-200 text-slate-700 px-2.5 py-1.5 rounded-xl text-xs font-bold outline-none focus:ring-2 focus:ring-purple-500">
          {bulanKeys.map(k => (
            <option key={k} value={k}>{BULAN_ID[parseInt(k.split('-')[1])-1]} {k.substring(0,4)}</option>
          ))}
        </select>
      </div>

      {/* Hadir badge */}
      <div className="bg-emerald-50 border border-emerald-100 rounded-xl px-4 py-2.5 mb-4 flex items-center justify-between">
        <span className="text-xs font-semibold text-emerald-700">✓ Hadir — {bulanLabel}</span>
        <span className="text-xl font-black text-emerald-600">{pctHadir.toFixed(1)}%</span>
      </div>

      {/* 3 bar horizontal — Sakit, Izin, Alpha */}
      <div className="space-y-3">
        {[
          { key:'sakit', label:'Sakit', pct:pctSakit, count:d.sakit, ...ABSEN_STATUS[0] },
          { key:'izin',  label:'Izin',  pct:pctIzin,  count:d.izin,  ...ABSEN_STATUS[1] },
          { key:'alpha', label:'Alpha', pct:pctAlpha, count:d.alpha, ...ABSEN_STATUS[2] },
        ].map(s => (
          <div key={s.key}>
            <div className="flex justify-between items-center mb-1">
              <span className="text-xs font-semibold" style={{color:s.textColor}}>{s.label}</span>
              <div className="flex items-center gap-2">
                <span className="text-xs font-black" style={{color:s.color}}>{s.pct.toFixed(1)}%</span>
                <span className="text-[10px] text-slate-400">({s.count} sesi)</span>
              </div>
            </div>
            <div className="h-5 rounded-lg overflow-hidden" style={{background:'#f1f5f9'}}>
              <div className="h-full rounded-lg transition-all duration-500 flex items-center px-2"
                style={{width:`${Math.max(s.pct > 0 ? 4 : 0, s.pct)}%`, background:s.color}}>
                {s.pct > 8 && <span className="text-white text-[9px] font-black">{s.pct.toFixed(1)}%</span>}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Ringkasan angka */}
      <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-3 gap-2">
        {ABSEN_STATUS.map(s => (
          <div key={s.key} className="text-center p-2.5 rounded-xl border" style={{background:s.bg, borderColor:s.border}}>
            <p className="text-lg font-black" style={{color:s.color}}>{d[s.key] || 0}</p>
            <p className="text-[9px] font-bold mt-0.5" style={{color:s.textColor}}>{s.label}</p>
          </div>
        ))}
      </div>
    </div>
  );
};

// ==========================================
// KKTP PER SISWA — seluruh siswa, nilai sumatif S1-S4 per mapel
// ==========================================
const KKTPperSiswa = ({ students, allStudentsByKelas, grades, getIv, guruMapelMode, mapelGuru, activeTahun }) => {
  // S_OPTIONS dinamis dari data grades + opsi Nilai Akhir untuk semua guru
  const S_OPTIONS = React.useMemo(() => {
    const maxS = Math.max(0, ...grades.map(g => {
      let m = 0;
      for (let n = 1; n <= 8; n++) { if (g[`s${n}`] !== undefined && g[`s${n}`] !== '') m = n; }
      return m;
    }));
    const hasSas = grades.some(g => g.sas !== undefined && g.sas !== '');
    const opts = [{ key: 'akhir', label: 'Nilai Akhir' }]; // selalu ada di posisi pertama
    for (let i = 1; i <= Math.max(maxS, 1); i++) opts.push({ key: `s${i}`, label: `S${i}` });
    if (hasSas) opts.push({ key: 'sas', label: 'SAS' });
    return opts;
  }, [grades]);

  const [selectedS, setSelectedS] = useState('akhir');
  const [openKelas, setOpenKelas] = useState({}); // accordion state per kelas
  const [selectedKelasFilter, setSelectedKelasFilter] = useState('Semua Kelas'); // filter kelas guru mapel

  React.useEffect(() => {
    if (S_OPTIONS.length && !S_OPTIONS.find(o => o.key === selectedS)) {
      setSelectedS('akhir');
    }
  }, [S_OPTIONS]);

  const MAPEL_LIST = ['Pendidikan Pancasila','Bahasa Indonesia','Matematika','IPAS','Seni Budaya','Bahasa Madura'];
  const KKTP = [
    { label:'Kurang', color:'#ef4444', bg:'#fef2f2', border:'#fecaca' },
    { label:'Memadai',      color:'#f59e0b', bg:'#fffbeb', border:'#fde68a' },
    { label:'Baik',           color:'#3b82f6', bg:'#eff6ff', border:'#bfdbfe' },
    { label:'Istimewa',           color:'#10b981', bg:'#ecfdf5', border:'#a7f3d0' },
  ];
  const getKKTP = (v, mp) => { const iv = getIv ? getIv(mp) : [40, 65, 85]; return v <= iv[0] ? 0 : v <= iv[1] ? 1 : v <= iv[2] ? 2 : 3; };

  // Hitung nilai berdasarkan pilihan dropdown
  const getNilai = (g) => {
    if (selectedS === 'akhir') {
      const sKeys = ['s1','s2','s3','s4','s5','s6','s7','s8'];
      const vs = sKeys.map(k => parseFloat(g[k])).filter(v => !isNaN(v));
      const avg = vs.length ? vs.reduce((a,b)=>a+b,0)/vs.length : 0;
      const sas = parseFloat(g.sas ?? g.akhir);
      if (avg > 0 && !isNaN(sas)) return Math.round(avg * 0.7 + sas * 0.3);
      if (avg > 0) return Math.round(avg);
      if (!isNaN(sas)) return Math.round(sas);
      return null;
    }
    const v = parseFloat(g[selectedS]);
    return isNaN(v) ? null : v;
  };

  const KELAS_LIST_RAW = guruMapelMode && allStudentsByKelas ? Object.keys(allStudentsByKelas).sort() : null;
  const KELAS_LIST_SORTED = KELAS_LIST_RAW; // semua kelas untuk accordion
  // Daftar untuk dropdown filter (tambah Semua Kelas di depan)
  const KELAS_FILTER_OPTIONS = KELAS_LIST_RAW ? ['Semua Kelas', ...KELAS_LIST_RAW] : null;

  // Render satu kelompok siswa (shared guru kelas & mapel)
  const renderSiswaList = (siswaList, gradeList, mapelListToUse) => {
    const mapped = (siswaList || []).map((s, idx) => {
      const mapelNilai = mapelListToUse.map(m => {
        const g = (gradeList||[]).find(gd => gd.siswaId === s.id && gd.mapel === m);
        if (!g) return null;
        const v = getNilai(g);
        if (v === null) return null;
        const label = m.replace('Pendidikan ','Pend. ').replace('Bahasa ','B. ');
        return { mapel: label, nilai: v, kktp: getKKTP(v, m) };
      }).filter(Boolean);
      return { ...s, idx, mapelNilai };
    });
    if (!mapped.length) return <p className="text-slate-400 text-xs italic p-3">Belum ada data siswa.</p>;
    const labelKosong = S_OPTIONS.find(t=>t.key===selectedS)?.label || '';
    return (
      <div className="space-y-2">
        {mapped.map((s) => (
          <div key={s.id} className="p-3 rounded-xl border border-slate-100 hover:bg-slate-50 transition">
            <div className="flex items-center gap-2 mb-1.5">
              <div className="w-7 h-7 rounded-lg bg-slate-100 flex items-center justify-center shrink-0">
                <span className="text-[10px] font-black text-slate-500">{s.idx+1}</span>
              </div>
              <p className="text-xs font-bold text-slate-800">{s.nama}</p>
              {s.mapelNilai.length === 0 && <span className="text-[10px] text-slate-400 italic ml-1">— belum ada {labelKosong}</span>}
            </div>
            {s.mapelNilai.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pl-9">
                {s.mapelNilai.map(mn => {
                  const k = KKTP[mn.kktp];
                  return (
                    <span key={mn.mapel} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold border"
                      style={{background:k.bg, borderColor:k.border, color:k.color}}>
                      {mn.mapel}: {mn.nilai} · {k.label}
                    </span>
                  );
                })}
              </div>
            )}
          </div>
        ))}
      </div>
    );
  };

  // Guru kelas: siswaNilai biasa
  const siswaNilai = (students||[]).map(s => {
    const mapelNilai = MAPEL_LIST.map(m => {
      const g = (grades||[]).find(gd => gd.siswaId === s.id && gd.mapel === m);
      if (!g) return null;
      const v = getNilai(g);
      if (v === null) return null;
      return { mapel: m.replace('Pendidikan ','Pend. ').replace('Bahasa ','B. '), nilai: v, kktp: getKKTP(v, m) };
    }).filter(Boolean);
    return { ...s, mapelNilai };
  });

  return (
    <div className="bg-white rounded-2xl border border-slate-100 overflow-hidden" style={{boxShadow:'0 1px 3px rgba(0,0,0,0.06)'}}>
      <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-bold text-slate-800 text-sm flex items-center gap-2">
            <Users size={14} className="text-purple-600"/> KKTP per Siswa
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            {guruMapelMode ? `Capaian KKTP per kelas · ${mapelGuru}` : 'Capaian KKTP seluruh siswa'}
          </p>
        </div>
        {/* Dropdown filter kelas (guru mapel) + dropdown nilai */}
        <div className="flex items-center gap-2 flex-wrap">
          {KELAS_FILTER_OPTIONS && (
            <select value={selectedKelasFilter} onChange={e => setSelectedKelasFilter(e.target.value)}
              className="bg-purple-50 border border-purple-200 text-purple-800 px-2.5 py-1.5 rounded-xl text-xs font-bold outline-none focus:ring-2 focus:ring-purple-500">
              {KELAS_FILTER_OPTIONS.map(k => <option key={k} value={k}>{k}</option>)}
            </select>
          )}
          <select value={selectedS} onChange={e => setSelectedS(e.target.value)}
            className="bg-white border border-slate-200 text-purple-800 px-2.5 py-1.5 rounded-xl text-xs font-bold outline-none focus:ring-2 focus:ring-purple-500">
            {S_OPTIONS.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
          </select>
        </div>
      </div>

      <div className="p-4">
        {guruMapelMode && KELAS_LIST_SORTED ? (
          // ── GURU MAPEL: accordion dropdown per kelas ──
          <div className="space-y-2">
            {KELAS_LIST_SORTED
              .filter(kelas => selectedKelasFilter === 'Semua Kelas' || kelas === selectedKelasFilter)
              .map(kelas => {
              const siswaKelas = (allStudentsByKelas[kelas] || []).filter(s => !activeTahun || s.tahun === activeTahun).sort((a,b)=>a.nama.localeCompare(b.nama));
              const gradesKelas = (grades || []).filter(g => g.kelas === kelas && g.mapel === mapelGuru);
              const isOpen = openKelas[kelas] !== false; // default open
              const countSiswa = siswaKelas.length;
              const countHasNilai = siswaKelas.filter(s => gradesKelas.find(g => g.siswaId === s.id && getNilai(g) !== null)).length;
              return (
                <div key={kelas} className="border border-slate-100 rounded-xl overflow-hidden">
                  {/* Accordion header — tombol dropdown */}
                  <button
                    onClick={() => setOpenKelas(prev => ({...prev, [kelas]: !isOpen}))}
                    className="w-full flex items-center justify-between px-4 py-3 bg-slate-50 hover:bg-purple-50 transition text-left">
                    <div className="flex items-center gap-2.5">
                      <span className={`transition-transform duration-200 ${isOpen ? 'rotate-90' : ''}`}>
                        <ChevronRight size={14} className="text-purple-600"/>
                      </span>
                      <span className="text-xs font-black text-purple-800">{kelas}</span>
                      <span className="text-[10px] text-slate-400">{countSiswa} siswa</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {countHasNilai > 0
                        ? <span className="text-[10px] font-bold text-emerald-600 bg-emerald-50 border border-emerald-100 px-2 py-0.5 rounded-full">{countHasNilai} punya nilai</span>
                        : <span className="text-[10px] text-amber-500 italic">belum ada nilai</span>}
                    </div>
                  </button>
                  {/* Accordion content */}
                  {isOpen && (
                    <div className="p-3">
                      {renderSiswaList(siswaKelas, gradesKelas, [mapelGuru])}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          // ── GURU KELAS: tampilan biasa ──
          siswaNilai.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-slate-300">
              <Users size={32} className="mb-2"/>
              <p className="text-sm text-slate-400 font-medium">Belum ada data siswa.</p>
            </div>
          ) : (
            <div className="space-y-2">
              {siswaNilai.map((s, idx) => (
                <div key={s.id} className="p-3 rounded-xl border border-slate-100 hover:bg-slate-50 transition">
                  <div className="flex items-center gap-2 mb-1.5">
                    <div className="w-7 h-7 rounded-lg bg-slate-100 flex items-center justify-center shrink-0">
                      <span className="text-[10px] font-black text-slate-500">{idx+1}</span>
                    </div>
                    <p className="text-xs font-bold text-slate-800">{s.nama}</p>
                    {s.mapelNilai.length === 0 && <span className="text-[10px] text-slate-400 italic ml-1">— belum ada {S_OPTIONS.find(t=>t.key===selectedS)?.label}</span>}
                  </div>
                  {s.mapelNilai.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pl-9">
                      {s.mapelNilai.map(mn => {
                        const k = KKTP[mn.kktp];
                        return (
                          <span key={mn.mapel} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold border"
                            style={{background:k.bg, borderColor:k.border, color:k.color}}>
                            {mn.mapel}: {mn.nilai} · {k.label}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )
        )}
      </div>
    </div>
  );
};

// ==========================================
// 1. DASHBOARD COMPONENT
// ==========================================
// Komponen GrafikDistribusi
const GrafikDistribusi = ({ students, grades, mapelList }) => {
  const [selectedMapel, setSelectedMapel] = React.useState(mapelList[0] || '');
  const KKM = 70;
  const data = students.map(s => {
    const rec = grades.find(g => (g.siswaId === s.id || g.id === s.id) && g.mapel === selectedMapel);
    if (!rec) return null;
    const sKeys = ['s1','s2','s3','s4','s5','s6','s7','s8'];
    const vs = sKeys.map(k => parseFloat(rec[k])).filter(v => !isNaN(v));
    if (!vs.length) return null;
    const rata = vs.reduce((a,b)=>a+b,0)/vs.length;
    const akhir = parseFloat(rec.akhir);
    const nilai = !isNaN(akhir) ? (rata+akhir)/2 : rata;
    return { nama: s.nama, nilai };
  }).filter(Boolean).sort((a,b) => b.nilai - a.nilai);
  const svgW = 520; const svgH = 185; const padL = 16; const padR = 16; const padT = 24; const padB = 55;
  const chartW = svgW - padL - padR; const chartH = svgH - padT - padB;
  const barW = data.length > 0 ? Math.min(36, Math.floor((chartW - (data.length-1)*4) / data.length)) : 36;
  const totalBarW = data.length * barW + (data.length-1) * 4;
  const startX = padL + (chartW - totalBarW) / 2;
  return (
    <div>
      <div className="flex items-center gap-3 mb-2">
        <h4 className="text-sm font-black text-slate-700">Distribusi Nilai Siswa</h4>
        <select value={selectedMapel} onChange={e => setSelectedMapel(e.target.value)}
          className="text-xs border border-slate-200 bg-white rounded-lg px-2 py-1 outline-none font-bold text-slate-600">
          {mapelList.map(m => <option key={m} value={m}>{m}</option>)}
        </select>
        <span className="text-xs text-slate-400 ml-auto">merah = di bawah KKM 70</span>
      </div>
      {data.length === 0 ? (
        <div className="bg-slate-50 rounded-xl p-6 text-center text-slate-300 text-sm">Belum ada data nilai</div>
      ) : (
        <div className="bg-slate-50 rounded-xl p-3 overflow-x-auto">
          <svg viewBox={'0 0 ' + svgW + ' ' + svgH} className="w-full max-w-lg" style={{minWidth: Math.max(300, data.length*44)}}>
            {[0,25,50,75,100].map(v => {
              const y = padT + chartH - (v/100)*chartH;
              return <line key={v} x1={padL} y1={y} x2={svgW-padR} y2={y} stroke="#e2e8f0" strokeWidth="1"/>;
            })}
            <line x1={padL} y1={padT + chartH - (KKM/100)*chartH} x2={svgW-padR} y2={padT + chartH - (KKM/100)*chartH}
              stroke="#f59e0b" strokeWidth="1.5" strokeDasharray="4,3"/>
            {data.map((d,i) => {
              const x = startX + i*(barW+4);
              const h = Math.max(3, (d.nilai/100)*chartH);
              const y = padT + chartH - h;
              const col = d.nilai >= KKM ? '#4f46e5' : '#ef4444';
              const light = d.nilai >= KKM ? '#eef2ff' : '#fef2f2';
              return (
                <g key={i}>
                  <title>{d.nama}</title>
                  <rect x={x} y={padT} width={barW} height={chartH} fill={light} rx="3"/>
                  <rect x={x} y={y} width={barW} height={h} fill={col} rx="3" opacity="0.85"/>
                  <text x={x+barW/2} y={y-4} fontSize="9" fill={col} textAnchor="middle" fontWeight="800">{d.nilai.toFixed(0)}</text>
                  <text x={x+barW/2} y={padT+chartH+14} fontSize="7.5" fill="#64748b" textAnchor="end" transform={"rotate(-40 " + (x+barW/2) + " " + (padT+chartH+14) + ")"}>{d.nama}</text>
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </div>
  );
};

// ─────────────────────────────────────────────────────────────
// Helper: status tanggal berdasarkan kalender akademik
// ─────────────────────────────────────────────────────────────
const getStatusTanggal = (tanggal, kalenderData) => {
  if (!tanggal) return { status: 'unknown', label: '', warna: '' };
  const { hariMerah = {}, hariFakultatif = {}, awal = '', akhir = '' } = kalenderData || {};
  const dt = new Date(tanggal + 'T00:00:00');
  const dow = dt.getDay(); // 0=Minggu
  if (dow === 0) return { status: 'minggu', label: 'Hari Minggu', warna: 'blue' };
  if (awal && akhir && (tanggal < awal || tanggal > akhir))
    return { status: 'luar_rentang', label: 'Luar Rentang Semester', warna: 'slate' };
  if (hariMerah[tanggal]) return { status: 'libur', label: hariMerah[tanggal] || 'Hari Libur', warna: 'red' };
  if (hariFakultatif[tanggal]) return { status: 'fakultatif', label: hariFakultatif[tanggal] || 'Efektif Fakultatif', warna: 'amber' };
  return { status: 'efektif', label: 'Hari Efektif', warna: 'emerald' };
};

const BLOCKED_STATUSES = ['minggu', 'libur', 'luar_rentang'];

const Dashboard = ({ profile, students, attendance, journals, grades, ctx, setActiveTab, guruMapelMode, jadwalData, kalenderData }) => {
  const today = getTodayDate();
  const todayAttendance = attendance.filter(a => a.tanggal === today);
  const presentToday = todayAttendance.filter(a => a.status === 'Hadir').length;
  const absentToday = students.length - presentToday;
  const isAbsenLengkap = todayAttendance.length === students.length && students.length > 0;
  const todayJournals = journals.filter(j => j.tanggal === today);
  const latestJournals = [...journals].sort((a,b) => new Date(b.tanggal) - new Date(a.tanggal)).slice(0, 3);

  // ============================================================
  // SEMI-AI ANALYSIS
  // ============================================================
  const analysis = (() => {
    // --- Analisis Nilai ---
    let nilaiList = [];
    students.forEach(s => {
      // Ambil semua nilai dari semua mapel untuk siswa ini
      const gradeRecords = grades.filter(g => g.siswaId === s.id);
      gradeRecords.forEach(g => {
        let sum = 0, cnt = 0;
        [1,2,3,4,5,6,7,8].forEach(n => {
          if (g[`s${n}`]) { sum += Number(g[`s${n}`]); cnt++; }
        });
        const avg = cnt > 0 ? sum / cnt : 0;
        const akhir = Number(g.akhir || 0);
        let final = 0;
        if (avg > 0 && akhir > 0) final = (avg + akhir) / 2;
        else if (avg > 0) final = avg;
        else if (akhir > 0) final = akhir;
        if (final > 0) nilaiList.push({ siswaId: s.id, final });
      });
    });

    const rataRataKelas = nilaiList.length > 0
      ? nilaiList.reduce((s, v) => s + v.final, 0) / nilaiList.length
      : null;

    let statusNilai = null;
    if (rataRataKelas !== null) {
      if (rataRataKelas >= 75) statusNilai = 'baik';
      else if (rataRataKelas >= 60) statusNilai = 'cukup';
      else statusNilai = 'perhatian';
    }

    // --- Analisis Absensi per siswa (seluruh semester) ---
    // Hitung semua ketidakhadiran: Alpha + Izin + Sakit
    const absensiPerSiswa = {}; // { siswaId: { total, alpha, izin, sakit } }
    attendance.forEach(a => {
      if (a.status !== 'Hadir') {
        if (!absensiPerSiswa[a.siswaId]) absensiPerSiswa[a.siswaId] = { total: 0, alpha: 0, izin: 0, sakit: 0 };
        absensiPerSiswa[a.siswaId].total++;
        if (a.status === 'Alpha') absensiPerSiswa[a.siswaId].alpha++;
        else if (a.status === 'Izin') absensiPerSiswa[a.siswaId].izin++;
        else if (a.status === 'Sakit') absensiPerSiswa[a.siswaId].sakit++;
      }
    });

    // --- Nilai rendah per siswa per mapel ---
    const nilaiRendahPerSiswa = {}; // { siswaId: [{ mapel, nilai }] }
    const rataPerSiswa = {};        // { siswaId: rataRata }
    students.forEach(s => {
      const gradeRecords = grades.filter(g => g.siswaId === s.id);
      let totalFinal = 0, countFinal = 0;
      gradeRecords.forEach(g => {
        let sum = 0, cnt = 0;
        [1,2,3,4,5,6,7,8].forEach(n => {
          if (g[`s${n}`]) { sum += Number(g[`s${n}`]); cnt++; }
        });
        const avg = cnt > 0 ? sum / cnt : 0;
        const akhir = Number(g.akhir || 0);
        let final = 0;
        if (avg > 0 && akhir > 0) final = (avg + akhir) / 2;
        else if (avg > 0) final = avg;
        else if (akhir > 0) final = akhir;
        if (final > 0) {
          totalFinal += final; countFinal++;
          if (final < 70) {
            if (!nilaiRendahPerSiswa[s.id]) nilaiRendahPerSiswa[s.id] = [];
            nilaiRendahPerSiswa[s.id].push({ mapel: g.mapel || g.kelas || '-', nilai: Math.round(final) });
            // Sort mapel dari nilai terendah
            nilaiRendahPerSiswa[s.id].sort((a, b) => a.nilai - b.nilai);
          }
        }
      });
      if (countFinal > 0) rataPerSiswa[s.id] = totalFinal / countFinal;
    });

    // --- Siswa perlu perhatian: kebalikan dari siswa terbaik ---
    // Urutkan dari skorKebaikan TERENDAH (nilai rendah + absen banyak)
    const siswaPerhatian = students
      .filter(s => rataPerSiswa[s.id] != null || absensiPerSiswa[s.id] != null)
      .map(s => {
        const absen = absensiPerSiswa[s.id];
        const rata = rataPerSiswa[s.id] || 0;
        const absenPenalty = absen ? absen.total * 2 : 0;
        const skorKebaikan = rata - absenPenalty;
        const absenDetail = absen
          ? `Absen ${absen.total}x (S:${absen.sakit} I:${absen.izin} A:${absen.alpha})`
          : null;
        const mapelRendah = nilaiRendahPerSiswa[s.id]
          ? nilaiRendahPerSiswa[s.id].map(m => `${m.mapel} (${m.nilai})`).join(', ')
          : null;
        return {
          ...s, skorKebaikan, rata: Math.round((rata || 0) * 10) / 10,
          absenTotal: absen ? absen.total : 0,
          alasanList: [
            mapelRendah ? `Nilai rendah: ${mapelRendah}` : null,
            absenDetail,
          ].filter(Boolean)
        };
      })
      .sort((a, b) => a.skorKebaikan - b.skorKebaikan) // terendah di atas = paling perlu perhatian
      .slice(0, 5);

    // --- Top Siswa Terbaik: nilai rata-rata tertinggi + absen paling sedikit ---
    const topSiswa = students
      .filter(s => rataPerSiswa[s.id] != null)
      .map(s => {
        const absen = absensiPerSiswa[s.id];
        const rata = rataPerSiswa[s.id];
        // Skor kebaikan: nilai tinggi + absen sedikit
        const absenPenalty = absen ? absen.total * 2 : 0;
        const skorKebaikan = rata - absenPenalty;
        return { ...s, rata: Math.round(rata * 10) / 10, absenTotal: absen ? absen.total : 0, skorKebaikan };
      })
      .sort((a, b) => b.skorKebaikan - a.skorKebaikan) // terbaik di atas
      .slice(0, 5);

    // --- Rekomendasi berbasis KKTP Kurikulum Merdeka ---
    const rekomendasi = [];
    // Hitung distribusi KKTP seluruh kelas
    const kktpCount = [0,0,0,0]; // [Kurang, Memadai, Baik, Istimewa]
    nilaiList.forEach(v => {
      if (v <= 40) kktpCount[0]++;
      else if (v <= 65) kktpCount[1]++;
      else if (v <= 85) kktpCount[2]++;
      else kktpCount[3]++;
    });
    if (kktpCount[0] > 0)
      rekomendasi.push({ teks: `${kktpCount[0]} siswa masih berkategori Kurang (0–40). Pertimbangkan intervensi intensif.`, warna: 'rose' });
    if (kktpCount[1] > 0)
      rekomendasi.push({ teks: `${kktpCount[1]} siswa berkategori Memadai (41–65). Dorong dengan pembelajaran diferensiasi.`, warna: 'amber' });
    if (Object.values(absensiPerSiswa).some(v => v.total > 3))
      rekomendasi.push({ teks: 'Beberapa siswa sering tidak hadir. Koordinasikan dengan orang tua.', warna: 'amber' });
    if (!guruMapelMode && absentToday > 3 && todayAttendance.length > 0)
      rekomendasi.push({ teks: `${absentToday} siswa tidak hadir hari ini. Cek kondisi siswa.`, warna: 'amber' });
    if (kktpCount[2] + kktpCount[3] > 0 && kktpCount[0] === 0 && kktpCount[1] === 0)
      rekomendasi.push({ teks: `Seluruh siswa sudah Baik/Istimewa. Pertahankan strategi pembelajaran!`, warna: 'emerald' });
    if (rekomendasi.length === 0)
      rekomendasi.push({ teks: 'Kondisi kelas stabil. Terus pantau perkembangan setiap siswa.', warna: 'emerald' });

    return { rataRataKelas, statusNilai, siswaPerhatian, topSiswa, rekomendasi, absentToday, hasGrades: nilaiList.length > 0 };
  })();

  // Compute jadwal hari ini
  const HARI_NAMES = ['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'];
  const hariIniName = HARI_NAMES[new Date().getDay()];
  const jadwalHariIni = (jadwalData && jadwalData[hariIniName]) ? jadwalData[hariIniName] : [];
  const mapelHariIni = [...new Set(jadwalHariIni.filter(j=>j&&j.mapel&&j.mapel.toLowerCase()!=='istirahat'&&j.mapel.toLowerCase()!=='upacara').map(j=>j.mapel))];
  const shortMapel = (m) => m.replace('Pendidikan ','Pend. ').replace('Bahasa ','B. ');

  // Helper greeting
  const getGreeting = () => {
    const h = new Date().getHours();
    if (h < 11) return 'Selamat Pagi';
    if (h < 15) return 'Selamat Siang';
    if (h < 18) return 'Selamat Sore';
    return 'Selamat Malam';
  };

  return (
    <div className="space-y-5 max-w-6xl mx-auto animate-fade-in">

      {/* ── TOP BANNER — Purple Gradient ── */}
      <div className="rounded-3xl overflow-hidden relative" style={{background:'linear-gradient(135deg,#581c87 0%,#6d28d9 55%,#4338ca 100%)'}}>
        {/* Dekorasi blur kanan atas */}
        <div className="absolute top-0 right-0 w-48 h-48 rounded-full pointer-events-none opacity-25"
          style={{background:'radial-gradient(circle,#c4b5fd,transparent)',filter:'blur(50px)',marginRight:'-20px',marginTop:'-20px'}}/>
        {/* Gelombang bawah dekoratif */}
        <div className="absolute bottom-0 left-0 right-0 h-20 opacity-10 pointer-events-none overflow-hidden">
          <svg viewBox="0 0 400 80" preserveAspectRatio="none" style={{width:'100%',height:'100%'}}>
            <path d="M0,40 C60,10 140,70 200,40 C260,10 340,70 400,40 L400,80 L0,80 Z" fill="white"/>
            <path d="M0,55 C80,25 160,75 240,50 C300,30 360,65 400,50 L400,80 L0,80 Z" fill="white" opacity="0.5"/>
          </svg>
        </div>

        <div className="relative z-10 p-5 md:p-6">
          {/* Greeting */}
          <p className="text-yellow-300 text-sm font-semibold mb-0.5 flex items-center gap-1.5">
            ☀️ {getGreeting()},
          </p>
          <h2 className="text-white font-black text-xl md:text-2xl leading-tight mb-4">
            Siap Memulai Kelas Hari Ini?
          </h2>

          {/* Card Jadwal — sub-card semi-transparent */}
          {(() => {
            const todayStr = new Date().toISOString().slice(0,10);
            const statusHariIni = getStatusTanggal(todayStr, kalenderData);
            const BADGE_STYLE = {
              red:     'bg-red-500/80 text-white',
              blue:    'bg-blue-500/80 text-white',
              amber:   'bg-amber-400/80 text-white',
              slate:   'bg-slate-500/80 text-white',
              emerald: '',
            };
            const badgeStyle = BADGE_STYLE[statusHariIni.warna] || '';
            return (
              <div className="rounded-2xl p-4 mb-4"
                style={{background:'rgba(255,255,255,0.12)',border:'1px solid rgba(255,255,255,0.2)'}}>
                <p className="text-purple-200 text-[10px] font-bold uppercase tracking-widest mb-3 flex items-center gap-1.5">
                  ≡ JADWAL MENGAJAR ANDA
                </p>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      <h3 className="text-white font-black text-lg leading-tight">Jadwal Hari Ini</h3>
                      {statusHariIni.status !== 'efektif' && badgeStyle && (
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${badgeStyle}`}>
                          {statusHariIni.status === 'minggu'      ? '🔴 Hari Minggu' :
                           statusHariIni.status === 'libur'       ? `🔴 ${statusHariIni.label}` :
                           statusHariIni.status === 'fakultatif'  ? `🟡 ${statusHariIni.label}` :
                           statusHariIni.status === 'luar_rentang'? '⚫ Luar Rentang' : ''}
                        </span>
                      )}
                    </div>
                    <p className="text-purple-200 text-sm mb-2">{hariIniName}</p>
                    {BLOCKED_STATUSES.includes(statusHariIni.status) ? (
                      <p className="text-purple-300 text-sm italic">Tidak ada kegiatan belajar mengajar hari ini</p>
                    ) : jadwalHariIni.length === 0 ? (
                      <p className="text-purple-300 text-sm">Tidak ada jadwal untuk hari ini</p>
                    ) : (
                      <div className="space-y-1">
                        {jadwalHariIni.filter(j=>j&&j.mapel&&j.mapel.toLowerCase()!=='istirahat').slice(0,3).map((j,i) => (
                          <p key={i} className="text-white text-xs bg-white/10 rounded-lg px-2 py-1 inline-block mr-1.5">
                            {shortMapel(j.mapel)} {j.jamMulai ? `${j.jamMulai}` : ''}
                          </p>
                        ))}
                        {jadwalHariIni.length > 3 && <p className="text-purple-300 text-xs">+{jadwalHariIni.length - 3} lagi...</p>}
                      </div>
                    )}
                  </div>
                  <div className="w-12 h-12 rounded-full flex items-center justify-center shrink-0"
                    style={{background:'rgba(255,255,255,0.15)'}}>
                    <Bell size={22} className="text-yellow-300" fill="currentColor"/>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Pills info bawah: Tahun Ajaran & Semester */}
          <div className="flex gap-3">
            <div className="flex items-center gap-2.5 rounded-2xl px-4 py-3 flex-1"
              style={{background:'rgba(255,255,255,0.12)',border:'1px solid rgba(255,255,255,0.2)'}}>
              <div className="w-9 h-9 rounded-xl flex items-center justify-center text-lg"
                style={{background:'rgba(255,255,255,0.15)'}}>📅</div>
              <div>
                <p className="text-purple-200 text-[9px] font-bold uppercase tracking-wide">TAHUN AJARAN</p>
                <p className="text-white font-black text-sm leading-tight">{ctx.activeTahun}</p>
              </div>
            </div>
            <div className="flex items-center gap-2.5 rounded-2xl px-4 py-3 flex-1"
              style={{background:'rgba(255,255,255,0.12)',border:'1px solid rgba(255,255,255,0.2)'}}>
              <div className="w-9 h-9 rounded-xl flex items-center justify-center text-lg"
                style={{background:'rgba(255,255,255,0.15)'}}>📚</div>
              <div>
                <p className="text-purple-200 text-[9px] font-bold uppercase tracking-wide">SEMESTER</p>
                <p className="text-white font-black text-sm leading-tight">{ctx.activeSemester}</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ── MENU LAYANAN — Grid 4 kolom ── */}
      <div className="bg-white rounded-2xl p-5 shadow-sm" style={{border:'1px solid #ede9fe'}}>
        <h3 className="font-black text-slate-800 text-sm mb-4 uppercase tracking-wider">Menu Layanan</h3>
        <div className="grid grid-cols-4 gap-3">
          {[
            { id:'students',   icon:Users,         label:'Data Siswa', bg:'#eff6ff', color:'#1d4ed8', iconBg:'#dbeafe' },
            { id:'attendance', icon:CheckSquare,   label:'Absensi',    bg:'#f0fdf4', color:'#15803d', iconBg:'#dcfce7' },
            { id:'akademik',   icon:CalendarCheck, label:'Akademik',   bg:'#f0f9ff', color:'#0369a1', iconBg:'#e0f2fe' },
            { id:'journal',    icon:BookOpen,      label:'Jurnal',     bg:'#fdf4ff', color:'#7e22ce', iconBg:'#f3e8ff' },
            { id:'grades',     icon:Award,         label:'Nilai',      bg:'#fff7ed', color:'#c2410c', iconBg:'#ffedd5' },
            { id:'statistik',  icon:TrendingUp,    label:'Statistik',  bg:'#f5f3ff', color:'#6d28d9', iconBg:'#ede9fe' },
            { id:'tools',      icon:FolderOpen,    label:'Perangkat',  bg:'#fffbeb', color:'#b45309', iconBg:'#fef3c7' },
            ...(!guruMapelMode ? [{ id:'bukuinduk', icon:FileText,    label:'Rapor dan Buku Induk', bg:'#fdf2f8', color:'#be185d', iconBg:'#fce7f3' }] : []),
          ].map(item => (
            <button key={item.id} onClick={() => setActiveTab(item.id)}
              className="flex flex-col items-center gap-2 p-3 rounded-2xl transition-all active:scale-95 hover:shadow-md"
              style={{background:item.bg}}>
              <div className="w-12 h-12 rounded-xl flex items-center justify-center"
                style={{background:item.iconBg}}>
                <item.icon size={22} style={{color:item.color}}/>
              </div>
              <span className="text-[10px] font-bold text-slate-600 text-center leading-tight">{item.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* ── ALERTS ── */}
      {(!guruMapelMode && !isAbsenLengkap) || todayJournals.length === 0 ? (
        <div className="flex flex-col sm:flex-row gap-3">
          {!guruMapelMode && !isAbsenLengkap && (
            <div className="flex-1 bg-amber-50 border border-amber-200/60 px-4 py-3 rounded-xl flex items-center gap-3">
              <div className="w-8 h-8 bg-amber-100 rounded-lg flex items-center justify-center shrink-0"><Bell size={15} className="text-amber-500" /></div>
              <div className="flex-1 min-w-0">
                <p className="text-amber-800 text-sm font-bold">Absensi belum lengkap</p>
                <p className="text-amber-600 text-xs">Segera lengkapi absensi siswa hari ini.</p>
              </div>
              <button onClick={() => setActiveTab('attendance')} className="text-xs bg-amber-500 text-white px-3 py-1.5 rounded-lg font-semibold hover:bg-amber-600 transition shrink-0">Isi</button>
            </div>
          )}
          {todayJournals.length === 0 && (
            <div className="flex-1 bg-blue-50 border border-blue-200/60 px-4 py-3 rounded-xl flex items-center gap-3">
              <div className="w-8 h-8 bg-blue-100 rounded-lg flex items-center justify-center shrink-0"><BookOpen size={15} className="text-blue-500" /></div>
              <div className="flex-1 min-w-0">
                <p className="text-blue-800 text-sm font-bold">Jurnal hari ini kosong</p>
                <p className="text-blue-600 text-xs">Belum ada catatan mengajar hari ini.</p>
              </div>
              <button onClick={() => setActiveTab('journal')} className="text-xs bg-purple-700 text-white px-3 py-1.5 rounded-lg font-semibold hover:bg-purple-800 transition shrink-0">Tambah</button>
            </div>
          )}
        </div>
      ) : null}

    </div>
  );
};

// ==========================================
// STATISTIK VIEW — semua widget analitik
// ==========================================
const StatistikView = ({ students, allStudentsByKelas, attendance, grades, journals, ctx, guruMapelMode, mapelGuru }) => {
  // Interval KKTP disimpan per mata pelajaran (tingkat kesukaran tiap mapel bisa berbeda)
  const { getIv, saveIv } = useKktpIntervals(ctx.dbId);
  const MAPEL_STAT = mapelGuruKelas(ctx.loggedInKelas);
  const [selMapelIv, setSelMapelIv] = useState(MAPEL_STAT[0]);
  const mapelIv = guruMapelMode && mapelGuru ? mapelGuru : selMapelIv;
  const kktpInterval = getIv(mapelIv);

  // Guru mapel: load attendance_mapel langsung dari Firestore (semua kelas)
  const [mapelAttendance, setMapelAttendance] = useState([]);
  React.useEffect(() => {
    if (!guruMapelMode || !ctx.dbId) return;
    const unsub = onSnapshot(collection(db, 'users', ctx.dbId, 'attendance_mapel'), snap => {
      setMapelAttendance(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    });
    return () => unsub();
  }, [guruMapelMode, ctx.dbId]);

  // attendance efektif: guru mapel pakai mapelAttendance, guru kelas pakai attendance prop
  const effectiveAttendance = guruMapelMode
    ? mapelAttendance.filter(a => a.tahun === ctx.activeTahun && a.semester === ctx.activeSemester)
    : attendance;
  const [editInterval, setEditInterval] = useState(false);
  const [tempInterval, setTempInterval] = useState([40, 65, 85]);

  // Untuk guru mapel: filter grades hanya ke mapelGuru (exclude formatif __formatif__mapel__)
  const effectiveGrades = guruMapelMode && mapelGuru
    ? grades.filter(g => g.mapel === mapelGuru)
    : grades;

  const analysis = (() => {
    let nilaiList = [];
    students.forEach(s => {
      const gradeRecords = effectiveGrades.filter(g => g.siswaId === s.id);
      gradeRecords.forEach(g => {
        let sum = 0, cnt = 0;
        [1,2,3,4,5,6,7,8].forEach(n => { if (g[`s${n}`]) { sum += Number(g[`s${n}`]); cnt++; } });
        const avg = cnt > 0 ? sum / cnt : 0;
        const akhir = Number(g.sas || g.akhir || 0);
        let final = 0;
        if (avg > 0 && akhir > 0) final = (avg * 0.7) + (akhir * 0.3);
        else if (avg > 0) final = avg;
        else if (akhir > 0) final = akhir;
        if (final > 0) nilaiList.push({ siswaId: s.id, final });
      });
    });
    return { hasGrades: nilaiList.length > 0 };
  })();

  const handleSaveInterval = () => {
    const iv = tempInterval.map(Number);
    if (iv[0] >= iv[1] || iv[1] >= iv[2] || iv.some(v => isNaN(v) || v < 0 || v > 100)) return;
    saveIv(mapelIv, iv);
    setEditInterval(false);
  };

  return (
    <div className="space-y-5 max-w-6xl mx-auto animate-fade-in">
      {/* Header */}
      <div className="rounded-2xl px-5 py-4 flex items-center gap-3" style={{background:'linear-gradient(135deg,#5b21b6,#4338ca)'}}>
        <div className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
          <TrendingUp size={20} className="text-white"/>
        </div>
        <div>
          <h2 className="text-white font-black text-lg leading-tight">Statistik & Analitik</h2>
          <p className="text-purple-200 text-xs">{ctx.activeSemester} · {ctx.activeTahun} · {guruMapelMode ? `Guru ${mapelGuru}` : ctx.loggedInKelas}</p>
        </div>
      </div>

      {/* Interval KKTP + Distribusi KKTP */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Card Interval KKTP — bisa diedit */}
        <div className="bg-white p-5 rounded-2xl border border-slate-100" style={{boxShadow:'0 1px 3px rgba(0,0,0,0.06)'}}>
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-bold text-slate-700 text-sm">Interval KKTP</h3>
            <button onClick={() => { setTempInterval([...kktpInterval]); setEditInterval(v => !v); }}
              className="text-[10px] font-bold text-purple-600 hover:text-purple-800 bg-purple-50 px-2 py-1 rounded-lg transition">
              {editInterval ? 'Batal' : '✏ Edit'}
            </button>
          </div>
          {guruMapelMode && mapelGuru ? (
            <p className="text-[11px] font-bold text-purple-700 bg-purple-50 rounded-lg px-2.5 py-1.5 mb-3">📚 {mapelGuru}</p>
          ) : (
            <select value={selMapelIv} onChange={e => { setSelMapelIv(e.target.value); setEditInterval(false); }}
              className="w-full mb-3 border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-bold text-slate-700 outline-none focus:ring-2 focus:ring-purple-400 bg-white">
              {MAPEL_STAT.map(m => <option key={m} value={m}>{m}</option>)}
            </select>
          )}
          {editInterval ? (
            <div className="space-y-3">
              <p className="text-[10px] text-slate-400">Atur batas atas tiap kategori untuk <b>{mapelIv}</b> (0–100):</p>
              {[
                { label:'Kurang ≤', idx:0, color:'text-rose-600' },
                { label:'Memadai ≤',      idx:1, color:'text-amber-600' },
                { label:'Baik ≤',           idx:2, color:'text-blue-600' },
              ].map(row => (
                <div key={row.idx} className="flex items-center gap-2">
                  <span className={`text-xs font-bold w-32 ${row.color}`}>{row.label}</span>
                  <input type="number" min="0" max="100" value={tempInterval[row.idx]}
                    onChange={e => { const nv=[...tempInterval]; nv[row.idx]=Number(e.target.value); setTempInterval(nv); }}
                    className="w-16 border border-slate-200 rounded-lg px-2 py-1 text-xs text-center font-black outline-none focus:ring-2 focus:ring-purple-400"/>
                </div>
              ))}
              <div className="text-[10px] text-slate-400">Istimewa: &gt; {tempInterval[2]}</div>
              <button onClick={handleSaveInterval}
                className="w-full bg-purple-700 text-white text-xs font-bold py-2 rounded-xl hover:bg-purple-800 transition">
                Simpan Interval
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              {[
                { label:'Kurang', range:`0 – ${kktpInterval[0]}`,                       color:'bg-rose-500',    light:'bg-rose-50 border-rose-100 text-rose-700' },
                { label:'Memadai',      range:`${kktpInterval[0]+1} – ${kktpInterval[1]}`,    color:'bg-amber-400',   light:'bg-amber-50 border-amber-100 text-amber-700' },
                { label:'Baik',           range:`${kktpInterval[1]+1} – ${kktpInterval[2]}`,    color:'bg-blue-500',    light:'bg-blue-50 border-blue-100 text-blue-700' },
                { label:'Istimewa',           range:`${kktpInterval[2]+1} – 100`,                   color:'bg-emerald-500', light:'bg-emerald-50 border-emerald-100 text-emerald-700' },
              ].map(k => (
                <div key={k.label} className={`flex items-center justify-between px-3 py-2 rounded-xl border text-xs font-semibold ${k.light}`}>
                  <div className="flex items-center gap-2">
                    <span className={`w-2.5 h-2.5 rounded-full ${k.color}`}></span>
                    {k.label}
                  </div>
                  <span className="font-bold">{k.range}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-2 bg-white p-5 rounded-2xl border border-slate-100" style={{boxShadow:'0 1px 3px rgba(0,0,0,0.06)'}}>
          <KKTPChart grades={effectiveGrades} hasGrades={analysis.hasGrades} getIv={getIv} mapelGuru={guruMapelMode ? mapelGuru : null} allStudentsByKelas={guruMapelMode ? allStudentsByKelas : null} />
        </div>
      </div>

      {/* KKTP per Siswa */}
      <KKTPperSiswa students={students} allStudentsByKelas={allStudentsByKelas} grades={effectiveGrades} getIv={getIv} guruMapelMode={guruMapelMode} mapelGuru={mapelGuru} activeTahun={ctx.activeTahun} />
    </div>
  );
};

// ==========================================
// 2. STUDENT COMPONENT
// ==========================================
// ==========================================
// DATA PESERTA DIDIK LENGKAP — konstanta & helper
// ==========================================
const AGAMA_OPTIONS = ['Islam', 'Kristen', 'Katolik', 'Hindu', 'Buddha', 'Konghucu', 'Lainnya'];
const SISWA_BASIC = { nisn: '', nis: '', nama: '', jk: 'L' };
const SISWA_EXTRA_DEFAULT = {
  nik: '', panggilan: '', tempatLahir: '', tglLahir: '', agama: 'Islam', kewarganegaraan: 'WNI',
  anakKe: '', jmlSaudara: '',
  jalan: '', rt: '', rw: '', dusun: '', desa: '', kecamatan: '', kodePos: '',
  tinggalBersama: 'Orang Tua', tinggalLainnya: '',
  namaAyah: '', pendidikanAyah: '', pekerjaanAyah: '',
  namaIbu: '', pendidikanIbu: '', pekerjaanIbu: '',
  namaWali: '', pekerjaanWali: '', alamatWali: '',
  fotoAwal: '', fotoLulus: '',
  // Bagian D — diisi manual (tidak otomatis, tidak ada di template Excel)
  tglDiterima: '', diKelas: '', asalPendidikan: '', noSuratPindah: '', tglSuratPindah: '',
  tglKeluar: '', alasanKeluar: '', tglTamat: '', tglIjazah: '', noIjazah: ''
};
const emptySiswaForm = () => ({ ...SISWA_BASIC, ...SISWA_EXTRA_DEFAULT });
const siswaToForm = (s) => {
  const f = emptySiswaForm();
  Object.keys(f).forEach(k => { if (s && s[k] !== undefined && s[k] !== null) f[k] = s[k]; });
  return f;
};

// Kolom template Excel: [Judul kolom, key data]
const SISWA_EXCEL_COLS = [
  ['Nama', 'nama'], ['NIS', 'nis'], ['NISN', 'nisn'], ['JK', 'jk'],
  ['NIK', 'nik'], ['Nama Panggilan', 'panggilan'], ['Tempat Lahir', 'tempatLahir'], ['Tanggal Lahir', 'tglLahir'],
  ['Agama', 'agama'], ['Kewarganegaraan', 'kewarganegaraan'], ['Anak Ke', 'anakKe'], ['Jumlah Saudara', 'jmlSaudara'],
  ['Jalan', 'jalan'], ['RT', 'rt'], ['RW', 'rw'], ['Dusun', 'dusun'], ['Desa/Kelurahan', 'desa'],
  ['Kecamatan', 'kecamatan'], ['Kode Pos', 'kodePos'], ['Tinggal Bersama', 'tinggalBersama'],
  ['Nama Ayah', 'namaAyah'], ['Pendidikan Ayah', 'pendidikanAyah'], ['Pekerjaan Ayah', 'pekerjaanAyah'],
  ['Nama Ibu', 'namaIbu'], ['Pendidikan Ibu', 'pendidikanIbu'], ['Pekerjaan Ibu', 'pekerjaanIbu'],
  ['Nama Wali', 'namaWali'], ['Pekerjaan Wali', 'pekerjaanWali'], ['Alamat Wali', 'alamatWali'],
];
const normHeader = (h) => String(h || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const SISWA_HEADER_MAP = (() => {
  const m = {};
  SISWA_EXCEL_COLS.forEach(([label, key]) => { m[normHeader(label)] = key; });
  Object.assign(m, {
    namalengkap: 'nama', jeniskelamin: 'jk', lp: 'jk', tgllahir: 'tglLahir', tanggallahir: 'tglLahir',
    tempatlahir: 'tempatLahir', kelurahan: 'desa', deskelurahan: 'desa', desa: 'desa',
    namapanggilan: 'panggilan', anakke: 'anakKe', jumlahsaudara: 'jmlSaudara', jumlahbersaudara: 'jmlSaudara',
    tinggalbersama: 'tinggalBersama',
  });
  return m;
})();

const pad2 = (n) => String(n).padStart(2, '0');
// Terima serial Excel, Date, "dd/mm/yyyy", "dd-mm-yyyy", "yyyy-mm-dd" -> "yyyy-mm-dd"
const parseTglExcel = (v) => {
  if (v === undefined || v === null || v === '') return '';
  if (v instanceof Date && !isNaN(v)) return `${v.getFullYear()}-${pad2(v.getMonth() + 1)}-${pad2(v.getDate())}`;
  if (typeof v === 'number') return new Date(Math.round((v - 25569) * 86400 * 1000)).toISOString().slice(0, 10);
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${pad2(m[2])}-${pad2(m[3])}`;
  m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})$/);
  if (m) { let y = m[3]; if (y.length === 2) y = (parseInt(y, 10) > 50 ? '19' : '20') + y; return `${y}-${pad2(m[2])}-${pad2(m[1])}`; }
  return '';
};
const fmtTglSlash = (iso) => { const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };
const fmtTglIndo = (iso) => {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  try { return new Date(iso + 'T00:00:00').toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }); } catch (e) { return iso; }
};

// Pas foto: dipotong rasio 3:4 dan dikecilkan agar muat di dokumen Firestore
const resizeFotoToDataUrl = (file, outW = 240, outH = 320, quality = 0.75) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onerror = () => reject(new Error('Gagal membaca file'));
  reader.onload = () => {
    const img = new window.Image();
    img.onerror = () => reject(new Error('File bukan gambar'));
    img.onload = () => {
      const target = outW / outH;
      let sw = img.width, sh = img.height, sx = 0, sy = 0;
      if (sw / sh > target) { sw = sh * target; sx = (img.width - sw) / 2; }
      else { sh = sw / target; sy = (img.height - sh) / 2; }
      const c = document.createElement('canvas');
      c.width = outW; c.height = outH;
      const ctx2 = c.getContext('2d');
      ctx2.fillStyle = '#fff'; ctx2.fillRect(0, 0, outW, outH);
      ctx2.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);
      resolve(c.toDataURL('image/jpeg', quality));
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
});

const WideModal = ({ isOpen, onClose, title, children }) => {
  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-[9998] flex items-center justify-center p-3">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose}></div>
      <div className="relative bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[92vh] overflow-y-auto animate-fade-in">
        <div className="flex items-center justify-between p-4 border-b border-slate-100 sticky top-0 bg-white rounded-t-2xl z-10">
          <h3 className="font-black text-slate-800 text-base">{title}</h3>
          <button onClick={onClose} className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition"><X size={20}/></button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
};

// ==========================================
// MODAL: LIHAT / EDIT DATA PESERTA DIDIK LENGKAP
// ==========================================
const SiswaLengkapModal = ({ siswa, onClose, ctx, showToast }) => {
  const [mode, setMode] = useState('view');
  const [form, setForm] = useState(() => siswaToForm(siswa));
  const [saving, setSaving] = useState(false);

  useEffect(() => { if (mode === 'view') setForm(siswaToForm(siswa)); }, [siswa, mode]);

  const set = (k, v) => setForm(prev => ({ ...prev, [k]: v }));
  const inputCls = "w-full bg-slate-50 border border-slate-200 p-2 rounded-lg text-sm outline-none focus:ring-2 focus:ring-purple-500";
  const d = siswaToForm(siswa);

  const field = (k, label, type = 'text', placeholder = '') => (
    <div key={k}>
      <label className="block text-[11px] font-bold text-slate-500 mb-1">{label}</label>
      <input type={type} value={form[k] || ''} onChange={e => set(k, e.target.value)} placeholder={placeholder} className={inputCls} />
    </div>
  );
  const show = (label, val) => (
    <div key={label}>
      <span className="block text-[10px] text-slate-400 font-bold">{label}</span>
      <span className="text-sm font-semibold text-slate-800 break-words">{val || '-'}</span>
    </div>
  );
  const sec = (title, children, note) => (
    <div key={title} className="space-y-2">
      <h4 className="text-xs font-black text-purple-800 bg-purple-50 px-3 py-1.5 rounded-lg">{title}</h4>
      {note && <p className="text-[11px] text-amber-600 font-semibold">{note}</p>}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">{children}</div>
    </div>
  );

  const handleFoto = async (k, e) => {
    const f = e.target.files[0];
    if (!f) return;
    try { set(k, await resizeFotoToDataUrl(f)); }
    catch (err) { showToast('Gagal memproses foto', 'error'); }
    e.target.value = '';
  };

  const handleSave = async () => {
    if (!form.nama.trim()) return showToast('Nama wajib diisi', 'error');
    setSaving(true);
    try {
      await setDoc(doc(db, 'users', ctx.dbId, 'students', siswa.id), { ...form }, { merge: true });
      showToast('Data peserta didik berhasil disimpan');
      setMode('view');
    } catch (err) { showToast('Gagal menyimpan data', 'error'); }
    setSaving(false);
  };

  const tinggalView = d.tinggalBersama === 'Lainnya' ? (d.tinggalLainnya || 'Lainnya') : d.tinggalBersama;
  const fotoBox = (k, label) => (
    <div key={k} className="flex items-center gap-3">
      <div className="w-[60px] h-[80px] border border-slate-300 rounded bg-slate-50 flex items-center justify-center overflow-hidden shrink-0">
        {form[k] ? <img src={form[k]} alt={label} className="w-full h-full object-cover" /> : <span className="text-[9px] text-slate-400 text-center leading-tight">Pas Foto<br/>3x4</span>}
      </div>
      <div className="space-y-1">
        <p className="text-[11px] font-bold text-slate-500">{label}</p>
        {mode === 'edit' && (
          <div className="flex gap-1.5">
            <label className="px-2 py-1 bg-purple-50 text-purple-700 rounded-lg text-[11px] font-bold cursor-pointer hover:bg-purple-100">
              Pilih Foto<input type="file" accept="image/*" className="hidden" onChange={e => handleFoto(k, e)} />
            </label>
            {form[k] && <button onClick={() => set(k, '')} className="px-2 py-1 bg-red-50 text-red-500 rounded-lg text-[11px] font-bold hover:bg-red-100">Hapus</button>}
          </div>
        )}
      </div>
    </div>
  );

  const edit = mode === 'edit';
  return (
    <WideModal isOpen={true} onClose={onClose} title={`Data Peserta Didik Lengkap — ${siswa.nama}`}>
      <div className="space-y-4">
        {sec('A. KETERANGAN PESERTA DIDIK', edit ? <>
          {field('nama', '1. Nama Lengkap')}
          {field('panggilan', '2. Nama Panggilan')}
          {field('nis', 'NIS / Nomor Induk')}
          {field('nisn', 'NISN')}
          {field('nik', '3. NIK')}
          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">4. Jenis Kelamin</label>
            <select value={form.jk} onChange={e => set('jk', e.target.value)} className={inputCls}>
              <option value="L">Laki-laki</option><option value="P">Perempuan</option>
            </select>
          </div>
          {field('tempatLahir', '5a. Tempat Lahir')}
          {field('tglLahir', '5b. Tanggal Lahir', 'date')}
          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">6. Agama</label>
            <select value={form.agama} onChange={e => set('agama', e.target.value)} className={inputCls}>
              {AGAMA_OPTIONS.map(a => <option key={a} value={a}>{a}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">7. Kewarganegaraan</label>
            <select value={form.kewarganegaraan} onChange={e => set('kewarganegaraan', e.target.value)} className={inputCls}>
              <option value="WNI">WNI</option><option value="WNA">WNA</option>
            </select>
          </div>
          {field('anakKe', '8. Anak ke-', 'number')}
          {field('jmlSaudara', 'Jumlah Bersaudara', 'number')}
        </> : <>
          {show('Nama Lengkap', d.nama)}{show('Nama Panggilan', d.panggilan)}
          {show('NIS / Nomor Induk', d.nis)}{show('NISN', d.nisn)}
          {show('NIK', d.nik)}{show('Jenis Kelamin', d.jk === 'P' ? 'Perempuan' : 'Laki-laki')}
          {show('Tempat Lahir', d.tempatLahir)}{show('Tanggal Lahir', fmtTglIndo(d.tglLahir))}
          {show('Agama', d.agama)}{show('Kewarganegaraan', d.kewarganegaraan)}
          {show('Anak ke- / Jumlah Saudara', (d.anakKe || d.jmlSaudara) ? `Anak ke-${d.anakKe || '…'} dari ${d.jmlSaudara || '…'} bersaudara` : '')}
        </>)}

        <div className="flex flex-wrap gap-6 px-1">
          {fotoBox('fotoAwal', 'Pas Foto (Awal Masuk)')}
          {fotoBox('fotoLulus', 'Pas Foto (Tamat / Lulus)')}
        </div>

        {sec('B. KETERANGAN TEMPAT TINGGAL', edit ? <>
          {field('jalan', '9a. Jalan')}
          <div className="grid grid-cols-2 gap-2">{field('rt', 'RT')}{field('rw', 'RW')}</div>
          {field('dusun', '9c. Dusun')}
          {field('desa', '9d. Desa / Kelurahan')}
          {field('kecamatan', '9e. Kecamatan')}
          {field('kodePos', '9f. Kode Pos')}
          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">10. Tinggal Bersama</label>
            <select value={form.tinggalBersama} onChange={e => set('tinggalBersama', e.target.value)} className={inputCls}>
              <option value="Orang Tua">Orang Tua</option><option value="Wali">Wali</option><option value="Lainnya">Lainnya</option>
            </select>
          </div>
          {form.tinggalBersama === 'Lainnya' && field('tinggalLainnya', 'Tinggal bersama (lainnya)')}
        </> : <>
          {show('Jalan', d.jalan)}{show('RT / RW', (d.rt || d.rw) ? `RT ${d.rt || '-'} / RW ${d.rw || '-'}` : '')}
          {show('Dusun', d.dusun)}{show('Desa / Kelurahan', d.desa)}
          {show('Kecamatan', d.kecamatan)}{show('Kode Pos', d.kodePos)}
          {show('Tinggal Bersama', tinggalView)}
        </>)}

        {sec('C. KETERANGAN ORANG TUA / WALI', edit ? <>
          {field('namaAyah', '11. Nama Ayah Kandung')}{field('pendidikanAyah', '12. Pendidikan Ayah')}
          {field('pekerjaanAyah', '13. Pekerjaan Ayah')}<div />
          {field('namaIbu', '14. Nama Ibu Kandung')}{field('pendidikanIbu', '15. Pendidikan Ibu')}
          {field('pekerjaanIbu', '16. Pekerjaan Ibu')}<div />
          {field('namaWali', '17. Nama Wali (jika tidak tinggal dg Ortu)')}{field('pekerjaanWali', '18. Pekerjaan Wali')}
          {field('alamatWali', '19. Alamat Wali')}
        </> : <>
          {show('Nama Ayah Kandung', d.namaAyah)}{show('Pendidikan Ayah', d.pendidikanAyah)}
          {show('Pekerjaan Ayah', d.pekerjaanAyah)}<div />
          {show('Nama Ibu Kandung', d.namaIbu)}{show('Pendidikan Ibu', d.pendidikanIbu)}
          {show('Pekerjaan Ibu', d.pekerjaanIbu)}<div />
          {show('Nama Wali', d.namaWali)}{show('Pekerjaan Wali', d.pekerjaanWali)}
          {show('Alamat Wali', d.alamatWali)}
        </>)}

        {sec('D. PERKEMBANGAN PENDIDIKAN & MUTASI / KELULUSAN', edit ? <>
          {field('tglDiterima', '20. Diterima di Sekolah Ini — Tanggal', 'date')}
          {field('diKelas', '20. Diterima di Kelas')}
          {field('asalPendidikan', '21. Asal Pendidikan (TK / PAUD / SD)')}
          {field('noSuratPindah', '22. Nomor Surat Pindah')}
          {field('tglSuratPindah', '23. Tanggal Surat Pindah', 'date')}
          {field('tglKeluar', '24a. Meninggalkan Sekolah — Tanggal', 'date')}
          {field('alasanKeluar', '24b. Alasan')}
          {field('tglTamat', '25. Tamat Belajar / Lulus — Tanggal', 'date')}
          {field('tglIjazah', '26. Tanggal Ijazah', 'date')}
          {field('noIjazah', '27. Nomor Seri Ijazah')}
        </> : <>
          {show('Diterima di Sekolah Ini (Tanggal)', fmtTglIndo(d.tglDiterima))}{show('Diterima di Kelas', d.diKelas)}
          {show('Asal Pendidikan', d.asalPendidikan)}{show('Nomor Surat Pindah', d.noSuratPindah)}
          {show('Tanggal Surat Pindah', fmtTglIndo(d.tglSuratPindah))}{show('Meninggalkan Sekolah (Tanggal)', fmtTglIndo(d.tglKeluar))}
          {show('Alasan', d.alasanKeluar)}{show('Tamat / Lulus (Tanggal)', fmtTglIndo(d.tglTamat))}
          {show('Tanggal Ijazah', fmtTglIndo(d.tglIjazah))}{show('Nomor Seri Ijazah', d.noIjazah)}
        </>, 'Bagian ini diisi manual — tidak terisi otomatis dari data lain.')}

        <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
          {edit ? (
            <>
              <button onClick={() => setMode('view')} className="px-4 py-2 border border-slate-200 rounded-xl font-bold text-slate-600 hover:bg-slate-50 text-sm">Batal</button>
              <button onClick={handleSave} disabled={saving} className="px-5 py-2 bg-purple-700 text-white rounded-xl font-bold hover:bg-purple-800 text-sm disabled:opacity-60">{saving ? 'Menyimpan...' : 'Simpan Data Lengkap'}</button>
            </>
          ) : (
            <>
              <button onClick={onClose} className="px-4 py-2 border border-slate-200 rounded-xl font-bold text-slate-600 hover:bg-slate-50 text-sm">Tutup</button>
              <button onClick={() => setMode('edit')} className="px-5 py-2 bg-purple-700 text-white rounded-xl font-bold hover:bg-purple-800 text-sm flex items-center gap-1.5"><Edit2 size={14}/> Edit Data Lengkap</button>
            </>
          )}
        </div>
      </div>
    </WideModal>
  );
};

// ==========================================
// DIALOG: AMBIL DATA SISWA TAHUN AJARAN SEBELUMNYA (kelas 2–6)
// Hanya data diri yang disalin. Nilai, absensi, jurnal, dan keputusan TIDAK ikut.
// ==========================================
const prevTahunOf = (t) => {
  const m = String(t || '').match(/^(\d{4})\/(\d{4})$/);
  return m ? `${parseInt(m[1], 10) - 1}/${parseInt(m[2], 10) - 1}` : '';
};
const keputusanKeyOf = (t) => String(t || '').replace(/[^a-zA-Z0-9]/g, '_');

const SalinSiswaModal = ({ students, ctx, showToast, onClose }) => {
  const kelasNo = parseInt(String(ctx.loggedInKelas).replace(/\D/g, ''), 10) || 0;
  const prevTahun = prevTahunOf(ctx.activeTahun);
  const prevKey = keputusanKeyOf(prevTahun);
  const [loading, setLoading] = useState(true);
  const [naikList, setNaikList] = useState([]);     // siswa Kelas N-1 tahun lalu
  const [tinggalList, setTinggalList] = useState([]); // siswa Kelas N tahun lalu (kandidat tinggal kelas)
  const [pilih, setPilih] = useState({});
  const [saving, setSaving] = useState(false);

  const norm = (v) => String(v || '').trim().toLowerCase();
  const sudahAda = (s) => students.some(x =>
    (norm(s.nisn) && norm(x.nisn) === norm(s.nisn)) ||
    (norm(s.nis) && norm(x.nis) === norm(s.nis)) ||
    (!norm(s.nisn) && !norm(s.nis) && norm(x.nama) === norm(s.nama)));

  useEffect(() => {
    let batal = false;
    (async () => {
      try {
        const ambil = async (dbId) => {
          const snap = await getDocs(query(collection(db, 'users', dbId, 'students'), where('tahun', '==', prevTahun)));
          return snap.docs.map(d => ({ id: d.id, ...d.data() }))
            .filter(s => s.tahun === prevTahun)
            .sort((a, b) => String(a.nama || '').localeCompare(String(b.nama || '')));
        };
        const naik = kelasNo >= 2 ? await ambil(dbIdOf(`Kelas ${kelasNo - 1}`)) : [];
        const tinggal = await ambil(ctx.dbId);
        if (batal) return;
        setNaikList(naik); setTinggalList(tinggal);
        const awal = {};
        naik.forEach(s => { awal['n_' + s.id] = !sudahAda(s) && (s.keputusan || {})[prevKey] !== 'tinggal'; });
        tinggal.forEach(s => { awal['t_' + s.id] = !sudahAda(s) && (s.keputusan || {})[prevKey] === 'tinggal'; });
        setPilih(awal);
      } catch (err) { showToast('Gagal membaca data tahun sebelumnya', 'error'); }
      if (!batal) setLoading(false);
    })();
    return () => { batal = true; };
  }, []);

  const toggle = (k) => setPilih(p => ({ ...p, [k]: !p[k] }));
  const setSemua = (prefix, list, val) => setPilih(p => {
    const n = { ...p };
    list.forEach(s => { if (!sudahAda(s)) n[prefix + s.id] = val; });
    return n;
  });
  const jumlahDipilih = Object.keys(pilih).filter(k => pilih[k]).length;

  const handleSalin = async () => {
    const terpilih = [
      ...naikList.filter(s => pilih['n_' + s.id]),
      ...tinggalList.filter(s => pilih['t_' + s.id]),
    ];
    if (!terpilih.length) return showToast('Belum ada siswa yang dicentang', 'error');
    setSaving(true);
    try {
      let n = 0;
      for (const s of terpilih) {
        if (sudahAda(s)) continue;
        const { id, keputusan, ...data } = s;
        await setDoc(doc(db, 'users', ctx.dbId, 'students', generateId()), { ...data, kelas: ctx.loggedInKelas, tahun: ctx.activeTahun });
        n++;
      }
      showToast(`${n} siswa disalin ke ${ctx.loggedInKelas} ${ctx.activeTahun}`);
      onClose();
    } catch (err) { showToast('Gagal menyalin data siswa', 'error'); }
    setSaving(false);
  };

  const baris = (prefix, s, catatan) => {
    const ada = sudahAda(s);
    return (
      <label key={prefix + s.id} className={`flex items-center gap-3 p-2 rounded-lg border text-xs ${ada ? 'bg-slate-50 border-slate-100 opacity-60' : pilih[prefix + s.id] ? 'bg-purple-50 border-purple-200 cursor-pointer' : 'bg-white border-slate-100 cursor-pointer hover:bg-slate-50'}`}>
        <input type="checkbox" disabled={ada} checked={!!pilih[prefix + s.id]} onChange={() => toggle(prefix + s.id)} className="w-4 h-4 accent-purple-700" />
        <div className="flex-1 min-w-0">
          <p className="font-bold text-slate-800 truncate">{s.nama}</p>
          <p className="text-[10px] text-slate-400">NIS/NISN: {s.nis || '-'} / {s.nisn || '-'} · {s.jk === 'P' ? 'P' : 'L'}</p>
        </div>
        {ada && <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-200 text-slate-500">Sudah ada</span>}
        {!ada && catatan && catatan(s)}
      </label>
    );
  };
  const tandaTinggal = (s) => (s.keputusan || {})[prevKey] === 'tinggal'
    ? <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-700">Tinggal kelas</span> : null;

  const bagian = (judul, ket, prefix, list, catatan) => (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-black text-purple-800">{judul}</h4>
          <p className="text-[11px] text-slate-500">{ket}</p>
        </div>
        {list.length > 0 && (
          <div className="flex gap-1.5">
            <button onClick={() => setSemua(prefix, list, true)} className="px-2 py-1 text-[11px] font-bold rounded-lg bg-purple-50 text-purple-700 hover:bg-purple-100">Centang semua</button>
            <button onClick={() => setSemua(prefix, list, false)} className="px-2 py-1 text-[11px] font-bold rounded-lg bg-slate-100 text-slate-500 hover:bg-slate-200">Kosongkan</button>
          </div>
        )}
      </div>
      {list.length === 0
        ? <p className="text-center text-xs text-slate-400 py-4 border border-dashed border-slate-200 rounded-lg">Tidak ada data.</p>
        : <div className="space-y-1.5">{list.map(s => baris(prefix, s, catatan))}</div>}
    </div>
  );

  return (
    <WideModal isOpen={true} onClose={onClose} title={`Ambil Data Siswa Tahun ${prevTahun}`}>
      <div className="space-y-4">
        <p className="text-[11px] text-slate-600 bg-slate-50 border border-slate-100 rounded-lg p-2.5">
          Centang siswa yang akan disalin ke <b>{ctx.loggedInKelas}</b> tahun <b>{ctx.activeTahun}</b>. Hanya data diri (identitas, orang tua, foto) yang disalin — <b>nilai, absensi, jurnal, dan keputusan kenaikan tidak ikut</b>. Data tahun lalu tetap tersimpan. Siswa yang sudah ada tidak akan dobel.
        </p>
        {loading ? (
          <p className="text-center text-sm text-slate-400 py-8">Memuat data tahun sebelumnya...</p>
        ) : (
          <>
            {kelasNo >= 2 && bagian(`A. Naik dari Kelas ${kelasNo - 1} (${prevTahun})`, 'Hilangkan centang bagi siswa yang tidak naik kelas.', 'n_', naikList, tandaTinggal)}
            {bagian(`B. Tinggal di ${ctx.loggedInKelas} (${prevTahun})`, 'Centang siswa yang mengulang di kelas ini. Siswa yang ditandai "Tinggal" di Buku Induk otomatis tercentang.', 't_', tinggalList, tandaTinggal)}
          </>
        )}
        <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
          <button onClick={onClose} className="px-4 py-2 border border-slate-200 rounded-xl font-bold text-slate-600 hover:bg-slate-50 text-sm">Batal</button>
          <button onClick={handleSalin} disabled={saving || loading || !jumlahDipilih} className="px-5 py-2 bg-purple-700 text-white rounded-xl font-bold hover:bg-purple-800 text-sm disabled:opacity-50">
            {saving ? 'Menyalin...' : `Salin ${jumlahDipilih} Siswa Terpilih`}
          </button>
        </div>
      </div>
    </WideModal>
  );
};

const StudentSection = ({ students, ctx, showToast }) => {
  const [formData, setFormData] = useState({ ...SISWA_BASIC });
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [lengkapId, setLengkapId] = useState(null);
  const [showSalin, setShowSalin] = useState(false);
  const kelasNoSiswa = parseInt(String(ctx.loggedInKelas).replace(/\D/g, ''), 10) || 0;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.nama) return showToast("Nama wajib diisi", "error");
    if (editingId) {
      await updateDoc(doc(db, 'users', ctx.dbId, 'students', editingId), { ...formData });
      showToast("Data siswa berhasil diperbarui");
    } else {
      const newId = generateId();
      const newStudent = { ...formData, kelas: ctx.loggedInKelas, tahun: ctx.activeTahun };
      await setDoc(doc(db, 'users', ctx.dbId, 'students', newId), newStudent);
      showToast("Data siswa berhasil ditambahkan");
    }
    setFormData({ ...SISWA_BASIC });
    setEditingId(null);
    setShowModal(false);
  };

  const handleEdit = (s) => {
    setFormData({ nisn: s.nisn || '', nis: s.nis || '', nama: s.nama || '', jk: s.jk || 'L' });
    setEditingId(s.id);
    setShowModal(true);
  };

  const handleCloseModal = () => {
    setShowModal(false);
    setEditingId(null);
    setFormData({ ...SISWA_BASIC });
  };

  const handleDelete = async (id) => {
    await deleteDoc(doc(db, 'users', ctx.dbId, 'students', id));
    showToast("Data siswa dihapus");
  };

  // Import Excel: template lama (4 kolom) maupun template lengkap. Jika NISN/NIS sudah ada -> data diperbarui.
  const handleImportExcel = async (e) => {
    const file = e.target.files[0];
    const inputEl = e.target;
    if (!file) return;
    try {
      const XLSX = await loadXLSX();
      const reader = new FileReader();
      reader.onload = async (evt) => {
        try {
          const wb = XLSX.read(evt.target.result, { type: 'binary' });
          const ws = wb.Sheets[wb.SheetNames[0]];
          const data = XLSX.utils.sheet_to_json(ws, { defval: '' });
          if (data.length === 0) return showToast("File Excel kosong", "error");

          const known = students.map(s => ({ id: s.id, nis: String(s.nis || '').trim(), nisn: String(s.nisn || '').trim() }));
          let added = 0, updated = 0;
          for (const row of data) {
            const rec = {};
            Object.keys(row).forEach(h => {
              const key = SISWA_HEADER_MAP[normHeader(h)];
              if (!key) return;
              let v = row[h];
              if (key === 'tglLahir') v = parseTglExcel(v);
              else if (typeof v === 'number') v = String(Math.round(v));
              else v = String(v ?? '').trim();
              if (v === '') return;
              if (key === 'jk') v = v.toUpperCase().charAt(0) === 'P' ? 'P' : 'L';
              if (key === 'kewarganegaraan') v = v.toUpperCase();
              if (key === 'tinggalBersama') {
                const low = v.toLowerCase();
                if (low.includes('orang')) v = 'Orang Tua';
                else if (low === 'wali') v = 'Wali';
                else { rec.tinggalLainnya = v; v = 'Lainnya'; }
              }
              rec[key] = v;
            });
            if (!rec.nama) continue;
            const match = known.find(k => (rec.nisn && k.nisn && k.nisn === rec.nisn) || (rec.nis && k.nis && k.nis === rec.nis));
            if (match) {
              await setDoc(doc(db, 'users', ctx.dbId, 'students', match.id), rec, { merge: true });
              updated++;
            } else {
              const newId = generateId();
              await setDoc(doc(db, 'users', ctx.dbId, 'students', newId), { nisn: '', nis: '', jk: 'L', ...rec, kelas: ctx.loggedInKelas, tahun: ctx.activeTahun });
              known.push({ id: newId, nis: rec.nis || '', nisn: rec.nisn || '' });
              added++;
            }
          }
          showToast(`${added} siswa ditambahkan, ${updated} diperbarui di ${ctx.loggedInKelas}`);
        } catch (err) {
          showToast("Format file Excel tidak sesuai", "error");
        }
      };
      reader.readAsBinaryString(file);
    } catch (err) {
      showToast("Gagal memuat library Excel", "error");
    }
    inputEl.value = null;
  };

  const handleDownloadTemplateSiswa = async () => {
    try {
      const XLSX = await loadXLSX();
      const headers = SISWA_EXCEL_COLS.map(c => c[0]);
      const ex1 = { nama: 'Contoh Nama Siswa', nis: '1234', nisn: '9876543210', jk: 'L', nik: '3528010101150001', panggilan: 'Contoh', tempatLahir: 'Kota Contoh', tglLahir: '15/03/2015', agama: 'Islam', kewarganegaraan: 'WNI', anakKe: '1', jmlSaudara: '3', jalan: 'Jl. Contoh No. 1', rt: '01', rw: '02', dusun: 'Dusun Contoh', desa: 'Desa Contoh', kecamatan: 'Kecamatan Contoh', kodePos: '60111', tinggalBersama: 'Orang Tua', namaAyah: 'Nama Ayah', pendidikanAyah: 'SMA', pekerjaanAyah: 'Petani', namaIbu: 'Nama Ibu', pendidikanIbu: 'SMP', pekerjaanIbu: 'Ibu Rumah Tangga', namaWali: '', pekerjaanWali: '', alamatWali: '' };
      const ex2 = { ...ex1, nama: 'Contoh Nama Siswi', nis: '1235', nisn: '9876543211', jk: 'P', nik: '3528010101150002', panggilan: 'Contoh', tglLahir: '20/07/2015', anakKe: '2' };
      const toRow = (o) => SISWA_EXCEL_COLS.map(c => o[c[1]] || '');
      const ws = XLSX.utils.aoa_to_sheet([headers, toRow(ex1), toRow(ex2)]);
      ws['!cols'] = SISWA_EXCEL_COLS.map(c => ({ wch: Math.max(12, c[0].length + 4) }));
      ws['!cols'][0] = { wch: 30 };
      const info = XLSX.utils.aoa_to_sheet([
        ['PETUNJUK PENGISIAN'],
        ['1. Hanya kolom Nama yang wajib diisi. Kolom lain boleh dikosongkan.'],
        ['2. JK diisi L atau P.'],
        ['3. Tanggal Lahir ditulis dd/mm/yyyy, contoh 15/03/2015.'],
        ['4. NIK, NIS, NISN, RT/RW, Kode Pos: format kolom Teks agar angka nol di depan dan 16 digit NIK tidak berubah.'],
        ['5. Tinggal Bersama diisi: Orang Tua / Wali / atau tulis keterangan lain.'],
        ['6. Jika NISN atau NIS sudah ada di aplikasi, datanya diperbarui (tidak dobel).'],
        ['7. Bagian Perkembangan & Mutasi (diterima, pindah, ijazah) dan pas foto diisi manual di aplikasi.'],
      ]);
      info['!cols'] = [{ wch: 110 }];
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Template Siswa');
      XLSX.utils.book_append_sheet(wb, info, 'Petunjuk');
      XLSX.writeFile(wb, 'Template_Data_Siswa.xlsx');
    } catch (err) { showToast("Gagal membuat template", "error"); }
  };

  const handleDownloadDataSiswa = async () => {
    if (students.length === 0) return showToast("Belum ada data siswa", "error");
    try {
      const XLSX = await loadXLSX();
      const valOf = (s, key) => {
        if (key === 'tglLahir') return fmtTglSlash(s.tglLahir);
        if (key === 'tinggalBersama') return s.tinggalBersama === 'Lainnya' ? (s.tinggalLainnya || 'Lainnya') : (s.tinggalBersama || '');
        return s[key] === undefined || s[key] === null ? '' : String(s[key]);
      };
      const data = [SISWA_EXCEL_COLS.map(c => c[0]), ...students.map(s => SISWA_EXCEL_COLS.map(c => valOf(s, c[1])))];
      const ws = XLSX.utils.aoa_to_sheet(data);
      ws['!cols'] = SISWA_EXCEL_COLS.map(c => ({ wch: Math.max(12, c[0].length + 4) }));
      ws['!cols'][0] = { wch: 30 };
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Data Siswa');
      XLSX.writeFile(wb, `Data_Siswa_${ctx.loggedInKelas.replace(' ', '_')}_${ctx.activeTahun.replace('/', '_')}.xlsx`);
      showToast("Data siswa berhasil diunduh!", "success");
    } catch (err) { showToast("Gagal mengunduh data", "error"); }
  };

  const lengkapSiswa = lengkapId ? students.find(s => s.id === lengkapId) : null;

  return (
    <div className="max-w-6xl mx-auto space-y-6 animate-fade-in">
      {lengkapSiswa && <SiswaLengkapModal siswa={lengkapSiswa} onClose={() => setLengkapId(null)} ctx={ctx} showToast={showToast} />}
      {showSalin && <SalinSiswaModal students={students} ctx={ctx} showToast={showToast} onClose={() => setShowSalin(false)} />}

      <Modal isOpen={showModal} onClose={handleCloseModal} title={editingId ? "Edit Data Siswa" : "Tambah Siswa Baru"}>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-1">Nama Lengkap</label>
            <input type="text" value={formData.nama} onChange={e => setFormData({...formData, nama: e.target.value})} className="w-full bg-slate-50 border border-slate-200 p-2.5 rounded-xl text-sm outline-none focus:ring-2 focus:ring-purple-500" required />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1">NIS</label>
              <input type="text" value={formData.nis} onChange={e => setFormData({...formData, nis: e.target.value})} className="w-full bg-slate-50 border border-slate-200 p-2.5 rounded-xl text-sm outline-none" />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1">NISN</label>
              <input type="text" value={formData.nisn} onChange={e => setFormData({...formData, nisn: e.target.value})} className="w-full bg-slate-50 border border-slate-200 p-2.5 rounded-xl text-sm outline-none" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-1">Jenis Kelamin</label>
            <select value={formData.jk} onChange={e => setFormData({...formData, jk: e.target.value})} className="w-full bg-slate-50 border border-slate-200 p-2.5 rounded-xl text-sm outline-none">
              <option value="L">Laki-laki (L)</option>
              <option value="P">Perempuan (P)</option>
            </select>
          </div>
          <button type="submit" className="w-full bg-purple-700 text-white font-bold py-3 rounded-xl hover:bg-purple-800 transition">{editingId ? "Simpan Perubahan" : "Simpan Siswa"}</button>
          <p className="text-[11px] text-slate-400 text-center">Identitas lengkap (NIK, alamat, orang tua, dll.) diisi lewat tombol “Lengkap” di daftar siswa.</p>
        </form>
      </Modal>

      <div className="rounded-2xl p-3 md:p-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2" style={{background:'linear-gradient(135deg,#5b21b6 0%,#6d28d9 55%,#4338ca 100%)'}}>
        <div>
          <h2 className="text-base font-black text-white">Data Siswa <span className="bg-white/20 px-1.5 py-0.5 rounded text-sm ml-1">{ctx.loggedInKelas}</span></h2>
          <p className="text-purple-200 text-xs mt-0.5">Tahun {ctx.activeTahun} · {students.length} Siswa</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setShowModal(true)} className="flex items-center gap-1.5 bg-white text-purple-800 px-3 py-1.5 rounded-xl font-bold transition hover:bg-purple-50 text-xs shadow-sm">
            <Users size={13} /> + Tambah
          </button>
          <button onClick={handleDownloadTemplateSiswa} className="flex items-center gap-1.5 bg-white/20 border border-white/30 text-white px-3 py-1.5 rounded-xl font-bold transition hover:bg-white/30 text-xs">
            <Download size={13} /> Template
          </button>
          <label className="flex items-center gap-1.5 bg-white/20 border border-white/30 text-white px-3 py-1.5 rounded-xl cursor-pointer hover:bg-white/30 font-bold transition text-xs">
            <Upload size={13} /> Import XLSX
            <input type="file" accept=".xlsx, .xls" className="hidden" onChange={handleImportExcel} />
          </label>
          <button onClick={handleDownloadDataSiswa} className="flex items-center gap-1.5 bg-white/20 border border-white/30 text-white px-3 py-1.5 rounded-xl font-bold transition hover:bg-white/30 text-xs">
            <Download size={13} /> Unduh Data
          </button>
          {kelasNoSiswa >= 2 && (
            <button onClick={() => setShowSalin(true)} className="flex items-center gap-1.5 bg-amber-400 text-amber-950 px-3 py-1.5 rounded-xl font-bold transition hover:bg-amber-300 text-xs shadow-sm">
              <Users size={13} /> Ambil Siswa Tahun Lalu
            </button>
          )}
        </div>
      </div>

      <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-100 text-slate-500 text-xs">
                <th className="p-2 font-bold w-8 text-center">No</th>
                <th className="p-2 font-bold">Nama Lengkap</th>
                <th className="p-2 font-bold">NIS / NISN</th>
                <th className="p-2 font-bold text-center">L/P</th>
                <th className="p-2 font-bold text-center">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {students.length === 0 ? (
                <tr><td colSpan="5" className="p-4 text-center text-slate-400 text-xs">Belum ada data siswa. Silakan tambah manual atau import dari Excel.</td></tr>
              ) : (
                students.map((s, idx) => (
                  <tr key={s.id} className="border-b border-slate-50 hover:bg-slate-50 transition">
                    <td className="p-2 text-center font-bold text-slate-400 text-xs">{idx + 1}</td>
                    <td className="p-2 font-bold text-slate-800 text-xs">{s.nama}</td>
                    <td className="p-2 text-slate-500 text-xs">{s.nis || '-'} / {s.nisn || '-'}</td>
                    <td className="p-2 text-center">
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${s.jk === 'L' ? 'bg-blue-50 text-blue-600' : 'bg-pink-50 text-pink-600'}`}>{s.jk}</span>
                    </td>
                    <td className="p-2 text-center">
                      <div className="flex items-center justify-center gap-1">
                        <button onClick={() => setLengkapId(s.id)} title="Lihat Data Peserta Didik Lengkap" className="flex items-center gap-1 px-2 py-1 text-purple-700 bg-purple-50 hover:bg-purple-100 rounded-lg transition text-[10px] font-bold"><Eye size={12}/> Lengkap</button>
                        <button onClick={() => handleEdit(s)} className="p-1 text-amber-500 hover:bg-amber-50 rounded-lg transition"><Edit2 size={13}/></button>
                        <button onClick={() => handleDelete(s.id)} className="p-1 text-red-400 hover:bg-red-50 rounded-lg transition"><Trash2 size={13}/></button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

// ==========================================
// 3. ATTENDANCE COMPONENT
// ==========================================
const AttendanceSection = ({ students, attendance, ctx, showToast, settings, profile, kalenderData }) => {
  const [date, setDate] = useState(getTodayDate());
  const [exportMonth, setExportMonth] = useState(getTodayDate().substring(5, 7));
  const [exportYear, setExportYear] = useState(getTodayDate().substring(0, 4));
  const [showRekap, setShowRekap] = useState(false);

  const handleStatusChange = async (siswaId, status) => {
    const existing = attendance.find(a => a.siswaId === siswaId && a.tanggal === date);
    if (existing) {
      await setDoc(doc(db, 'users', ctx.dbId, 'attendance', existing.id), { status }, { merge: true });
    } else {
      const newId = generateId();
      await setDoc(doc(db, 'users', ctx.dbId, 'attendance', newId), { 
        siswaId, tanggal: date, status, 
        kelas: ctx.loggedInKelas, tahun: ctx.activeTahun, semester: ctx.activeSemester 
      });
    }
  };

  const handleHadirSemua = async () => {
    if (students.length === 0) return showToast("Belum ada data siswa", "error");
    const promises = students.map(s => {
      const existing = attendance.find(a => a.siswaId === s.id && a.tanggal === date);
      if (existing) {
        if(existing.status !== 'Hadir') return setDoc(doc(db, 'users', ctx.dbId, 'attendance', existing.id), { status: 'Hadir' }, { merge: true });
        return Promise.resolve();
      } else {
        const newId = generateId();
        return setDoc(doc(db, 'users', ctx.dbId, 'attendance', newId), { 
          siswaId: s.id, tanggal: date, status: 'Hadir', 
          kelas: ctx.loggedInKelas, tahun: ctx.activeTahun, semester: ctx.activeSemester
        });
      }
    });
    try {
      await Promise.all(promises);
      showToast("Semua siswa ditandai Hadir hari ini");
    } catch(err) {
      showToast("Terjadi kesalahan saat update massal", "error");
    }
  };

  const handleBatalHadirSemua = async () => {
    if (students.length === 0) return;
    const toDelete = attendance.filter(a => a.tanggal === date);
    try {
      await Promise.all(toDelete.map(a => deleteDoc(doc(db, 'users', ctx.dbId, 'attendance', a.id))));
      showToast("Presensi hari ini berhasil direset");
    } catch(err) {
      showToast("Gagal mereset presensi", "error");
    }
  };

  const getLastWorkdayOfMonth = (year, month) => {
    let d = new Date(year, month, 0);
    while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() - 1);
    return d;
  };

  const buildSignatureBlock = (doc, kelas, kota, tanggalTTD, namaKepala, nipKepala, namaGuru, nipGuru, startY) => {
    const pageW = doc.internal.pageSize.getWidth();
    const left = 14;
    const rightX = pageW / 2 + 10;
    doc.setFontSize(10);
    doc.text('Mengetahui,', left + 20, startY, { align: 'center' });
    doc.text('Kepala Sekolah', left + 20, startY + 5, { align: 'center' });
    doc.text(`${kota}, ${tanggalTTD}`, rightX + 20, startY, { align: 'center' });
    doc.text(`Guru ${kelas}`, rightX + 20, startY + 5, { align: 'center' });
    doc.text(namaKepala, left + 20, startY + 28, { align: 'center' });
    doc.setDrawColor(0);
    doc.line(left, startY + 29, left + 40, startY + 29);
    doc.text(`NIP. ${nipKepala}`, left + 20, startY + 33, { align: 'center' });
    doc.text(namaGuru, rightX + 20, startY + 28, { align: 'center' });
    doc.line(rightX, startY + 29, rightX + 40, startY + 29);
    doc.text(`NIP. ${nipGuru}`, rightX + 20, startY + 33, { align: 'center' });
  };

  const handleExport = async () => {
    const year = parseInt(exportYear);
    const month = parseInt(exportMonth);
    const dataBulanIni = attendance.filter(a => {
      const [y, m] = a.tanggal.split('-').map(Number);
      return y === year && m === month;
    });
    if (dataBulanIni.length === 0) return showToast("Tidak ada data absensi di bulan ini", "error");

    const uniqueDates = [...new Set(dataBulanIni.map(a => a.tanggal))].sort();
    const bulanNama = new Date(year, month - 1, 1).toLocaleString('id-ID', { month: 'long' });
    const lastWorkday = getLastWorkdayOfMonth(year, month);
    const tanggalTTD = lastWorkday.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
    const kota = settings.kotaTandatangan || '___________';
    const namaKepala = profile.namaKepalaSekolah || '___________________________';
    const nipKepala = profile.nipKepalaSekolah || '___________________________';
    const namaGuru = profile.nama || '___________________________';
    const nipGuru = profile.nip || '___________________________';
    const namaSekolah = settings.namaSekolah || 'SD NEGERI NUSANTARA';

    try {
      const JsPDF = await loadJsPDF();
      await loadAutoTable();
      const doc = new JsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      const pageW = doc.internal.pageSize.getWidth();

      doc.setFontSize(13); doc.setFont(undefined, 'bold');
      doc.text(namaSekolah, pageW / 2, 14, { align: 'center' });
      doc.setFontSize(11);
      doc.text('REKAP ABSENSI SISWA', pageW / 2, 20, { align: 'center' });
      doc.setFont(undefined, 'normal'); doc.setFontSize(9);
      doc.text(`${ctx.loggedInKelas}  |  Bulan: ${bulanNama} ${year}  |  Semester: ${ctx.activeSemester} (${ctx.activeTahun})`, pageW / 2, 26, { align: 'center' });

      const head = [['No', 'Nama Siswa', ...uniqueDates.map(d => d.substring(8,10)), 'H', 'I', 'S', 'A']];
      const body = students.map((s, idx) => {
        let h=0, i=0, sk=0, a=0;
        const cells = uniqueDates.map(d => {
          const att = dataBulanIni.find(x => x.siswaId === s.id && x.tanggal === d);
          const st = att ? att.status : '';
          if(st==='Hadir') h++; if(st==='Izin') i++; if(st==='Sakit') sk++; if(st==='Alpha') a++;
          return st==='Hadir'?'H':st==='Sakit'?'S':st==='Izin'?'I':st==='Alpha'?'A':'';
        });
        return [idx+1, s.nama, ...cells, h, i, sk, a];
      });

      doc.autoTable({
        head, body, startY: 30,
        styles: { fontSize: 7, cellPadding: 1.5, halign: 'center' },
        columnStyles: { 1: { halign: 'left', cellWidth: 40 } },
        headStyles: { fillColor: [79, 70, 229], textColor: 255 },
        alternateRowStyles: { fillColor: [245, 245, 255] },
        margin: { left: 10, right: 10 },
      });

      const finalY = doc.lastAutoTable.finalY + 5;
      doc.setFontSize(8);
      doc.text('Keterangan: H=Hadir, I=Izin, S=Sakit, A=Alpha', 14, finalY);

      const sigY = finalY + 8;
      const needNewPage = sigY + 38 > doc.internal.pageSize.getHeight();
      if (needNewPage) doc.addPage();
      buildSignatureBlock(doc, ctx.loggedInKelas, kota, tanggalTTD, namaKepala, nipKepala, namaGuru, nipGuru, needNewPage ? 20 : sigY);

      doc.save(`Rekap_Absensi_${ctx.loggedInKelas.replace(' ','_')}_${bulanNama}_${year}.pdf`);
      showToast(`PDF Rekap Absensi ${bulanNama} ${year} berhasil diunduh!`, "success");
    } catch(err) {
      console.error(err);
      showToast("Gagal membuat PDF: " + err.message, "error");
    }
  };

  const handleExportSemester = async () => {
    const semesterMonths = ctx.activeSemester === 'Ganjil' ? [7,8,9,10,11,12] : [1,2,3,4,5,6];
    const tahunParts = ctx.activeTahun.split('/');
    const yearForMonth = ctx.activeSemester === 'Ganjil' ? parseInt(tahunParts[0]) : parseInt(tahunParts[1]);

    const dataSemester = attendance.filter(a => {
      const [y, m] = a.tanggal.split('-').map(Number);
      return y === yearForMonth && semesterMonths.includes(m);
    });
    if (dataSemester.length === 0) return showToast("Tidak ada data absensi semester ini", "error");

    try {
      const XLSX = await loadXLSX();

      // Build header rows: row1 = [No, Nama, Jan, , , , Feb, ...], row2 = [,,H,S,I,A,H,S,I,A,...]
      const activeMonths = semesterMonths.filter(m => {
        return dataSemester.some(a => parseInt(a.tanggal.split('-')[1]) === m);
      });

      const row1 = ['No', 'Nama Siswa'];
      const row2 = ['', ''];
      activeMonths.forEach(m => {
        const nama = new Date(yearForMonth, m-1, 1).toLocaleString('id-ID', { month: 'long' });
        row1.push(nama, '', '', '');
        row2.push('H', 'S', 'I', 'A');
      });
      row1.push('Total H', 'Total S', 'Total I', 'Total A');
      row2.push('', '', '', '');

      const dataRows = students.map((s, idx) => {
        const row = [idx + 1, s.nama];
        let totalH=0, totalS=0, totalI=0, totalA=0;
        activeMonths.forEach(m => {
          const dataBulan = dataSemester.filter(a => parseInt(a.tanggal.split('-')[1]) === m);
          let h=0, sk=0, i=0, a=0;
          dataBulan.forEach(att => {
            if (att.siswaId !== s.id) return;
            if(att.status==='Hadir') h++;
            else if(att.status==='Sakit') sk++;
            else if(att.status==='Izin') i++;
            else if(att.status==='Alpha') a++;
          });
          row.push(h, sk, i, a);
          totalH+=h; totalS+=sk; totalI+=i; totalA+=a;
        });
        row.push(totalH, totalS, totalI, totalA);
        return row;
      });

      const sheetData = [
        [`REKAP ABSENSI SEMESTER ${ctx.activeSemester.toUpperCase()} - ${ctx.loggedInKelas} - ${ctx.activeTahun}`],
        row1,
        row2,
        ...dataRows,
        [],
        ['Keterangan: H=Hadir, S=Sakit, I=Izin, A=Alpha'],
      ];

      const ws = XLSX.utils.aoa_to_sheet(sheetData);

      // Merge cells for month headers
      const merges = [];
      let col = 2;
      activeMonths.forEach(() => {
        merges.push({ s: { r: 1, c: col }, e: { r: 1, c: col + 3 } });
        col += 4;
      });
      // Merge No and Nama headers vertically row1-row2
      merges.push({ s: { r: 1, c: 0 }, e: { r: 2, c: 0 } });
      merges.push({ s: { r: 1, c: 1 }, e: { r: 2, c: 1 } });
      ws['!merges'] = merges;

      // Column widths
      const wscols = [{ wch: 5 }, { wch: 28 }];
      activeMonths.forEach(() => { [6,5,5,5].forEach(w => wscols.push({ wch: w })); });
      [8,8,8,8].forEach(w => wscols.push({ wch: w }));
      ws['!cols'] = wscols;

      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, `Sem ${ctx.activeSemester}`);
      XLSX.writeFile(wb, `Rekap_Absensi_Sem${ctx.activeSemester}_${ctx.loggedInKelas.replace(' ','_')}_${ctx.activeTahun.replace('/','_')}.xlsx`);
      showToast(`Rekap Semester ${ctx.activeSemester} berhasil diunduh!`, "success");
    } catch(err) {
      console.error(err);
      showToast("Gagal membuat file Excel: " + err.message, "error");
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-4 animate-fade-in">
      {/* Header gradient — tanggal presensi + download rekap */}
      <div className="rounded-2xl p-3 md:p-4 flex flex-col gap-3" style={{background:'linear-gradient(135deg,#5b21b6 0%,#6d28d9 55%,#4338ca 100%)'}}>
        {/* Baris 1: Judul + tanggal presensi */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
          <div>
            <h2 className="text-base font-black text-white">Presensi {ctx.loggedInKelas}</h2>
            <p className="text-purple-200 text-xs mt-0.5">Kehadiran harian · {ctx.activeSemester}</p>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs font-bold text-purple-100">📅 Tanggal Presensi</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} style={{colorScheme:'dark'}}
              className="bg-white/20 border border-white/30 text-white px-3 py-1.5 rounded-xl font-bold text-xs outline-none focus:ring-2 focus:ring-white/60" />
          </div>
        </div>
        {/* Baris 2: Download rekap (pilihan bulan/tahun/format ada di jendela) */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <button onClick={() => setShowRekap(true)} className="flex items-center gap-1 bg-white text-purple-800 px-3 py-1.5 rounded-xl font-bold text-xs hover:bg-purple-50 transition shadow-sm">
            <Download size={12}/> Download Rekap
          </button>
        </div>
        <RekapDownloadModal
          isOpen={showRekap} onClose={() => setShowRekap(false)}
          title="Download Rekap Presensi"
          month={exportMonth} setMonth={setExportMonth}
          year={exportYear} setYear={setExportYear}
          onPdf={handleExport} onXlsx={handleExportSemester}
          note={`PDF mengikuti bulan & tahun yang dipilih. XLSX berisi rekap satu semester (${ctx.activeSemester} ${ctx.activeTahun}).`}
        />
      </div>

      {/* Presensi cepat: Hadir Semua / Batalkan */}
      <div className="bg-white rounded-2xl px-4 py-2.5 border border-purple-100 flex items-center justify-between shadow-sm">
        <p className="text-xs font-bold text-slate-500">✅ Presensi Cepat</p>
        <div className="flex items-center gap-1.5">
          <button onClick={handleHadirSemua} className="flex items-center gap-1 bg-emerald-500 text-white px-3 py-1.5 rounded-xl font-bold text-xs hover:bg-emerald-600 transition shadow-sm">
            <CheckSquare size={12}/> Hadir Semua
          </button>
          <button onClick={handleBatalHadirSemua} className="flex items-center gap-1 bg-slate-100 border border-slate-200 text-slate-600 px-3 py-1.5 rounded-xl font-bold text-xs hover:bg-slate-200 transition">
            <X size={12}/> Batalkan
          </button>
        </div>
      </div>

      {/* Banner status kalender */}
      {(() => {
        const status = getStatusTanggal(date, kalenderData);
        if (status.status === 'efektif') return null;
        const BANNER = {
          minggu:       { bg:'bg-blue-50 border-blue-200',   icon:'🔵', txt:'text-blue-800',   msg:`Hari Minggu — absensi tidak tersedia` },
          libur:        { bg:'bg-red-50 border-red-200',     icon:'🔴', txt:'text-red-800',    msg:`Hari Libur: ${status.label} — absensi tidak tersedia` },
          luar_rentang: { bg:'bg-slate-50 border-slate-300', icon:'⚫', txt:'text-slate-600',  msg:`Tanggal di luar rentang semester aktif — absensi tidak tersedia` },
          fakultatif:   { bg:'bg-amber-50 border-amber-200', icon:'🟡', txt:'text-amber-800',  msg:`Efektif Fakultatif: ${status.label}` },
        };
        const b = BANNER[status.status] || BANNER.luar_rentang;
        return (
          <div className={`rounded-xl border px-4 py-3 flex items-center gap-2.5 ${b.bg}`}>
            <span className="text-base">{b.icon}</span>
            <p className={`text-xs font-bold ${b.txt}`}>{b.msg}</p>
          </div>
        );
      })()}

      {/* Tabel absensi — diblokir jika hari libur/minggu/luar rentang */}
      {(() => {
        const status = getStatusTanggal(date, kalenderData);
        const isBlocked = BLOCKED_STATUSES.includes(status.status);
        return (
        <div className={`bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden ${isBlocked ? 'opacity-50 pointer-events-none select-none' : ''}`}>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-100 text-slate-500 text-xs">
                  <th className="p-2 font-bold w-8 text-center">No</th>
                  <th className="p-2 font-bold">Nama Lengkap</th>
                  <th className="p-2 font-bold text-center">Status Kehadiran</th>
                </tr>
              </thead>
              <tbody>
                {students.map((s, idx) => {
                  const att = attendance.find(a => a.siswaId === s.id && a.tanggal === date);
                  const currentStatus = att ? att.status : '';
                  return (
                    <tr key={s.id} className="border-b border-slate-50 hover:bg-slate-50 transition">
                      <td className="p-2 text-center font-bold text-slate-400 text-xs">{idx + 1}</td>
                      <td className="p-2 font-bold text-slate-800 text-xs">{s.nama}</td>
                      <td className="p-2">
                        <div className="flex justify-center gap-1">
                          {['Hadir', 'Sakit', 'Izin', 'Alpha'].map(st => (
                            <button key={st}
                              disabled={isBlocked}
                              onClick={() => !isBlocked && handleStatusChange(s.id, st)}
                              className={`px-2 py-1 rounded-lg text-[10px] font-bold transition ${
                                currentStatus === st ?
                                  st==='Hadir'?'bg-emerald-500 text-white':st==='Sakit'?'bg-blue-500 text-white':st==='Izin'?'bg-amber-500 text-white':'bg-red-500 text-white'
                                : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}>
                              {st}
                            </button>
                          ))}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {students.length === 0 && <tr><td colSpan="3" className="p-4 text-center text-slate-400 text-xs">Belum ada siswa di kelas ini.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
        );
      })()}

      {/* ── TABEL REKAP ABSENSI PER SISWA ── */}
      {students.length > 0 && (
        <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-100 flex items-center gap-2">
            <CalendarCheck size={15} className="text-purple-600"/>
            <h3 className="font-black text-slate-800 text-sm">Rekap Absensi</h3>
            <span className="text-xs text-slate-400 font-medium ml-1">— Total kehadiran yang telah diinput</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-800 text-slate-100">
                  <th className="p-2 font-bold border-r border-slate-700 w-6 text-center">No</th>
                  <th className="p-2 font-bold border-r border-slate-700">Nama</th>
                  <th className="p-2 font-bold text-center border-r border-slate-700 bg-emerald-900 w-10">H</th>
                  <th className="p-2 font-bold text-center border-r border-slate-700 bg-blue-900 w-10">S</th>
                  <th className="p-2 font-bold text-center border-r border-slate-700 bg-amber-900 w-10">I</th>
                  <th className="p-2 font-bold text-center border-r border-slate-700 bg-red-900 w-10">A</th>
                  <th className="p-2 font-bold text-center border-r border-slate-700 w-12">Hari</th>
                  <th className="p-2 font-bold text-center w-12">%</th>
                </tr>
              </thead>
              <tbody>
                {students.map((s, idx) => {
                  const hadir = attendance.filter(a => a.siswaId === s.id && a.status === 'Hadir').length;
                  const sakit = attendance.filter(a => a.siswaId === s.id && a.status === 'Sakit').length;
                  const izin  = attendance.filter(a => a.siswaId === s.id && a.status === 'Izin').length;
                  const alpha = attendance.filter(a => a.siswaId === s.id && a.status === 'Alpha').length;
                  const jumlahHari = hadir + sakit + izin + alpha;
                  const hasData = jumlahHari > 0;
                  const persen = hasData ? Math.round((hadir / jumlahHari) * 100) : null;
                  const pColor = persen === null ? '' : persen >= 80 ? 'text-emerald-600' : persen >= 60 ? 'text-amber-600' : 'text-red-600';
                  return (
                    <tr key={s.id} className="border-b border-slate-50 hover:bg-slate-50 transition">
                      <td className="p-2 text-center font-bold text-slate-400 border-r border-slate-100">{idx+1}</td>
                      <td className="p-2 font-semibold text-slate-800 border-r border-slate-100" style={{wordBreak:'break-word',minWidth:'100px'}}>{s.nama}</td>
                      <td className="p-2 text-center border-r border-slate-100 bg-emerald-50/30 font-black text-emerald-600">{hasData ? hadir : <span className="text-slate-300">—</span>}</td>
                      <td className="p-2 text-center border-r border-slate-100 bg-blue-50/20 font-black text-blue-600">{hasData ? sakit : <span className="text-slate-300">—</span>}</td>
                      <td className="p-2 text-center border-r border-slate-100 bg-amber-50/20 font-black text-amber-600">{hasData ? izin : <span className="text-slate-300">—</span>}</td>
                      <td className="p-2 text-center border-r border-slate-100 bg-red-50/20 font-black text-red-600">{hasData ? alpha : <span className="text-slate-300">—</span>}</td>
                      <td className="p-2 text-center border-r border-slate-100 font-black text-slate-700">{hasData ? jumlahHari : <span className="text-slate-300">—</span>}</td>
                      <td className="p-2 text-center">
                        {persen !== null ? <span className={`font-black ${pColor}`}>{persen}%</span> : <span className="text-slate-300">—</span>}
                      </td>
                    </tr>
                  );
                })}
                {/* Baris Total */}
                {(() => {
                  const tH = attendance.filter(a => a.status === 'Hadir').length;
                  const tS = attendance.filter(a => a.status === 'Sakit').length;
                  const tI = attendance.filter(a => a.status === 'Izin').length;
                  const tA = attendance.filter(a => a.status === 'Alpha').length;
                  const tJml = tH + tS + tI + tA;
                  const tPersen = tJml > 0 ? Math.round((tH / tJml) * 100) : null;
                  return (
                    <tr className="bg-slate-100 border-t-2 border-slate-300 font-black">
                      <td colSpan={2} className="p-2 text-slate-700 border-r border-slate-300 text-right pr-3">Total</td>
                      <td className="p-2 text-center text-emerald-700 border-r border-slate-300 bg-emerald-100">{tH}</td>
                      <td className="p-2 text-center text-blue-700 border-r border-slate-300 bg-blue-100">{tS}</td>
                      <td className="p-2 text-center text-amber-700 border-r border-slate-300 bg-amber-100">{tI}</td>
                      <td className="p-2 text-center text-red-700 border-r border-slate-300 bg-red-100">{tA}</td>
                      <td className="p-2 text-center text-slate-700 border-r border-slate-300">{tJml}</td>
                      <td className="p-2 text-center text-slate-700">{tPersen !== null ? `${tPersen}%` : '—'}</td>
                    </tr>
                  );
                })()}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

// ==========================================
// 4. JOURNAL COMPONENT (Guru Kelas)
// ==========================================
const JournalSection = ({ journals, attendance, students, ctx, showToast, settings, profile }) => {
  const [formData, setFormData] = useState({ tanggal: getTodayDate(), mapel: MAPEL_OPTIONS[0], tujuanPembelajaran: '', materi: '', kegiatan: '', catatan: '' });
  const [exportMonth, setExportMonth] = useState(getTodayDate().substring(5, 7));
  const [exportYear, setExportYear] = useState(getTodayDate().substring(0, 4));
  const [showRekap, setShowRekap] = useState(false);
  const [showModal, setShowModal] = useState(false);

  // Daftar mapel jurnal mengikuti pengaturan "Mapel per Kelas" (Admin)
  const mapelOptionsJurnal = React.useMemo(() => mapelGuruKelas(ctx.loggedInKelas), [ctx.loggedInKelas, mapelKelasSig(ctx.loggedInKelas)]);

  // Helper: hitung kehadiran siswa untuk tanggal tertentu
  const getKehadiranSummary = (tanggal) => {
    const attTgl = (attendance || []).filter(a => a.tanggal === tanggal);
    const hadir = attTgl.filter(a => a.status === 'Hadir').length;
    const sakit = attTgl.filter(a => a.status === 'Sakit').length;
    const izin  = attTgl.filter(a => a.status === 'Izin').length;
    const alpha = attTgl.filter(a => a.status === 'Alpha').length;
    const total = (students || []).length;
    return { hadir, sakit, izin, alpha, total };
  };

  const getKehadiranText = (tanggal) => {
    const k = getKehadiranSummary(tanggal);
    if (k.total === 0) return '-';
    return `Hadir: ${k.hadir}, Sakit: ${k.sakit}, Izin: ${k.izin}, Alpha: ${k.alpha}`;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.mapel || !formData.materi) return showToast("Mapel dan Materi wajib diisi", "error");
    const newId = generateId();
    const newJournal = { ...formData, kelas: ctx.loggedInKelas, tahun: ctx.activeTahun, semester: ctx.activeSemester };
    await setDoc(doc(db, 'users', ctx.dbId, 'journals', newId), newJournal);
    showToast("Jurnal berhasil disimpan");
    setFormData({ ...formData, tujuanPembelajaran: '', materi: '', kegiatan: '', catatan: '' });
    setShowModal(false);
  };

  const handleDelete = async (id) => {
    await deleteDoc(doc(db, 'users', ctx.dbId, 'journals', id));
    showToast("Jurnal dihapus");
  };

  const getLastWorkdayOfMonth = (year, month) => {
    let d = new Date(year, month, 0);
    while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() - 1);
    return d;
  };

  const handleExportJournal = async () => {
    const year = parseInt(exportYear);
    const month = parseInt(exportMonth);
    const dataBulan = journals.filter(j => {
      if (!j.tanggal || j.tanggal.length < 7) return false;
      return parseInt(j.tanggal.substring(0,4)) === year && parseInt(j.tanggal.substring(5,7)) === month;
    });
    if (dataBulan.length === 0) { showToast("Tidak ada data jurnal di bulan ini", "error"); return; }

    const bulanNama = new Date(year, month - 1, 1).toLocaleString('id-ID', { month: 'long' });
    const lastWorkday = getLastWorkdayOfMonth(year, month);
    const tanggalTTD = lastWorkday.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
    const kota = settings.kotaTandatangan || '___________';
    const namaKepala = profile.namaKepalaSekolah || '___________________________';
    const nipKepala = profile.nipKepalaSekolah || '___________________________';
    const namaGuru = profile.nama || '___________________________';
    const nipGuru = profile.nip || '___________________________';
    const namaSekolah = settings.namaSekolah || 'SD NEGERI NUSANTARA';
    const sorted = [...dataBulan].sort((a, b) => a.tanggal.localeCompare(b.tanggal));

    try {
      const JsPDF = await loadJsPDF();
      await loadAutoTable();
      const pdf = new JsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      const pageW = pdf.internal.pageSize.getWidth();

      pdf.setFontSize(13); pdf.setFont(undefined, 'bold');
      pdf.text(namaSekolah, pageW / 2, 14, { align: 'center' });
      pdf.setFontSize(11);
      pdf.text('JURNAL MENGAJAR', pageW / 2, 20, { align: 'center' });
      pdf.setFont(undefined, 'normal'); pdf.setFontSize(9);
      pdf.text(`${ctx.loggedInKelas}  |  Bulan: ${bulanNama} ${year}  |  Semester: ${ctx.activeSemester} (${ctx.activeTahun})`, pageW / 2, 26, { align: 'center' });

      const head = [['No', 'Tanggal', 'Mata Pelajaran', 'Tujuan Pembelajaran', 'Materi Pokok', 'Aktivitas Siswa', 'Kehadiran', 'Catatan']];
      const body = sorted.map((j, idx) => {
        const kh = getKehadiranText(j.tanggal);
        return [
          idx + 1,
          j.tanggal,
          j.mapel || '-',
          j.tujuanPembelajaran || '-',
          j.materi || '-',
          j.kegiatan || '-',
          kh,
          j.catatan || j.asesmen || '-',
        ];
      });

      pdf.autoTable({
        head, body, startY: 30,
        styles: { fontSize: 7.5, cellPadding: 2, valign: 'top' },
        columnStyles: {
          0: { cellWidth: 8, halign: 'center' },
          1: { cellWidth: 20 },
          2: { cellWidth: 28 },
          3: { cellWidth: 48 },
          4: { cellWidth: 32 },
          5: { cellWidth: 48 },
          6: { cellWidth: 30 },
          7: { cellWidth: 30 },
        },
        headStyles: { fillColor: [30, 64, 175], textColor: 255, fontStyle: 'bold' },
        alternateRowStyles: { fillColor: [239, 246, 255] },
        margin: { left: 8, right: 8 },
      });

      const finalY = pdf.lastAutoTable.finalY + 10;
      const needNewPage = finalY + 38 > pdf.internal.pageSize.getHeight();
      if (needNewPage) pdf.addPage();
      const sigY = needNewPage ? 20 : finalY;
      const left = 14; const rightX = pageW / 2 + 10;
      pdf.setFontSize(10);
      pdf.text('Mengetahui,', left + 20, sigY, { align: 'center' });
      pdf.text('Kepala Sekolah', left + 20, sigY + 5, { align: 'center' });
      pdf.text(`${kota}, ${tanggalTTD}`, rightX + 20, sigY, { align: 'center' });
      pdf.text(`Guru ${ctx.loggedInKelas}`, rightX + 20, sigY + 5, { align: 'center' });
      pdf.text(namaKepala, left + 20, sigY + 28, { align: 'center' });
      pdf.setDrawColor(0);
      pdf.line(left, sigY + 29, left + 40, sigY + 29);
      pdf.text(`NIP. ${nipKepala}`, left + 20, sigY + 33, { align: 'center' });
      pdf.text(namaGuru, rightX + 20, sigY + 28, { align: 'center' });
      pdf.line(rightX, sigY + 29, rightX + 40, sigY + 29);
      pdf.text(`NIP. ${nipGuru}`, rightX + 20, sigY + 33, { align: 'center' });

      pdf.save(`Jurnal_Mengajar_${ctx.loggedInKelas.replace(' ','_')}_${bulanNama}_${year}.pdf`);
      showToast(`PDF Jurnal ${bulanNama} ${year} berhasil diunduh!`, "success");
    } catch(err) {
      console.error(err);
      showToast("Gagal membuat PDF: " + err.message, "error");
    }
  };

  const handleDownloadTemplateJurnal = async () => {
    try {
      const XLSX = await loadXLSX();
      const ws = XLSX.utils.aoa_to_sheet([
        ['Tanggal', 'Mata Pelajaran', 'Tujuan Pembelajaran', 'Materi Pokok', 'Aktivitas Siswa', 'Catatan'],
        ['2025-07-14', MAPEL_OPTIONS[0], 'Siswa mampu ...', 'Contoh materi', 'Diskusi kelompok', 'Catatan guru'],
      ]);
      ws['A2'] = { t: 's', v: '2025-07-14' };
      ws['!cols'] = [{wch:14},{wch:28},{wch:40},{wch:30},{wch:35},{wch:30}];
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Template Jurnal');
      XLSX.writeFile(wb, 'Template_Jurnal_Mengajar.xlsx');
    } catch(err) { showToast("Gagal membuat template", "error"); }
  };

  const excelSerialToDate = (serial) => {
    const utc_days = Math.floor(serial - 25569);
    const date = new Date(utc_days * 86400 * 1000);
    const y = date.getUTCFullYear();
    const m = String(date.getUTCMonth() + 1).padStart(2, '0');
    const d = String(date.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  };

  const handleImportJurnal = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const XLSX = await loadXLSX();
      const reader = new FileReader();
      reader.onload = async (evt) => {
        try {
          const wb = XLSX.read(evt.target.result, { type: 'binary', cellDates: false });
          const ws = wb.Sheets[wb.SheetNames[0]];
          const data = XLSX.utils.sheet_to_json(ws, { raw: true });
          if (data.length === 0) return showToast("File Excel kosong", "error");
          let count = 0, skipped = 0;
          for (const row of data) {
            let tanggal = row['Tanggal'];
            if (!tanggal) continue;
            if (typeof tanggal === 'number') tanggal = excelSerialToDate(tanggal);
            else tanggal = tanggal.toString().trim();
            if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal)) continue;
            const mapel = row['Mata Pelajaran'] ? row['Mata Pelajaran'].toString().trim() : '';
            const materi = row['Materi Pokok'] ? row['Materi Pokok'].toString().trim() : '';
            if (!materi) continue;
            const isDuplicate = journals.some(j =>
              j.tanggal === tanggal && (j.mapel||'') === (mapel||MAPEL_OPTIONS[0]) && (j.materi||'') === materi
            );
            if (isDuplicate) { skipped++; continue; }
            const newId = generateId();
            await setDoc(doc(db, 'users', ctx.dbId, 'journals', newId), {
              tanggal, mapel: mapel || MAPEL_OPTIONS[0],
              tujuanPembelajaran: (row['Tujuan Pembelajaran'] || '').toString(),
              materi,
              kegiatan: (row['Aktivitas Siswa'] || '').toString(),
              catatan: (row['Catatan'] || '').toString(),
              kelas: ctx.loggedInKelas, tahun: ctx.activeTahun, semester: ctx.activeSemester,
            });
            count++;
          }
          if (count === 0 && skipped === 0) return showToast("Tidak ada data valid. Format tanggal: YYYY-MM-DD", "error");
          if (count === 0 && skipped > 0) return showToast(`Semua data sudah ada (${skipped} duplikat dilewati)`, "error");
          showToast(`${count} jurnal diimport${skipped > 0 ? `, ${skipped} duplikat dilewati` : ''}!`, "success");
        } catch(err) { showToast("Format file tidak sesuai", "error"); }
      };
      reader.readAsBinaryString(file);
    } catch(err) { showToast("Gagal memuat library Excel", "error"); }
    e.target.value = null;
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6 animate-fade-in">
      <Modal isOpen={showModal} onClose={() => setShowModal(false)} title="Form Jurnal Mengajar">
        <div className="flex gap-2 mb-4">
          <button type="button" onClick={handleDownloadTemplateJurnal} className="flex-1 flex items-center justify-center gap-1.5 bg-slate-50 border border-slate-200 text-slate-600 px-3 py-2 rounded-xl text-xs font-bold hover:bg-slate-100 transition">
            <Download size={14}/> Template XLSX
          </button>
          <label className="flex-1 flex items-center justify-center gap-1.5 bg-emerald-50 border border-emerald-200 text-emerald-700 px-3 py-2 rounded-xl text-xs font-bold cursor-pointer hover:bg-emerald-100 transition">
            <Upload size={14}/> Import XLSX
            <input type="file" accept=".xlsx,.xls" className="hidden" onChange={handleImportJurnal} />
          </label>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-1">Tanggal</label>
            <input type="date" value={formData.tanggal} onChange={e => setFormData({...formData, tanggal: e.target.value})} className="w-full bg-slate-50 border border-slate-200 p-2.5 rounded-xl text-sm outline-none focus:ring-2 focus:ring-purple-500" required />
          </div>
          {/* Preview kehadiran otomatis */}
          {formData.tanggal && (() => {
            const k = getKehadiranSummary(formData.tanggal);
            return (
              <div className="bg-purple-50 border border-purple-100 rounded-xl px-3 py-2.5 flex items-center gap-2">
                <CalendarCheck size={14} className="text-purple-600 shrink-0"/>
                <div className="text-xs text-purple-800 font-medium">
                  <span className="font-bold">Kehadiran otomatis:</span> Hadir {k.hadir} · Sakit {k.sakit} · Izin {k.izin} · Alpha {k.alpha}
                  {k.total === 0 && <span className="text-purple-500 ml-1">(absensi belum diinput)</span>}
                </div>
              </div>
            );
          })()}
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-1">Mata Pelajaran</label>
            <select value={formData.mapel} onChange={e => setFormData({...formData, mapel: e.target.value})} className="w-full bg-slate-50 border border-slate-200 p-2.5 rounded-xl text-sm outline-none focus:ring-2 focus:ring-purple-500 font-medium">
              {mapelOptionsJurnal.map(m => <option key={m} value={m}>{m}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-1">Tujuan Pembelajaran</label>
            <textarea placeholder="Siswa mampu..." value={formData.tujuanPembelajaran} onChange={e => setFormData({...formData, tujuanPembelajaran: e.target.value})} className="w-full bg-slate-50 border border-slate-200 p-2.5 rounded-xl text-sm outline-none h-20 resize-none focus:ring-2 focus:ring-purple-500"></textarea>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-1">Materi Pokok</label>
            <input type="text" placeholder="Topik hari ini" value={formData.materi} onChange={e => setFormData({...formData, materi: e.target.value})} className="w-full bg-slate-50 border border-slate-200 p-2.5 rounded-xl text-sm outline-none focus:ring-2 focus:ring-purple-500" required />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-1">Aktivitas Siswa</label>
            <textarea placeholder="Siswa melakukan..." value={formData.kegiatan} onChange={e => setFormData({...formData, kegiatan: e.target.value})} className="w-full bg-slate-50 border border-slate-200 p-2.5 rounded-xl text-sm outline-none h-20 resize-none focus:ring-2 focus:ring-purple-500"></textarea>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-1">Catatan</label>
            <textarea placeholder="Catatan guru, kendala, atau hal penting..." value={formData.catatan} onChange={e => setFormData({...formData, catatan: e.target.value})} className="w-full bg-slate-50 border border-slate-200 p-2.5 rounded-xl text-sm outline-none h-20 resize-none focus:ring-2 focus:ring-purple-500"></textarea>
          </div>
          <button type="submit" className="w-full bg-purple-700 text-white font-bold py-3 rounded-xl hover:bg-purple-800 transition shadow-md">Simpan Jurnal</button>
        </form>
      </Modal>

      <div className="rounded-2xl p-3 md:p-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2" style={{background:'linear-gradient(135deg,#5b21b6 0%,#6d28d9 55%,#4338ca 100%)'}}>
        <div>
          <h2 className="text-base font-black text-white">Jurnal Mengajar <span className="bg-white/20 px-1.5 py-0.5 rounded text-sm ml-1">{ctx.loggedInKelas}</span></h2>
          <p className="text-purple-200 text-xs mt-0.5">Catatan pembelajaran · {ctx.activeSemester} · {ctx.activeTahun}</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap justify-end">
          <button onClick={() => setShowModal(true)} className="flex items-center gap-1.5 bg-white text-purple-800 px-3 py-1.5 rounded-xl font-bold text-xs hover:bg-purple-50 transition shadow-sm">
            <Edit2 size={13}/> + Tambah Jurnal
          </button>
          <button onClick={() => setShowRekap(true)} className="flex items-center gap-1.5 text-xs text-white font-bold bg-white/20 border border-white/30 px-3 py-1.5 rounded-xl hover:bg-white/30 transition">
            <Download size={13} /> Download Rekap
          </button>
          <RekapDownloadModal
            isOpen={showRekap} onClose={() => setShowRekap(false)}
            title="Download Rekap Jurnal Mengajar"
            month={exportMonth} setMonth={setExportMonth}
            year={exportYear} setYear={setExportYear}
            onPdf={handleExportJournal}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {journals.length === 0 && (
          <div className="md:col-span-2 bg-white p-8 rounded-2xl border border-slate-100 text-center text-slate-400 shadow-sm flex flex-col items-center justify-center min-h-[200px]">
            <BookOpen size={36} className="text-slate-200 mb-3" />
            <p className="font-medium text-sm">Belum ada catatan jurnal untuk periode ini.</p>
          </div>
        )}
        {[...journals].sort((a,b) => b.tanggal.localeCompare(a.tanggal)).map(j => {
          const kh = getKehadiranSummary(j.tanggal);
          const catatanVal = j.catatan || j.asesmen || '';
          return (
            <div key={j.id} className="bg-white rounded-2xl shadow-sm border border-slate-100 hover:shadow-md transition group overflow-hidden">
              {/* Card header dengan tanggal + mapel */}
              <div className="flex items-center gap-3 px-4 pt-4 pb-3">
                <div className="w-11 h-11 bg-purple-50 rounded-xl flex flex-col items-center justify-center shrink-0 border border-purple-100 text-purple-800">
                  <span className="text-base font-black leading-none">{j.tanggal.substring(8,10)}</span>
                  <span className="text-[9px] font-bold uppercase">{new Date(j.tanggal+'T00:00:00').toLocaleString('id-ID',{month:'short'})}</span>
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex justify-between items-start">
                    <div>
                      <h4 className="font-bold text-slate-800 text-sm truncate">{j.mapel}</h4>
                      {j.tujuanPembelajaran && (
                        <p className="text-purple-700 text-[10px] mt-0.5 bg-purple-50 px-2 py-0.5 rounded border border-purple-100 line-clamp-1 w-fit">🎯 {j.tujuanPembelajaran}</p>
                      )}
                    </div>
                    <button onClick={() => handleDelete(j.id)} className="text-slate-300 hover:text-red-500 transition opacity-0 group-hover:opacity-100 ml-2 shrink-0 p-1"><Trash2 size={13}/></button>
                  </div>
                  <p className="text-slate-500 text-xs mt-0.5 truncate">{j.materi}</p>
                </div>
              </div>
              {/* Card body */}
              <div className="grid grid-cols-2 gap-px bg-slate-100">
                <div className="bg-white p-2.5">
                  <p className="text-[9px] font-bold text-slate-400 uppercase mb-1">Aktivitas</p>
                  <p className="text-[10px] text-slate-600 line-clamp-2">{j.kegiatan || '—'}</p>
                </div>
                <div className="bg-emerald-50/60 p-2.5">
                  <p className="text-[9px] font-bold text-emerald-500 uppercase mb-1">Kehadiran</p>
                  <p className="text-[10px] text-emerald-700 font-semibold">
                    {kh.total > 0 ? `H:${kh.hadir} S:${kh.sakit} I:${kh.izin} A:${kh.alpha}` : <span className="text-slate-400 font-normal">Belum diinput</span>}
                  </p>
                </div>
              </div>
              {catatanVal && (
                <div className="px-3 py-2 border-t border-slate-50 bg-slate-50/50">
                  <p className="text-[9px] font-bold text-slate-400 uppercase mb-0.5">Catatan</p>
                  <p className="text-[10px] text-slate-600 line-clamp-2">{catatanVal}</p>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

// ==========================================
// TOOLS COMPONENT
// ==========================================
const ToolsSection = ({ tools, ctx, showToast, guruMapelMode }) => {
  const MAPEL_CATEGORIES = ['ATP', 'Prota', 'Promes', 'Modul Ajar', 'Kisi-kisi dan soal sumatif'];
  const LAINNYA_CATEGORIES = ['Kokurikuler', 'Lainnya'];
  const ALL_CATEGORIES = [...MAPEL_CATEGORIES, ...LAINNYA_CATEGORIES];

  const mapelOptionsTools = React.useMemo(() => mapelGuruKelas(ctx.loggedInKelas), [ctx.loggedInKelas, mapelKelasSig(ctx.loggedInKelas)]);

  // Tab: nama mapel/kelas, atau 'lainnya'
  const TAB_OPTIONS = guruMapelMode
    ? [...KELAS_OPTIONS, 'Lainnya']
    : [...mapelOptionsTools, 'Lainnya'];

  const [formData, setFormData] = useState({ nama: '', jenis: 'Modul Ajar', link: '' });
  const [viewMapel, setViewMapel] = useState(guruMapelMode ? KELAS_OPTIONS[0] : MAPEL_OPTIONS[0]);
  const [editingId, setEditingId] = useState(null);
  const [openFolders, setOpenFolders] = useState({ 'Modul Ajar': true, 'Kisi-kisi dan soal sumatif': true });
  const [showModal, setShowModal] = useState(false);

  const isLainnyaTab = viewMapel === 'Lainnya';

  const toggleFolder = (cat) => setOpenFolders(prev => ({...prev, [cat]: !prev[cat]}));

  // Kategori yang tersedia di form berdasarkan tab aktif
  const formCategories = isLainnyaTab ? LAINNYA_CATEGORIES : MAPEL_CATEGORIES;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if(!formData.nama || !formData.link) return showToast("Lengkapi form", "error");
    const saveMapel = isLainnyaTab ? 'Lainnya' : viewMapel;
    if (editingId) {
      await setDoc(doc(db, 'users', ctx.dbId, 'tools', editingId), {
        ...formData,
        mapel: saveMapel
      }, { merge: true });
      showToast("Perangkat berhasil diperbarui");
      setEditingId(null);
    } else {
      const newId = generateId();
      await setDoc(doc(db, 'users', ctx.dbId, 'tools', newId), {
        ...formData,
        mapel: saveMapel,
        kelas: ctx.loggedInKelas,
        tahun: ctx.activeTahun,
        semester: ctx.activeSemester
      });
      showToast("Perangkat berhasil ditambahkan");
    }
    setFormData({ nama: '', jenis: formData.jenis, link: '' });
    setShowModal(false);
  };

  const handleEdit = (t) => {
    setFormData({ nama: t.nama, jenis: t.jenis, link: t.link });
    setEditingId(t.id);
    setShowModal(true);
  };

  const closeModal = () => {
    setShowModal(false);
    setEditingId(null);
    setFormData({ nama: '', jenis: isLainnyaTab ? 'Kokurikuler' : 'Modul Ajar', link: '' });
  };

  const handleDelete = async (id) => {
    await deleteDoc(doc(db, 'users', ctx.dbId, 'tools', id));
    showToast("Perangkat dihapus");
  };

  // Filter: tab Lainnya → ambil mapel='Lainnya' ATAU jenis termasuk LAINNYA_CATEGORIES
  // Tab mapel → ambil mapel = viewMapel DAN jenis termasuk MAPEL_CATEGORIES
  const filteredTools = isLainnyaTab
    ? tools.filter(t => t.mapel === 'Lainnya' || LAINNYA_CATEGORIES.includes(t.jenis))
    : tools.filter(t => t.mapel === viewMapel && MAPEL_CATEGORIES.includes(t.jenis));

  const activeCategories = isLainnyaTab ? LAINNYA_CATEGORIES : MAPEL_CATEGORIES;

  const groupedTools = activeCategories.reduce((acc, cat) => {
    acc[cat] = filteredTools.filter(t => t.jenis === cat);
    return acc;
  }, {});

  const folderTypes = ['Modul Ajar', 'Kisi-kisi dan soal sumatif'];

  return (
    <div className="max-w-6xl mx-auto space-y-6 animate-fade-in">
      <Modal isOpen={showModal} onClose={closeModal} title={editingId ? "Edit Dokumen" : "Tambah Dokumen"}>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className={`text-xs font-bold px-3 py-2 rounded-lg ${isLainnyaTab ? 'bg-amber-50 text-amber-700' : 'bg-purple-50 text-purple-700'}`}>
            {isLainnyaTab ? '📎 Lainnya (non-mapel)' : viewMapel}
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-1">Kategori Dokumen</label>
            <select value={formData.jenis} onChange={e => setFormData({...formData, jenis: e.target.value})} className="w-full bg-slate-50 border border-slate-200 p-2.5 rounded-xl text-sm outline-none font-medium">
              {formCategories.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-1">Nama Spesifik</label>
            <input type="text" value={formData.nama} onChange={e => setFormData({...formData, nama: e.target.value})} className="w-full bg-slate-50 border border-slate-200 p-2.5 rounded-xl text-sm outline-none" placeholder="Cth: Bab 1, Tema 2..." required />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-1">Tautan / Link GDrive</label>
            <input type="url" value={formData.link} onChange={e => setFormData({...formData, link: e.target.value})} className="w-full bg-slate-50 border border-slate-200 p-2.5 rounded-xl text-sm outline-none" placeholder="https://..." required />
          </div>
          <button type="submit" className={`w-full font-bold py-2.5 rounded-xl transition text-white ${editingId ? 'bg-amber-500 hover:bg-amber-600' : 'bg-purple-700 hover:bg-purple-800'}`}>
            {editingId ? "Simpan Perubahan" : "Simpan Tautan"}
          </button>
        </form>
      </Modal>

      {/* Header */}
      <div className="rounded-2xl p-3 md:p-4 flex flex-col sm:flex-row justify-between sm:items-center gap-2" style={{background:'linear-gradient(135deg,#5b21b6 0%,#6d28d9 55%,#4338ca 100%)'}}>
        <div>
          <h2 className="text-base font-black text-white">Perangkat Mengajar</h2>
          <p className="text-purple-200 text-xs mt-0.5">Kelola tautan dokumen · {ctx.activeSemester} · {ctx.activeTahun}</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap justify-end">
          <button onClick={() => { setFormData({ nama: '', jenis: isLainnyaTab ? 'Kokurikuler' : 'Modul Ajar', link: '' }); setEditingId(null); setShowModal(true); }} className="flex items-center gap-1.5 bg-white text-purple-800 px-3 py-1.5 rounded-xl font-bold text-xs hover:bg-purple-50 transition shadow-sm">
            <FolderOpen size={13}/> + Tambah Dokumen
          </button>
        </div>
      </div>

      {/* Tab mapel/kelas + Lainnya */}
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
        <div className="flex overflow-x-auto border-b border-slate-100 bg-slate-50">
          {TAB_OPTIONS.map(tab => {
            const isActive = viewMapel === tab;
            const isLainnya = tab === 'Lainnya';
            return (
              <button key={tab} onClick={() => {
                setViewMapel(tab);
                setFormData({ nama: '', jenis: isLainnya ? 'Kokurikuler' : 'Modul Ajar', link: '' });
              }}
                className={`px-4 py-3 text-xs font-bold whitespace-nowrap border-b-2 transition flex-shrink-0 ${
                  isActive
                    ? isLainnya
                      ? 'border-amber-500 text-amber-700 bg-amber-50'
                      : 'border-purple-600 text-purple-800 bg-white'
                    : 'border-transparent text-slate-500 hover:text-slate-700 hover:bg-white'
                }`}>
                {isLainnya ? '📎 Lainnya' : tab}
              </button>
            );
          })}
        </div>

        <div className="p-4 space-y-4">
          {isLainnyaTab && (
            <div className="flex items-center gap-2 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2">
              <span className="text-amber-600 text-xs font-bold">📎 Lainnya</span>
              <span className="text-amber-500 text-xs">— Perangkat non-mapel: Kokurikuler, P5, dan lainnya</span>
            </div>
          )}

          {filteredTools.length === 0 ? (
            <div className="py-10 text-center text-slate-400 font-medium text-sm">
              Belum ada dokumen untuk <b>{isLainnyaTab ? 'Lainnya' : viewMapel}</b>.
            </div>
          ) : (
            activeCategories.map(cat => {
              const items = groupedTools[cat];
              if (!items || items.length === 0) return null;
              const isFolderType = folderTypes.includes(cat);
              const isOpen = openFolders[cat];
              return (
                <div key={cat} className="border border-slate-100 rounded-xl overflow-hidden">
                  {isFolderType ? (
                    <button onClick={() => toggleFolder(cat)} className="w-full flex items-center justify-between p-3.5 bg-slate-50 hover:bg-slate-100 transition">
                      <div className="flex items-center gap-3">
                        <Folder className="text-amber-500 fill-amber-100" size={20} />
                        <span className="font-black text-slate-700 text-sm">{cat}</span>
                        <span className="text-[10px] bg-slate-200 text-slate-600 px-2 py-0.5 rounded-full">{items.length}</span>
                      </div>
                      <ChevronDown size={16} className={`text-slate-400 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                    </button>
                  ) : (
                    <div className="p-3.5 bg-slate-50 border-b border-slate-100 flex items-center gap-2">
                      <span className="text-xs font-black text-slate-500 uppercase tracking-wider">{cat}</span>
                      <span className="text-[10px] bg-slate-200 text-slate-600 px-2 py-0.5 rounded-full">{items.length}</span>
                    </div>
                  )}
                  {(!isFolderType || isOpen) && (
                    <div className="p-3 space-y-2">
                      {items.map(t => (
                        <div key={t.id} className="flex items-center gap-3 bg-white border border-slate-100 p-3 rounded-xl hover:shadow-sm transition">
                          <div className="w-9 h-9 bg-blue-50 text-blue-600 rounded-lg flex items-center justify-center shrink-0">
                            <FolderOpen size={16} />
                          </div>
                          <div className="flex-1 min-w-0">
                            <h4 className="font-bold text-slate-800 text-sm truncate">{t.nama}</h4>
                            <a href={t.link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 mt-1 text-[11px] font-bold text-purple-700 hover:text-purple-900 bg-purple-50 hover:bg-purple-100 px-2 py-0.5 rounded-md transition w-max">
                              <ExternalLink size={11}/> Buka Tautan
                            </a>
                          </div>
                          <div className="flex gap-1">
                            <button onClick={() => handleEdit(t)} className="p-1.5 text-amber-500 bg-amber-50 hover:bg-amber-100 rounded-lg transition"><Edit2 size={14}/></button>
                            <button onClick={() => handleDelete(t.id)} className="p-1.5 text-red-500 bg-red-50 hover:bg-red-100 rounded-lg transition"><Trash2 size={14}/></button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

// ==========================================
// DATA DIMENSI PROFIL LULUSAN (DPL)
// ==========================================
const DPL_DATA = [
  { dimensi: 'Keimanan dan Ketakwaan', subDimensi: ['Hubungan dengan Tuhan Yang Maha Esa','Hubungan dengan Sesama Manusia','Hubungan dengan Lingkungan Alam'] },
  { dimensi: 'Kewargaan', subDimensi: ['Kewargaan Nasional','Kewargaan Global'] },
  { dimensi: 'Penalaran Kritis', subDimensi: ['Penyampaian Argumentasi','Pengambilan Keputusan','Penyelesaian Masalah'] },
  { dimensi: 'Kreativitas', subDimensi: ['Gagasan Baru','Fleksibilitas Berpikir','Karya'] },
  { dimensi: 'Kemandirian', subDimensi: ['Kepemimpinan','Pengembangan Diri'] },
  { dimensi: 'Kolaborasi', subDimensi: ['Peduli','Berbagi','Kerja Sama'] },
  { dimensi: 'Komunikasi', subDimensi: ['Menyimak','Berbicara','Membaca','Menulis'] },
  { dimensi: 'Kesehatan', subDimensi: ['Hidup Bersih dan Sehat','Kebugaran, Kesehatan Fisik, dan Kesehatan Mental','Kesehatan Lingkungan'] },
];

const NILAI_OPTS = ['Berkembang','Cakap','Mahir'];

const generateDeskripsiKokurikuler = (namaSiswa, tema, dplTerpilih, penilaian) => {
  if (!tema || !dplTerpilih || dplTerpilih.length === 0) return '';
  const parts = [];
  dplTerpilih.forEach(({ dimensi, subDimensi }) => {
    const mahir = subDimensi.filter(sd => penilaian[`${dimensi}||${sd}`] === 'Mahir');
    const cakap = subDimensi.filter(sd => penilaian[`${dimensi}||${sd}`] === 'Cakap');
    const berkembang = subDimensi.filter(sd => penilaian[`${dimensi}||${sd}`] === 'Berkembang');
    let kalimat = `Pada dimensi ${dimensi}`;
    const segmen = [];
    if (mahir.length) segmen.push(`${mahir.join(', ')} sudah tercapai dengan sangat baik`);
    if (cakap.length) segmen.push(`${cakap.join(', ')} sudah tercapai dengan baik`);
    if (berkembang.length) segmen.push(`${berkembang.join(', ')} masih dalam tahap berkembang`);
    if (segmen.length === 0) return;
    kalimat += ', ' + segmen.join('; ') + '.';
    parts.push(kalimat);
  });
  if (parts.length === 0) return '';
  return `Dalam kegiatan ${tema}, ${namaSiswa} menunjukkan perkembangan sebagai berikut. ${parts.join(' ')}`;
};

// ==========================================
// KOKURIKULER SECTION
// ==========================================
// Pilihan subdimensi yang sedang dinilai (diingat selama aplikasi terbuka)
const KOKU_PILIHAN_CACHE = {};

const KokurikulerSection = ({ students, ctx, showToast }) => {
  const [subTab, setSubTab] = useState('nilai'); // 'tema' | 'nilai'
  const [temaList, setTemaList] = useState([]);
  const [nilaiKoku, setNilaiKoku] = useState([]);
  const [selectedTema, setSelectedTema] = useState('');
  const [pilihSD, setPilihSD] = useState([]); // subdimensi yang dipilih untuk dinilai (key: dimensi||subdimensi)

  // Form tema
  const [showTemaModal, setShowTemaModal] = useState(false);
  const [temaEditId, setTemaEditId] = useState(null);
  const [temaNama, setTemaNama] = useState('');
  const [temaDpl, setTemaDpl] = useState([]); // [{dimensi, subDimensi:[]}]

  // Load dari Firestore
  React.useEffect(() => {
    if (!ctx.dbId) return;
    const unsub1 = onSnapshot(doc(db,'users',ctx.dbId,'data','kokurikuler_tema'), snap => {
      const list = snap.exists() ? (snap.data().list||[]) : [];
      setTemaList(list);
    });
    const unsub2 = onSnapshot(doc(db,'users',ctx.dbId,'data','kokurikuler_nilai'), snap => {
      setNilaiKoku(snap.exists() ? (snap.data().list||[]) : []);
    });
    return () => { unsub1(); unsub2(); };
  }, [ctx.dbId]);

  const saveTemaList = async (list) => {
    setTemaList(list);
    await setDoc(doc(db,'users',ctx.dbId,'data','kokurikuler_tema'), {list});
  };

  const saveNilaiList = async (list) => {
    setNilaiKoku(list);
    await setDoc(doc(db,'users',ctx.dbId,'data','kokurikuler_nilai'), {list});
  };

  // ── Pengaturan DPL di form tema
  const toggleDimensi = (dimensi) => {
    setTemaDpl(prev => {
      const exists = prev.find(d => d.dimensi === dimensi);
      if (exists) return prev.filter(d => d.dimensi !== dimensi);
      return [...prev, { dimensi, subDimensi: [] }];
    });
  };

  const toggleSubDimensi = (dimensi, sd) => {
    setTemaDpl(prev => prev.map(d => {
      if (d.dimensi !== dimensi) return d;
      const has = d.subDimensi.includes(sd);
      return { ...d, subDimensi: has ? d.subDimensi.filter(x=>x!==sd) : [...d.subDimensi, sd] };
    }));
  };

  const openTambahTema = () => {
    setTemaEditId(null); setTemaNama(''); setTemaDpl([]); setShowTemaModal(true);
  };

  const openEditTema = (t) => {
    setTemaEditId(t.id); setTemaNama(t.nama); setTemaDpl(t.dpl||[]); setShowTemaModal(true);
  };

  const handleSaveTema = async () => {
    if (!temaNama.trim()) return showToast('Nama tema wajib diisi','error');
    const dplValid = temaDpl.filter(d => d.subDimensi.length > 0);
    if (!dplValid.length) return showToast('Pilih minimal 1 subdimensi','error');
    if (temaEditId) {
      const list = temaList.map(t => t.id===temaEditId ? {...t, nama:temaNama.trim(), dpl:dplValid} : t);
      await saveTemaList(list);
      showToast('Tema diperbarui');
    } else {
      const newId = 'tema_'+generateId();
      await saveTemaList([...temaList, {id:newId, nama:temaNama.trim(), dpl:dplValid, tahun:ctx.activeTahun, semester:ctx.activeSemester}]);
      setSelectedTema(newId);
      showToast('Tema ditambahkan');
    }
    setShowTemaModal(false);
  };

  const handleDeleteTema = async (id) => {
    await saveTemaList(temaList.filter(t=>t.id!==id));
    if (selectedTema===id) setSelectedTema(temaTampil.find(t=>t.id!==id)?.id||'');
    showToast('Tema dihapus');
  };

  // ── Input nilai siswa
  const handleNilaiChange = async (siswaId, dimensi, subDimensi, nilai) => {
    const key = `${dimensi}||${subDimensi}`;
    const existing = nilaiKoku.find(n => n.siswaId===siswaId && n.temaId===selectedTema);
    if (existing) {
      const updated = nilaiKoku.map(n => n.siswaId===siswaId && n.temaId===selectedTema
        ? {...n, penilaian:{...n.penilaian, [key]:nilai}}
        : n);
      await saveNilaiList(updated);
    } else {
      await saveNilaiList([...nilaiKoku, {
        siswaId, temaId:selectedTema, kelas:ctx.loggedInKelas,
        tahun:ctx.activeTahun, semester:ctx.activeSemester,
        penilaian:{[key]:nilai}
      }]);
    }
  };

  // Terapkan satu nilai ke semua siswa (menimpa). Satu penulisan saja agar hemat.
  const terapkanSemua = async (kolom, nilai) => {
    const val = nilai === '__kosong' ? '' : nilai;
    const akanTimpa = students.some(s => {
      const rec = nilaiKoku.find(n => n.siswaId === s.id && n.temaId === selectedTema);
      return kolom.some(({dimensi, sd}) => { const cur = (rec && rec.penilaian && rec.penilaian[`${dimensi}||${sd}`]) || ''; return cur && cur !== val; });
    });
    if (akanTimpa && !window.confirm('Sebagian nilai sudah terisi dan akan ditimpa. Lanjutkan?')) return;
    const list = [...nilaiKoku];
    students.forEach(s => {
      const idx = list.findIndex(n => n.siswaId === s.id && n.temaId === selectedTema);
      const pen = { ...(idx >= 0 ? (list[idx].penilaian || {}) : {}) };
      kolom.forEach(({dimensi, sd}) => { const k = `${dimensi}||${sd}`; if (val) pen[k] = val; else delete pen[k]; });
      if (idx >= 0) list[idx] = { ...list[idx], penilaian: pen };
      else if (val) list.push({ siswaId: s.id, temaId: selectedTema, kelas: ctx.loggedInKelas, tahun: ctx.activeTahun, semester: ctx.activeSemester, penilaian: pen });
    });
    await saveNilaiList(list);
    showToast(val ? `${val} diterapkan ke ${students.length} siswa` : 'Nilai dikosongkan untuk semua siswa');
  };

  // Tema hanya tampil pada tahun ajaran & semester tempat tema dibuat/dipakai
  const temaTampil = temaList.filter(t => {
    if (t.tahun) return t.tahun === ctx.activeTahun && t.semester === ctx.activeSemester;
    const dipakaiDiSini = nilaiKoku.some(n => n.temaId === t.id && n.tahun === ctx.activeTahun && n.semester === ctx.activeSemester);
    const dipakaiDiLain = nilaiKoku.some(n => n.temaId === t.id);
    return dipakaiDiSini || !dipakaiDiLain;
  });
  React.useEffect(() => {
    if (!temaTampil.some(t => t.id === selectedTema)) setSelectedTema(temaTampil[0] ? temaTampil[0].id : '');
  }, [temaList, nilaiKoku, ctx.activeTahun, ctx.activeSemester, selectedTema]);
  const cacheKey = `${ctx.dbId}|${selectedTema}|${ctx.activeTahun}|${ctx.activeSemester}`;
  React.useEffect(() => { setPilihSD(KOKU_PILIHAN_CACHE[cacheKey] || []); }, [cacheKey]);
  const ubahPilih = (arr) => { setPilihSD(arr); KOKU_PILIHAN_CACHE[cacheKey] = arr; };

  const tema = temaTampil.find(t=>t.id===selectedTema);
  const dplTerpilih = tema?.dpl || [];
  // Flatten: semua subdimensi kolom
  const allColumns = dplTerpilih.flatMap(d => d.subDimensi.map(sd => ({dimensi:d.dimensi, sd})));
  const kolomTampil = allColumns.filter(c => pilihSD.includes(`${c.dimensi}||${c.sd}`));
  const grupTampil = dplTerpilih.map(d => ({ dimensi: d.dimensi, subs: d.subDimensi.filter(sd => pilihSD.includes(`${d.dimensi}||${sd}`)) })).filter(g => g.subs.length);

  return (
    <div className="space-y-4">
      {/* Modal Tema */}
      <Modal isOpen={showTemaModal} onClose={()=>setShowTemaModal(false)} title={temaEditId?'Edit Tema':'Tambah Tema Kokurikuler'}>
        <div className="space-y-4 max-h-[70vh] overflow-y-auto pr-1">
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-1">Nama Tema / Kegiatan</label>
            <input type="text" value={temaNama} onChange={e=>setTemaNama(e.target.value)}
              placeholder="Cth: P5 Gaya Hidup Berkelanjutan" className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-purple-400"/>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-2">Dimensi Profil Lulusan yang Dinilai</label>
            <div className="space-y-3">
              {DPL_DATA.map(d => {
                const dipilih = temaDpl.find(td=>td.dimensi===d.dimensi);
                return (
                  <div key={d.dimensi} className={`rounded-xl border p-3 transition ${dipilih ? 'border-purple-300 bg-purple-50' : 'border-slate-200 bg-slate-50'}`}>
                    <label className="flex items-center gap-2 cursor-pointer mb-2">
                      <input type="checkbox" checked={!!dipilih} onChange={()=>toggleDimensi(d.dimensi)}
                        className="w-4 h-4 accent-purple-600"/>
                      <span className="text-sm font-bold text-slate-800">{d.dimensi}</span>
                    </label>
                    {dipilih && (
                      <div className="ml-6 flex flex-wrap gap-2">
                        {d.subDimensi.map(sd => (
                          <label key={sd} className={`flex items-center gap-1.5 cursor-pointer px-2.5 py-1 rounded-lg border text-xs font-semibold transition ${
                            dipilih.subDimensi.includes(sd)
                              ? 'bg-purple-600 text-white border-purple-600'
                              : 'bg-white text-slate-600 border-slate-300 hover:border-purple-400'}`}>
                            <input type="checkbox" className="hidden" checked={dipilih.subDimensi.includes(sd)} onChange={()=>toggleSubDimensi(d.dimensi,sd)}/>
                            {sd}
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
          <button onClick={handleSaveTema} className="w-full bg-purple-700 text-white py-2.5 rounded-xl font-bold text-sm hover:bg-purple-800 transition">
            {temaEditId ? 'Simpan Perubahan' : '+ Simpan Tema'}
          </button>
        </div>
      </Modal>

      {/* Sub-tab Tema / Nilai */}
      <div className="flex items-center gap-2 flex-wrap">
        <div className="flex bg-white border border-slate-200 rounded-xl p-1 gap-1 shadow-sm">
          {[{id:'nilai',label:'📋 Nilai Siswa'},{id:'tema',label:'⚙ Pengaturan Tema'}].map(t=>(
            <button key={t.id} onClick={()=>setSubTab(t.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${subTab===t.id?'bg-purple-700 text-white shadow-sm':'text-slate-500 hover:text-slate-700'}`}>
              {t.label}
            </button>
          ))}
        </div>
        <button onClick={openTambahTema} className="flex items-center gap-1.5 bg-emerald-600 text-white px-3 py-1.5 rounded-xl font-bold text-xs hover:bg-emerald-700 transition">
          + Tema Baru
        </button>
      </div>

      {/* ── TAB PENGATURAN TEMA ── */}
      {subTab==='tema' && (
        <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-100">
            <h3 className="font-black text-slate-800 text-sm">Daftar Tema Kokurikuler</h3>
            <p className="text-xs text-slate-400 mt-0.5">Tema dibuat per tahun ajaran &amp; semester. Tema semester lain tidak ditampilkan.</p>
          </div>
          <div className="p-4 space-y-3">
            {!temaTampil.length && (
              <div className="py-10 text-center text-slate-400 text-sm">Belum ada tema untuk {ctx.activeTahun} · {ctx.activeSemester}. Klik <b>"+ Tema Baru"</b> untuk menambahkan.</div>
            )}
            {temaTampil.map((t,idx) => (
              <div key={t.id} className="border border-slate-200 rounded-xl p-4 hover:border-purple-200 hover:bg-purple-50/30 transition">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-2">
                      <span className="text-[10px] font-black text-purple-700 bg-purple-100 px-2 py-0.5 rounded-full">Tema {idx+1}</span>
                      <h4 className="font-black text-slate-800 text-sm">{t.nama}</h4>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(t.dpl||[]).map(d => (
                        <div key={d.dimensi}>
                          <span className="text-[10px] font-bold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-l-lg border border-slate-200">{d.dimensi}:</span>
                          {d.subDimensi.map(sd => (
                            <span key={sd} className="text-[10px] font-semibold text-purple-700 bg-purple-50 border border-purple-100 px-2 py-0.5 rounded-r-lg mr-1">{sd}</span>
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="flex gap-1 shrink-0">
                    <button onClick={()=>openEditTema(t)} className="p-1.5 text-amber-500 bg-amber-50 hover:bg-amber-100 rounded-lg transition"><Edit2 size={13}/></button>
                    <button onClick={()=>handleDeleteTema(t.id)} className="p-1.5 text-red-500 bg-red-50 hover:bg-red-100 rounded-lg transition"><Trash2 size={13}/></button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── TAB NILAI SISWA ── */}
      {subTab==='nilai' && (
        <div className="space-y-3">
          {/* Pilih tema */}
          <div className="flex items-center gap-3 flex-wrap">
            <label className="text-xs font-bold text-slate-600">Tema:</label>
            {temaTampil.length === 0 ? (
              <span className="text-xs text-slate-400 italic">Belum ada tema — buat dulu di "Pengaturan Tema"</span>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {temaTampil.map(t => (
                  <button key={t.id} onClick={()=>setSelectedTema(t.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${selectedTema===t.id
                      ? 'bg-purple-700 text-white border-purple-700'
                      : 'bg-white text-slate-600 border-slate-200 hover:border-purple-400'}`}>
                    {t.nama}
                  </button>
                ))}
              </div>
            )}
          </div>

          {tema && allColumns.length > 0 && (
            <>
              {/* Pilih dimensi & subdimensi yang dinilai */}
              <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-black text-slate-700">Pilih Dimensi &amp; Subdimensi yang dinilai</p>
                    <p className="text-[11px] text-slate-400">Kolom nilai muncul setelah subdimensi dipilih.</p>
                  </div>
                  <div className="flex gap-1.5">
                    <button onClick={() => ubahPilih(allColumns.map(c => `${c.dimensi}||${c.sd}`))} className="px-2.5 py-1 rounded-lg bg-purple-50 text-purple-700 text-[11px] font-bold hover:bg-purple-100">Pilih semua</button>
                    <button onClick={() => ubahPilih([])} className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-500 text-[11px] font-bold hover:bg-slate-200">Kosongkan pilihan</button>
                  </div>
                </div>
                {dplTerpilih.map(d => {
                  const keys = d.subDimensi.map(sd => `${d.dimensi}||${sd}`);
                  const semua = keys.every(k => pilihSD.includes(k));
                  return (
                    <div key={d.dimensi} className="rounded-xl border border-slate-200 p-2.5">
                      <label className="flex items-center gap-2 text-xs font-black text-slate-800 cursor-pointer mb-2">
                        <input type="checkbox" checked={semua} onChange={() => ubahPilih(semua ? pilihSD.filter(k => !keys.includes(k)) : [...new Set([...pilihSD, ...keys])])} className="w-4 h-4 accent-purple-600" />
                        {d.dimensi}
                      </label>
                      <div className="flex flex-wrap gap-1.5 ml-6">
                        {d.subDimensi.map(sd => {
                          const k = `${d.dimensi}||${sd}`; const on = pilihSD.includes(k);
                          return (
                            <button key={k} onClick={() => ubahPilih(on ? pilihSD.filter(x => x !== k) : [...pilihSD, k])}
                              className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition ${on ? 'bg-purple-600 text-white border-purple-600' : 'bg-white text-slate-600 border-slate-300 hover:border-purple-400'}`}>{sd}</button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>

              {kolomTampil.length === 0 ? (
                <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-700 font-medium">Pilih subdimensi di atas untuk menampilkan kolom nilai.</div>
              ) : (
              <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left">
                    <thead>
                      <tr className="bg-slate-900 text-slate-100 text-xs">
                        <th rowSpan={2} className="p-2.5 font-bold border-r border-slate-700 text-center sticky left-0 bg-slate-900 z-10" style={{width:36}}>No</th>
                        <th rowSpan={2} className="p-2.5 font-bold border-r border-slate-700 sticky left-9 bg-slate-900 z-10" style={{width:130}}>Nama Siswa</th>
                        {grupTampil.map(g => (
                          <th key={g.dimensi} colSpan={g.subs.length}
                            className="p-2 font-black text-center border-r border-slate-700 bg-purple-900 uppercase tracking-wide text-[10px]">
                            {g.dimensi}
                          </th>
                        ))}
                        <th rowSpan={2} className="p-2.5 font-bold text-center bg-slate-700 text-[10px]" style={{width:'40%',minWidth:220}}>Deskripsi Otomatis</th>
                      </tr>
                      <tr className="bg-slate-800 text-slate-200 text-[10px]">
                        {kolomTampil.map(({dimensi,sd}) => (
                          <th key={`${dimensi}||${sd}`} className="p-2 font-bold text-center border-r border-slate-700 leading-tight" style={{width:88}}>
                            {sd}
                          </th>
                        ))}
                      </tr>
                      {/* Pintasan: terapkan nilai ke semua siswa (menimpa) */}
                      <tr className="bg-purple-50 border-b border-purple-100">
                        <th colSpan={2} className="p-2 text-right text-[10px] font-black text-purple-700 sticky left-0 bg-purple-50 z-10">Terapkan nilai ke semua siswa &gt;&gt;</th>
                        {kolomTampil.map(({dimensi,sd}) => (
                          <th key={`bulk-${dimensi}||${sd}`} className="p-1.5 border-r border-purple-100">
                            <select value="" onChange={e => { if (e.target.value) terapkanSemua([{dimensi, sd}], e.target.value); }}
                              className="w-full text-center rounded-lg px-1 py-1 text-[10px] font-bold outline-none border border-purple-200 bg-white text-slate-600 cursor-pointer">
                              <option value="">Pilih nilai</option>
                              {NILAI_OPTS.map(o => <option key={o} value={o}>{o}</option>)}
                              <option value="__kosong">Kosongkan</option>
                            </select>
                          </th>
                        ))}
                        <th className="p-1.5">
                          <select value="" onChange={e => { if (e.target.value) terapkanSemua(kolomTampil, e.target.value); }}
                            className="w-full rounded-lg px-2 py-1 text-[10px] font-bold outline-none border border-purple-300 bg-white text-purple-800 cursor-pointer">
                            <option value="">Semua subdimensi di atas: pilih nilai untuk semua siswa</option>
                            {NILAI_OPTS.map(o => <option key={o} value={o}>Semua {o}</option>)}
                            <option value="__kosong">Kosongkan semua</option>
                          </select>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {students.map((s,idx) => {
                        const rec = nilaiKoku.find(n=>n.siswaId===s.id&&n.temaId===selectedTema);
                        const pen = rec?.penilaian || {};
                        const deskripsi = generateDeskripsiKokurikuler(s.nama, tema.nama, dplTerpilih, pen);
                        return (
                          <tr key={s.id} className="border-b border-slate-50 hover:bg-slate-50 transition">
                            <td className="p-2 text-center font-bold text-slate-400 text-xs border-r border-slate-100 sticky left-0 bg-white">{idx+1}</td>
                            <td className="p-2 font-bold text-slate-800 text-xs border-r border-slate-100 sticky left-9 bg-white truncate" style={{maxWidth:130}}>{s.nama}</td>
                            {kolomTampil.map(({dimensi,sd}) => {
                              const key = `${dimensi}||${sd}`;
                              const val = pen[key]||'';
                              return (
                                <td key={key} className="p-1.5 border-r border-slate-100">
                                  <select value={val} onChange={e=>handleNilaiChange(s.id,dimensi,sd,e.target.value)}
                                    className={`w-full text-center rounded-lg px-1 py-1 text-[10px] font-bold outline-none border transition cursor-pointer ${
                                      val==='Mahir'      ? 'bg-emerald-100 text-emerald-800 border-emerald-300' :
                                      val==='Cakap'      ? 'bg-blue-100 text-blue-800 border-blue-300' :
                                      val==='Berkembang' ? 'bg-amber-100 text-amber-800 border-amber-300' :
                                                           'bg-slate-50 text-slate-400 border-slate-200'}`}>
                                    <option value=''>—</option>
                                    {NILAI_OPTS.map(o=><option key={o} value={o}>{o}</option>)}
                                  </select>
                                </td>
                              );
                            })}
                            <td className="p-2 align-top" style={{whiteSpace:'normal',wordBreak:'break-word',width:'40%',minWidth:220}}>
                              <p className="text-[10px] text-slate-600 leading-relaxed">
                                {deskripsi || <span className="italic text-slate-300">Isi nilai untuk generate deskripsi</span>}
                              </p>
                            </td>
                          </tr>
                        );
                      })}
                      {!students.length && (
                        <tr><td colSpan={kolomTampil.length+3} className="p-6 text-center text-slate-400 text-xs">Belum ada siswa.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
              )}
            </>
          )}

          {tema && allColumns.length === 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-700 font-medium">
              Tema ini belum memiliki subdimensi. Edit tema untuk menambahkan DPL.
            </div>
          )}
        </div>
      )}
    </div>
  );
};

// ==========================================
// GRADES COMPONENT — Sumatif + Formatif TP
// ==========================================

// Generator deskripsi formatif berdasarkan nilai SB/B/MB per TP
const generateDeskripsiFormatif = (tpList, nilaiPerTP) => {
  if (!tpList || tpList.length === 0) return '';
  const filled = tpList.filter(tp => nilaiPerTP[tp.id]);
  if (filled.length === 0) return '';

  const sbList  = tpList.filter(tp => nilaiPerTP[tp.id] === 'SB');
  const mbList  = tpList.filter(tp => nilaiPerTP[tp.id] === 'MB');
  const bList   = tpList.filter(tp => nilaiPerTP[tp.id] === 'B');

  // Semua SB
  if (sbList.length === filled.length)
    return sbList.map(tp => tp.deskripsi).join(' ');

  // Semua MB
  if (mbList.length === filled.length)
    return mbList.map(tp => `Ananda masih perlu bimbingan dalam: ${tp.deskripsi}`).join(' ');

  // Tidak ada SB → ambil B sebagai tertinggi
  const tertinggiList = sbList.length > 0 ? sbList : bList;

  const parts = [];
  if (tertinggiList.length > 0)
    parts.push(tertinggiList.map(tp => tp.deskripsi).join(' '));
  if (mbList.length > 0)
    parts.push(`Namun masih perlu bimbingan: ${mbList.map(tp => tp.deskripsi).join(', ')}.`);

  return parts.join(' ');
};

// ==========================================
// PENILAIAN TP — helper & komponen bersama
// (dipakai Guru Kelas dan Guru Mapel)
// ==========================================
const parseNilaiTP = (v) => {
  if (v === undefined || v === null) return null;
  const n = parseFloat(String(v).trim().replace(',', '.'));
  return (isFinite(n) && n >= 0 && n <= 100) ? n : null;
};

const labelTP = (tp, i) => ((tp && tp.kode && String(tp.kode).trim()) ? String(tp.kode).trim() : `TP${i + 1}`);

// Nilai akhir (dipakai di semua tempat agar konsisten).
// Fleksibel:
//   • Sumatif (S) dan SAS terisi dua-duanya -> rata-rata S × bobot S + SAS × bobot SAS
//   • Hanya Sumatif terisi                   -> 100% rata-rata Sumatif
//   • Hanya SAS terisi                       -> 100% SAS
// Nilai TP tidak memengaruhi nilai akhir (hanya untuk deskripsi rapor).
const hitungNilaiAkhirNS = (g, ns) => {
  g = g || {};
  const jumlahS = (ns && ns.jumlahS) ?? 4;
  const bobotS = (ns && ns.bobotS) ?? 70;
  const bobotSAS = (ns && ns.bobotSAS) ?? 30;
  let sum = 0, cnt = 0;
  for (let n = 1; n <= jumlahS; n++) {
    const v = parseFloat(g[`s${n}`]);
    if (!isNaN(v)) { sum += v; cnt++; }
  }
  const avgS = cnt > 0 ? sum / cnt : 0;
  const sasRaw = parseFloat(g.sas ?? g.akhir);
  const sas = isNaN(sasRaw) ? 0 : sasRaw;
  const adaS = cnt > 0 && avgS > 0;
  const adaSAS = sas > 0;
  if (!adaS && !adaSAS) return null;
  if (!adaSAS) return Math.round(avgS);
  if (!adaS) return Math.round(sas);
  return Math.round(avgS * (bobotS / 100) + sas * (bobotSAS / 100));
};

// Interval KKTP per mata pelajaran (disimpan di Firestore: users/{dbId}/data/kktpInterval)
// Format: [batas Kurang, batas Memadai, batas Baik] — Istimewa = di atas batas Baik.
const KKTP_DEFAULT = [40, 65, 85];
const useKktpIntervals = (dbId) => {
  const [map, setMap] = React.useState({});
  React.useEffect(() => {
    if (!dbId) return;
    const unsub = onSnapshot(doc(db, 'users', dbId, 'data', 'kktpInterval'), snap => {
      setMap(snap.exists() ? (snap.data().intervals || {}) : {});
    });
    return () => unsub();
  }, [dbId]);
  const getIv = React.useCallback((mapel) => {
    const v = map[mapel];
    return (Array.isArray(v) && v.length === 3 && v.every(x => !isNaN(Number(x)))) ? v.map(Number) : KKTP_DEFAULT;
  }, [map]);
  const saveIv = async (mapel, iv) => {
    setMap(m => ({ ...m, [mapel]: iv }));
    await setDoc(doc(db, 'users', dbId, 'data', 'kktpInterval'), { intervals: { [mapel]: iv } }, { merge: true });
  };
  return { getIv, saveIv };
};

// Pilih TP untuk deskripsi rapor (maksimal 4 TP) berdasarkan KKTP mata pelajaran.
// kktpMax = batas atas kategori "Memadai" pada Interval KKTP mapel; nilai ≤ kktpMax = di bawah KKTP.
// - TP rendah : TP di bawah KKTP, nilai terendah lebih dulu, maksimal 2.
// - TP tinggi : TP yang mencapai KKTP, nilai tertinggi lebih dulu, sisa dari 4 (4 / 3 / 2 TP).
const pilihTPTinggiRendah = (tpList, gf, kktpMax = KKTP_DEFAULT[1]) => {
  const items = (tpList || [])
    .map((tp, i) => ({ tp, i, v: parseNilaiTP((gf || {})[`tp_${tp.id}`]) }))
    .filter(x => x.v !== null);
  const rendah = items.filter(x => x.v <= kktpMax).sort((a, b) => a.v - b.v || a.i - b.i).slice(0, 2);
  const tinggi = items.filter(x => x.v > kktpMax).sort((a, b) => b.v - a.v || a.i - b.i).slice(0, 4 - rendah.length);
  return { tinggi, rendah };
};

// Kalimat capaian format e-rapor (Dapodik):
//   "Mencapai Kompetensi dengan sangat baik dalam hal <TP tinggi>."  /  "Perlu peningkatan dalam hal <TP rendah>."
const rapiTP = (arr) => arr.map(tp => String(tp.deskripsi).trim().replace(/[.\s]+$/, '')).join(', ');
const susunBarisCapaian = (tinggi, rendah) => {
  const t = (tinggi || []).filter(tp => tp.deskripsi);
  const r = (rendah || []).filter(tp => tp.deskripsi);
  const baris = [];
  if (t.length) baris.push({ tipe: 'tinggi', teks: `Mencapai Kompetensi dengan sangat baik dalam hal ${rapiTP(t)}.` });
  if (r.length) baris.push({ tipe: 'rendah', teks: `Perlu peningkatan dalam hal ${rapiTP(r)}.` });
  return baris;
};
// Mode NILAI: TP tinggi/rendah dipilih otomatis dari angka & KKTP
const generateDeskripsiTP = (tpList, gf, kktpMax = KKTP_DEFAULT[1]) => {
  const { tinggi, rendah } = pilihTPTinggiRendah(tpList, gf, kktpMax);
  return susunBarisCapaian(tinggi.map(x => x.tp), rendah.map(x => x.tp));
};
// Mode CENTANG: guru mencentang TP tinggi (T) dan TP rendah (R) per siswa — tanpa angka, tanpa batas jumlah.
// Disimpan di field tpc_<idTP> pada catatan formatif siswa.
const generateDeskripsiCentang = (tpList, gf) => {
  const g = gf || {};
  return susunBarisCapaian(
    (tpList || []).filter(tp => g[`tpc_${tp.id}`] === 'T'),
    (tpList || []).filter(tp => g[`tpc_${tp.id}`] === 'R'));
};

// Parser data tempel dari Excel/Sheets (tab-separated, mendukung sel ber-kutip dengan baris baru)
const parseTSV = (text) => {
  const rows = []; let row = [], cell = '', inQ = false;
  const s = String(text || '').replace(/\r\n?/g, '\n');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inQ) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else inQ = false; }
      else cell += c;
    } else if (c === '"' && cell === '') inQ = true;
    else if (c === '\t') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => String(c).trim() !== ''));
};

// Jendela Kelola TP: kode + deskripsi, tambah manual atau tempel dari Excel
const KelolaTPModal = ({ title, tpList, onSaveList, onClose, showToast }) => {
  const [mode, setMode] = React.useState('manual');
  const [kode, setKode] = React.useState('');
  const [deskripsi, setDeskripsi] = React.useState('');
  const [editId, setEditId] = React.useState(null);
  const [pasteText, setPasteText] = React.useState('');
  const [replaceAll, setReplaceAll] = React.useState(false);
  const [saving, setSaving] = React.useState(false);

  const parsed = React.useMemo(() => {
    const rows = parseTSV(pasteText);
    if (!rows.length) return [];
    const start = /^kode/i.test(String(rows[0][0] || '').trim()) ? 1 : 0;
    return rows.slice(start).map(r => {
      const c = r.map(x => String(x || '').trim());
      return c.length >= 2
        ? { kode: c[0], deskripsi: c.slice(1).filter(Boolean).join(' ') }
        : { kode: '', deskripsi: c[0] };
    }).filter(r => r.deskripsi);
  }, [pasteText]);

  const resetForm = () => { setKode(''); setDeskripsi(''); setEditId(null); };

  const handleSave = async () => {
    if (!deskripsi.trim()) return showToast('Deskripsi TP wajib diisi', 'error');
    const k = kode.trim(), d = deskripsi.trim();
    const list = editId
      ? tpList.map(tp => tp.id === editId ? { ...tp, kode: k, deskripsi: d } : tp)
      : [...tpList, { id: 'tp_' + generateId(), kode: k, deskripsi: d }];
    setSaving(true);
    try { await onSaveList(list); showToast(editId ? 'TP diperbarui' : 'TP ditambahkan'); resetForm(); }
    catch (e) { showToast('Gagal menyimpan TP: ' + e.message, 'error'); }
    finally { setSaving(false); }
  };

  const handleDelete = async (id) => {
    try { await onSaveList(tpList.filter(tp => tp.id !== id)); showToast('TP dihapus'); if (editId === id) resetForm(); }
    catch (e) { showToast('Gagal menghapus TP: ' + e.message, 'error'); }
  };

  const findByKode = (arr, k) => k ? arr.findIndex(tp => String(tp.kode || '').trim().toLowerCase() === k.toLowerCase()) : -1;

  const handleImport = async () => {
    if (!parsed.length) return showToast('Belum ada TP yang terbaca dari data yang ditempel', 'error');
    let list, tambah = 0, ubah = 0;
    if (replaceAll) {
      list = parsed.map(p => {
        const i = findByKode(tpList, p.kode);
        if (i >= 0) { ubah++; return { ...tpList[i], kode: p.kode, deskripsi: p.deskripsi }; }
        tambah++; return { id: 'tp_' + generateId(), kode: p.kode, deskripsi: p.deskripsi };
      });
    } else {
      list = [...tpList];
      parsed.forEach(p => {
        const i = findByKode(list, p.kode);
        if (i >= 0) { list[i] = { ...list[i], deskripsi: p.deskripsi }; ubah++; }
        else { list.push({ id: 'tp_' + generateId(), kode: p.kode, deskripsi: p.deskripsi }); tambah++; }
      });
    }
    setSaving(true);
    try {
      await onSaveList(list);
      showToast(`${tambah} TP ditambahkan${ubah ? `, ${ubah} diperbarui` : ''}`);
      setPasteText('');
    } catch (e) { showToast('Gagal mengimpor TP: ' + e.message, 'error'); }
    finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="p-4 flex items-center justify-between shrink-0" style={{ background: 'linear-gradient(135deg,#5b21b6,#4338ca)' }}>
          <h3 className="font-black text-white text-sm">🎯 Kelola TP — {title}</h3>
          <button onClick={onClose} className="text-white/70 hover:text-white"><X size={18} /></button>
        </div>
        <div className="p-4 space-y-3 overflow-y-auto">
          <div className="flex gap-1 bg-slate-100 p-1 rounded-xl w-fit">
            {[{ id: 'manual', label: '✍ Tambah Manual' }, { id: 'excel', label: '📋 Tempel dari Excel' }].map(t => (
              <button key={t.id} onClick={() => setMode(t.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${mode === t.id ? 'bg-white text-purple-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
                {t.label}
              </button>
            ))}
          </div>

          {mode === 'manual' && (
            <div className="bg-slate-50 rounded-xl p-3 border border-slate-200 space-y-2">
              <p className="text-xs font-black text-slate-600 uppercase tracking-wide">{editId ? '✏ Edit TP' : '+ Tambah TP Baru'}</p>
              <input value={kode} onChange={e => setKode(e.target.value)} placeholder="Kode TP (cth: 3.1 atau TP-1)"
                className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm font-bold outline-none focus:ring-2 focus:ring-purple-400" />
              <textarea placeholder="Deskripsi TP (cth: Ananda mampu memahami operasi bilangan bulat)" value={deskripsi} onChange={e => setDeskripsi(e.target.value)} rows={3}
                className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-purple-400 resize-none" />
              <p className="text-[10px] text-slate-400">* Deskripsi inilah yang dipakai sebagai kalimat otomatis di deskripsi rapor siswa.</p>
              <div className="flex gap-2">
                <button onClick={handleSave} disabled={saving} className="flex-1 bg-purple-700 text-white py-2 rounded-xl font-bold text-sm hover:bg-purple-800 transition disabled:opacity-60">
                  {editId ? 'Simpan Perubahan' : '+ Tambah TP'}
                </button>
                {editId && <button onClick={resetForm} className="px-4 bg-slate-100 text-slate-600 py-2 rounded-xl font-bold text-sm hover:bg-slate-200 transition">Batal</button>}
              </div>
            </div>
          )}

          {mode === 'excel' && (
            <div className="bg-slate-50 rounded-xl p-3 border border-slate-200 space-y-2">
              <p className="text-xs font-black text-slate-600 uppercase tracking-wide">📋 Tempel dari Excel</p>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Di Excel, blok <b>2 kolom</b>: kolom pertama <b>Kode TP</b>, kolom kedua <b>Deskripsi</b> (satu TP per baris), salin (Ctrl+C), lalu tempel di kotak ini (Ctrl+V).
                Baris judul "Kode" diabaikan otomatis. Kode yang sudah ada hanya diperbarui deskripsinya.
              </p>
              <textarea value={pasteText} onChange={e => setPasteText(e.target.value)} rows={6}
                placeholder={'3.1\tAnanda mampu memahami ...\n3.2\tAnanda mampu menganalisis ...'}
                className="w-full border-2 border-dashed border-purple-200 rounded-xl px-3 py-2 text-xs font-mono outline-none focus:border-purple-400 focus:bg-purple-50/40 resize-y" />
              {parsed.length > 0 && (
                <div className="bg-white border border-slate-200 rounded-xl max-h-32 overflow-y-auto divide-y divide-slate-100">
                  {parsed.map((p, i) => (
                    <div key={i} className="flex gap-2 px-3 py-1.5 text-[11px]">
                      <span className="font-black text-purple-700 shrink-0 min-w-[36px]">{p.kode || '—'}</span>
                      <span className="text-slate-600">{p.deskripsi}</span>
                    </div>
                  ))}
                </div>
              )}
              <label className="flex items-center gap-2 text-[11px] text-slate-600 cursor-pointer">
                <input type="checkbox" checked={replaceAll} onChange={e => setReplaceAll(e.target.checked)} className="accent-purple-700" />
                Ganti seluruh daftar TP (TP lama yang kodenya tidak ada di data tempelan akan dihapus)
              </label>
              <button onClick={handleImport} disabled={saving || !parsed.length}
                className="w-full bg-purple-700 text-white py-2 rounded-xl font-bold text-sm hover:bg-purple-800 transition disabled:opacity-50">
                {saving ? 'Menyimpan…' : `Impor ${parsed.length} TP`}
              </button>
            </div>
          )}

          <div className="space-y-1.5 max-h-64 overflow-y-auto">
            {!tpList.length && <p className="text-slate-400 text-xs text-center py-4">Belum ada TP.</p>}
            {tpList.map((tp, i) => (
              <div key={tp.id} className="flex items-center gap-2 bg-white border border-slate-200 rounded-xl px-3 py-2">
                <span className="text-xs font-black text-purple-700 bg-purple-50 px-2 py-0.5 rounded shrink-0 min-w-[40px] text-center">{labelTP(tp, i)}</span>
                <p className="flex-1 text-xs text-slate-700 leading-relaxed min-w-0">{tp.deskripsi || <span className="italic text-slate-400">Belum ada deskripsi</span>}</p>
                <button onClick={() => { setMode('manual'); setEditId(tp.id); setKode(tp.kode || ''); setDeskripsi(tp.deskripsi || ''); }} className="p-1.5 text-blue-400 hover:bg-blue-50 rounded-lg transition shrink-0"><Edit2 size={13} /></button>
                <button onClick={() => handleDelete(tp.id)} className="p-1.5 text-red-400 hover:bg-red-50 rounded-lg transition shrink-0"><Trash2 size={13} /></button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

// ==========================================
// TARIK NILAI PER TP DARI CBT (Supabase) — HANYA-BACA
// Membaca tabel rekap_tp yang diisi CBT lewat tombol "Kirim ke Aplikasi Guru" di menu Rekap TP CBT.
// Angkanya hasil hitungan CBT sendiri, jadi pasti sama dengan layar Rekap TP di CBT.
// ==========================================
const CBT_MAPEL_BAWAAN = ['Bahasa Indonesia','Pendidikan Pancasila','IPAS','Matematika','Seni Rupa','Bahasa Madura','Pendidikan Agama Islam','PJOK'];

// "TP 1.1" ≈ "tp1.1" ≈ "1.1"
const normKodeTP = (k) => String(k || '').toUpperCase().replace(/^\s*TP[\s.\-_:]*/, '').replace(/\s+/g, '');

const cbtBaca = async (cfg, table, params) => {
  const base = String(cfg.url || '').trim().replace(/\/+$/, '');
  const key = String(cfg.key || '').trim();
  if (!base || !key) throw new Error('URL dan anon key Supabase CBT belum diisi.');
  const out = [];
  for (let off = 0; ; off += 1000) {
    const qs = new URLSearchParams({ ...params, limit: '1000', offset: String(off) }).toString();
    const r = await fetch(`${base}/rest/v1/${table}?${qs}`, {
      headers: { apikey: key, ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}) },
    });
    if (!r.ok) { const e = await r.json().catch(() => ({})); throw new Error(e.message || `Gagal membaca ${table} (${r.status})`); }
    const rows = await r.json();
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
};

const TarikCBTModal = ({ onClose, showToast, students, tpList, getRecord, onSaveTpList, onSetValues, dbId, kelasLabel, semester, mapelDefault }) => {
  const docRef = React.useMemo(() => doc(db, 'users', dbId, 'data', 'cbtSupabase'), [dbId]);
  const [cfg, setCfg] = React.useState({ url: '', key: '', nsByKelas: {} });
  const [tampilKoneksi, setTampilKoneksi] = React.useState(false);
  const [kelasList, setKelasList] = React.useState([{ nama: 'Kelas utama CBT', ns: '' }]);
  const [ns, setNs] = React.useState('');
  const [mapelList, setMapelList] = React.useState(CBT_MAPEL_BAWAAN);
  const [mapel, setMapel] = React.useState(CBT_MAPEL_BAWAAN.includes(mapelDefault) ? mapelDefault : CBT_MAPEL_BAWAAN[0]);
  const [semCBT, setSemCBT] = React.useState(String(semester || '').toLowerCase() === 'genap' ? 'genap' : 'ganjil');
  const [busy, setBusy] = React.useState('');
  const [galat, setGalat] = React.useState('');
  const [data, setData] = React.useState(null);        // { rows }
  const [gabungTP, setGabungTP] = React.useState(true);

  const muatKelasMapel = async (c, nsPilih) => {
    const rows = await cbtBaca(c, 'kelas', { select: 'nama_kelas,namespace,tingkat,is_default' }).catch(() => []);
    const lst = [{ nama: 'Kelas utama CBT', ns: '' }];
    rows.forEach(k => { const n = k.namespace ?? ''; if (n !== '' && !lst.some(x => x.ns === n)) lst.push({ nama: k.nama_kelas || n, ns: n }); });
    setKelasList(lst);
    const simpan = (c.nsByKelas || {})[kelasLabel];
    const cocok = rows.find(k => String(k.nama_kelas || '').trim().toLowerCase() === String(kelasLabel || '').trim().toLowerCase());
    const pilih = nsPilih !== undefined ? nsPilih : (simpan !== undefined ? simpan : (cocok ? (cocok.namespace ?? '') : ''));
    setNs(pilih);
    return pilih;
  };
  const muatMapel = async (c, n) => {
    const rows = await cbtBaca(c, 'config', { select: 'data', ns: 'eq.' + n, key: 'eq.mapel' }).catch(() => []);
    const kustom = (rows[0] && rows[0].data && rows[0].data.kustom) || [];
    const lst = [...CBT_MAPEL_BAWAAN, ...kustom.filter(m => !CBT_MAPEL_BAWAAN.includes(m))];
    setMapelList(lst);
    setMapel(m => lst.includes(m) ? m : (lst.includes(mapelDefault) ? mapelDefault : lst[0]));
  };

  React.useEffect(() => {
    (async () => {
      try {
        const snap = await getDoc(docRef);
        const c = snap.exists() ? { url: '', key: '', nsByKelas: {}, ...snap.data() } : { url: '', key: '', nsByKelas: {} };
        setCfg(c);
        if (!c.url || !c.key) { setTampilKoneksi(true); return; }
        const n = await muatKelasMapel(c);
        await muatMapel(c, n);
      } catch (e) { setGalat(e.message); setTampilKoneksi(true); }
    })();
  }, [docRef]);

  const simpanKoneksi = async () => {
    setBusy('koneksi'); setGalat('');
    try {
      const c = { ...cfg, url: cfg.url.trim(), key: cfg.key.trim() };
      await cbtBaca(c, 'kelas', { select: 'nama_kelas', limit: '1' });
      await setDoc(docRef, { url: c.url, key: c.key, nsByKelas: c.nsByKelas || {} }, { merge: true });
      setCfg(c); setTampilKoneksi(false);
      const n = await muatKelasMapel(c); await muatMapel(c, n);
      showToast('Koneksi ke CBT berhasil disimpan ✓');
    } catch (e) { setGalat('Koneksi gagal: ' + e.message); }
    finally { setBusy(''); }
  };

  const ambilData = async () => {
    setBusy('ambil'); setGalat(''); setData(null);
    try {
      const rows = await cbtBaca(cfg, 'rekap_tp', {
        select: 'nisn,kunci_tp,kode_tp,deskripsi,dapat,maks,persen,pending,asesmen,diperbarui',
        ns: 'eq.' + ns, mapel: 'eq.' + mapel, semester: 'eq.' + semCBT,
      });
      setData({ rows });
      const nsBaru = { ...(cfg.nsByKelas || {}), [kelasLabel]: ns };
      setCfg(c => ({ ...c, nsByKelas: nsBaru }));
      setDoc(docRef, { nsByKelas: nsBaru }, { merge: true }).catch(() => {});
      if (!rows.length) setGalat('Belum ada rekap TP dari CBT untuk mapel dan semester ini. Di CBT, buka menu Rekap TP lalu tekan "Kirim ke Aplikasi Guru".');
    } catch (e) {
      setGalat(/rekap_tp/i.test(e.message) && !/belum ada rekap/i.test(e.message)
        ? 'Tabel rekap_tp belum ada di Supabase CBT. Jalankan SQL tambahan (bagian rekap_tp di schema CBT) terlebih dahulu. Detail: ' + e.message
        : 'Gagal mengambil data: ' + e.message);
    } finally { setBusy(''); }
  };

  // Rencana penerapan ke daftar TP & nilai TP di aplikasi guru
  const rencana = React.useMemo(() => {
    if (!data || !data.rows.length) return null;
    const siswaByNisn = new Map(students.filter(s => s.nisn).map(s => [String(s.nisn).trim(), s]));
    const tpAda = new Map(tpList.map(t => [normKodeTP(t.kode), t]));
    const kolomMap = new Map();     // kn → { kn, kode, deskripsi }
    const grup = {};                // nisn → kn → { dapat, max, n, persen }
    let pending = 0, terbaru = '';
    const asesmenSet = new Set();
    data.rows.forEach(r => {
      const kode = r.kode_tp || r.kunci_tp;
      const kn = normKodeTP(kode);
      const e = kolomMap.get(kn) || { kn, kode, deskripsi: '' };
      if (!e.deskripsi && r.deskripsi) e.deskripsi = r.deskripsi;
      kolomMap.set(kn, e);
      const nisn = String(r.nisn).trim();
      const g = ((grup[nisn] = grup[nisn] || {})[kn] = grup[nisn][kn] || { dapat: 0, max: 0, n: 0, persen: null });
      g.dapat += Number(r.dapat) || 0; g.max += Number(r.maks) || 0; g.n++; g.persen = r.persen;
      pending += Number(r.pending) || 0;
      if (r.diperbarui && String(r.diperbarui) > terbaru) terbaru = String(r.diperbarui);
      (Array.isArray(r.asesmen) ? r.asesmen : []).forEach(a => asesmenSet.add(a));
    });
    // Satu baris per (siswa, TP) → persen CBT dipakai apa adanya. Bila dua kode CBT setara ("TP 1.1" & "1.1"), digabung.
    const nilaiByNisn = {};
    Object.entries(grup).forEach(([nisn, m]) => {
      const out = {};
      Object.entries(m).forEach(([kn, g]) => {
        const p = g.n === 1 ? g.persen : (g.max > 0 ? Math.round(g.dapat / g.max * 100) : null);
        if (p !== null && p !== undefined) out[kn] = { kode: kolomMap.get(kn).kode, persen: p };
      });
      nilaiByNisn[nisn] = out;
    });
    const kolom = [...kolomMap.values()].map(k => ({ ...k, ada: tpAda.has(k.kn) }))
      .filter(k => Object.values(nilaiByNisn).some(m => m[k.kn]))
      .sort((a, b) => String(a.kode).localeCompare(String(b.kode), 'id', { numeric: true }));
    const baris = students.map(s => ({ s, nilai: s.nisn ? (nilaiByNisn[String(s.nisn).trim()] || {}) : {} }));
    const nisnTakCocok = Object.keys(nilaiByNisn).filter(n => !siswaByNisn.has(n));
    const adaDiCBT = baris.filter(b => Object.keys(b.nilai).length).length;
    const tanpaNisn = students.filter(s => !s.nisn).length;
    let timpa = 0;
    baris.forEach(b => { const rec = getRecord(b.s.id) || {}; kolom.forEach(k => { const t = tpAda.get(k.kn); if (t && b.nilai[k.kn] && parseNilaiTP(rec['tp_' + t.id]) !== null) timpa++; }); });
    return { kolom, baris, nisnTakCocok, adaDiCBT, tanpaNisn, timpa, tpAda, pending, terbaru, asesmen: [...asesmenSet] };
  }, [data, students, tpList, getRecord]);

  const terapkan = async () => {
    if (!rencana) return;
    setBusy('terapkan');
    try {
      let list = tpList.map(t => ({ ...t }));
      let berubah = false;
      const idByKn = new Map(list.map(t => [normKodeTP(t.kode), t.id]));
      rencana.kolom.forEach(k => {
        if (k.ada) {
          const t = list.find(x => normKodeTP(x.kode) === k.kn);
          if (t && !String(t.deskripsi || '').trim() && k.deskripsi) { t.deskripsi = k.deskripsi; berubah = true; }
        } else if (gabungTP) {
          const id = 'tp_' + generateId();
          list.push({ id, kode: k.kode, deskripsi: k.deskripsi || '' });
          idByKn.set(k.kn, id); berubah = true;
        }
      });
      if (berubah) await onSaveTpList(list);
      const updates = [];
      rencana.baris.forEach(b => {
        Object.entries(b.nilai).forEach(([kn, c]) => {
          const tpId = idByKn.get(kn);
          if (tpId) updates.push({ siswaId: b.s.id, tpId, value: String(c.persen) });
        });
      });
      if (!updates.length) { showToast('Tidak ada nilai yang bisa diterapkan (cek kecocokan NISN dan kode TP).', 'error'); return; }
      await onSetValues(updates);
      showToast(`${updates.length} nilai TP dari CBT berhasil diterapkan ✓`);
      onClose();
    } catch (e) { showToast('Gagal menerapkan: ' + e.message, 'error'); }
    finally { setBusy(''); }
  };

  const fmtWaktu = (iso) => { try { return new Date(iso).toLocaleString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch { return iso; } };
  const selCls = 'w-full border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-bold text-slate-700 outline-none focus:ring-2 focus:ring-purple-400 bg-white';
  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={e => e.target === e.currentTarget && !busy && onClose()}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="p-4 flex items-center justify-between shrink-0" style={{ background: 'linear-gradient(135deg,#0e7490,#4338ca)' }}>
          <h3 className="font-black text-white text-sm">🔄 Tarik Nilai TP dari CBT</h3>
          <button onClick={onClose} className="text-white/70 hover:text-white"><X size={18} /></button>
        </div>
        <div className="p-4 space-y-3 overflow-y-auto">
          <p className="text-[11px] text-slate-500 leading-relaxed">Data dibaca dari rekap TP yang dikirim CBT (hanya-baca). Angkanya hasil hitungan CBT sendiri. Siswa dicocokkan lewat <b>NISN</b>, TP lewat <b>kode TP</b>. Tidak ada yang tersimpan sebelum Anda menekan <b>Terapkan</b>.</p>

          {galat && <p className="text-xs font-bold text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2">{galat}</p>}

          <div className="border border-slate-200 rounded-xl">
            <button onClick={() => setTampilKoneksi(v => !v)} className="w-full flex items-center justify-between px-3 py-2 text-xs font-bold text-slate-600">
              <span>⚙ Koneksi Supabase CBT {cfg.url && cfg.key ? '· tersimpan ✓' : '· belum diatur'}</span><span>{tampilKoneksi ? '▲' : '▼'}</span>
            </button>
            {tampilKoneksi && (
              <div className="px-3 pb-3 space-y-2">
                <input value={cfg.url} onChange={e => setCfg(c => ({ ...c, url: e.target.value }))} placeholder="Project URL (https://xxxx.supabase.co)" className={selCls} />
                <input value={cfg.key} onChange={e => setCfg(c => ({ ...c, key: e.target.value }))} placeholder="anon / publishable key" className={selCls} />
                <p className="text-[10px] text-slate-400">Pakai kunci yang sama dengan yang dipakai CBT (anon key). Jangan memakai service_role key.</p>
                <button onClick={simpanKoneksi} disabled={busy === 'koneksi'} className="bg-cyan-700 text-white px-4 py-2 rounded-xl font-bold text-xs hover:bg-cyan-800 transition disabled:opacity-60">{busy === 'koneksi' ? 'Menguji…' : 'Uji & Simpan Koneksi'}</button>
              </div>
            )}
          </div>

          {cfg.url && cfg.key && (
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">Kelas di CBT</label>
                <select value={ns} onChange={async e => { setNs(e.target.value); setData(null); try { await muatMapel(cfg, e.target.value); } catch {} }} className={selCls}>
                  {kelasList.map(k => <option key={k.ns || 'utama'} value={k.ns}>{k.nama}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">Mapel di CBT</label>
                <select value={mapel} onChange={e => { setMapel(e.target.value); setData(null); }} className={selCls}>
                  {mapelList.map(m => <option key={m} value={m}>{m}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1 uppercase">Semester</label>
                <select value={semCBT} onChange={e => { setSemCBT(e.target.value); setData(null); }} className={selCls}>
                  <option value="ganjil">Ganjil</option>
                  <option value="genap">Genap</option>
                </select>
              </div>
              <button onClick={ambilData} disabled={!!busy} className="bg-purple-700 text-white py-2 rounded-xl font-bold text-xs hover:bg-purple-800 transition disabled:opacity-60">{busy === 'ambil' ? 'Mengambil…' : '⬇ Ambil Data CBT'}</button>
            </div>
          )}

          {rencana && (
            <>
              <p className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                Terakhir dikirim dari CBT: <b>{rencana.terbaru ? fmtWaktu(rencana.terbaru) : '-'}</b>
                {rencana.asesmen.length > 0 && <> · asesmen yang dihitung: <b>{rencana.asesmen.join(', ')}</b></>}
                . Kalau guru baru mengoreksi di CBT, minta ia menekan ulang "Kirim ke Aplikasi Guru".
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                {[['Siswa terbaca di CBT', rencana.adaDiCBT + '/' + students.length], ['TP ditemukan', rencana.kolom.length], ['NISN CBT tak cocok', rencana.nisnTakCocok.length], ['Siswa tanpa NISN', rencana.tanpaNisn]].map(([l, v]) => (
                  <div key={l} className="bg-white border border-slate-200 rounded-xl py-2"><p className="text-sm font-black text-slate-800">{v}</p><p className="text-[10px] text-slate-400">{l}</p></div>
                ))}
              </div>
              {rencana.pending > 0 && (
                <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2">⚠ {rencana.pending} jawaban uraian/isian belum dikoreksi di CBT, sehingga belum ikut dihitung.</p>
              )}
              {rencana.kolom.length > 0 ? (
                <div className="border border-slate-200 rounded-xl overflow-x-auto max-h-72">
                  <table className="w-full text-xs whitespace-nowrap">
                    <thead className="bg-slate-800 text-slate-100 sticky top-0">
                      <tr>
                        <th className="p-2 text-left">Nama</th>
                        {rencana.kolom.map(k => <th key={k.kn} className="p-2 text-center" title={k.deskripsi}>{k.kode}{!k.ada && <span className="block text-[9px] font-normal text-amber-300">baru</span>}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {rencana.baris.map(b => (
                        <tr key={b.s.id} className="border-b border-slate-100">
                          <td className="p-1.5 font-bold text-slate-700 max-w-[160px] truncate">{b.s.nama}</td>
                          {rencana.kolom.map(k => <td key={k.kn} className="p-1.5 text-center text-slate-700">{b.nilai[k.kn] ? b.nilai[k.kn].persen : <span className="text-slate-300">—</span>}</td>)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <p className="text-xs text-slate-400 text-center py-3">Rekap dari CBT belum berisi nilai TP yang bisa dipakai.</p>}
              {rencana.kolom.some(k => !k.ada) && (
                <label className="flex items-center gap-2 text-[11px] text-slate-600 cursor-pointer">
                  <input type="checkbox" checked={gabungTP} onChange={e => setGabungTP(e.target.checked)} className="accent-purple-700" />
                  Tambahkan TP baru dari CBT ke daftar TP di sini ({rencana.kolom.filter(k => !k.ada).map(k => k.kode).join(', ')})
                </label>
              )}
              <p className="text-[10px] text-slate-400">
                Nilai TP = persentase hasil rekap CBT apa adanya.
                {rencana.timpa > 0 ? <b className="text-amber-700"> {rencana.timpa} nilai TP yang sudah terisi akan ditimpa.</b> : ' Tidak ada nilai TP yang sudah terisi yang akan ditimpa.'}
              </p>
              <button onClick={terapkan} disabled={!!busy || !rencana.kolom.length} className="w-full bg-emerald-600 text-white py-2.5 rounded-xl font-bold text-sm hover:bg-emerald-700 transition disabled:opacity-50">
                {busy === 'terapkan' ? 'Menerapkan…' : '✅ Terapkan ke Nilai TP'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

// Sub menu "Nilai TP": input nilai angka per TP, deskripsi rapor otomatis dari TP tertinggi/terendah
const NilaiTPPanel = ({ students, tpList, getRecord, nilaiSettings, onChangeSettings, onSetValues, onOpenKelola, showToast, mapelLabel, kktpMax = KKTP_DEFAULT[1], cbt, tpNilaiAktif = false }) => {
  const [startIdx, setStartIdx] = React.useState(0);
  const [showCBT, setShowCBT] = React.useState(false);
  // Bawaan: mode CENTANG (TP tinggi / rendah). Input nilai angka & CBT hanya muncul jika diaktifkan di menu Pengaturan.
  const isNilai = tpNilaiAktif && ((nilaiSettings && nilaiSettings.modeTP) || 'nilai') === 'nilai';
  const ubahMode = (m) => onChangeSettings && onChangeSettings({ ...nilaiSettings, modeTP: m });
  const modalCBT = (showCBT && cbt && isNilai) ? (
    <TarikCBTModal onClose={() => setShowCBT(false)} showToast={showToast} students={students} tpList={tpList} getRecord={getRecord}
      onSaveTpList={cbt.onSaveTpList} onSetValues={onSetValues} dbId={cbt.dbId} kelasLabel={cbt.kelasLabel} semester={cbt.semester} mapelDefault={cbt.mapelDefault} />
  ) : null;

  if (!tpList.length) {
    return (
      <div className="bg-white rounded-2xl p-8 text-center border border-slate-100 shadow-sm">
        <p className="text-slate-400 text-sm font-medium">Belum ada Tujuan Pembelajaran{mapelLabel ? ` untuk ${mapelLabel}` : ''}.</p>
        <p className="text-slate-400 text-xs mt-1 mb-3">Tambahkan manual atau tempel langsung dari Excel (kode TP + deskripsi).</p>
        <div className="flex gap-2 justify-center flex-wrap">
          <button onClick={onOpenKelola} className="bg-purple-700 text-white px-5 py-2 rounded-xl font-bold text-sm hover:bg-purple-800 transition">🎯 Kelola TP</button>
          {cbt && isNilai && <button onClick={() => setShowCBT(true)} className="bg-cyan-700 text-white px-5 py-2 rounded-xl font-bold text-sm hover:bg-cyan-800 transition">🔄 Tarik dari CBT</button>}
        </div>
        {modalCBT}
      </div>
    );
  }

  const handlePaste = (e) => {
    e.preventDefault();
    const rows = parseTSV(e.clipboardData.getData('text/plain'));
    if (!rows.length) return;
    const updates = [];
    rows.forEach((r, ri) => {
      if (ri >= students.length) return;
      r.forEach((raw, ci) => {
        const tp = tpList[startIdx + ci];
        if (!tp) return;
        const v = parseNilaiTP(raw);
        if (v === null) return;
        updates.push({ siswaId: students[ri].id, tpId: tp.id, value: String(v) });
      });
    });
    if (!updates.length) return showToast('Tidak ada nilai valid (0–100) yang bisa ditempel', 'error');
    onSetValues(updates);
    showToast(`${updates.length} nilai TP berhasil ditempel ✓`);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {tpNilaiAktif ? (
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5 text-xs font-bold">
            <button onClick={() => ubahMode('centang')} className={`px-3 py-1.5 rounded-lg transition ${!isNilai ? 'bg-purple-700 text-white' : 'text-slate-500 hover:bg-slate-50'}`}>☑ Centang TP</button>
            <button onClick={() => ubahMode('nilai')} className={`px-3 py-1.5 rounded-lg transition ${isNilai ? 'bg-purple-700 text-white' : 'text-slate-500 hover:bg-slate-50'}`}>🔢 Input Nilai / CBT</button>
          </div>
        ) : (
          <span className="text-[11px] text-slate-400">Centang TP tinggi dan TP rendah tiap siswa. Input nilai angka &amp; CBT dapat diaktifkan di menu Pengaturan.</span>
        )}
        {cbt && isNilai && (
          <button onClick={() => setShowCBT(true)} className="flex items-center gap-1.5 bg-cyan-700 text-white px-3.5 py-1.5 rounded-xl font-bold text-xs hover:bg-cyan-800 transition shadow-sm">🔄 Tarik Nilai dari CBT</button>
        )}
      </div>
      {modalCBT}
      <div className="bg-white rounded-2xl p-3 border border-slate-100 shadow-sm grid grid-cols-1 md:grid-cols-2 gap-2">
        {tpList.map((tp, i) => (
          <div key={tp.id} className="flex items-start gap-2 bg-purple-50 border border-purple-100 rounded-lg px-3 py-2">
            <span className="text-xs font-black text-purple-700 shrink-0 min-w-[2.25rem] bg-white border border-purple-100 rounded px-1.5 py-0.5 text-center">{labelTP(tp, i)}</span>
            <span className="text-xs text-purple-700 leading-relaxed break-words min-w-0">{tp.deskripsi || '-'}</span>
          </div>
        ))}
      </div>

      <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
        {isNilai && <div className="px-4 py-3 flex items-center gap-x-4 gap-y-2 flex-wrap border-b border-slate-100 bg-slate-50">
          <div className="flex items-center gap-2 flex-1 min-w-[240px]">
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wide">📋 Tempel mulai dari:</span>
            <select value={startIdx} onChange={e => setStartIdx(Number(e.target.value))}
              className="border border-slate-200 rounded-lg px-2 py-1.5 text-xs font-bold text-slate-700 outline-none focus:ring-2 focus:ring-purple-400 bg-white">
              {tpList.map((tp, i) => <option key={tp.id} value={i}>{labelTP(tp, i)}</option>)}
            </select>
            <div onPaste={handlePaste} tabIndex={0}
              className="flex-1 min-w-[140px] border-2 border-dashed border-purple-200 rounded-xl px-3 py-1.5 text-[11px] text-slate-400 text-center cursor-pointer hover:border-purple-400 hover:bg-purple-50 focus:outline-none focus:border-purple-500 focus:bg-purple-50 transition">
              Klik di sini → Ctrl+V (bisa banyak kolom TP sekaligus)
            </div>
          </div>
        </div>}
        {!isNilai && <div className="px-4 py-2.5 border-b border-slate-100 bg-slate-50 text-[11px] text-slate-500 flex flex-wrap items-center gap-x-4 gap-y-1"><span><b className="text-emerald-600">▲</b> = TP tinggi (menonjol)</span><span><b className="text-rose-600">▼</b> = TP rendah (perlu bimbingan)</span><span>Klik lagi untuk membatalkan. Tidak ada batas jumlah centang.</span></div>}

        <div className="overflow-x-auto">
          <table className="w-full text-left whitespace-nowrap">
            <thead>
              <tr className="bg-slate-800 text-slate-100 text-xs">
                <th className="p-2 font-bold border-r border-slate-700 w-8 text-center">No</th>
                <th className="p-2 font-bold border-r border-slate-700 min-w-[150px]">Nama Lengkap</th>
                {tpList.map((tp, i) => (
                  <th key={tp.id} className="p-2 font-bold border-r border-slate-700 text-center min-w-[60px] text-[11px]" title={tp.deskripsi}>{labelTP(tp, i)}</th>
                ))}
                <th className="p-2 font-bold text-center min-w-[220px] bg-slate-700 text-[10px]">Deskripsi Rapor Otomatis (TP tinggi / TP rendah)</th>
              </tr>
            </thead>
            <tbody>
              {students.map((s, idx) => {
                const gf = getRecord(s.id) || {};
                let idTinggi, idRendah, deskripsi;
                if (isNilai) {
                  const { tinggi, rendah } = pilihTPTinggiRendah(tpList, gf, kktpMax);
                  idTinggi = new Set(tinggi.map(x => x.tp.id));
                  idRendah = new Set(rendah.map(x => x.tp.id));
                  deskripsi = generateDeskripsiTP(tpList, gf, kktpMax);
                } else {
                  idTinggi = new Set(tpList.filter(tp => gf[`tpc_${tp.id}`] === 'T').map(tp => tp.id));
                  idRendah = new Set(tpList.filter(tp => gf[`tpc_${tp.id}`] === 'R').map(tp => tp.id));
                  deskripsi = generateDeskripsiCentang(tpList, gf);
                }
                return (
                  <tr key={s.id} className="border-b border-slate-50 hover:bg-slate-50 transition">
                    <td className="p-1.5 text-center font-bold text-slate-400 text-xs border-r border-slate-100">{idx + 1}</td>
                    <td className="p-1.5 font-bold text-slate-800 text-xs border-r border-slate-100 max-w-[150px] truncate">{s.nama}</td>
                    {tpList.map((tp) => {
                      const isTinggi = idTinggi.has(tp.id);
                      const isRendah = idRendah.has(tp.id);
                      if (!isNilai) {
                        const cv = gf[`tpc_${tp.id}`] || '';
                        const set = (val) => onSetValues([{ siswaId: s.id, tpId: tp.id, prefix: 'tpc', value: cv === val ? '' : val }]);
                        return (
                          <td key={tp.id} className="p-1 border-r border-slate-100 text-center">
                            <div className="inline-flex gap-1">
                              <button type="button" title="TP tinggi" onClick={() => set('T')}
                                className={`w-6 h-6 rounded text-[11px] font-black border transition ${cv === 'T' ? 'bg-emerald-500 border-emerald-600 text-white' : 'bg-white border-slate-200 text-slate-300 hover:border-emerald-400 hover:text-emerald-500'}`}>▲</button>
                              <button type="button" title="TP rendah" onClick={() => set('R')}
                                className={`w-6 h-6 rounded text-[11px] font-black border transition ${cv === 'R' ? 'bg-rose-500 border-rose-600 text-white' : 'bg-white border-slate-200 text-slate-300 hover:border-rose-400 hover:text-rose-500'}`}>▼</button>
                            </div>
                          </td>
                        );
                      }
                      const raw = gf[`tp_${tp.id}`];
                      const v = parseNilaiTP(raw);
                      return (
                        <td key={tp.id} className="p-1 border-r border-slate-100 text-center">
                          <input type="number" min="0" max="100" value={v !== null ? raw : ''}
                            onChange={e => onSetValues([{ siswaId: s.id, tpId: tp.id, value: e.target.value }])}
                            className={`w-12 p-1 text-center rounded text-xs font-bold outline-none border focus:ring-1 focus:ring-purple-500 transition-all ${
                              isRendah ? 'bg-rose-50 border-rose-300 text-rose-700' :
                              isTinggi ? 'bg-emerald-50 border-emerald-300 text-emerald-700' :
                              'bg-slate-50 border-slate-200 text-slate-700 focus:bg-white'}`} />
                        </td>
                      );
                    })}
                    <td className="p-2 text-[10px] text-slate-600 leading-relaxed max-w-[260px] whitespace-normal">
                      {deskripsi.length ? deskripsi.map((b, bi) => (
                        <p key={bi} className={bi > 0 ? 'mt-1.5 pt-1.5 border-t border-slate-100' : ''}>
                          <span className={`inline-block w-1.5 h-1.5 rounded-full mr-1.5 align-middle ${b.tipe === 'tinggi' ? 'bg-emerald-500' : 'bg-rose-500'}`}></span>{b.teks}
                        </p>
                      )) : <span className="text-slate-300 italic">Belum ada nilai</span>}
                    </td>
                  </tr>
                );
              })}
              {!students.length && <tr><td colSpan={tpList.length + 3} className="p-6 text-center text-slate-400 text-xs">Belum ada data siswa.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-100 flex flex-wrap gap-x-5 gap-y-1">
          {isNilai ? (
            <>
              <p className="text-[10px] text-slate-400">* Nilai TP berupa angka 0–100 dan <b>tidak memengaruhi nilai akhir</b> (acuan tetap nilai Sumatif).</p>
              <p className="text-[10px] text-slate-400">* KKTP {mapelLabel}: nilai ≤ <b>{kktpMax}</b> dianggap di bawah KKTP (atur di menu Statistik → Interval KKTP).</p>
              <p className="text-[10px] text-slate-400">* Deskripsi rapor otomatis maks. 4 TP: <span className="text-rose-600 font-bold">TP di bawah KKTP (merah, maks. 2, nilai terendah)</span>; sisanya <span className="text-emerald-600 font-bold">TP tinggi (hijau)</span>.</p>
            </>
          ) : (
            <p className="text-[10px] text-slate-400">* Deskripsi rapor otomatis disusun dari TP yang dicentang: <span className="text-emerald-600 font-bold">TP tinggi</span> disebut sebagai capaian, <span className="text-rose-600 font-bold">TP rendah</span> sebagai yang masih perlu bimbingan. Centangan tidak memengaruhi nilai akhir.</p>
          )}
        </div>
      </div>
    </div>
  );
};

// ==========================================
// EKSTRAKURIKULER (tab di Rekap Nilai — dibaca otomatis oleh Buku Induk)
// ==========================================
const EKSTRA_PREDIKAT = ['Sangat Baik', 'Baik', 'Cukup', 'Kurang'];
const EKSTRA_DEFAULT = [{ id: 'pramuka', nama: 'Pendidikan Kepramukaan' }];
// Daftar kegiatan dibuat SEKALI (berlaku untuk semua semester & tahun). Predikat/keterangan siswa tetap per semester.
const EKSTRA_KEG_DOC = 'ekstra_kegiatan';
const ekstraDocKeySem = (tahun, sem) => `ekstra_${tahun}_${sem}`.replace(/[^a-zA-Z0-9_]/g, '_');
const ekstraDocKey = (ctx) => ekstraDocKeySem(ctx.activeTahun, ctx.activeSemester);
// Prioritas: daftar bersama -> daftar lama di dokumen semester (data sebelum perubahan) -> default Pramuka
const resolveEkstraKegiatan = (listBersama, legacy) =>
  (listBersama && listBersama.length) ? listBersama : (legacy && legacy.length) ? legacy : EKSTRA_DEFAULT;
const ekstraKeteranganDefault = (namaSiswa, kegiatan, predikat) => {
  const depan = (namaSiswa || '').trim().split(/\s+/)[0] || 'Ananda';
  if (predikat === 'Sangat Baik') return `Ananda ${depan} sangat aktif dan menunjukkan kemampuan yang sangat baik dalam kegiatan ${kegiatan}.`;
  if (predikat === 'Baik') return `Ananda ${depan} aktif dan menunjukkan kemampuan yang baik dalam kegiatan ${kegiatan}.`;
  if (predikat === 'Cukup') return `Ananda ${depan} cukup aktif dalam kegiatan ${kegiatan} dan perlu terus ditingkatkan.`;
  return `Ananda ${depan} perlu bimbingan dan peningkatan keaktifan dalam kegiatan ${kegiatan}.`;
};

const EkstrakurikulerSection = ({ students, ctx, showToast }) => {
  const [kegiatan, setKegiatan] = useState(EKSTRA_DEFAULT);
  const [nilai, setNilai] = useState({});
  const [aktifId, setAktifId] = useState('pramuka');
  const [namaInput, setNamaInput] = useState('');
  const [editId, setEditId] = useState(null);

  const docRef = () => doc(db, 'users', ctx.dbId, 'data', ekstraDocKey(ctx));
  const kegRef = () => doc(db, 'users', ctx.dbId, 'data', EKSTRA_KEG_DOC);
  const [kegBersama, setKegBersama] = useState([]);
  const [kegLegacy, setKegLegacy] = useState([]);

  useEffect(() => {
    if (!ctx.dbId) return;
    const unsub = onSnapshot(docRef(), snap => {
      const dt = snap.exists() ? snap.data() : {};
      setKegLegacy(dt.kegiatan || []);
      setNilai(dt.nilai || {});
    });
    const unsub2 = onSnapshot(kegRef(), snap => setKegBersama(snap.exists() ? (snap.data().list || []) : []));
    return () => { unsub(); unsub2(); };
  }, [ctx.dbId, ctx.activeTahun, ctx.activeSemester]);

  useEffect(() => {
    const list = resolveEkstraKegiatan(kegBersama, kegLegacy);
    setKegiatan(list);
    setAktifId(prev => (list.find(k => k.id === prev) ? prev : list[0].id));
  }, [kegBersama, kegLegacy]);

  const saveKegiatan = async (list) => {
    setKegiatan(list);
    await setDoc(kegRef(), { list }, { merge: true });
  };

  const handleSimpanKegiatan = async () => {
    const nama = namaInput.trim();
    if (!nama) return showToast('Nama kegiatan wajib diisi', 'error');
    if (editId) {
      await saveKegiatan(kegiatan.map(k => k.id === editId ? { ...k, nama } : k));
      showToast('Kegiatan diperbarui');
    } else {
      const id = 'ex_' + generateId();
      await saveKegiatan([...kegiatan, { id, nama }]);
      setAktifId(id);
      showToast('Kegiatan ditambahkan');
    }
    setNamaInput(''); setEditId(null);
  };

  const handleHapusKegiatan = async (id) => {
    if (kegiatan.length <= 1) return showToast('Minimal harus ada satu kegiatan', 'error');
    await saveKegiatan(kegiatan.filter(k => k.id !== id));
    showToast('Kegiatan dihapus');
  };

  const setNilaiSiswa = async (siswaId, patch) => {
    const key = `${siswaId}__${aktifId}`;
    const cur = nilai[key] || { predikat: '', keterangan: '' };
    const next = { ...cur, ...patch };
    setNilai(prev => ({ ...prev, [key]: next }));
    await setDoc(docRef(), { nilai: { [key]: next } }, { merge: true });
  };

  const aktif = kegiatan.find(k => k.id === aktifId) || kegiatan[0];
  const sorted = [...students].sort((a, b) => a.nama.localeCompare(b.nama));
  const warna = { 'Sangat Baik': 'bg-emerald-50 border-emerald-200 text-emerald-700', 'Baik': 'bg-blue-50 border-blue-200 text-blue-700', 'Cukup': 'bg-amber-50 border-amber-200 text-amber-700', 'Kurang': 'bg-red-50 border-red-200 text-red-600' };

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4 space-y-3">
        <div className="flex flex-wrap gap-2">
          {kegiatan.map(k => (
            <div key={k.id} className={`flex items-center gap-1 rounded-xl border px-2 py-1 ${k.id === aktifId ? 'bg-purple-700 border-purple-700 text-white' : 'bg-white border-slate-200 text-slate-600'}`}>
              <button onClick={() => setAktifId(k.id)} className="text-xs font-bold px-1">{k.nama}</button>
              <button onClick={() => { setEditId(k.id); setNamaInput(k.nama); }} className="p-0.5 opacity-70 hover:opacity-100"><Edit2 size={11}/></button>
              <button onClick={() => handleHapusKegiatan(k.id)} className="p-0.5 opacity-70 hover:opacity-100"><Trash2 size={11}/></button>
            </div>
          ))}
        </div>
        <div className="flex gap-2">
          <input type="text" value={namaInput} onChange={e => setNamaInput(e.target.value)} placeholder={editId ? 'Ubah nama kegiatan...' : 'Tambah kegiatan (mis. Drumband, Futsal, Seni Tari)'}
            className="flex-1 bg-slate-50 border border-slate-200 p-2 rounded-xl text-xs outline-none focus:ring-2 focus:ring-purple-500" />
          <button onClick={handleSimpanKegiatan} className="px-3 py-2 bg-emerald-600 text-white rounded-xl text-xs font-bold hover:bg-emerald-700">{editId ? 'Simpan' : '+ Tambah'}</button>
          {editId && <button onClick={() => { setEditId(null); setNamaInput(''); }} className="px-3 py-2 border border-slate-200 rounded-xl text-xs font-bold text-slate-500">Batal</button>}
        </div>
      </div>

      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
        <div className="px-4 py-2.5 bg-slate-800 text-white text-xs font-bold">{aktif?.nama} · nilai {ctx.activeSemester} {ctx.activeTahun}</div>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-slate-50 text-slate-500 text-[11px] border-b border-slate-100">
                <th className="p-2 w-8 text-center font-bold">No</th>
                <th className="p-2 font-bold">Nama Siswa</th>
                <th className="p-2 w-36 font-bold text-center">Predikat</th>
                <th className="p-2 font-bold">Keterangan <span className="font-normal text-slate-400">(kosong = otomatis)</span></th>
              </tr>
            </thead>
            <tbody>
              {sorted.length === 0 && <tr><td colSpan="4" className="p-6 text-center text-slate-400 text-xs">Belum ada data siswa.</td></tr>}
              {sorted.map((s, idx) => {
                const rec = nilai[`${s.id}__${aktifId}`] || { predikat: '', keterangan: '' };
                return (
                  <tr key={s.id} className="border-b border-slate-50 hover:bg-slate-50">
                    <td className="p-2 text-center text-xs font-bold text-slate-400">{idx + 1}</td>
                    <td className="p-2 text-xs font-bold text-slate-800">{s.nama}</td>
                    <td className="p-1.5">
                      <select value={rec.predikat || ''} onChange={e => setNilaiSiswa(s.id, { predikat: e.target.value })}
                        className={`w-full p-1.5 rounded-lg text-xs font-bold outline-none border text-center ${warna[rec.predikat] || 'bg-slate-50 border-slate-200 text-slate-400'}`}>
                        <option value="">—</option>
                        {EKSTRA_PREDIKAT.map(p => <option key={p} value={p}>{p}</option>)}
                      </select>
                    </td>
                    <td className="p-1.5">
                      <input key={`${s.id}${aktifId}${rec.keterangan || ''}`} type="text" defaultValue={rec.keterangan || ''}
                        onBlur={e => { if (e.target.value !== (rec.keterangan || '')) setNilaiSiswa(s.id, { keterangan: e.target.value }); }}
                        placeholder={rec.predikat ? ekstraKeteranganDefault(s.nama, aktif?.nama, rec.predikat) : ''}
                        className="w-full bg-slate-50 border border-slate-200 p-1.5 rounded-lg text-xs outline-none focus:ring-1 focus:ring-purple-500" />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};


const GradesSection = ({ students, grades, attendance, ctx, showToast, tpNilaiAktif }) => {
  // Daftar mapel Rekap Nilai mengikuti pengaturan "Mapel per Kelas" (Admin)
  const mapelOptionsRekap = React.useMemo(() => mapelGuruKelas(ctx.loggedInKelas), [ctx.loggedInKelas, mapelKelasSig(ctx.loggedInKelas)]);

  const [mapelAktif, setMapelAktif]       = useState(mapelOptionsRekap[0] || MAPEL_OPTIONS[0]);
  React.useEffect(() => { if (mapelOptionsRekap.length && !mapelOptionsRekap.includes(mapelAktif)) setMapelAktif(mapelOptionsRekap[0]); }, [mapelOptionsRekap]);
  const [activeTab, setActiveTab]         = useState('sumatif');
  const [tpList, setTpList]               = useState([]);
  const [nilaiSettings, setNilaiSettings] = useState({ jumlahS: 4, bobotS: 70, bobotSAS: 30 });
  const [showTpModal, setShowTpModal]     = useState(false);
  const [showSettingsPanel, setShowSettingsPanel] = useState(false);

  React.useEffect(() => {
    if (!ctx.dbId || !mapelAktif) return;
    const key = mapelAktif.replace(/\s/g,'_');
    const unsub1 = subscribeSemDoc(ctx.dbId, `tpSettings_${key}`, ctx.activeSemester, d => setTpList(d ? (d.list||[]) : []));
    const unsub2 = subscribeSemDoc(ctx.dbId, `nilaiSettings_${key}`, ctx.activeSemester, d => setNilaiSettings(nsFromDoc(d)));
    return () => { unsub1(); unsub2(); };
  }, [ctx.dbId, mapelAktif, ctx.activeSemester]);

  const saveNilaiSettings = async (ns) => {
    setNilaiSettings(ns);
    await setDoc(semDocRef(ctx.dbId, `nilaiSettings_${mapelAktif.replace(/\s/g,'_')}`, ctx.activeSemester), ns, {merge:true});
  };

  const saveTpList = async (list) => {
    setTpList(list);
    await setDoc(semDocRef(ctx.dbId, `tpSettings_${mapelAktif.replace(/\s/g,'_')}`, ctx.activeSemester), {list});
  };

  const handleSaveTpList = async (list) => { await saveTpList(list); };
  const { getIv } = useKktpIntervals(ctx.dbId);

  const getNilaiKehadiran = (siswaId) => {
    const att = (attendance||[]).filter(a => a.siswaId===siswaId);
    if (!att.length) return null;
    return Math.round((att.filter(a=>a.status==='Hadir').length / att.length)*100);
  };

  const handleGradeChange = async (siswaId, field, value) => {
    const existing = grades.find(g => g.siswaId===siswaId && g.mapel===mapelAktif);
    if (existing) {
      await setDoc(doc(db,'users',ctx.dbId,'grades',existing.id), {[field]:value}, {merge:true});
    } else {
      await setDoc(doc(db,'users',ctx.dbId,'grades',generateId()), {
        siswaId, mapel:mapelAktif, kelas:ctx.loggedInKelas, tahun:ctx.activeTahun, semester:ctx.activeSemester, [field]:value
      });
    }
  };

  const handleNilaiTPBatch = async (updates) => {
    const mapelKey = `__formatif__${mapelAktif}`;
    const bySiswa = {};
    updates.forEach(u => { (bySiswa[u.siswaId] = bySiswa[u.siswaId] || {})[`${u.prefix || 'tp'}_${u.tpId}`] = u.value; });
    await Promise.all(Object.entries(bySiswa).map(async ([siswaId, patch]) => {
      const existing = grades.find(g => g.siswaId===siswaId && g.mapel===mapelKey);
      if (existing) {
        await setDoc(doc(db,'users',ctx.dbId,'grades',existing.id), patch, {merge:true});
      } else {
        await setDoc(doc(db,'users',ctx.dbId,'grades',generateId()), {
          siswaId, mapel:mapelKey, kelas:ctx.loggedInKelas, tahun:ctx.activeTahun, semester:ctx.activeSemester, ...patch
        });
      }
    }));
  };

  const hitungNilaiAkhir = (g) => hitungNilaiAkhirNS(g, nilaiSettings);

  const handleExport = () => {
    if (!students.length) return showToast('Tidak ada siswa','error');
    const {jumlahS} = nilaiSettings;
    const rows = students.map((s,i) => {
      const g = grades.find(gd=>gd.siswaId===s.id&&gd.mapel===mapelAktif)||{};
      const row = {No:i+1, Nama:s.nama};
      for (let n=1;n<=jumlahS;n++) row[`S${n}`]=g[`s${n}`]||'';
      row['SAS']=g.sas||''; row['Nilai Akhir']=hitungNilaiAkhir(g)??'';
      return row;
    });
    exportToExcel(rows, `Sumatif_${mapelAktif}_${ctx.loggedInKelas}`, showToast);
  };

  const {jumlahS, bobotS, bobotSAS} = nilaiSettings;
  const sNums = Array.from({length:jumlahS},(_,i)=>i+1);

  return (
    <div className="max-w-7xl mx-auto space-y-4 animate-fade-in">

      {/* ── HEADER GRADIENT ── */}
      <div className="rounded-2xl p-3 md:p-4 flex flex-col gap-2" style={{background:'linear-gradient(135deg,#5b21b6 0%,#6d28d9 55%,#4338ca 100%)'}}>
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
          <div>
            <h2 className="text-base font-black text-white">Rekap Nilai {ctx.loggedInKelas}</h2>
            <p className="text-purple-200 text-xs mt-0.5">{ctx.activeSemester} · {ctx.activeTahun}</p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex gap-1 bg-white/20 p-1 rounded-xl">
              {[{id:'sumatif',label:'📊 Sumatif'},{id:'formatif',label:'🎯 Nilai TP'},{id:'kokurikuler',label:'🌱 Kokurikuler'},{id:'ekstra',label:'⚽ Ekstrakurikuler'}].map(t=>(
                <button key={t.id} onClick={()=>setActiveTab(t.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${activeTab===t.id?'bg-white text-purple-800 shadow-sm':'text-white/70 hover:text-white'}`}>
                  {t.label}
                </button>
              ))}
            </div>
            <select value={mapelAktif} onChange={e=>setMapelAktif(e.target.value)} className="bg-white/20 border border-white/30 text-white px-2 py-1.5 rounded-xl font-bold text-xs outline-none">
              {mapelOptionsRekap.map(m=><option key={m} value={m} style={{background:'#5b21b6'}}>{m}</option>)}
            </select>
            {activeTab==='sumatif' && <>
              <button onClick={()=>setShowSettingsPanel(v=>!v)} className="flex items-center gap-1 bg-white/20 border border-white/30 text-white px-2.5 py-1.5 rounded-xl font-bold text-xs hover:bg-white/30 transition">⚙ Pengaturan</button>
              <button onClick={handleExport} className="flex items-center gap-1 bg-white text-purple-800 px-3 py-1.5 rounded-xl font-bold text-xs hover:bg-purple-50 transition shadow-sm"><Download size={12}/> Export</button>
</>}
            {activeTab==='formatif' && (
              <button onClick={()=>setShowTpModal(true)} className="flex items-center gap-1 bg-white text-purple-800 px-3 py-1.5 rounded-xl font-bold text-xs hover:bg-purple-50 transition shadow-sm">🎯 Kelola TP</button>
            )}
          </div>
        </div>
        {activeTab==='sumatif' && showSettingsPanel && (
          <div className="bg-white/10 border border-white/20 rounded-xl p-3 flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2">
              <span className="text-white text-xs font-bold">Jumlah Sumatif:</span>
              <div className="flex items-center gap-1">
                <button onClick={()=>saveNilaiSettings({...nilaiSettings,jumlahS:Math.max(1,jumlahS-1)})} className="w-6 h-6 bg-white/20 text-white rounded font-bold text-sm hover:bg-white/30">−</button>
                <span className="text-white font-black text-sm w-6 text-center">{jumlahS}</span>
                <button onClick={()=>saveNilaiSettings({...nilaiSettings,jumlahS:Math.min(8,jumlahS+1)})} className="w-6 h-6 bg-white/20 text-white rounded font-bold text-sm hover:bg-white/30">+</button>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-white text-xs font-bold">Bobot Sumatif:</span>
              <input type="number" min="0" max="100" value={bobotS}
                onChange={e=>saveNilaiSettings({...nilaiSettings,bobotS:Number(e.target.value),bobotSAS:100-Number(e.target.value)})}
                className="w-14 p-1 text-center bg-white/20 border border-white/30 text-white rounded text-xs font-bold outline-none"/>
              <span className="text-purple-200 text-xs">%</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-white text-xs font-bold">Bobot SAS:</span>
              <input type="number" min="0" max="100" value={bobotSAS}
                onChange={e=>saveNilaiSettings({...nilaiSettings,bobotSAS:Number(e.target.value),bobotS:100-Number(e.target.value)})}
                className="w-14 p-1 text-center bg-white/20 border border-white/30 text-white rounded text-xs font-bold outline-none"/>
              <span className="text-purple-200 text-xs">%</span>
            </div>
            <span className="text-purple-200 text-[10px]">* Jika SAS kosong → 100% Sumatif</span>
          </div>
        )}
      </div>

      {/* ── TAB SUMATIF ── */}
      {activeTab==='sumatif' && (
        <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
          {/* Paste zone — 1 kolom */}
          <div className="px-4 pt-3 pb-3 flex items-center gap-2 flex-wrap border-b border-slate-100 bg-slate-50">
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wide">📋 Paste kolom:</span>
            <select
              id="pasteTargetCol"
              className="border border-slate-200 rounded-lg px-2 py-1.5 text-xs font-bold text-slate-700 outline-none focus:ring-2 focus:ring-purple-400 bg-white"
              defaultValue="s1"
            >
              {sNums.map(n => <option key={n} value={`s${n}`}>S{n}</option>)}
              <option value="sas">SAS</option>
            </select>
            <div
              onPaste={(e) => {
                e.preventDefault();
                const field = document.getElementById('pasteTargetCol').value;
                const text = e.clipboardData.getData('text/plain');
                if (!text.trim()) return;
                const vals = text.trim().split('\n').map(r => r.split('\t')[0].trim().replace(',','.'));
                let updated = 0;
                vals.forEach((raw, ri) => {
                  if (ri >= students.length) return;
                  const v = parseFloat(raw);
                  if (isNaN(v) || v < 0 || v > 100) return;
                  handleGradeChange(students[ri].id, field, String(v));
                  updated++;
                });
                showToast(`${updated} nilai berhasil di-paste ✓`);
              }}
              tabIndex={0}
              className="flex-1 min-w-[160px] border-2 border-dashed border-purple-200 rounded-xl px-3 py-2 text-[11px] text-slate-400 text-center cursor-pointer hover:border-purple-400 hover:bg-purple-50 focus:outline-none focus:border-purple-500 focus:bg-purple-50 transition select-none"
            >
              Klik di sini → Ctrl+V
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left whitespace-nowrap">
              <thead>
                <tr className="bg-slate-800 text-slate-100 text-xs">
                  <th rowSpan="2" className="p-2 font-bold border-r border-slate-700 w-8 text-center">No</th>
                  <th rowSpan="2" className="p-2 font-bold border-r border-slate-700 min-w-[150px]">Nama Lengkap</th>
                  <th colSpan={jumlahS} className="p-2 font-bold border-r border-slate-700 text-center bg-slate-700">Sumatif ({bobotS}%)</th>
                  <th rowSpan="2" className="p-2 font-bold border-r border-slate-700 text-center w-16 bg-purple-900 text-[10px] leading-tight">SAS<br/>({bobotSAS}%)</th>
                  <th rowSpan="2" className="p-2 font-bold text-center w-16 bg-emerald-900 text-[10px] leading-tight">Nilai<br/>Akhir</th>
                </tr>
                <tr className="bg-slate-50 text-slate-500 text-[10px] text-center border-b border-slate-200">
                  {sNums.map(n=><th key={n} className="p-1.5 font-bold border-r border-slate-200 w-12">S{n}</th>)}
                </tr>
              </thead>
              <tbody>
                {students.map((s,idx)=>{
                  const g=grades.find(gd=>gd.siswaId===s.id&&gd.mapel===mapelAktif)||{};
                  const na=hitungNilaiAkhir(g);
                  return (
                    <tr key={s.id} className="border-b border-slate-50 hover:bg-slate-50 transition">
                      <td className="p-1.5 text-center font-bold text-slate-400 text-xs border-r border-slate-100">{idx+1}</td>
                      <td className="p-1.5 font-bold text-slate-800 text-xs border-r border-slate-100 max-w-[150px] truncate">{s.nama}</td>
                      {sNums.map(n=>(
                        <td key={n} className="p-1 border-r border-slate-100">
                          <input type="number" min="0" max="100" value={g[`s${n}`]||''} onChange={e=>handleGradeChange(s.id,`s${n}`,e.target.value)}
                            className="w-10 p-1 text-center bg-slate-50 border border-slate-200 rounded text-xs font-bold outline-none focus:ring-1 focus:ring-purple-500 focus:bg-white transition-all"/>
                        </td>
                      ))}
                      <td className="p-1 border-r border-slate-100 bg-purple-50/40">
                        <input type="number" min="0" max="100" value={g.sas||''} onChange={e=>handleGradeChange(s.id,'sas',e.target.value)}
                          className="w-12 mx-auto block p-1 text-center bg-white border border-purple-200 rounded text-xs font-black text-purple-800 outline-none focus:ring-1 focus:ring-purple-500 transition-all"/>
                      </td>
                      <td className="p-1.5 text-center bg-emerald-50/20">
                        <span className={`text-xs font-black px-2 py-0.5 rounded border block w-10 mx-auto ${na!==null?(na<70?'bg-rose-100 text-rose-700 border-rose-200':'bg-emerald-100 text-emerald-700 border-emerald-200'):'text-slate-300 border-transparent'}`}>
                          {na??'—'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
                {!students.length&&<tr><td colSpan={jumlahS+4} className="p-6 text-center text-slate-400 text-xs">Belum ada data siswa.</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-100 flex flex-wrap gap-x-5 gap-y-1">
            <p className="text-[10px] text-slate-400">* <b>S</b> = Sumatif Lingkup Materi &nbsp;·&nbsp; <b>SAS</b> = Sumatif Akhir Semester</p>
            <p className="text-[10px] text-slate-400">* Jika SAS kosong → nilai akhir = 100% rata-rata Sumatif</p>
          </div>
        </div>
      )}

      {/* ── TAB NILAI TP ── */}
      {activeTab==='formatif' && (
        <NilaiTPPanel students={students} tpList={tpList}
          getRecord={(siswaId)=>grades.find(gd=>gd.siswaId===siswaId&&gd.mapel===`__formatif__${mapelAktif}`)}
          nilaiSettings={nilaiSettings} onChangeSettings={saveNilaiSettings}
          onSetValues={handleNilaiTPBatch} onOpenKelola={()=>setShowTpModal(true)}
          showToast={showToast} mapelLabel={mapelAktif} kktpMax={getIv(mapelAktif)[1]} tpNilaiAktif={tpNilaiAktif}
          cbt={{ dbId: ctx.dbId, kelasLabel: ctx.loggedInKelas, semester: ctx.activeSemester, mapelDefault: mapelAktif, onSaveTpList: handleSaveTpList }} />
      )}

      {/* ── MODAL KELOLA TP ── */}
      {showTpModal && (
        <KelolaTPModal title={mapelAktif} tpList={tpList} onSaveList={handleSaveTpList}
          onClose={()=>setShowTpModal(false)} showToast={showToast} />
      )}
      {activeTab==='kokurikuler' && (
        <KokurikulerSection students={students} ctx={ctx} showToast={showToast} />
      )}
      {activeTab==='ekstra' && (
        <EkstrakurikulerSection students={students} ctx={ctx} showToast={showToast} />
      )}
    </div>
  );
};

// ==========================================
// GURU MAPEL — ABSENSI AKTIF (tampilan identik guru kelas + rekap per kelas)
// ==========================================
const AttendanceSectionGuruMapel = ({ allStudentsByKelas, ctx, showToast, settings, profile, mapelGuru, kalenderData }) => {
  const [viewKelas, setViewKelas] = useState(KELAS_OPTIONS[0]);
  const [date, setDate] = useState(getTodayDate());
  const [exportMonth, setExportMonth] = useState(getTodayDate().substring(5, 7));
  const [exportYear, setExportYear] = useState(getTodayDate().substring(0, 4));
  const [showRekap, setShowRekap] = useState(false);

  const students = (allStudentsByKelas[viewKelas] || [])
    .filter(s => s.tahun === ctx.activeTahun)
    .sort((a, b) => a.nama.localeCompare(b.nama));

  // Realtime listener absensi mapel (subcollection terpisah di akun guru mapel)
  const [mapelAttendance, setMapelAttendance] = useState([]);
  React.useEffect(() => {
    if (!ctx.dbId) return;
    const unsub = onSnapshot(collection(db, 'users', ctx.dbId, 'attendance_mapel'), snap => {
      setMapelAttendance(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    });
    return () => unsub();
  }, [ctx.dbId]);

  // Filter absensi untuk kelas & semester aktif
  const attendance = mapelAttendance.filter(
    a => a.kelas === viewKelas && a.tahun === ctx.activeTahun && a.semester === ctx.activeSemester
  );

  const handleStatusChange = async (siswaId, status) => {
    const existing = attendance.find(a => a.siswaId === siswaId && a.tanggal === date);
    if (existing) {
      await setDoc(doc(db, 'users', ctx.dbId, 'attendance_mapel', existing.id), { status }, { merge: true });
    } else {
      await setDoc(doc(db, 'users', ctx.dbId, 'attendance_mapel', generateId()), {
        siswaId, tanggal: date, status, kelas: viewKelas,
        mapel: mapelGuru, tahun: ctx.activeTahun, semester: ctx.activeSemester
      });
    }
  };

  const handleHadirSemua = async () => {
    if (students.length === 0) return showToast("Belum ada data siswa", "error");
    const promises = students.map(s => {
      const existing = attendance.find(a => a.siswaId === s.id && a.tanggal === date);
      if (existing) {
        if (existing.status !== 'Hadir') return setDoc(doc(db, 'users', ctx.dbId, 'attendance_mapel', existing.id), { status: 'Hadir' }, { merge: true });
        return Promise.resolve();
      }
      return setDoc(doc(db, 'users', ctx.dbId, 'attendance_mapel', generateId()), {
        siswaId: s.id, tanggal: date, status: 'Hadir', kelas: viewKelas,
        mapel: mapelGuru, tahun: ctx.activeTahun, semester: ctx.activeSemester
      });
    });
    try {
      await Promise.all(promises);
      showToast("Semua siswa ditandai Hadir hari ini");
    } catch(err) { showToast("Terjadi kesalahan saat update massal", "error"); }
  };

  const handleBatalHadirSemua = async () => {
    const toDelete = attendance.filter(a => a.tanggal === date);
    try {
      await Promise.all(toDelete.map(a => deleteDoc(doc(db, 'users', ctx.dbId, 'attendance_mapel', a.id))));
      showToast("Presensi hari ini berhasil direset");
    } catch(err) { showToast("Gagal mereset presensi", "error"); }
  };

  const getLastWorkdayOfMonth = (year, month) => {
    let d = new Date(year, month, 0);
    while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() - 1);
    return d;
  };

  const buildSignatureBlock = (docPDF, kota, tanggalTTD, namaKepala, nipKepala, namaGuru, nipGuru, startY) => {
    const pageW = docPDF.internal.pageSize.getWidth();
    const left = 14; const rightX = pageW / 2 + 10;
    docPDF.setFontSize(10);
    docPDF.text('Mengetahui,', left + 20, startY, { align: 'center' });
    docPDF.text('Kepala Sekolah', left + 20, startY + 5, { align: 'center' });
    docPDF.text(`${kota}, ${tanggalTTD}`, rightX + 20, startY, { align: 'center' });
    docPDF.text(`Guru ${mapelGuru}`, rightX + 20, startY + 5, { align: 'center' });
    docPDF.text(namaKepala, left + 20, startY + 28, { align: 'center' });
    docPDF.setDrawColor(0);
    docPDF.line(left, startY + 29, left + 40, startY + 29);
    docPDF.text(`NIP. ${nipKepala}`, left + 20, startY + 33, { align: 'center' });
    docPDF.text(namaGuru, rightX + 20, startY + 28, { align: 'center' });
    docPDF.line(rightX, startY + 29, rightX + 40, startY + 29);
    docPDF.text(`NIP. ${nipGuru}`, rightX + 20, startY + 33, { align: 'center' });
  };

  const handleExport = async () => {
    const year = parseInt(exportYear);
    const month = parseInt(exportMonth);
    const dataBulan = attendance.filter(a => {
      const [y, m] = a.tanggal.split('-').map(Number);
      return y === year && m === month;
    });
    if (dataBulan.length === 0) return showToast("Tidak ada data absensi di bulan ini", "error");

    const uniqueDates = [...new Set(dataBulan.map(a => a.tanggal))].sort();
    const bulanNama = new Date(year, month - 1, 1).toLocaleString('id-ID', { month: 'long' });
    const lastWorkday = getLastWorkdayOfMonth(year, month);
    const tanggalTTD = lastWorkday.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
    const kota = settings.kotaTandatangan || '___________';
    const namaKepala = profile.namaKepalaSekolah || '___________________________';
    const nipKepala  = profile.nipKepalaSekolah  || '___________________________';
    const namaGuru   = profile.nama || '___________________________';
    const nipGuru    = profile.nip  || '___________________________';
    const namaSekolah = settings.namaSekolah || 'SD NEGERI NUSANTARA';

    try {
      const JsPDF = await loadJsPDF();
      await loadAutoTable();
      const docPDF = new JsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      const pageW = docPDF.internal.pageSize.getWidth();
      docPDF.setFontSize(13); docPDF.setFont(undefined, 'bold');
      docPDF.text(namaSekolah, pageW / 2, 14, { align: 'center' });
      docPDF.setFontSize(11);
      docPDF.text('REKAP ABSENSI SISWA', pageW / 2, 20, { align: 'center' });
      docPDF.setFont(undefined, 'normal'); docPDF.setFontSize(9);
      docPDF.text(`${viewKelas}  |  Mapel: ${mapelGuru}  |  Bulan: ${bulanNama} ${year}  |  Semester: ${ctx.activeSemester} (${ctx.activeTahun})`, pageW / 2, 26, { align: 'center' });

      const head = [['No', 'Nama Siswa', ...uniqueDates.map(d => d.substring(8,10)), 'H', 'I', 'S', 'A']];
      const body = students.map((s, idx) => {
        let h=0, i=0, sk=0, a=0;
        const cells = uniqueDates.map(d => {
          const att = dataBulan.find(x => x.siswaId === s.id && x.tanggal === d);
          const st = att ? att.status : '';
          if(st==='Hadir')h++; if(st==='Izin')i++; if(st==='Sakit')sk++; if(st==='Alpha')a++;
          return st==='Hadir'?'H':st==='Sakit'?'S':st==='Izin'?'I':st==='Alpha'?'A':'';
        });
        return [idx+1, s.nama, ...cells, h, i, sk, a];
      });

      docPDF.autoTable({
        head, body, startY: 30,
        styles: { fontSize: 7, cellPadding: 1.5, halign: 'center' },
        columnStyles: { 1: { halign: 'left', cellWidth: 40 } },
        headStyles: { fillColor: [79, 70, 229], textColor: 255 },
        alternateRowStyles: { fillColor: [245, 245, 255] },
        margin: { left: 10, right: 10 },
      });

      const finalY = docPDF.lastAutoTable.finalY + 5;
      docPDF.setFontSize(8);
      docPDF.text('Keterangan: H=Hadir, I=Izin, S=Sakit, A=Alpha', 14, finalY);
      const sigY = finalY + 8;
      const needNewPage = sigY + 38 > docPDF.internal.pageSize.getHeight();
      if (needNewPage) docPDF.addPage();
      buildSignatureBlock(docPDF, kota, tanggalTTD, namaKepala, nipKepala, namaGuru, nipGuru, needNewPage ? 20 : sigY);
      docPDF.save(`Rekap_Absensi_${mapelGuru.replace(/\s/g,'_')}_${viewKelas.replace(' ','_')}_${bulanNama}_${year}.pdf`);
      showToast(`PDF Rekap Absensi ${bulanNama} ${year} berhasil diunduh!`, "success");
    } catch(err) { showToast("Gagal membuat PDF: " + err.message, "error"); }
  };

  const handleExportSemester = async () => {
    const semesterMonths = ctx.activeSemester === 'Ganjil' ? [7,8,9,10,11,12] : [1,2,3,4,5,6];
    const tahunParts = ctx.activeTahun.split('/');
    const yearForMonth = ctx.activeSemester === 'Ganjil' ? parseInt(tahunParts[0]) : parseInt(tahunParts[1]);
    const dataSemester = attendance.filter(a => {
      const [y, m] = a.tanggal.split('-').map(Number);
      return y === yearForMonth && semesterMonths.includes(m);
    });
    if (dataSemester.length === 0) return showToast("Tidak ada data absensi semester ini", "error");
    const activeMonths = semesterMonths.filter(m => dataSemester.some(a => parseInt(a.tanggal.split('-')[1]) === m));
    const row1 = ['No', 'Nama Siswa'];
    const row2 = ['', ''];
    activeMonths.forEach(m => {
      const nama = new Date(yearForMonth, m-1, 1).toLocaleString('id-ID', { month: 'long' });
      row1.push(nama, '', '', ''); row2.push('H', 'S', 'I', 'A');
    });
    row1.push('Total H', 'Total S', 'Total I', 'Total A');
    row2.push('', '', '', '');
    const dataRows = students.map((s, idx) => {
      const row = [idx + 1, s.nama];
      let totalH=0, totalS=0, totalI=0, totalA=0;
      activeMonths.forEach(m => {
        const dataBulan = dataSemester.filter(a => parseInt(a.tanggal.split('-')[1]) === m);
        let h=0, sk=0, i=0, a=0;
        dataBulan.forEach(att => {
          if (att.siswaId !== s.id) return;
          if(att.status==='Hadir')h++; else if(att.status==='Sakit')sk++;
          else if(att.status==='Izin')i++; else if(att.status==='Alpha')a++;
        });
        row.push(h, sk, i, a);
        totalH+=h; totalS+=sk; totalI+=i; totalA+=a;
      });
      row.push(totalH, totalS, totalI, totalA);
      return row;
    });
    try {
      const XLSX = await loadXLSX();
      const sheetData = [
        [`REKAP ABSENSI ${mapelGuru.toUpperCase()} SEMESTER ${ctx.activeSemester.toUpperCase()} - ${viewKelas} - ${ctx.activeTahun}`],
        row1, row2, ...dataRows, [], ['Keterangan: H=Hadir, S=Sakit, I=Izin, A=Alpha'],
      ];
      const ws = XLSX.utils.aoa_to_sheet(sheetData);
      const merges = [];
      let col = 2;
      activeMonths.forEach(() => { merges.push({ s:{r:1,c:col}, e:{r:1,c:col+3} }); col+=4; });
      merges.push({s:{r:1,c:0},e:{r:2,c:0}}); merges.push({s:{r:1,c:1},e:{r:2,c:1}});
      ws['!merges'] = merges;
      const wscols = [{wch:5},{wch:28}];
      activeMonths.forEach(() => { [6,5,5,5].forEach(w => wscols.push({wch:w})); });
      [8,8,8,8].forEach(w => wscols.push({wch:w}));
      ws['!cols'] = wscols;
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, `Sem ${ctx.activeSemester}`);
      XLSX.writeFile(wb, `Rekap_Absensi_${mapelGuru.replace(/\s/g,'_')}_Sem${ctx.activeSemester}_${viewKelas.replace(' ','_')}_${ctx.activeTahun.replace('/','_')}.xlsx`);
      showToast(`Rekap Semester ${ctx.activeSemester} berhasil diunduh!`, "success");
    } catch(err) { showToast("Gagal membuat file Excel: " + err.message, "error"); }
  };

  // Banner kalender — pakai helper getStatusTanggal yang sudah ada di app (atau fallback lokal)
  const getStatusTgl = (tgl) => {
    if (!tgl) return { status: 'unknown' };
    const { hariMerah = {}, hariFakultatif = {}, awal = '', akhir = '' } = kalenderData || {};
    const dow = new Date(tgl + 'T00:00:00').getDay();
    if (dow === 0) return { status: 'minggu' };
    if (awal && akhir && (tgl < awal || tgl > akhir)) return { status: 'luar_rentang' };
    if (hariMerah[tgl]) return { status: 'libur', label: hariMerah[tgl] };
    if (hariFakultatif[tgl]) return { status: 'fakultatif', label: hariFakultatif[tgl] };
    return { status: 'efektif' };
  };

  const statusTgl = getStatusTgl(date);
  const BLOCKED_STATUSES_LOCAL = ['minggu', 'libur', 'luar_rentang'];
  const isBlocked = BLOCKED_STATUSES_LOCAL.includes(statusTgl.status);

  const BANNER = {
    minggu:       { bg:'bg-blue-50 border-blue-200',   icon:'🔵', txt:'text-blue-800',   msg:'Hari Minggu — absensi tidak tersedia' },
    libur:        { bg:'bg-red-50 border-red-200',     icon:'🔴', txt:'text-red-800',    msg:`Hari Libur: ${statusTgl.label} — absensi tidak tersedia` },
    luar_rentang: { bg:'bg-slate-50 border-slate-300', icon:'⚫', txt:'text-slate-600',  msg:'Tanggal di luar rentang semester aktif — absensi tidak tersedia' },
    fakultatif:   { bg:'bg-amber-50 border-amber-200', icon:'🟡', txt:'text-amber-800',  msg:`Efektif Fakultatif: ${statusTgl.label}` },
  };

  return (
    <div className="max-w-5xl mx-auto space-y-4 animate-fade-in">

      {/* ── HEADER — selector kelas + tanggal presensi + download rekap ── */}
      <div className="rounded-2xl p-3 md:p-4 flex flex-col gap-3" style={{background:'linear-gradient(135deg,#5b21b6 0%,#6d28d9 55%,#4338ca 100%)'}}>
        {/* Baris 1: Judul + selector kelas + tanggal presensi */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
          <div>
            <h2 className="text-base font-black text-white">Presensi {mapelGuru} — {viewKelas}</h2>
            <p className="text-purple-200 text-xs mt-0.5">Kehadiran per jam pelajaran · {ctx.activeSemester}</p>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            <select value={viewKelas} onChange={e => setViewKelas(e.target.value)}
              className="bg-white/20 border border-white/30 text-white px-2 py-1.5 rounded-xl font-bold text-xs outline-none">
              {KELAS_OPTIONS.map(k => <option key={k} value={k} style={{background:'#5b21b6'}}>{k}</option>)}
            </select>
            <span className="text-xs font-bold text-purple-100">📅 Tanggal Presensi</span>
            <input type="date" value={date} onChange={e => setDate(e.target.value)} style={{colorScheme:'dark'}}
              className="bg-white/20 border border-white/30 text-white px-3 py-1.5 rounded-xl font-bold text-xs outline-none focus:ring-2 focus:ring-white/60" />
          </div>
        </div>
        {/* Baris 2: Download rekap (pilihan bulan/tahun/format ada di jendela) */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <button onClick={() => setShowRekap(true)}
            className="flex items-center gap-1 bg-white text-purple-800 px-3 py-1.5 rounded-xl font-bold text-xs hover:bg-purple-50 transition shadow-sm">
            <Download size={12}/> Download Rekap
          </button>
        </div>
        <RekapDownloadModal
          isOpen={showRekap} onClose={() => setShowRekap(false)}
          title={`Download Rekap Presensi — ${viewKelas}`}
          month={exportMonth} setMonth={setExportMonth}
          year={exportYear} setYear={setExportYear}
          onPdf={handleExport} onXlsx={handleExportSemester}
          note={`PDF mengikuti bulan & tahun yang dipilih. XLSX berisi rekap satu semester (${ctx.activeSemester} ${ctx.activeTahun}).`}
        />
      </div>

      {/* ── Presensi cepat: Hadir Semua / Batalkan ── */}
      <div className="bg-white rounded-2xl px-4 py-2.5 border border-purple-100 flex items-center justify-between shadow-sm">
        <p className="text-xs font-bold text-slate-500">✅ Presensi Cepat</p>
        <div className="flex items-center gap-1.5">
          <button onClick={handleHadirSemua}
            className="flex items-center gap-1 bg-emerald-500 text-white px-3 py-1.5 rounded-xl font-bold text-xs hover:bg-emerald-600 transition shadow-sm">
            <CheckSquare size={12}/> Hadir Semua
          </button>
          <button onClick={handleBatalHadirSemua}
            className="flex items-center gap-1 bg-slate-100 border border-slate-200 text-slate-600 px-3 py-1.5 rounded-xl font-bold text-xs hover:bg-slate-200 transition">
            <X size={12}/> Batalkan
          </button>
        </div>
      </div>

      {/* ── Banner status kalender — identik guru kelas ── */}
      {statusTgl.status !== 'efektif' && (() => {
        const b = BANNER[statusTgl.status] || BANNER.luar_rentang;
        return (
          <div className={`rounded-xl border px-4 py-3 flex items-center gap-2.5 ${b.bg}`}>
            <span className="text-base">{b.icon}</span>
            <p className={`text-xs font-bold ${b.txt}`}>{b.msg}</p>
          </div>
        );
      })()}

      {/* ── Tabel absensi — identik guru kelas, diblokir saat libur ── */}
      <div className={`bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden ${isBlocked ? 'opacity-50 pointer-events-none select-none' : ''}`}>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-100 text-slate-500 text-xs">
                <th className="p-2 font-bold w-8 text-center">No</th>
                <th className="p-2 font-bold">Nama Lengkap</th>
                <th className="p-2 font-bold text-center">Status Kehadiran</th>
              </tr>
            </thead>
            <tbody>
              {students.map((s, idx) => {
                const att = attendance.find(a => a.siswaId === s.id && a.tanggal === date);
                const currentStatus = att ? att.status : '';
                return (
                  <tr key={s.id} className="border-b border-slate-50 hover:bg-slate-50 transition">
                    <td className="p-2 text-center font-bold text-slate-400 text-xs">{idx + 1}</td>
                    <td className="p-2 font-bold text-slate-800 text-xs">{s.nama}</td>
                    <td className="p-2">
                      <div className="flex justify-center gap-1.5">
                        {['Hadir', 'Sakit', 'Izin', 'Alpha'].map(st => (
                          <button key={st}
                            disabled={isBlocked}
                            onClick={() => !isBlocked && handleStatusChange(s.id, st)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition min-w-[52px] ${
                              currentStatus === st
                                ? st==='Hadir' ? 'bg-emerald-500 text-white'
                                  : st==='Sakit' ? 'bg-blue-500 text-white'
                                  : st==='Izin'  ? 'bg-amber-500 text-white'
                                  : 'bg-red-500 text-white'
                                : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                            }`}>
                            {st}
                          </button>
                        ))}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {students.length === 0 && (
                <tr><td colSpan="3" className="p-4 text-center text-slate-400 text-xs">Belum ada siswa di kelas ini.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── REKAP ABSENSI PER SISWA — identik guru kelas ── */}
      {students.length > 0 && (
        <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-100 flex items-center gap-2">
            <CalendarCheck size={15} className="text-purple-600"/>
            <h3 className="font-black text-slate-800 text-sm">Rekap Absensi</h3>
            <span className="text-xs text-slate-400 font-medium ml-1">— Total kehadiran {viewKelas} · {mapelGuru}</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-800 text-slate-100">
                  <th className="p-2 font-bold border-r border-slate-700 w-6 text-center">No</th>
                  <th className="p-2 font-bold border-r border-slate-700">Nama</th>
                  <th className="p-2 font-bold text-center border-r border-slate-700 bg-emerald-900 w-10">H</th>
                  <th className="p-2 font-bold text-center border-r border-slate-700 bg-blue-900 w-10">S</th>
                  <th className="p-2 font-bold text-center border-r border-slate-700 bg-amber-900 w-10">I</th>
                  <th className="p-2 font-bold text-center border-r border-slate-700 bg-red-900 w-10">A</th>
                  <th className="p-2 font-bold text-center border-r border-slate-700 w-12">Hari</th>
                  <th className="p-2 font-bold text-center w-12">%</th>
                </tr>
              </thead>
              <tbody>
                {students.map((s, idx) => {
                  const hadir = attendance.filter(a => a.siswaId === s.id && a.status === 'Hadir').length;
                  const sakit = attendance.filter(a => a.siswaId === s.id && a.status === 'Sakit').length;
                  const izin  = attendance.filter(a => a.siswaId === s.id && a.status === 'Izin').length;
                  const alpha = attendance.filter(a => a.siswaId === s.id && a.status === 'Alpha').length;
                  const jumlahHari = hadir + sakit + izin + alpha;
                  const hasData = jumlahHari > 0;
                  const persen = hasData ? Math.round((hadir / jumlahHari) * 100) : null;
                  const pColor = persen === null ? '' : persen >= 80 ? 'text-emerald-600' : persen >= 60 ? 'text-amber-600' : 'text-red-600';
                  return (
                    <tr key={s.id} className="border-b border-slate-50 hover:bg-slate-50 transition">
                      <td className="p-2 text-center font-bold text-slate-400 border-r border-slate-100">{idx+1}</td>
                      <td className="p-2 font-semibold text-slate-800 border-r border-slate-100" style={{wordBreak:'break-word',minWidth:'100px'}}>{s.nama}</td>
                      <td className="p-2 text-center border-r border-slate-100 bg-emerald-50/30 font-black text-emerald-600">{hasData ? hadir : <span className="text-slate-300">—</span>}</td>
                      <td className="p-2 text-center border-r border-slate-100 bg-blue-50/20 font-black text-blue-600">{hasData ? sakit : <span className="text-slate-300">—</span>}</td>
                      <td className="p-2 text-center border-r border-slate-100 bg-amber-50/20 font-black text-amber-600">{hasData ? izin : <span className="text-slate-300">—</span>}</td>
                      <td className="p-2 text-center border-r border-slate-100 bg-red-50/20 font-black text-red-600">{hasData ? alpha : <span className="text-slate-300">—</span>}</td>
                      <td className="p-2 text-center border-r border-slate-100 font-black text-slate-700">{hasData ? jumlahHari : <span className="text-slate-300">—</span>}</td>
                      <td className="p-2 text-center">
                        {persen !== null ? <span className={`font-black ${pColor}`}>{persen}%</span> : <span className="text-slate-300">—</span>}
                      </td>
                    </tr>
                  );
                })}
                {/* Baris Total */}
                {(() => {
                  const tH = attendance.filter(a => a.status === 'Hadir').length;
                  const tS = attendance.filter(a => a.status === 'Sakit').length;
                  const tI = attendance.filter(a => a.status === 'Izin').length;
                  const tA = attendance.filter(a => a.status === 'Alpha').length;
                  const tJml = tH + tS + tI + tA;
                  const tPersen = tJml > 0 ? Math.round((tH / tJml) * 100) : null;
                  return (
                    <tr className="bg-slate-100 border-t-2 border-slate-300 font-black">
                      <td colSpan={2} className="p-2 text-slate-700 border-r border-slate-300 text-right pr-3">Total</td>
                      <td className="p-2 text-center text-emerald-700 border-r border-slate-300 bg-emerald-100">{tH}</td>
                      <td className="p-2 text-center text-blue-700 border-r border-slate-300 bg-blue-100">{tS}</td>
                      <td className="p-2 text-center text-amber-700 border-r border-slate-300 bg-amber-100">{tI}</td>
                      <td className="p-2 text-center text-red-700 border-r border-slate-300 bg-red-100">{tA}</td>
                      <td className="p-2 text-center text-slate-700 border-r border-slate-300">{tJml}</td>
                      <td className="p-2 text-center text-slate-700">{tPersen !== null ? `${tPersen}%` : '—'}</td>
                    </tr>
                  );
                })()}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

// ==========================================
// GURU MAPEL — DATA SISWA (read-only all kelas)
// ==========================================
const StudentSectionGuruMapel = ({ allStudentsByKelas, ctx }) => {
  const [viewKelas, setViewKelas] = useState(KELAS_OPTIONS[0]);
  const siswaTampil = (allStudentsByKelas[viewKelas] || [])
    .filter(s => s.tahun === ctx.activeTahun)
    .sort((a,b) => a.nama.localeCompare(b.nama));

  return (
    <div className="max-w-4xl mx-auto space-y-6 animate-fade-in">
      <div className="rounded-2xl p-3 md:p-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2" style={{background:'linear-gradient(135deg,#5b21b6 0%,#6d28d9 55%,#4338ca 100%)'}}>
        <div>
          <h2 className="text-base font-black text-white">Data Siswa</h2>
          <p className="text-purple-200 text-xs mt-0.5">Tahun {ctx.activeTahun} · {siswaTampil.length} Siswa</p>
        </div>
        <select value={viewKelas} onChange={e=>setViewKelas(e.target.value)} className="bg-white/20 border border-white/30 text-white px-2 py-1.5 rounded-xl font-bold text-xs outline-none">
          {KELAS_OPTIONS.map(k=><option key={k} value={k} style={{background:'#5b21b6'}}>{k}</option>)}
        </select>
      </div>
      <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-100 text-slate-500 text-xs">
                <th className="p-2 font-bold w-8 text-center">No</th>
                <th className="p-2 font-bold">Nama Lengkap</th>
                <th className="p-2 font-bold">NIS / NISN</th>
                <th className="p-2 font-bold text-center">L/P</th>
              </tr>
            </thead>
            <tbody>
              {siswaTampil.length === 0 ? (
                <tr><td colSpan="4" className="p-4 text-center text-slate-400 text-xs">Belum ada data siswa di kelas ini.</td></tr>
              ) : siswaTampil.map((s,idx) => (
                <tr key={s.id} className="border-b border-slate-50 hover:bg-slate-50 transition">
                  <td className="p-2 text-center font-bold text-slate-400 text-xs">{idx+1}</td>
                  <td className="p-2 font-bold text-slate-800 text-xs">{s.nama}</td>
                  <td className="p-2 text-slate-500 text-xs">{s.nis||'-'} / {s.nisn||'-'}</td>
                  <td className="p-2 text-center"><span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${s.jk==='L'?'bg-blue-50 text-blue-600':'bg-pink-50 text-pink-600'}`}>{s.jk}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

// ==========================================
// GURU MAPEL — JURNAL (per kelas, bukan per mapel)
// ==========================================
const JournalSectionGuruMapel = ({ journals, allStudentsByKelas, allAttendanceByKelas, ctx, showToast, settings, profile, mapelGuru }) => {
  const [formData, setFormData] = useState({ tanggal: getTodayDate(), kelas: KELAS_OPTIONS[0], tujuanPembelajaran: '', materi: '', kegiatan: '', catatan: '' });
  const [exportKelas, setExportKelas] = useState(KELAS_OPTIONS[0]);
  const [viewKelas, setViewKelas] = useState('Semua');
  const [exportMonth, setExportMonth] = useState(getTodayDate().substring(5,7));
  const [exportYear, setExportYear] = useState(getTodayDate().substring(0,4));
  const [showRekap, setShowRekap] = useState(false);
  const [showModal, setShowModal] = useState(false);

  const normalizeKelas = (val) => {
    if (!val) return '';
    const s = val.toString().trim().toLowerCase().replace(/\s+/g, ' ');
    const match = s.match(/(\d+)/);
    if (match) return `Kelas ${match[1]}`;
    return val.toString().trim();
  };

  // Helper: ambil kehadiran dari allAttendanceByKelas untuk kelas & tanggal tertentu
  const getKehadiranSummaryMapel = (kelas, tanggal) => {
    const normKelas = normalizeKelas(kelas);
    const attList = (allAttendanceByKelas && allAttendanceByKelas[normKelas]) ? allAttendanceByKelas[normKelas] : [];
    const attTgl = attList.filter(a => a.tanggal === tanggal);
    const hadir = attTgl.filter(a => a.status === 'Hadir').length;
    const sakit = attTgl.filter(a => a.status === 'Sakit').length;
    const izin  = attTgl.filter(a => a.status === 'Izin').length;
    const alpha = attTgl.filter(a => a.status === 'Alpha').length;
    const totalSiswa = ((allStudentsByKelas && allStudentsByKelas[normKelas]) || []).length;
    return { hadir, sakit, izin, alpha, totalSiswa };
  };

  const getKehadiranText = (kelas, tanggal) => {
    const k = getKehadiranSummaryMapel(kelas, tanggal);
    if (k.hadir + k.sakit + k.izin + k.alpha === 0) return '-';
    return `Hadir: ${k.hadir}, Sakit: ${k.sakit}, Izin: ${k.izin}, Alpha: ${k.alpha}`;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.materi) return showToast("Materi wajib diisi", "error");
    const newId = generateId();
    await setDoc(doc(db, 'users', ctx.dbId, 'journals', newId), {
      ...formData,
      kelas: normalizeKelas(formData.kelas) || formData.kelas,
      mapel: mapelGuru,
      tahun: ctx.activeTahun, semester: ctx.activeSemester,
    });
    showToast("Jurnal berhasil disimpan");
    setFormData({ ...formData, tujuanPembelajaran: '', materi: '', kegiatan: '', catatan: '' });
    setShowModal(false);
  };

  const handleDelete = async (id) => {
    await deleteDoc(doc(db, 'users', ctx.dbId, 'journals', id));
    showToast("Jurnal dihapus");
  };

  const filteredJournals = [...journals]
    .filter(j => viewKelas === 'Semua' ? true : normalizeKelas(j.kelas) === viewKelas)
    .sort((a,b) => b.tanggal.localeCompare(a.tanggal));

  const getLastWorkdayOfMonth = (year, month) => {
    let d = new Date(year, month, 0);
    while (d.getDay()===0||d.getDay()===6) d.setDate(d.getDate()-1);
    return d;
  };

  const handleDownloadTemplateJurnal = async () => {
    try {
      const XLSX = await loadXLSX();
      const ws = XLSX.utils.aoa_to_sheet([
        ['Tanggal', 'Kelas', 'Tujuan Pembelajaran', 'Materi Pokok', 'Aktivitas Siswa', 'Catatan'],
        ['2025-07-14', 'Kelas 1', 'Siswa mampu ...', 'Contoh materi', 'Diskusi kelompok', 'Catatan guru'],
      ]);
      ws['A2'] = { t:'s', v:'2025-07-14' };
      ws['!cols'] = [{wch:14},{wch:12},{wch:40},{wch:30},{wch:35},{wch:30}];
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Template Jurnal');
      XLSX.writeFile(wb, `Template_Jurnal_${mapelGuru.replace(/\s/g,'_')}.xlsx`);
    } catch(err) { showToast("Gagal membuat template", "error"); }
  };

  const excelSerialToDate = (serial) => {
    const d = new Date((serial-25569)*86400*1000);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,'0')}-${String(d.getUTCDate()).padStart(2,'0')}`;
  };

  const handleImportJurnal = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const XLSX = await loadXLSX();
      const reader = new FileReader();
      reader.onload = async (evt) => {
        try {
          const wb = XLSX.read(evt.target.result, { type:'binary', cellDates:false });
          const ws = wb.Sheets[wb.SheetNames[0]];
          const data = XLSX.utils.sheet_to_json(ws, { raw:true });
          if (data.length===0) return showToast("File Excel kosong","error");
          let count=0, skipped=0;
          for (const row of data) {
            let tanggal = row['Tanggal'];
            if (!tanggal) continue;
            if (typeof tanggal==='number') tanggal = excelSerialToDate(tanggal);
            else tanggal = tanggal.toString().trim();
            if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal)) continue;
            const kelas = normalizeKelas((row['Kelas']||'').toString()) || KELAS_OPTIONS[0];
            const materi = (row['Materi Pokok']||'').toString().trim();
            if (!materi) continue;
            const isDuplicate = journals.some(j =>
              j.tanggal === tanggal && normalizeKelas(j.kelas) === kelas && (j.materi||'') === materi
            );
            if (isDuplicate) { skipped++; continue; }
            await setDoc(doc(db,'users',ctx.dbId,'journals',generateId()), {
              tanggal, kelas, mapel: mapelGuru,
              tujuanPembelajaran: (row['Tujuan Pembelajaran']||'').toString(),
              materi, kegiatan: (row['Aktivitas Siswa']||'').toString(),
              catatan: (row['Catatan']||'').toString(),
              tahun: ctx.activeTahun, semester: ctx.activeSemester,
            });
            count++;
          }
          if (count===0&&skipped===0) return showToast("Tidak ada data valid. Format tanggal: YYYY-MM-DD","error");
          if (count===0&&skipped>0) return showToast(`Semua data sudah ada (${skipped} duplikat dilewati)`,"error");
          showToast(`${count} jurnal diimport${skipped>0?`, ${skipped} duplikat dilewati`:''}!`,"success");
        } catch(err) { showToast("Format file tidak sesuai","error"); }
      };
      reader.readAsBinaryString(file);
    } catch(err) { showToast("Gagal memuat library Excel","error"); }
    e.target.value=null;
  };

  const handleExportJurnal = async () => {
    const year=parseInt(exportYear); const month=parseInt(exportMonth);
    const dataBulan = journals.filter(j => {
      if (!j.tanggal||j.tanggal.length<7) return false;
      return normalizeKelas(j.kelas)===exportKelas && parseInt(j.tanggal.substring(0,4))===year && parseInt(j.tanggal.substring(5,7))===month;
    });
    if (dataBulan.length===0) { showToast("Tidak ada data jurnal di bulan & kelas ini","error"); return; }
    const bulanNama = new Date(year,month-1,1).toLocaleString('id-ID',{month:'long'});
    const lastWorkday = getLastWorkdayOfMonth(year,month);
    const tanggalTTD = lastWorkday.toLocaleDateString('id-ID',{day:'numeric',month:'long',year:'numeric'});
    const kota=settings.kotaTandatangan||'___________';
    const namaKepala=profile.namaKepalaSekolah||'___________________________';
    const nipKepala=profile.nipKepalaSekolah||'___________________________';
    const namaGuru=profile.nama||'___________________________';
    const nipGuru=profile.nip||'___________________________';
    const namaSekolah=settings.namaSekolah||'SD NEGERI NUSANTARA';
    const sorted=[...dataBulan].sort((a,b)=>a.tanggal.localeCompare(b.tanggal));
    try {
      const JsPDF=await loadJsPDF(); await loadAutoTable();
      const pdf=new JsPDF({orientation:'landscape',unit:'mm',format:'a4'});
      const pageW=pdf.internal.pageSize.getWidth();
      pdf.setFontSize(13); pdf.setFont(undefined,'bold');
      pdf.text(namaSekolah, pageW/2, 14, {align:'center'});
      pdf.setFontSize(11);
      pdf.text(`JURNAL MENGAJAR ${mapelGuru.toUpperCase()}`, pageW/2, 20, {align:'center'});
      pdf.setFont(undefined,'normal'); pdf.setFontSize(9);
      pdf.text(`${exportKelas}  |  Bulan: ${bulanNama} ${year}  |  Semester: ${ctx.activeSemester} (${ctx.activeTahun})`, pageW/2, 26, {align:'center'});

      const head=[['No','Tanggal','Kelas','Tujuan Pembelajaran','Materi Pokok','Aktivitas Siswa','Kehadiran','Catatan']];
      const body=sorted.map((j,idx)=>[
        idx+1, j.tanggal, j.kelas||'-',
        j.tujuanPembelajaran||'-', j.materi,
        j.kegiatan||'-',
        getKehadiranText(j.kelas, j.tanggal),
        j.catatan||j.asesmen||'-',
      ]);
      pdf.autoTable({
        head, body, startY:30,
        styles:{fontSize:7.5, cellPadding:2, valign:'top'},
        columnStyles:{
          0:{cellWidth:8,halign:'center'}, 1:{cellWidth:20}, 2:{cellWidth:16},
          3:{cellWidth:45}, 4:{cellWidth:32}, 5:{cellWidth:45},
          6:{cellWidth:30}, 7:{cellWidth:28},
        },
        headStyles:{fillColor:[88,28,135],textColor:255,fontStyle:'bold'},
        alternateRowStyles:{fillColor:[239,246,255]},
        margin:{left:8,right:8},
      });
      const finalY=pdf.lastAutoTable.finalY+10;
      const needNew=finalY+38>pdf.internal.pageSize.getHeight();
      if(needNew) pdf.addPage();
      const sigY=needNew?20:finalY; const left=14; const rightX=pageW/2+10;
      pdf.setFontSize(10);
      pdf.text('Mengetahui,',left+20,sigY,{align:'center'}); pdf.text('Kepala Sekolah',left+20,sigY+5,{align:'center'});
      pdf.text(`${kota}, ${tanggalTTD}`,rightX+20,sigY,{align:'center'}); pdf.text(`Guru ${mapelGuru}`,rightX+20,sigY+5,{align:'center'});
      pdf.text(namaKepala,left+20,sigY+28,{align:'center'}); pdf.setDrawColor(0);
      pdf.line(left,sigY+29,left+40,sigY+29); pdf.text(`NIP. ${nipKepala}`,left+20,sigY+33,{align:'center'});
      pdf.text(namaGuru,rightX+20,sigY+28,{align:'center'}); pdf.line(rightX,sigY+29,rightX+40,sigY+29); pdf.text(`NIP. ${nipGuru}`,rightX+20,sigY+33,{align:'center'});
      pdf.save(`Jurnal_${mapelGuru.replace(/\s/g,'_')}_${exportKelas.replace(' ','_')}_${bulanNama}_${year}.pdf`);
      showToast(`PDF Jurnal berhasil diunduh!`,"success");
    } catch(err){ console.error(err); showToast("Gagal membuat PDF: "+err.message,"error"); }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6 animate-fade-in">
      <Modal isOpen={showModal} onClose={() => setShowModal(false)} title={`Form Jurnal — ${mapelGuru}`}>
        <div className="flex gap-2 mb-4">
          <button type="button" onClick={handleDownloadTemplateJurnal} className="flex-1 flex items-center justify-center gap-1.5 bg-slate-50 border border-slate-200 text-slate-600 px-3 py-2 rounded-xl text-xs font-bold hover:bg-slate-100 transition">
            <Download size={14}/> Template XLSX
          </button>
          <label className="flex-1 flex items-center justify-center gap-1.5 bg-emerald-50 border border-emerald-200 text-emerald-700 px-3 py-2 rounded-xl text-xs font-bold cursor-pointer hover:bg-emerald-100 transition">
            <Upload size={14}/> Import XLSX
            <input type="file" accept=".xlsx,.xls" className="hidden" onChange={handleImportJurnal}/>
          </label>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1">Tanggal</label>
              <input type="date" value={formData.tanggal} onChange={e=>setFormData({...formData,tanggal:e.target.value})} className="w-full bg-slate-50 border border-slate-200 p-2.5 rounded-xl text-sm outline-none focus:ring-2 focus:ring-purple-500" required/>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1">Kelas</label>
              <select value={formData.kelas} onChange={e=>setFormData({...formData,kelas:e.target.value})} className="w-full bg-slate-50 border border-slate-200 p-2.5 rounded-xl text-sm outline-none focus:ring-2 focus:ring-purple-500 font-medium">
                {KELAS_OPTIONS.map(k=><option key={k} value={k}>{k}</option>)}
              </select>
            </div>
          </div>
          {/* Preview kehadiran otomatis */}
          {formData.tanggal && formData.kelas && (() => {
            const k = getKehadiranSummaryMapel(formData.kelas, formData.tanggal);
            return (
              <div className="bg-purple-50 border border-purple-100 rounded-xl px-3 py-2.5 flex items-center gap-2">
                <CalendarCheck size={14} className="text-purple-600 shrink-0"/>
                <div className="text-xs text-purple-800 font-medium">
                  <span className="font-bold">Kehadiran otomatis {formData.kelas}:</span> Hadir {k.hadir} · Sakit {k.sakit} · Izin {k.izin} · Alpha {k.alpha}
                  {k.hadir+k.sakit+k.izin+k.alpha===0 && <span className="text-purple-500 ml-1">(absensi belum diinput)</span>}
                </div>
              </div>
            );
          })()}
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-1">Tujuan Pembelajaran</label>
            <textarea placeholder="Siswa mampu..." value={formData.tujuanPembelajaran} onChange={e=>setFormData({...formData,tujuanPembelajaran:e.target.value})} className="w-full bg-slate-50 border border-slate-200 p-2.5 rounded-xl text-sm outline-none h-20 resize-none focus:ring-2 focus:ring-purple-500"></textarea>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-1">Materi Pokok</label>
            <input type="text" placeholder="Topik hari ini" value={formData.materi} onChange={e=>setFormData({...formData,materi:e.target.value})} className="w-full bg-slate-50 border border-slate-200 p-2.5 rounded-xl text-sm outline-none focus:ring-2 focus:ring-purple-500" required/>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-1">Aktivitas Siswa</label>
            <textarea placeholder="Siswa melakukan..." value={formData.kegiatan} onChange={e=>setFormData({...formData,kegiatan:e.target.value})} className="w-full bg-slate-50 border border-slate-200 p-2.5 rounded-xl text-sm outline-none h-20 resize-none focus:ring-2 focus:ring-purple-500"></textarea>
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-1">Catatan</label>
            <textarea placeholder="Catatan guru, kendala, atau hal penting..." value={formData.catatan} onChange={e=>setFormData({...formData,catatan:e.target.value})} className="w-full bg-slate-50 border border-slate-200 p-2.5 rounded-xl text-sm outline-none h-20 resize-none focus:ring-2 focus:ring-purple-500"></textarea>
          </div>
          <button type="submit" className="w-full bg-purple-700 text-white font-bold py-3 rounded-xl hover:bg-purple-800 transition shadow-md">Simpan Jurnal</button>
        </form>
      </Modal>

      {/* Header */}
      <div className="rounded-2xl p-3 md:p-4 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2" style={{background:'linear-gradient(135deg,#5b21b6 0%,#6d28d9 55%,#4338ca 100%)'}}>
        <div>
          <h2 className="text-base font-black text-white">Jurnal Mengajar <span className="bg-white/20 px-1.5 py-0.5 rounded text-sm ml-1">{mapelGuru}</span></h2>
          <p className="text-purple-200 text-xs mt-0.5">Catatan pembelajaran · {ctx.activeSemester} · {ctx.activeTahun}</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap justify-end">
          <button onClick={() => setShowModal(true)} className="flex items-center gap-1.5 bg-white text-purple-800 px-3 py-1.5 rounded-xl font-bold text-xs hover:bg-purple-50 transition shadow-sm">
            <Edit2 size={13}/> + Tambah Jurnal
          </button>
          <button onClick={() => setShowRekap(true)} className="flex items-center gap-1.5 text-xs text-white font-bold bg-white/20 border border-white/30 px-3 py-1.5 rounded-xl hover:bg-white/30 transition">
            <Download size={13}/> Download Rekap
          </button>
          <RekapDownloadModal
            isOpen={showRekap} onClose={() => setShowRekap(false)}
            title="Download Rekap Jurnal Mengajar"
            month={exportMonth} setMonth={setExportMonth}
            year={exportYear} setYear={setExportYear}
            onPdf={handleExportJurnal}
            extra={
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1">Kelas</label>
                <select value={exportKelas} onChange={e=>setExportKelas(e.target.value)} className="w-full bg-slate-50 border border-slate-200 p-2.5 rounded-xl text-sm font-bold outline-none focus:ring-2 focus:ring-purple-500">
                  {KELAS_OPTIONS.map(k=><option key={k} value={k}>{k}</option>)}
                </select>
              </div>
            }
          />
        </div>
      </div>

      {/* Filter kelas */}
      <div className="flex items-center gap-2 flex-wrap">
        {['Semua', ...KELAS_OPTIONS].map(k => {
          const count = k==='Semua' ? journals.length : journals.filter(j=>normalizeKelas(j.kelas)===k).length;
          return (
            <button key={k} onClick={()=>setViewKelas(k)}
              className={`px-4 py-1.5 rounded-full text-xs font-bold transition ${viewKelas===k?'bg-purple-700 text-white':'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
              {k} <span className={`ml-1 ${viewKelas===k?'text-purple-200':'text-slate-400'}`}>({count})</span>
            </button>
          );
        })}
      </div>

      {/* Card list — 2 per baris */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filteredJournals.length===0 && (
          <div className="md:col-span-2 bg-white p-8 rounded-2xl border border-slate-100 text-center text-slate-400 shadow-sm flex flex-col items-center justify-center min-h-[200px]">
            <BookOpen size={36} className="text-slate-200 mb-3"/>
            <p className="font-medium text-sm">Belum ada catatan jurnal untuk periode ini.</p>
          </div>
        )}
        {filteredJournals.map(j => {
          const kh = getKehadiranSummaryMapel(j.kelas, j.tanggal);
          const catatanVal = j.catatan || j.asesmen || '';
          return (
            <div key={j.id} className="bg-white rounded-2xl shadow-sm border border-slate-100 hover:shadow-md transition group overflow-hidden">
              {/* Card header */}
              <div className="flex items-center gap-3 px-4 pt-4 pb-3">
                <div className="w-11 h-11 bg-purple-50 rounded-xl flex flex-col items-center justify-center shrink-0 border border-purple-100 text-purple-800">
                  <span className="text-base font-black leading-none">{j.tanggal.substring(8,10)}</span>
                  <span className="text-[9px] font-bold uppercase">{new Date(j.tanggal+'T00:00:00').toLocaleString('id-ID',{month:'short'})}</span>
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex justify-between items-start">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h4 className="font-bold text-slate-800 text-sm">{j.kelas||'—'}</h4>
                        <span className="text-[10px] font-bold text-purple-600 bg-purple-50 px-1.5 py-0.5 rounded border border-purple-100">{mapelGuru}</span>
                      </div>
                      {j.tujuanPembelajaran && <p className="text-purple-700 text-[10px] mt-0.5 bg-purple-50 px-2 py-0.5 rounded border border-purple-100 line-clamp-1 w-fit">🎯 {j.tujuanPembelajaran}</p>}
                      <p className="text-slate-500 text-xs mt-0.5 truncate">{j.materi}</p>
                    </div>
                    <button onClick={()=>handleDelete(j.id)} className="text-slate-300 hover:text-red-500 transition opacity-0 group-hover:opacity-100 ml-2 shrink-0 p-1"><Trash2 size={13}/></button>
                  </div>
                </div>
              </div>
              {/* Card body */}
              <div className="grid grid-cols-2 gap-px bg-slate-100">
                <div className="bg-white p-2.5">
                  <p className="text-[9px] font-bold text-slate-400 uppercase mb-1">Aktivitas</p>
                  <p className="text-[10px] text-slate-600 line-clamp-2">{j.kegiatan||'—'}</p>
                </div>
                <div className="bg-emerald-50/60 p-2.5">
                  <p className="text-[9px] font-bold text-emerald-500 uppercase mb-1">Kehadiran</p>
                  <p className="text-[10px] text-emerald-700 font-semibold">
                    {kh.hadir+kh.sakit+kh.izin+kh.alpha > 0
                      ? `H:${kh.hadir} S:${kh.sakit} I:${kh.izin} A:${kh.alpha}`
                      : <span className="text-slate-400 font-normal">Belum diinput</span>}
                  </p>
                </div>
              </div>
              {catatanVal && (
                <div className="px-3 py-2 border-t border-slate-50 bg-slate-50/50">
                  <p className="text-[9px] font-bold text-slate-400 uppercase mb-0.5">Catatan</p>
                  <p className="text-[10px] text-slate-600 line-clamp-2">{catatanVal}</p>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

// ==========================================
// GURU MAPEL — REKAP NILAI LENGKAP (setara guru kelas)
// Tab: Sumatif | Formatif TP | Kokurikuler
// ==========================================
const GradesSectionGuruMapel = ({ allStudentsByKelas, grades, ctx, showToast, mapelGuru, tpNilaiAktif }) => {
  const kelasMapel = kelasUntukMapel(mapelGuru);
  const kelasPilihan = kelasMapel.length ? kelasMapel : KELAS_OPTIONS;
  const [kelasAktif, setKelasAktif] = useState(kelasPilihan[0]);
  React.useEffect(() => { if (!kelasPilihan.includes(kelasAktif)) setKelasAktif(kelasPilihan[0]); }, [kelasPilihan.join('|')]);
  const [activeTab, setActiveTab] = useState('sumatif'); // 'sumatif' | 'formatif' | 'kokurikuler'
  const [tpList, setTpList] = useState([]);
  const [nilaiSettings, setNilaiSettings] = useState({ jumlahS: 4, bobotS: 70, bobotSAS: 30 });
  const [showTpModal, setShowTpModal] = useState(false);
  const [showSettingsPanel, setShowSettingsPanel] = useState(false);

  // Key unik per mapel + kelas agar tidak tabrakan
  const settingsKey = `${mapelGuru.replace(/\s/g,'_')}_${kelasAktif.replace(' ','_')}`;

  React.useEffect(() => {
    if (!ctx.dbId) return;
    const unsub1 = subscribeSemDoc(ctx.dbId, `tpSettings_mapel_${settingsKey}`, ctx.activeSemester, d => setTpList(d ? (d.list||[]) : []));
    const unsub2 = subscribeSemDoc(ctx.dbId, `nilaiSettings_mapel_${settingsKey}`, ctx.activeSemester, d => setNilaiSettings(nsFromDoc(d)));
    return () => { unsub1(); unsub2(); };
  }, [ctx.dbId, settingsKey, ctx.activeSemester]);

  const students = (allStudentsByKelas[kelasAktif]||[])
    .filter(s=>s.tahun===ctx.activeTahun)
    .sort((a,b)=>a.nama.localeCompare(b.nama));

  // Grades: difilter per kelas DAN mapel agar tidak tabrakan dengan guru kelas
  const kelasGrades = grades.filter(g => g.kelas === kelasAktif && g.mapel === mapelGuru);
  const kelasFormatif = grades.filter(g => g.kelas === kelasAktif && g.mapel === `__formatif__mapel__${mapelGuru}`);

  const saveNilaiSettings = async (ns) => {
    setNilaiSettings(ns);
    await setDoc(semDocRef(ctx.dbId, `nilaiSettings_mapel_${settingsKey}`, ctx.activeSemester), ns, {merge:true});
  };
  const saveTpList = async (list) => {
    setTpList(list);
    await setDoc(semDocRef(ctx.dbId, `tpSettings_mapel_${settingsKey}`, ctx.activeSemester), {list});
  };
    const handleGradeChange = async (siswaId, field, value) => {
    const existing = kelasGrades.find(g=>g.siswaId===siswaId);
    if (existing) {
      await setDoc(doc(db,'users',ctx.dbId,'grades',existing.id),{[field]:value},{merge:true});
    } else {
      await setDoc(doc(db,'users',ctx.dbId,'grades',generateId()),{
        siswaId, mapel:mapelGuru, kelas:kelasAktif,
        tahun:ctx.activeTahun, semester:ctx.activeSemester, [field]:value
      });
    }
  };

  const handleNilaiTPBatch = async (updates) => {
    const mapelKey = `__formatif__mapel__${mapelGuru}`;
    const bySiswa = {};
    updates.forEach(u => { (bySiswa[u.siswaId] = bySiswa[u.siswaId] || {})[`${u.prefix || 'tp'}_${u.tpId}`] = u.value; });
    await Promise.all(Object.entries(bySiswa).map(async ([siswaId, patch]) => {
      const existing = kelasFormatif.find(g=>g.siswaId===siswaId);
      if (existing) {
        await setDoc(doc(db,'users',ctx.dbId,'grades',existing.id), patch, {merge:true});
      } else {
        await setDoc(doc(db,'users',ctx.dbId,'grades',generateId()),{
          siswaId, mapel:mapelKey, kelas:kelasAktif,
          tahun:ctx.activeTahun, semester:ctx.activeSemester, ...patch
        });
      }
    }));
  };

  const handleSaveTpList = async (list) => { await saveTpList(list); };
  const { getIv } = useKktpIntervals(ctx.dbId);

  const {jumlahS, bobotS, bobotSAS} = nilaiSettings;
  const sNums = Array.from({length:jumlahS},(_,i)=>i+1);

  const hitungNilaiAkhir = (g) => hitungNilaiAkhirNS(g, nilaiSettings);

    const handleExport = () => {
    if (!students.length) return showToast('Tidak ada siswa','error');
    const rows = students.map((s,i) => {
      const g = kelasGrades.find(gd=>gd.siswaId===s.id)||{};
      const row = {No:i+1, Nama:s.nama};
      for (let n=1;n<=jumlahS;n++) row[`S${n}`]=g[`s${n}`]||'';
      row['SAS']=g.sas||''; row['Nilai Akhir']=hitungNilaiAkhir(g)??'';
      return row;
    });
    exportToExcel(rows,`Rekap_${mapelGuru.replace(/\s/g,'_')}_${kelasAktif.replace(' ','_')}_${ctx.activeSemester}`,showToast);
  };

  const TABS = [
    { id:'sumatif',    label:'📊 Sumatif' },
    { id:'formatif',   label:'🎯 Nilai TP' },
    { id:'kokurikuler',label:'🎯 Kokurikuler' },
  ];

  return (
    <div className="max-w-7xl mx-auto space-y-4 animate-fade-in">
      {/* HEADER */}
      <div className="rounded-2xl p-3 md:p-4 flex flex-col gap-2" style={{background:'linear-gradient(135deg,#5b21b6 0%,#6d28d9 55%,#4338ca 100%)'}}>
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
          <div>
            <h2 className="text-base font-black text-white">Rekap Nilai {mapelGuru}</h2>
            <p className="text-purple-200 text-xs mt-0.5">{ctx.activeSemester} · {ctx.activeTahun}</p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <select value={kelasAktif} onChange={e=>{setKelasAktif(e.target.value);}} className="bg-white/20 border border-white/30 text-white px-2 py-1.5 rounded-xl font-bold text-xs outline-none">
              {kelasPilihan.map(k=><option key={k} value={k} style={{background:'#5b21b6'}}>{k}</option>)}
            </select>
            {activeTab==='sumatif' && (
              <>
                <button onClick={()=>setShowSettingsPanel(p=>!p)} className="flex items-center gap-1 bg-white/20 border border-white/30 text-white px-2 py-1.5 rounded-xl font-bold text-xs hover:bg-white/30 transition">
                  <Settings size={12}/> Pengaturan
                </button>
                <button onClick={handleExport} className="flex items-center gap-1 bg-white text-purple-800 px-3 py-1.5 rounded-xl font-bold text-xs hover:bg-purple-50 transition shadow-sm">
                  <Download size={12}/> Export XLSX
                </button>
</>
            )}
            {activeTab==='formatif' && (
              <button onClick={()=>setShowTpModal(true)} className="flex items-center gap-1 bg-white text-purple-800 px-3 py-1.5 rounded-xl font-bold text-xs hover:bg-purple-50 transition shadow-sm">
                🎯 Kelola TP
              </button>
            )}
          </div>
        </div>
        {/* Tab navigator */}
        <div className="flex gap-1 bg-white/10 p-1 rounded-xl w-fit">
          {TABS.map(t=>(
            <button key={t.id} onClick={()=>setActiveTab(t.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${activeTab===t.id?'bg-white text-purple-800 shadow-sm':'text-white/80 hover:text-white hover:bg-white/10'}`}>
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Pengaturan bobot sumatif */}
      {activeTab==='sumatif' && showSettingsPanel && (
        <div className="bg-white p-4 rounded-2xl border border-purple-100 shadow-sm">
          <h3 className="font-bold text-slate-700 text-sm mb-3 flex items-center gap-2"><Settings size={14} className="text-purple-600"/> Pengaturan Penilaian</h3>
          <div className="grid grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1">Jumlah Sumatif</label>
              <select value={jumlahS} onChange={e=>saveNilaiSettings({...nilaiSettings,jumlahS:Number(e.target.value)})} className="w-full border border-slate-200 rounded-xl p-2 text-sm outline-none focus:ring-2 focus:ring-purple-400 bg-slate-50">
                {[1,2,3,4,5,6,7,8].map(n=><option key={n} value={n}>S1–S{n}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1">Bobot Sumatif (%)</label>
              <input type="number" min="0" max="100" value={bobotS} onChange={e=>saveNilaiSettings({...nilaiSettings,bobotS:Number(e.target.value)})} className="w-full border border-slate-200 rounded-xl p-2 text-sm outline-none focus:ring-2 focus:ring-purple-400 bg-slate-50"/>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1">Bobot SAS (%)</label>
              <input type="number" min="0" max="100" value={bobotSAS} onChange={e=>saveNilaiSettings({...nilaiSettings,bobotSAS:Number(e.target.value)})} className="w-full border border-slate-200 rounded-xl p-2 text-sm outline-none focus:ring-2 focus:ring-purple-400 bg-slate-50"/>
            </div>
          </div>
          <p className="text-[10px] text-slate-400 mt-2">Nilai Akhir = (rata-rata S × {bobotS}%) + (SAS × {bobotSAS}%). Jika hanya S atau hanya SAS yang terisi, nilai akhir = 100% dari yang terisi.</p>
        </div>
      )}

      {/* ── TAB SUMATIF ── */}
      {activeTab==='sumatif' && (
        <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
          {/* Paste zone — 1 kolom (sama seperti guru kelas) */}
          <div className="px-4 pt-3 pb-3 flex items-center gap-2 flex-wrap border-b border-slate-100 bg-slate-50">
            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wide">📋 Paste kolom:</span>
            <select
              id="pasteTargetColMapel"
              className="border border-slate-200 rounded-lg px-2 py-1.5 text-xs font-bold text-slate-700 outline-none focus:ring-2 focus:ring-purple-400 bg-white"
              defaultValue="s1"
            >
              {sNums.map(n => <option key={n} value={`s${n}`}>S{n}</option>)}
              <option value="sas">SAS</option>
            </select>
            <div
              onPaste={(e) => {
                e.preventDefault();
                const field = document.getElementById('pasteTargetColMapel').value;
                const text = e.clipboardData.getData('text/plain');
                if (!text.trim()) return;
                const vals = text.trim().split('\n').map(r => r.split('\t')[0].trim().replace(',', '.'));
                let updated = 0;
                vals.forEach((raw, ri) => {
                  if (ri >= students.length) return;
                  const v = parseFloat(raw);
                  if (isNaN(v) || v < 0 || v > 100) return;
                  handleGradeChange(students[ri].id, field, String(v));
                  updated++;
                });
                showToast(`${updated} nilai berhasil di-paste ✓`);
              }}
              tabIndex={0}
              className="flex-1 min-w-[160px] border-2 border-dashed border-purple-200 rounded-xl px-3 py-2 text-[11px] text-slate-400 text-center cursor-pointer hover:border-purple-400 hover:bg-purple-50 focus:border-purple-500 focus:bg-purple-50 focus:text-purple-600 outline-none transition"
            >
              Klik di sini → Ctrl+V
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left whitespace-nowrap">
              <thead>
                <tr className="bg-slate-800 text-slate-100 text-xs">
                  <th rowSpan="2" className="p-2 font-bold border-r border-slate-700 w-8 text-center">No</th>
                  <th rowSpan="2" className="p-2 font-bold border-r border-slate-700 min-w-[160px]">Nama Lengkap</th>
                  <th colSpan={jumlahS} className="p-2 font-bold border-r border-slate-700 text-center bg-slate-700">Nilai Sumatif</th>
                  <th rowSpan="2" className="p-2 font-bold border-r border-slate-700 text-center w-16 bg-purple-900 leading-tight text-[10px]">SAS</th>
                  <th rowSpan="2" className="p-2 font-bold text-center w-16 bg-emerald-900 leading-tight text-[10px]">Akhir</th>
                </tr>
                <tr className="bg-slate-50 text-slate-500 text-[10px] text-center border-b border-slate-200">
                  {sNums.map(n=><th key={n} className="p-1.5 font-bold border-r border-slate-200 w-12">S{n}</th>)}
                </tr>
              </thead>
              <tbody>
                {students.map((s,idx)=>{
                  const g = kelasGrades.find(gd=>gd.siswaId===s.id)||{};
                  const final = hitungNilaiAkhir(g);
                  const isRendah = final!==null && final<70;
                  return (
                    <tr key={s.id} className="border-b border-slate-50 hover:bg-slate-50 transition">
                      <td className="p-1.5 text-center font-bold text-slate-400 text-xs border-r border-slate-100">{idx+1}</td>
                      <td className="p-1.5 font-bold text-slate-800 text-xs border-r border-slate-100 truncate max-w-[160px]">{s.nama}</td>
                      {sNums.map(n=>(
                        <td key={n} className="p-1 border-r border-slate-100">
                          <input type="number" min="0" max="100" value={g[`s${n}`]||''} onChange={e=>handleGradeChange(s.id,`s${n}`,e.target.value)}
                            className="w-10 p-1 text-center bg-slate-50 border border-slate-200 rounded text-xs font-bold outline-none focus:ring-1 focus:ring-purple-500 focus:bg-white transition-all"/>
                        </td>
                      ))}
                      <td className="p-1 bg-purple-50/20">
                        <input type="number" min="0" max="100" value={g.sas||''} onChange={e=>handleGradeChange(s.id,'sas',e.target.value)}
                          className="w-12 mx-auto block p-1 text-center bg-white border border-purple-200 rounded text-xs font-black text-purple-800 outline-none focus:ring-1 focus:ring-purple-500 transition-all"/>
                      </td>
                      <td className="p-1.5 text-center bg-emerald-50/20 font-black">
                        {final!==null ? (
                          <span className={`text-xs px-1.5 py-0.5 rounded border block w-10 mx-auto ${isRendah?'bg-rose-100 text-rose-700 border-rose-200':'bg-emerald-100 text-emerald-700 border-emerald-200'}`}>{final}</span>
                        ) : <span className="text-slate-300 text-xs">—</span>}
                      </td>
                    </tr>
                  );
                })}
                {!students.length&&<tr><td colSpan={jumlahS+4} className="p-6 text-center text-slate-400 text-xs">Belum ada data siswa.</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-100">
            <p className="text-[10px] text-slate-400">* S=Sumatif Lingkup Materi · SAS=Sumatif Akhir Semester · Nilai Akhir = S({bobotS}%) + SAS({bobotSAS}%); jika hanya S atau hanya SAS terisi = 100% yang terisi</p>
          </div>
        </div>
      )}

      {/* ── TAB NILAI TP ── */}
      {activeTab==='formatif' && (
        <NilaiTPPanel students={students} tpList={tpList}
          getRecord={(siswaId)=>kelasFormatif.find(g=>g.siswaId===siswaId)}
          nilaiSettings={nilaiSettings} onChangeSettings={saveNilaiSettings}
          onSetValues={handleNilaiTPBatch} onOpenKelola={()=>setShowTpModal(true)}
          showToast={showToast} mapelLabel={`${mapelGuru} – ${kelasAktif}`} kktpMax={getIv(mapelGuru)[1]} tpNilaiAktif={tpNilaiAktif}
          cbt={{ dbId: ctx.dbId, kelasLabel: kelasAktif, semester: ctx.activeSemester, mapelDefault: mapelGuru, onSaveTpList: handleSaveTpList }} />
      )}

      {/* ── TAB KOKURIKULER ── */}
      {activeTab==='kokurikuler' && (
        <KokurikulerSection students={students} ctx={ctx} showToast={showToast} />
      )}

      {/* ── MODAL KELOLA TP ── */}
      {showTpModal && (
        <KelolaTPModal title={`${mapelGuru} · ${kelasAktif}`} tpList={tpList} onSaveList={handleSaveTpList}
          onClose={()=>setShowTpModal(false)} showToast={showToast} />
      )}
    </div>
  );
};

// ==========================================
// 5. SETTINGS COMPONENT
// ==========================================
const SettingsSection = ({ settings, profile, ctx, showToast }) => {
  // Identitas sekolah, kepala sekolah, nama guru & NIP kini diatur di menu Admin.
  // Di sini hanya: foto profil, password, dan saklar Nilai TP.
  const [password, setPassword] = useState(settings.password || '');
  const [foto, setFoto] = useState(profile.foto || '');
  const [tpAktif, setTpAktif] = useState(!!settings.tpNilaiAktif);
  React.useEffect(() => { setPassword(settings.password || ''); setTpAktif(!!settings.tpNilaiAktif); }, [settings.password, settings.tpNilaiAktif]);
  React.useEffect(() => { setFoto(profile.foto || ''); }, [profile.foto]);

  const profileDocId = `profile_${ctx.activeTahun.replace('/', '_')}`;

  const handleSave = async () => {
    if (!password.trim()) return showToast('Password tidak boleh kosong', 'error');
    try {
      await setDoc(doc(db, 'users', ctx.dbId, 'data', 'settings'), { password }, { merge: true });
      await setDoc(doc(db, 'users', ctx.dbId, 'data', profileDocId), { foto }, { merge: true });
      showToast('Pengaturan berhasil disimpan');
    } catch (err) { showToast('Gagal menyimpan pengaturan', 'error'); }
  };

  const handlePhotoUpload = (e) => {
    const file = e.target.files[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => setFoto(reader.result);
      reader.readAsDataURL(file);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-10 animate-fade-in">
      <div className="rounded-2xl p-3 md:p-4" style={{background:'linear-gradient(135deg,#5b21b6 0%,#6d28d9 55%,#4338ca 100%)'}}>
        <h2 className="text-base font-black text-white">Pengaturan</h2>
        <p className="text-purple-200 text-xs mt-0.5">Foto profil dan akses login <span className="bg-white/20 px-1.5 py-0.5 rounded ml-1 font-bold">{ctx.loggedInKelas}</span></p>
      </div>

      <div className="grid md:grid-cols-2 gap-6">
        <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-100 space-y-5">
          <div className="flex items-center gap-3 border-b border-slate-100 pb-3">
            <User className="text-purple-700" />
            <div>
              <h3 className="font-bold text-slate-800 text-lg">Foto Profil</h3>
              <p className="text-xs text-purple-600 font-bold bg-purple-50 px-2 py-0.5 rounded mt-0.5 w-fit">Tahun Ajaran {ctx.activeTahun}</p>
            </div>
          </div>
          <div className="flex flex-col items-center gap-3">
            <div className="w-24 h-24 rounded-full bg-slate-100 border-4 border-white shadow-lg overflow-hidden relative group">
              {foto ? (
                <img src={foto} alt="Foto profil" className="w-full h-full object-cover" />
              ) : (
                <User size={40} className="text-slate-300 absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2" />
              )}
              <label className="absolute inset-0 bg-black/50 flex items-center justify-center opacity-0 group-hover:opacity-100 cursor-pointer transition">
                <ImageIcon className="text-white" size={24} />
                <input type="file" accept="image/*" className="hidden" onChange={handlePhotoUpload} />
              </label>
            </div>
            <p className="text-xs text-slate-400 font-bold bg-slate-50 px-3 py-1 rounded-full border border-slate-100">Klik foto untuk mengubah</p>
          </div>
          <div className="text-xs bg-slate-50 border border-slate-100 rounded-xl p-3 space-y-1">
            <p className="text-slate-500">Nama: <b className="text-slate-800">{profile.nama || '-'}</b></p>
            <p className="text-slate-500">NIP: <b className="text-slate-800">{profile.nip || '-'}</b></p>
            <p className="text-[10px] text-slate-400 pt-1">Nama dan NIP guru diatur oleh Admin.</p>
          </div>
        </div>

        <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-100 space-y-5">
          <div className="flex items-center gap-3 border-b border-slate-100 pb-3">
            <Settings className="text-purple-700" />
            <h3 className="font-bold text-slate-800 text-lg">Keamanan</h3>
          </div>
          <div>
            <h4 className="font-bold text-slate-700 mb-3 text-sm flex items-center gap-2"><Lock size={16}/> Akses Login {ctx.loggedInKelas}</h4>
            <label className="block text-xs font-bold text-slate-500 mb-1">Password Baru</label>
            <input type="text" value={password} onChange={e => setPassword(e.target.value)} className="w-full bg-slate-50 border border-slate-200 p-3 rounded-xl font-medium outline-none focus:ring-2 focus:ring-purple-500 text-sm" />
            <p className="text-[10px] text-amber-600 mt-2 font-bold bg-amber-50 p-2 rounded-lg border border-amber-100">Simpan perubahan dan gunakan password ini untuk login berikutnya. Jika lupa, minta Admin mereset password.</p>
          </div>
        </div>
      </div>

      {/* Penilaian TP — opsi input nilai angka / CBT */}
      <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-100">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h3 className="font-bold text-slate-800">Nilai TP: input nilai angka &amp; CBT</h3>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              Bawaan: Nilai TP diisi dengan <b>mencentang TP tinggi dan TP rendah</b> tiap siswa. Aktifkan opsi ini bila Anda ingin memakai
              <b> nilai angka per TP</b> atau <b>menarik nilai dari CBT</b>. Setelah aktif, di menu Rekap Nilai → Nilai TP muncul pilihan mode Centang atau Input Nilai/CBT.
            </p>
          </div>
          <button type="button" role="switch" aria-checked={tpAktif}
            onClick={async () => {
              const v = !tpAktif;
              setTpAktif(v);
              try {
                await setDoc(doc(db, 'users', ctx.dbId, 'data', 'settings'), { tpNilaiAktif: v }, { merge: true });
                showToast(v ? 'Input nilai angka & CBT diaktifkan' : 'Kembali ke mode centang TP');
              } catch (err) { showToast('Gagal menyimpan pengaturan', 'error'); }
            }}
            className={`shrink-0 w-12 h-7 rounded-full transition relative ${tpAktif ? 'bg-purple-700' : 'bg-slate-300'}`}>
            <span className={`absolute top-0.5 w-6 h-6 bg-white rounded-full shadow transition-all ${tpAktif ? 'left-[22px]' : 'left-0.5'}`}></span>
          </button>
        </div>
      </div>

      <div className="flex justify-end">
        <button onClick={handleSave} className="bg-purple-700 text-white px-8 py-3.5 rounded-xl font-bold hover:bg-purple-800 transition shadow-lg shadow-purple-200 flex items-center gap-2">
          <Check size={20}/> Simpan Foto &amp; Password
        </button>
      </div>
    </div>
  );
};


// ==========================================
// BUKU INDUK — Rekap Nilai Akhir per Siswa (semua mapel, termasuk guru mapel)
// ==========================================
const BUKU_INDUK_MAPEL = [
  { key: 'PAI',                 label: 'Pendidikan Agama Islam dan Budi Pekerti', star: '*)',  external: 'db_guru_pai',            mapelEksternal: 'PAI' },
  { key: 'Pendidikan Pancasila', label: 'Pendidikan Pancasila' },
  { key: 'Bahasa Indonesia',     label: 'Bahasa Indonesia' },
  { key: 'Matematika',           label: 'Matematika' },
  { key: 'IPAS',                 label: 'Ilmu Pengetahuan Alam dan Sosial' },
  { key: 'PJOK',                 label: 'Pendidikan Jasmani Olahraga dan Kesehatan', external: 'db_guru_pjok', mapelEksternal: 'PJOK' },
  { key: 'Seni Budaya',          label: 'Seni dan Budaya', star: '**)' },
  { key: 'Bahasa Inggris',       label: 'Bahasa Inggris', external: 'db_guru_bahasa_inggris', mapelEksternal: 'Bahasa Inggris' },
  { key: 'Bahasa Madura',        label: 'Bahasa Madura' },
];

const BI_SEMESTER = [
  { key: 'Ganjil', no: '1', label: 'Semester 1 (Ganjil)' },
  { key: 'Genap',  no: '2', label: 'Semester 2 (Genap)' },
];

const BukuIndukSection = ({ students, grades, attendance, gradesTahun, attendanceTahun, ctx, showToast, profile, settings }) => {
  const [mapelGrades, setMapelGrades] = useState({});
  const [nilaiSettingsMap, setNilaiSettingsMap] = useState({});
  const [selectedSiswa, setSelectedSiswa] = useState(null);
  const [reviewSiswa, setReviewSiswa] = useState(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [tanggalBuku, setTanggalBuku] = useState(getTodayDate());

  // Nilai & absensi KEDUA semester pada tahun ajaran aktif (App hanya mengirim semester aktif lewat grades/attendance)
  const gradesSemua = gradesTahun || grades || [];
  const attendanceSemua = attendanceTahun || attendance || [];

  // Daftar mapel (dan nomor urut) rapor & Buku Induk mengikuti pengaturan "Mapel per Kelas" (Admin)
  const bukuIndukMapelList = React.useMemo(() => mapelBukuInduk(ctx.loggedInKelas), [ctx.loggedInKelas, mapelKelasSig(ctx.loggedInKelas)]);

  const EXTERNAL_DBIDS = ['db_guru_pai', 'db_guru_pjok', 'db_guru_bahasa_inggris'];
  const MAPEL_DBID_BY_KEY = { PAI: 'db_guru_pai', PJOK: 'db_guru_pjok', 'Bahasa Inggris': 'db_guru_bahasa_inggris' };

  // Ambil nilai dari guru mapel (PAI, PJOK, Bahasa Inggris) — HEMAT: hanya kelas & tahun ini, diambil sekali
  // saat menu dibuka (bukan memantau seluruh koleksi). Tombol "Muat ulang nilai mapel" untuk memperbarui.
  const [memuatMapel, setMemuatMapel] = useState(false);
  const muatNilaiMapel = React.useCallback(async () => {
    setMemuatMapel(true);
    try {
      const hasil = {};
      await Promise.all(EXTERNAL_DBIDS.map(async extDbId => {
        const snap = await getDocs(query(collection(db, 'users', extDbId, 'grades'), where('kelas', '==', ctx.loggedInKelas), where('tahun', '==', ctx.activeTahun)));
        hasil[extDbId] = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      }));
      setMapelGrades(hasil);
    } catch (err) { console.log('Gagal memuat nilai mapel:', err && err.message); }
    setMemuatMapel(false);
  }, [ctx.loggedInKelas, ctx.activeTahun]);
  useEffect(() => { muatNilaiMapel(); }, [muatNilaiMapel]);

  // Pengaturan bobot nilai (jumlahS, bobotS, bobotSAS) tiap mapel — terpisah per semester
  useEffect(() => {
    if (!ctx.dbId) return;
    const unsubs = [];
    bukuIndukMapelList.forEach(m => {
      BI_SEMESTER.forEach(sm => {
        const mapKey = `${m.key}__${sm.key}`;
        const onData = d => setNilaiSettingsMap(prev => ({ ...prev, [mapKey]: nsFromDoc(d) }));
        if (m.external) {
          const settingsKey = `${m.key.replace(/\s/g,'_')}_${ctx.loggedInKelas.replace(' ','_')}`;
          unsubs.push(subscribeSemDoc(MAPEL_DBID_BY_KEY[m.key], `nilaiSettings_mapel_${settingsKey}`, sm.key, onData));
        } else {
          unsubs.push(subscribeSemDoc(ctx.dbId, `nilaiSettings_${m.key.replace(/\s/g,'_')}`, sm.key, onData));
        }
      });
    });
    return () => unsubs.forEach(u => u());
  }, [ctx.dbId, ctx.loggedInKelas, bukuIndukMapelList]);

  // ===== Data tambahan: kokurikuler & ekstrakurikuler (kedua semester) =====
  const [temaKoku, setTemaKoku] = useState([]);
  const [nilaiKoku, setNilaiKoku] = useState([]);
  const [kegBersama, setKegBersama] = useState([]);
  const [ekstraSem, setEkstraSem] = useState({ Ganjil: { kegiatan: [], nilai: {} }, Genap: { kegiatan: [], nilai: {} } });
  const [cetakIdentitas, setCetakIdentitas] = useState(true);
  const [cetakRekap, setCetakRekap] = useState(true);
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    if (!ctx.dbId) return;
    const u1 = onSnapshot(doc(db, 'users', ctx.dbId, 'data', 'kokurikuler_tema'), snap => setTemaKoku(snap.exists() ? (snap.data().list || []) : []));
    const u2 = onSnapshot(doc(db, 'users', ctx.dbId, 'data', 'kokurikuler_nilai'), snap => setNilaiKoku(snap.exists() ? (snap.data().list || []) : []));
    const u3 = onSnapshot(doc(db, 'users', ctx.dbId, 'data', EKSTRA_KEG_DOC), snap => setKegBersama(snap.exists() ? (snap.data().list || []) : []));
    const us = BI_SEMESTER.map(sm => onSnapshot(doc(db, 'users', ctx.dbId, 'data', ekstraDocKeySem(ctx.activeTahun, sm.key)), snap => {
      const dt = snap.exists() ? snap.data() : {};
      setEkstraSem(prev => ({ ...prev, [sm.key]: { kegiatan: dt.kegiatan || [], nilai: dt.nilai || {} } }));
    }));
    return () => { u1(); u2(); u3(); us.forEach(u => u()); };
  }, [ctx.dbId, ctx.activeTahun]);

  // Gabungkan nilai guru kelas (kedua semester) + nilai dari guru mapel (kelas & tahun ini)
  const allGrades = React.useMemo(() => {
    const eksternal = EXTERNAL_DBIDS.flatMap(extDbId =>
      (mapelGrades[extDbId] || []).filter(g => g.kelas === ctx.loggedInKelas && g.tahun === ctx.activeTahun)
    );
    return [...gradesSemua, ...eksternal];
  }, [gradesSemua, mapelGrades, ctx.loggedInKelas, ctx.activeTahun]);

  const getNilaiAkhir = (siswaId, mapelKey, sem) => {
    const rec = allGrades.find(g => (g.siswaId === siswaId || g.id === siswaId) && g.mapel === mapelKey && g.semester === sem);
    if (!rec) return null;
    const ns = nilaiSettingsMap[`${mapelKey}__${sem}`] || NS_DEFAULT;
    return hitungNilaiAkhirNS(rec, ns);
  };

  const getAbsensiRecap = (siswaId, sem) => {
    const recs = attendanceSemua.filter(a => a.siswaId === siswaId && a.semester === sem);
    return {
      sakit: recs.filter(a => a.status === 'Sakit').length,
      izin:  recs.filter(a => a.status === 'Izin').length,
      alpha: recs.filter(a => a.status === 'Alpha').length,
    };
  };

  const hasFootnotes = bukuIndukMapelList.some(m => m.star);
  const nilaiTxt = (n) => (n !== null && n !== undefined ? String(Math.round(n)) : '-');

  // Rata-rata & peringkat memakai semester yang sedang aktif
  const getRataRata = (siswaId) => {
    const vals = bukuIndukMapelList.map(m => getNilaiAkhir(siswaId, m.key, ctx.activeSemester)).filter(v => v !== null);
    if (!vals.length) return null;
    return vals.reduce((a, b) => a + b, 0) / vals.length;
  };
  const rankingMap = React.useMemo(() => {
    const withAvg = (students || [])
      .map(s => ({ id: s.id, avg: getRataRata(s.id) }))
      .filter(s => s.avg !== null)
      .sort((a, b) => b.avg - a.avg);
    const map = {};
    withAvg.forEach((s, i) => { map[s.id] = i + 1; });
    return map;
  }, [students, allGrades, nilaiSettingsMap, ctx.activeSemester]);

  const filteredStudents = (students || [])
    .filter(s => s.nama.toLowerCase().includes(searchTerm.toLowerCase()))
    .map(s => ({ ...s, _rank: rankingMap[s.id] || null, _avg: getRataRata(s.id) }))
    .sort((a, b) => a.nama.localeCompare(b.nama));

  // ===== Kokurikuler & ekstrakurikuler (otomatis dari Rekap Nilai) — per semester =====
  const getKokurikulerList = (siswa, sem) => nilaiKoku
    .filter(n => n.siswaId === siswa.id && (!n.tahun || n.tahun === ctx.activeTahun) && (!n.semester || n.semester === sem))
    .map(n => {
      const tema = temaKoku.find(t => t.id === n.temaId);
      if (!tema) return null;
      return generateDeskripsiKokurikuler(siswa.nama, tema.nama, tema.dpl || [], n.penilaian || {}) || null;
    })
    .filter(Boolean);

  const getEkstraList = (siswa, sem) => {
    const dt = ekstraSem[sem] || { kegiatan: [], nilai: {} };
    return resolveEkstraKegiatan(kegBersama, dt.kegiatan)
      .map(k => ({ k, v: dt.nilai[`${siswa.id}__${k.id}`] }))
      .filter(x => x.v && x.v.predikat)
      .map(({ k, v }) => ({ nama: k.nama, predikat: v.predikat, ket: v.keterangan || ekstraKeteranganDefault(siswa.nama, k.nama, v.predikat) }));
  };

  // ===== Keputusan semester 2 (dropdown manual di halaman detail siswa) =====
  const kelasNo = parseInt((ctx.loggedInKelas || '').replace(/\D/g, ''), 10) || 0;
  const isKelasAkhir = kelasNo === 6;
  const isGenap = ctx.activeSemester === 'Genap';
  const keputusanKey = (ctx.activeTahun || '').replace(/[^a-zA-Z0-9]/g, '_');
  const getKeputusan = (s) => (s && s.keputusan && s.keputusan[keputusanKey]) || '';
  const keputusanOptions = isKelasAkhir
    ? [{ v: 'lulus', t: 'Lulus' }, { v: 'tidak_lulus', t: 'Tidak Lulus' }]
    : [{ v: 'naik', t: `Naik ke Kelas ${kelasNo + 1}` }, { v: 'tinggal', t: `Tinggal di Kelas ${kelasNo}` }];
  const keputusanText = (val) => (keputusanOptions.find(o => o.v === val) || {}).t || '';
  const handleKeputusan = async (s, val) => {
    try {
      await setDoc(doc(db, 'users', ctx.dbId, 'students', s.id), { keputusan: { [keputusanKey]: val } }, { merge: true });
      showToast('Keputusan semester 2 disimpan');
    } catch (err) { showToast('Gagal menyimpan keputusan', 'error'); }
  };
  const siswaAktif = selectedSiswa ? (students.find(s => s.id === selectedSiswa.id) || selectedSiswa) : null;

  // ===== RAPOR (format e-rapor Dapodik) =====
  // KKTP tiap mapel (mapel eksternal memakai pengaturan guru mapelnya)
  const kktpSelf = useKktpIntervals(ctx.dbId);
  const kktpPAI = useKktpIntervals('db_guru_pai');
  const kktpPJOK = useKktpIntervals('db_guru_pjok');
  const kktpING = useKktpIntervals('db_guru_bahasa_inggris');
  const kktpMaxOf = (m) => {
    const h = m.external === 'db_guru_pai' ? kktpPAI : m.external === 'db_guru_pjok' ? kktpPJOK : m.external === 'db_guru_bahasa_inggris' ? kktpING : kktpSelf;
    return h.getIv(m.key)[1];
  };
  // Daftar TP tiap mapel pada semester yang sedang aktif
  const [tpMapAktif, setTpMapAktif] = useState({});
  useEffect(() => {
    if (!ctx.dbId) return;
    const unsubs = bukuIndukMapelList.map(m => {
      const keyBase = m.key.replace(/\s/g, '_');
      const onData = d => setTpMapAktif(prev => ({ ...prev, [m.key]: d ? (d.list || []) : [] }));
      return m.external
        ? subscribeSemDoc(MAPEL_DBID_BY_KEY[m.key], `tpSettings_mapel_${keyBase}_${ctx.loggedInKelas.replace(' ', '_')}`, ctx.activeSemester, onData)
        : subscribeSemDoc(ctx.dbId, `tpSettings_${keyBase}`, ctx.activeSemester, onData);
    });
    return () => unsubs.forEach(u => u());
  }, [ctx.dbId, ctx.loggedInKelas, ctx.activeSemester, bukuIndukMapelList]);

  // Capaian kompetensi per mapel = deskripsi TP (mode Centang atau Nilai, mengikuti pilihan guru mapel)
  const getCapaianTP = (siswaId, m) => {
    const tpList = tpMapAktif[m.key] || [];
    if (!tpList.length) return '';
    const fKey = m.external ? `__formatif__mapel__${m.key}` : `__formatif__${m.key}`;
    const rec = allGrades.find(g => g.siswaId === siswaId && g.mapel === fKey && g.semester === ctx.activeSemester);
    if (!rec) return '';
    const modeSet = (nilaiSettingsMap[`${m.key}__${ctx.activeSemester}`] || {}).modeTP;
    const adaCentang = tpList.some(tp => rec[`tpc_${tp.id}`]);
    const adaAngka = tpList.some(tp => parseNilaiTP(rec[`tp_${tp.id}`]) !== null);
    const mode = modeSet || (adaCentang ? 'centang' : adaAngka ? 'nilai' : null);
    if (!mode) return '';
    const baris = mode === 'nilai' ? generateDeskripsiTP(tpList, rec, kktpMaxOf(m)) : generateDeskripsiCentang(tpList, rec);
    return baris.map(b => b.teks).join('\n');
  };

  // Kokurikuler format rapor
  const getKokurikulerRapor = (siswa) => {
    const lvl = { Berkembang: 1, Cakap: 2, Mahir: 3 };
    const paragraf = [];
    nilaiKoku
      .filter(n => n.siswaId === siswa.id && (!n.tahun || n.tahun === ctx.activeTahun) && (!n.semester || n.semester === ctx.activeSemester))
      .forEach(n => {
        const tema = temaKoku.find(t => t.id === n.temaId);
        if (!tema) return;
        const pen = n.penilaian || {};
        let sum = 0, cnt = 0; const kal = [];
        (tema.dpl || []).forEach(({ dimensi, subDimensi }) => {
          const grup = { Mahir: [], Cakap: [], Berkembang: [] };
          (subDimensi || []).forEach(sd => { const v = pen[`${dimensi}||${sd}`]; if (grup[v]) { grup[v].push(String(sd).toLowerCase()); sum += lvl[v]; cnt++; } });
          const seg = ['Mahir', 'Cakap', 'Berkembang'].filter(k => grup[k].length).map(k => `${k.toLowerCase()} dalam subdimensi ${grup[k].join(', ')}`);
          if (seg.length) kal.push(`Pada dimensi ${String(dimensi).toLowerCase()}, ananda ${seg.join('; ')}.`);
        });
        if (!cnt) return;
        const avg = sum / cnt;
        const pred = avg < 1.5 ? 'cukup baik' : avg < 2.5 ? 'baik' : 'sangat baik';
        paragraf.push([`Pada semester ini, ananda menunjukkan capaian yang ${pred} dalam penguatan profil lulusan, yang ditunjukkan melalui kegiatan kokurikuler ${tema.nama}.`, ...kal].join('\n'));
      });
    return paragraf.join('\n');
  };

  // Catatan wali kelas (per siswa, per semester)
  const catatanKey = `${keputusanKey}_${ctx.activeSemester}`;
  const getCatatan = (s) => (s && s.catatanWali && s.catatanWali[catatanKey]) || '';
  const simpanCatatan = async (s, teks) => {
    try { await setDoc(doc(db, 'users', ctx.dbId, 'students', s.id), { catatanWali: { [catatanKey]: teks } }, { merge: true }); }
    catch (err) { showToast('Gagal menyimpan catatan', 'error'); }
  };
  const [dialogCetak, setDialogCetak] = useState(null);
  const [pilihIdn, setPilihIdn] = useState(false);
  const [pilihRek, setPilihRek] = useState(true);
  const mintaCetak = (list) => { setPilihIdn(false); setPilihRek(true); setDialogCetak({ list }); };
  const [catatanDraft, setCatatanDraft] = useState('');
  const [showCatatan, setShowCatatan] = useState(false);
  const [catatanMassal, setCatatanMassal] = useState({});
  const [tanggalRapor, setTanggalRapor] = useState(getTodayDate());
  const [printingRapor, setPrintingRapor] = useState(false);
  useEffect(() => { setCatatanDraft(siswaAktif ? getCatatan(siswaAktif) : ''); }, [selectedSiswa && selectedSiswa.id, catatanKey]);

  // ===== PDF RAPOR (Ganjil / Genap / Genap kelas akhir) =====
  const handleCetakRapor = async (list) => {
    if (!list.length) return showToast('Belum ada data siswa', 'error');
    try {
      setPrintingRapor(true);
      showToast('Menyiapkan PDF Rapor...', 'success');
      const JsPDF = await loadJsPDF();
      await loadAutoTable();
      const pdf = new JsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const W = 210, ML = 20;
      const namaSekolah = (settings?.namaSekolah || 'SD NEGERI').toUpperCase();
      const alamat = settings?.alamat || '-';
      const kota = settings?.kotaTandatangan || '';
      const tglRapor = fmtTglIndo(tanggalRapor);
      const namaGuru = profile?.nama || '-';
      const nipGuru = profile?.nip || '-';
      const namaKepsek = profile?.namaKepalaSekolah || settings?.namaKepsek || '-';
      const nipKepsek = profile?.nipKepalaSekolah || '-';
      const fase = kelasNo <= 2 ? 'A' : kelasNo <= 4 ? 'B' : 'C';
      const semNo = ctx.activeSemester === 'Ganjil' ? '1' : '2';
      const roman = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
      const labelRapor = (m) => (m.key === 'PJOK' ? 'Pendidikan Jasmani, Olahraga, dan Kesehatan' : m.label);

      const drawHead = (s) => {
        pdf.setTextColor(0, 0, 0); pdf.setFontSize(9); pdf.setFont('helvetica', 'normal');
        const L = [['Nama Murid', s.nama.toUpperCase()], ['NIS/NISN', `${s.nis || '-'} / ${s.nisn || '-'}`], ['Sekolah', namaSekolah], ['Alamat', alamat]];
        const R = [['Kelas', ctx.loggedInKelas], ['Fase', fase], ['Semester', semNo], ['Tahun Ajaran', ctx.activeTahun]];
        let yy = 22;
        for (let i = 0; i < 4; i++) {
          pdf.text(L[i][0], ML, yy); pdf.text(':', 52, yy); pdf.text(pdf.splitTextToSize(String(L[i][1]), 68)[0] || '', 55, yy);
          pdf.text(R[i][0], 130, yy); pdf.text(':', 157, yy); pdf.text(String(R[i][1]), 160, yy);
          yy += 5.4;
        }
        pdf.setLineWidth(0.3); pdf.setDrawColor(0, 0, 0); pdf.line(ML, 43, W - ML, 43);
      };
      const common = {
        theme: 'grid', margin: { left: ML, right: ML, top: 48 },
        styles: { fontSize: 8.5, cellPadding: 2, lineColor: [0, 0, 0], lineWidth: 0.2, textColor: [0, 0, 0], valign: 'middle', overflow: 'linebreak' },
        headStyles: { fillColor: [255, 255, 255], textColor: [0, 0, 0], fontStyle: 'bold', halign: 'center', lineColor: [0, 0, 0], lineWidth: 0.2 },
      };
      const namaTTD = (cx, nama, nip, yy) => {
        pdf.setFont('helvetica', 'bold'); pdf.setFontSize(9);
        pdf.text(nama, cx, yy, { align: 'center' });
        const w = pdf.getTextWidth(nama);
        pdf.setLineWidth(0.25); pdf.line(cx - w / 2, yy + 0.8, cx + w / 2, yy + 0.8);
        pdf.setFont('helvetica', 'normal'); pdf.text(`NIP.  ${nip}`, cx, yy + 4.5, { align: 'center' });
      };
      const garisTitik = (x1, x2, yy) => {
        pdf.setLineDashPattern([0.3, 0.9], 0); pdf.setLineWidth(0.25); pdf.line(x1, yy, x2, yy); pdf.setLineDashPattern([], 0);
      };

      let first = true;
      for (const s of list) {
        if (!first) pdf.addPage();
        first = false;
        const startPage = pdf.getNumberOfPages();

        // ---------- HALAMAN 1: Laporan Hasil Belajar ----------
        drawHead(s);
        pdf.setFont('helvetica', 'bold'); pdf.setFontSize(11); pdf.setTextColor(0, 0, 0);
        pdf.text('LAPORAN HASIL BELAJAR', W / 2, 50, { align: 'center' });
        const body = [];
        let no = 0;
        bukuIndukMapelList.forEach(m => {
          const nilai = getNilaiAkhir(s.id, m.key, ctx.activeSemester);
          if (m.key === 'Koding dan Kecerdasan Artifisial' && nilai === null) return;
          no++;
          body.push([no, labelRapor(m), nilai !== null ? String(nilai) : '-', getCapaianTP(s.id, m)]);
        });
        pdf.autoTable({
          ...common, startY: 55,
          styles: { ...common.styles, fontSize: 8, cellPadding: 1.6 },
          head: [['No', 'Mata Pelajaran', 'Nilai Akhir', 'Capaian Kompetensi']], body,
          headStyles: { ...common.headStyles, fillColor: [239, 239, 239] },
          columnStyles: { 0: { cellWidth: 10, halign: 'center' }, 1: { cellWidth: 40 }, 2: { cellWidth: 20, halign: 'center' }, 3: { cellWidth: 'auto', halign: 'left' } },
          didDrawPage: () => { if (pdf.internal.getCurrentPageInfo().pageNumber > startPage) drawHead(s); },
        });

        // ---------- HALAMAN 2: Kokurikuler, Ekstrakurikuler, Ketidakhadiran, Catatan, Tanda tangan ----------
        pdf.addPage();
        drawHead(s);
        let y = 48;
        pdf.autoTable({ ...common, startY: y, head: [['Kokurikuler']], body: [[getKokurikulerRapor(s)]], bodyStyles: { valign: 'top', fontSize: 8 } });
        y = pdf.lastAutoTable.finalY + 5;

        const ek = getEkstraList(s, ctx.activeSemester);
        pdf.autoTable({
          ...common, startY: y, head: [['No', 'Ekstrakurikuler', 'Keterangan']],
          body: ek.length ? ek.map((e, i) => [i + 1, e.nama, e.ket]) : [[1, '', ''], [2, '', '']],
          columnStyles: { 0: { cellWidth: 10, halign: 'center' }, 1: { cellWidth: 50 }, 2: { cellWidth: 'auto' } },
        });
        y = pdf.lastAutoTable.finalY + 5;

        const ab = getAbsensiRecap(s.id, ctx.activeSemester);
        pdf.autoTable({
          ...common, startY: y, margin: { ...common.margin, right: W - ML - 52 },
          head: [[{ content: 'Ketidakhadiran', colSpan: 3 }]],
          body: [['Sakit', `:  ${ab.sakit}`, 'hari'], ['Izin', `:  ${ab.izin}`, 'hari'], ['Tanpa Keterangan', `:  ${ab.alpha}`, 'hari']],
          styles: { ...common.styles, fontSize: 8, cellPadding: 1.8 },
          columnStyles: { 0: { cellWidth: 30 }, 1: { cellWidth: 11 }, 2: { cellWidth: 11 } },
        });
        const yKiri = pdf.lastAutoTable.finalY;
        pdf.autoTable({
          ...common, startY: y, margin: { ...common.margin, left: ML + 57 },
          head: [['Catatan Wali Kelas']], body: [[getCatatan(s)]], bodyStyles: { valign: 'top', fontSize: 8 },
        });
        y = Math.max(yKiri, pdf.lastAutoTable.finalY) + 5;

        if (isGenap) {
          const kep = getKeputusan(s);
          const teks = isKelasAkhir
            ? `Keterangan Kelulusan :  ${kep === 'lulus' ? 'Lulus' : kep === 'tidak_lulus' ? 'Tidak Lulus' : '......'}`
            : `Keterangan Kenaikan Kelas :  ${kep === 'naik' ? `Naik ke kelas ${roman[kelasNo + 1] || ''}` : kep === 'tinggal' ? `Tinggal di kelas ${roman[kelasNo] || ''}` : '......'}`;
          pdf.autoTable({ ...common, startY: y, body: [[{ content: teks, styles: { halign: 'center', fontStyle: 'bold' } }]] });
          y = pdf.lastAutoTable.finalY + 5;
        }
        pdf.autoTable({ ...common, startY: y, head: [['Tanggapan Orang Tua/Wali Murid']], body: [[{ content: '', styles: { minCellHeight: 28 } }]] });
        y = pdf.lastAutoTable.finalY + 8;

        if (y > (isGenap ? 200 : 238)) { pdf.addPage(); drawHead(s); y = 52; }
        pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9); pdf.setTextColor(0, 0, 0);
        pdf.text(`${kota ? kota + ', ' : ''}${tglRapor}`, W - ML + 0, y, { align: 'right' });
        y += 4.5;
        if (!isGenap) {
          // Ganjil: Orang Tua | Kepala Sekolah | Wali Kelas dalam satu baris
          pdf.text('Orang Tua Murid', 21, y);
          pdf.text('Kepala Sekolah', 105, y, { align: 'center' });
          pdf.text('Wali Kelas', 162, y, { align: 'center' });
          y += 22;
          garisTitik(ML, 53, y);
          namaTTD(105, namaKepsek, nipKepsek, y);
          namaTTD(162, namaGuru, nipGuru, y);
        } else {
          // Genap: Orang Tua | Wali Kelas, lalu Kepala Sekolah di tengah bawah
          pdf.text('Orang Tua Murid', 21, y);
          pdf.text('Wali Kelas', 162, y, { align: 'center' });
          y += 22;
          garisTitik(ML, 53, y);
          namaTTD(162, namaGuru, nipGuru, y);
          y += 16;
          pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9);
          pdf.text('Kepala Sekolah', 105, y, { align: 'center' });
          y += 22;
          namaTTD(105, namaKepsek, nipKepsek, y);
        }

        // ---------- Footer tiap halaman ----------
        const endPage = pdf.getNumberOfPages();
        for (let p = startPage; p <= endPage; p++) {
          pdf.setPage(p);
          pdf.setDrawColor(0, 0, 0); pdf.setLineWidth(0.2); pdf.line(ML, 284, W - ML, 284);
          pdf.setFont('courier', 'bolditalic'); pdf.setFontSize(7.5); pdf.setTextColor(0, 0, 0);
          pdf.text(`${ctx.loggedInKelas}  | ${s.nama.toUpperCase()} | ${s.nis || '-'}`, ML, 289);
          pdf.text(`Halaman  : ${p - startPage + 1}`, W - ML, 289, { align: 'right' });
        }
      }
      const tahunFile = ctx.activeTahun.replace('/', '_');
      if (list.length === 1) {
        pdf.save(`Rapor_${list[0].nama.replace(/ /g, '_')}_${ctx.activeSemester}_${tahunFile}.pdf`);
        showToast(`✅ Rapor ${list[0].nama} berhasil diunduh!`, 'success');
      } else {
        pdf.save(`Rapor_${ctx.loggedInKelas.replace(' ', '_')}_${ctx.activeSemester}_${tahunFile}.pdf`);
        showToast(`✅ Rapor ${list.length} siswa berhasil diunduh!`, 'success');
      }
    } catch (error) {
      console.error(error);
      showToast('Gagal membuat PDF Rapor', 'error');
    }
    setPrintingRapor(false);
  };

  // ===== PDF =====
  const handleCetak = async (list, opts) => {
    const idnOn = opts ? opts.identitas : cetakIdentitas;
    const rekOn = opts ? opts.rekap : cetakRekap;
    if (!isGenap) return showToast('Cetak PDF Buku Induk hanya tersedia di semester Genap', 'error');
    if (!idnOn && !rekOn) return showToast('Pilih minimal satu bagian untuk dicetak', 'error');
    if (!list.length) return showToast('Belum ada data siswa', 'error');
    try {
      setPrinting(true);
      showToast('Menyiapkan PDF Buku Induk...', 'success');
      const JsPDF = await loadJsPDF();
      await loadAutoTable();
      const pdf = new JsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const W = 210, M = 15, BOTTOM = 284;
      const namaSekolah = settings?.namaSekolah || 'SD NEGERI';
      const kota = settings?.kotaTandatangan || '';
      const tglCetak = fmtTglIndo(tanggalBuku);
      const namaGuru = profile?.nama || '-';
      const nipGuru = profile?.nip || '-';
      const namaKepsek = profile?.namaKepalaSekolah || settings?.namaKepsek || '-';
      const nipKepsek = profile?.nipKepalaSekolah || '-';
      const dots = (x1, x2, y) => {
        pdf.setLineDashPattern([0.3, 0.9], 0); pdf.setLineWidth(0.2); pdf.setDrawColor(90, 90, 90);
        pdf.line(x1, y, x2, y); pdf.setLineDashPattern([], 0);
      };

      const drawFoto = (dataUrl, x, y, label) => {
        pdf.setDrawColor(80, 80, 80); pdf.setLineWidth(0.3); pdf.setLineDashPattern([], 0);
        pdf.rect(x, y, 30, 40);
        let ok = false;
        if (dataUrl) { try { pdf.addImage(dataUrl, 'JPEG', x, y, 30, 40); ok = true; } catch (e) {} }
        if (!ok) {
          pdf.setFont('helvetica', 'normal'); pdf.setFontSize(8); pdf.setTextColor(110, 110, 110);
          pdf.text('Pas Foto', x + 15, y + 18, { align: 'center' });
          pdf.text('3 x 4 cm', x + 15, y + 22, { align: 'center' });
        }
        pdf.setFontSize(7.5); pdf.setTextColor(60, 60, 60);
        pdf.text(label, x + 15, y + 44, { align: 'center' });
        pdf.setTextColor(0, 0, 0);
      };

      // ---------- HALAMAN IDENTITAS (A–D) ----------
      const drawIdentitas = (s) => {
        const f = siswaToForm(s);
        let y = M + 4;
        pdf.setFontSize(12); pdf.setFont('helvetica', 'bold'); pdf.setTextColor(0, 0, 0);
        pdf.text('BUKU INDUK PESERTA DIDIK SEKOLAH DASAR', W / 2, y, { align: 'center' }); y += 5.5;
        pdf.text('KURIKULUM MERDEKA', W / 2, y, { align: 'center' }); y += 7;
        pdf.setTextColor(0, 0, 0);

        // Blok satuan pendidikan
        const lblW = 38; const c2x = 122;
        pdf.setFontSize(8.5);
        const pair = (l1, v1, l2, v2, wide) => {
          const maxW = (wide ? W - M : c2x - 4) - (M + lblW + 3);
          const lines1 = pdf.splitTextToSize(String(v1 || ''), maxW);
          pdf.setFont('helvetica', 'bold'); pdf.text(l1, M, y); pdf.text(':', M + lblW, y);
          pdf.setFont('helvetica', 'normal');
          if (v1) pdf.text(lines1, M + lblW + 3, y); else dots(M + lblW + 3, M + lblW + 3 + Math.min(maxW, 60), y + 0.6);
          if (l2) {
            pdf.setFont('helvetica', 'bold'); pdf.text(l2, c2x, y); pdf.text(':', c2x + 22, y);
            pdf.setFont('helvetica', 'normal'); pdf.text(String(v2 || ''), c2x + 25, y);
          }
          y += 4.4 * Math.max(1, v1 ? lines1.length : 1);
        };
        pair('Nama Satuan Pendidikan', namaSekolah, 'Nomor Induk', f.nis);
        pair('NPSN', settings?.npsn || '', 'NISN', f.nisn);
        pair('Alamat Sekolah', settings?.alamat || '', '', '', true);
        y += 1.5;

        let narrowUntil = 0;
        const ensure = () => { if (y > BOTTOM - 4) { pdf.addPage(); y = M + 4; narrowUntil = 0; } };
        const LBL = M, COL = M + 74, VAL = M + 76.5;
        const sec = (title) => {
          ensure();
          pdf.setFillColor(239, 239, 239); pdf.rect(M, y - 3.6, W - 2 * M, 5, 'F');
          pdf.setFont('helvetica', 'bold'); pdf.setFontSize(9); pdf.setTextColor(0, 0, 0);
          pdf.text(title, M + 1.5, y); pdf.setTextColor(0, 0, 0); y += 5.8;
        };
        const head = (label) => { ensure(); pdf.setFont('helvetica', 'normal'); pdf.setFontSize(8.5); pdf.text(label, LBL, y); y += 4.8; };
        const row = (label, val, sub) => {
          ensure();
          pdf.setFont('helvetica', 'normal'); pdf.setFontSize(8.5);
          pdf.text(label, LBL + (sub ? 5 : 0), y); pdf.text(':', COL, y);
          const rightEdge = y < narrowUntil ? (W - M - 30 - 3) : (W - M);
          if (val) {
            const lines = pdf.splitTextToSize(String(val), rightEdge - VAL);
            pdf.text(lines, VAL, y); y += 4.8 * lines.length;
          } else { dots(VAL, rightEdge, y + 0.6); y += 4.8; }
        };

        // A
        sec('A. KETERANGAN PESERTA DIDIK');
        drawFoto(f.fotoAwal, W - M - 30, y - 2, '(Awal Masuk)'); narrowUntil = y - 2 + 47;
        row('1. Nama Lengkap Peserta Didik', f.nama);
        row('2. Nama Panggilan', f.panggilan);
        row('3. NIK (Nomor Induk Kependudukan)', f.nik);
        row('4. Jenis Kelamin', f.jk === 'P' ? 'Perempuan' : 'Laki-laki');
        head('5. Kelahiran');
        row('a. Tempat', f.tempatLahir, true);
        row('b. Tanggal', fmtTglIndo(f.tglLahir), true);
        row('6. Agama', f.agama);
        row('7. Kewarganegaraan', f.kewarganegaraan);
        row('8. Anak ke- / Jumlah Saudara', `Anak ke- ${f.anakKe || '........'} dari ${f.jmlSaudara || '........'} bersaudara`);
        if (y < narrowUntil + 2) y = narrowUntil + 2;
        y += 1;
        // B
        sec('B. KETERANGAN TEMPAT TINGGAL');
        head('9. Alamat');
        row('a. Jalan', f.jalan, true);
        row('b. RT / RW', `RT ${f.rt || '..........'} / RW ${f.rw || '..........'}`, true);
        row('c. Dusun', f.dusun, true);
        row('d. Desa / Kelurahan', f.desa, true);
        row('e. Kecamatan', f.kecamatan, true);
        row('f. Kode Pos', f.kodePos, true);
        row('10. Tinggal Bersama', f.tinggalBersama === 'Lainnya' ? (f.tinggalLainnya || 'Lainnya') : f.tinggalBersama);
        y += 1;
        // C
        sec('C. KETERANGAN ORANG TUA / WALI PESERTA DIDIK');
        row('11. Nama Lengkap Ayah Kandung', f.namaAyah);
        row('12. Pendidikan Ayah', f.pendidikanAyah);
        row('13. Pekerjaan Ayah', f.pekerjaanAyah);
        row('14. Nama Lengkap Ibu Kandung', f.namaIbu);
        row('15. Pendidikan Ibu', f.pendidikanIbu);
        row('16. Pekerjaan Ibu', f.pekerjaanIbu);
        row('17. Nama Wali (jika tidak tinggal dg Ortu)', f.namaWali);
        row('18. Pekerjaan Wali', f.pekerjaanWali);
        row('19. Alamat Wali', f.alamatWali);
        y += 1;
        // D
        if (y + 62 > BOTTOM) { pdf.addPage(); y = M + 4; narrowUntil = 0; }
        sec('D. PERKEMBANGAN PENDIDIKAN & MUTASI / KELULUSAN');
        drawFoto(f.fotoLulus, W - M - 30, y - 2, '(Tamat / Lulus)'); narrowUntil = y - 2 + 47;
        row('20. Diterima di Sekolah Ini Tanggal', `${fmtTglIndo(f.tglDiterima) || '....................'}   di Kelas: ${f.diKelas || '........'}`);
        row('21. Asal Pendidikan (TK / PAUD / SD)', f.asalPendidikan);
        row('22. Nomor Surat Pindah (jika ada)', f.noSuratPindah);
        row('23. Tanggal Surat Pindah (jika ada)', fmtTglIndo(f.tglSuratPindah));
        head('24. Meninggalkan Sekolah (Pindah/Keluar)');
        row('a. Tanggal', fmtTglIndo(f.tglKeluar), true);
        row('b. Alasan', f.alasanKeluar, true);
        row('25. Tamat Belajar / Lulus Tanggal', fmtTglIndo(f.tglTamat));
        row('26. Tanggal Ijazah', fmtTglIndo(f.tglIjazah));
        row('27. Nomor Seri Ijazah', f.noIjazah);
        if (y < narrowUntil + 2) y = narrowUntil + 2;

        // Tanda tangan Kepala Sekolah
        if (y + 38 > BOTTOM + 6) { pdf.addPage(); y = M + 10; }
        y += 6;
        const sx = W - M - 45;
        pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9);
        pdf.text(`${kota ? kota + ', ' : ''}${tglCetak || '.................... 20....'}`, sx, y, { align: 'center' });
        pdf.text('Kepala Sekolah,', sx, y + 5, { align: 'center' });
        pdf.setFont('helvetica', 'bold');
        pdf.text(namaKepsek, sx, y + 26, { align: 'center' });
        const nw = pdf.getTextWidth(namaKepsek);
        pdf.setLineWidth(0.2); pdf.setDrawColor(0, 0, 0); pdf.line(sx - nw / 2, y + 27, sx + nw / 2, y + 27);
        pdf.setFont('helvetica', 'normal'); pdf.setFontSize(8.5);
        pdf.text(`NIP. ${nipKepsek}`, sx, y + 31.5, { align: 'center' });
      };

      // ---------- HALAMAN REKAP CAPAIAN BELAJAR (Semester 1 & 2 berdampingan) ----------
      const drawRekap = (s) => {
        const fase = kelasNo <= 2 ? 'A' : kelasNo <= 4 ? 'B' : 'C';
        let y = M + 2;
        pdf.setFont('helvetica', 'bold'); pdf.setFontSize(12); pdf.setTextColor(0, 0, 0);
        pdf.text('REKAPITULASI HASIL CAPAIAN BELAJAR PESERTA DIDIK', W / 2, y, { align: 'center' }); y += 5;
        pdf.setFontSize(9); pdf.setFont('helvetica', 'normal'); pdf.setTextColor(60, 60, 60);
        pdf.text('LAMPIRAN BUKU INDUK SEKOLAH DASAR — KURIKULUM MERDEKA', W / 2, y, { align: 'center' }); y += 3;
        pdf.setLineWidth(0.6); pdf.setDrawColor(0, 0, 0); pdf.line(M, y, W - M, y); y += 6;
        pdf.setTextColor(0, 0, 0); pdf.setFontSize(9);
        const info = (l, v, x, yy) => {
          pdf.setFont('helvetica', 'bold'); pdf.text(l, x, yy); pdf.text(':', x + 33, yy);
          pdf.setFont('helvetica', 'normal'); pdf.text(String(v), x + 36, yy);
        };
        info('Nama Peserta Didik', s.nama, M, y); info('Fase / Kelas', `Fase ${fase} / ${ctx.loggedInKelas}`, 115, y); y += 5;
        info('Nomor Induk / NISN', `${s.nis || '-'} / ${s.nisn || '-'}`, M, y); info('Tahun Pelajaran', ctx.activeTahun, 115, y); y += 7;

        const secTitle = (t) => {
          if (y > 258) { pdf.addPage(); y = M + 4; }
          pdf.setFont('helvetica', 'bold'); pdf.setFontSize(9.5); pdf.setTextColor(0, 0, 0);
          pdf.text(t, M, y); pdf.setTextColor(0, 0, 0); y += 2;
        };
        const subTitle = (t) => {
          if (y > 262) { pdf.addPage(); y = M + 4; }
          y += 3;
          pdf.setFont('helvetica', 'bolditalic'); pdf.setFontSize(8.5); pdf.setTextColor(60, 60, 60);
          pdf.text(t, M, y); pdf.setTextColor(0, 0, 0); y += 1;
        };
        const tbl = (head, body, colStyles, gap = 6) => {
          pdf.autoTable({
            startY: y, head: [head], body, theme: 'grid', margin: { left: M, right: M },
            styles: { fontSize: 8.3, cellPadding: 1.8, lineColor: [120, 120, 120], lineWidth: 0.2, textColor: [30, 30, 30], valign: 'top', overflow: 'linebreak' },
            headStyles: { fillColor: [239, 239, 239], textColor: [0, 0, 0], fontStyle: 'bold', halign: 'center', valign: 'middle' },
            columnStyles: colStyles,
          });
          y = pdf.lastAutoTable.finalY + gap;
        };

        // A. Nilai akhir — Semester 1 & 2 berdampingan
        secTitle('A. NILAI AKHIR MATA PELAJARAN');
        const bodyA = bukuIndukMapelList.map((m, i) => [
          i + 1, `${m.label}${m.star ? ' ' + m.star : ''}`,
          nilaiTxt(getNilaiAkhir(s.id, m.key, 'Ganjil')), nilaiTxt(getNilaiAkhir(s.id, m.key, 'Genap')),
        ]);
        tbl(['No', 'Mata Pelajaran', 'Semester 1 (Ganjil)', 'Semester 2 (Genap)'], bodyA,
          { 0: { cellWidth: 9, halign: 'center' }, 1: { cellWidth: 'auto' }, 2: { cellWidth: 38, halign: 'center' }, 3: { cellWidth: 38, halign: 'center' } });
        y -= 3;
        if (hasFootnotes) {
          pdf.setFont('helvetica', 'italic'); pdf.setFontSize(7.5); pdf.setTextColor(80, 80, 80);
          bukuIndukMapelList.filter(m => m.star).forEach(m => {
            const t = `${m.star} ${m.key === 'PAI' ? 'Diisi sesuai dengan agama yang dianut oleh peserta didik' : 'Memilih salah satu dari Seni Musik, Seni Rupa, Seni Tari, atau Seni Teater'}`;
            pdf.text(t, M, y); y += 3.6;
          });
          pdf.setTextColor(0, 0, 0);
        }
        y += 4;

        // B. Kokurikuler — per semester
        secTitle('B. KOKURIKULER');
        BI_SEMESTER.forEach(sm => {
          subTitle(sm.label);
          const koku = getKokurikulerList(s, sm.key);
          tbl(['No', 'Deskripsi Capaian'], koku.length ? koku.map((d, i) => [i + 1, d]) : [[1, '']],
            { 0: { cellWidth: 9, halign: 'center' }, 1: { cellWidth: 'auto' } }, 3);
        });
        y += 3;

        // C. Ekstrakurikuler — predikat Semester 1 & 2 berdampingan (tanpa deskripsi)
        secTitle('C. EKSTRAKURIKULER');
        const ekG = getEkstraList(s, 'Ganjil'), ekN = getEkstraList(s, 'Genap');
        const namaEks = [];
        [...ekG, ...ekN].forEach(e => { if (!namaEks.includes(e.nama)) namaEks.push(e.nama); });
        const bodyEks = namaEks.map((nm, i) => [i + 1, nm, (ekG.find(e => e.nama === nm) || {}).predikat || '-', (ekN.find(e => e.nama === nm) || {}).predikat || '-']);
        tbl(['No', 'Kegiatan Ekstrakurikuler', 'Semester 1 (Ganjil)', 'Semester 2 (Genap)'], bodyEks.length ? bodyEks : [[1, '', '', '']],
          { 0: { cellWidth: 9, halign: 'center' }, 1: { cellWidth: 'auto' }, 2: { cellWidth: 38, halign: 'center' }, 3: { cellWidth: 38, halign: 'center' } }, 6);
        y += 3;

        // D. Ketidakhadiran (berdampingan) & keputusan
        if (y > 215) { pdf.addPage(); y = M + 4; }
        secTitle('D. KETIDAKHADIRAN & KEPUTUSAN');
        y += 2;
        const abG = getAbsensiRecap(s.id, 'Ganjil'), abN = getAbsensiRecap(s.id, 'Genap');
        tbl(['Ketidakhadiran', 'Semester 1 (Ganjil)', 'Semester 2 (Genap)'], [
          ['Sakit (hari)', abG.sakit, abN.sakit],
          ['Izin (hari)', abG.izin, abN.izin],
          ['Tanpa Keterangan (hari)', abG.alpha, abN.alpha],
        ], { 0: { cellWidth: 'auto' }, 1: { cellWidth: 42, halign: 'center' }, 2: { cellWidth: 42, halign: 'center' } }, 4);
        if (y > 250) { pdf.addPage(); y = M + 4; }
        pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9);
        pdf.setFont('helvetica', 'bold'); pdf.text('Keputusan:', M, y); y += 5;
        pdf.setFont('helvetica', 'normal');
        const kep = isGenap ? getKeputusan(s) : '';
        pdf.text('Berdasarkan pencapaian seluruh kompetensi semester 1 dan 2, peserta didik ditetapkan:', M, y); y += 5;
        if (kep) {
          pdf.setFont('helvetica', 'bold'); pdf.setFontSize(10);
          pdf.text(keputusanText(kep).toUpperCase(), M + 6, y);
        } else {
          pdf.text(isKelasAkhir ? 'Lulus / Tidak Lulus *' : 'Naik ke Kelas ......... / Tinggal di Kelas .........', M + 6, y);
        }
        pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9); y += 8;

        // Tanda tangan
        if (y + 42 > BOTTOM + 8) { pdf.addPage(); y = M + 8; }
        const lx = M + 30, rx = W - M - 38;
        pdf.text(`${kota ? kota + ', ' : ''}${tglCetak || '.................... 20....'}`, rx, y, { align: 'center' });
        y += 5;
        pdf.text('Mengetahui,', lx, y, { align: 'center' });
        pdf.text(`Wali Kelas ${ctx.loggedInKelas.replace('Kelas ', '')},`, rx, y, { align: 'center' }); y += 5;
        pdf.text('Kepala Sekolah,', lx, y, { align: 'center' });
        const ny = y + 21;
        pdf.setFont('helvetica', 'bold');
        pdf.text(namaKepsek, lx, ny, { align: 'center' });
        pdf.text(namaGuru, rx, ny, { align: 'center' });
        pdf.setLineWidth(0.2); pdf.setDrawColor(0, 0, 0);
        const w1 = pdf.getTextWidth(namaKepsek), w2 = pdf.getTextWidth(namaGuru);
        pdf.line(lx - w1 / 2, ny + 1, lx + w1 / 2, ny + 1); pdf.line(rx - w2 / 2, ny + 1, rx + w2 / 2, ny + 1);
        pdf.setFont('helvetica', 'normal'); pdf.setFontSize(8.5);
        pdf.text(`NIP. ${nipKepsek}`, lx, ny + 5.5, { align: 'center' });
        pdf.text(`NIP. ${nipGuru}`, rx, ny + 5.5, { align: 'center' });
      };

      let first = true;
      for (const s of list) {
        if (idnOn) { if (!first) pdf.addPage(); first = false; drawIdentitas(s); }
        if (rekOn) { if (!first) pdf.addPage(); first = false; drawRekap(s); }
      }
      const tahunFile = ctx.activeTahun.replace('/', '_');
      if (list.length === 1) {
        pdf.save(`Buku_Induk_${list[0].nama.replace(/ /g, '_')}_${ctx.activeSemester}_${tahunFile}.pdf`);
        showToast(`✅ Buku Induk ${list[0].nama} berhasil diunduh!`, 'success');
      } else {
        pdf.save(`Buku_Induk_${ctx.loggedInKelas.replace(' ', '_')}_${ctx.activeSemester}_${tahunFile}.pdf`);
        showToast(`✅ Buku Induk ${list.length} siswa berhasil diunduh!`, 'success');
      }
    } catch (error) {
      console.error(error);
      showToast('Gagal membuat PDF Buku Induk', 'error');
    }
    setPrinting(false);
  };

  // ====== REVIEW (pratinjau data di layar, tanpa PDF) ======
  const renderReview = (s) => {
    const f = siswaToForm(s);
    const wajib = [['nama','Nama lengkap'],['nis','NIS'],['nisn','NISN'],['nik','NIK'],['tempatLahir','Tempat lahir'],['tglLahir','Tanggal lahir'],
      ['agama','Agama'],['jalan','Alamat (jalan)'],['desa','Desa/Kelurahan'],['kecamatan','Kecamatan'],
      ['namaAyah','Nama ayah'],['pekerjaanAyah','Pekerjaan ayah'],['namaIbu','Nama ibu'],['pekerjaanIbu','Pekerjaan ibu']];
    const kosong = wajib.filter(([k]) => !String(f[k] || '').trim()).map(([, l]) => l);
    const th = 'p-2 text-xs font-bold text-slate-500 bg-slate-50 border border-slate-200';
    const td = 'p-2 text-xs text-slate-700 border border-slate-200 align-top';
    const judul = (t) => <h4 className="text-xs font-black text-purple-800 bg-purple-50 px-3 py-1.5 rounded-lg">{t}</h4>;
    const sub = (t) => <p className="text-[11px] font-bold italic text-slate-500 mt-2 mb-1">{t}</p>;
    return (
      <div className="space-y-4">
        <div className="text-xs text-slate-500">
          <b className="text-slate-700">{s.nama}</b> · {ctx.loggedInKelas} · TA {ctx.activeTahun}. Ini pratinjau isi PDF Buku Induk (Semester 1 dan 2 berdampingan).
          {!isGenap && <span className="block mt-1 text-amber-600 font-semibold">Semester Genap belum berlangsung, jadi kolom Semester 2 masih kosong — itu normal.</span>}
        </div>

        <div className="space-y-2">
          {judul('Identitas Peserta Didik (Bagian A–D di PDF)')}
          {kosong.length === 0
            ? <p className="text-xs font-bold text-emerald-600">✓ Data identitas utama sudah lengkap.</p>
            : <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-lg p-2"><b>Belum diisi:</b> {kosong.join(', ')}. Lengkapi lewat menu Data Siswa → tombol “Lengkap”.</p>}
          <p className="text-[11px] text-slate-400">Bagian D (diterima, pindah, ijazah) dan pas foto diisi manual dan boleh kosong sampai waktunya.</p>
        </div>

        <div className="space-y-2">
          {judul('A. Nilai Akhir Mata Pelajaran')}
          <div className="overflow-x-auto"><table className="w-full border-collapse">
            <thead><tr><th className={th + ' w-10'}>No</th><th className={th + ' text-left'}>Mata Pelajaran</th><th className={th + ' w-32'}>Semester 1 (Ganjil)</th><th className={th + ' w-32'}>Semester 2 (Genap)</th></tr></thead>
            <tbody>{bukuIndukMapelList.map((m, i) => (
              <tr key={m.key}><td className={td + ' text-center'}>{i + 1}</td><td className={td}>{m.label}{m.star ? ' ' + m.star : ''}</td>
                <td className={td + ' text-center font-bold'}>{nilaiTxt(getNilaiAkhir(s.id, m.key, 'Ganjil'))}</td>
                <td className={td + ' text-center font-bold'}>{nilaiTxt(getNilaiAkhir(s.id, m.key, 'Genap'))}</td></tr>
            ))}</tbody>
          </table></div>
        </div>

        <div className="space-y-1">
          {judul('B. Kokurikuler')}
          {BI_SEMESTER.map(sm => { const k = getKokurikulerList(s, sm.key); return (
            <div key={sm.key}>{sub(sm.label)}
              {k.length ? <ul className="list-decimal pl-5 space-y-1 text-xs text-slate-700">{k.map((d, i) => <li key={i}>{d}</li>)}</ul>
                : <p className="text-xs text-slate-400 italic">Belum ada data kokurikuler.</p>}
            </div>); })}
        </div>

        <div className="space-y-1">
          {judul('C. Ekstrakurikuler')}
          {(() => {
            const eG = getEkstraList(s, 'Ganjil'), eN = getEkstraList(s, 'Genap');
            const nm = []; [...eG, ...eN].forEach(x => { if (!nm.includes(x.nama)) nm.push(x.nama); });
            if (!nm.length) return <p className="text-xs text-slate-400 italic">Belum ada penilaian ekstrakurikuler.</p>;
            return (
              <div className="overflow-x-auto"><table className="w-full border-collapse">
                <thead><tr><th className={th + ' w-10'}>No</th><th className={th + ' text-left'}>Kegiatan</th><th className={th + ' w-32'}>Semester 1 (Ganjil)</th><th className={th + ' w-32'}>Semester 2 (Genap)</th></tr></thead>
                <tbody>{nm.map((n, i) => (
                  <tr key={n}><td className={td + ' text-center'}>{i + 1}</td><td className={td + ' font-semibold'}>{n}</td>
                    <td className={td + ' text-center font-bold'}>{(eG.find(x => x.nama === n) || {}).predikat || '-'}</td>
                    <td className={td + ' text-center font-bold'}>{(eN.find(x => x.nama === n) || {}).predikat || '-'}</td></tr>
                ))}</tbody>
              </table></div>
            );
          })()}
        </div>

        <div className="space-y-2">
          {judul('D. Ketidakhadiran & Keputusan')}
          <div className="overflow-x-auto"><table className="w-full border-collapse">
            <thead><tr><th className={th + ' text-left'}>Ketidakhadiran</th><th className={th + ' w-36'}>Semester 1 (Ganjil)</th><th className={th + ' w-36'}>Semester 2 (Genap)</th></tr></thead>
            <tbody>{[['Sakit (hari)', 'sakit'], ['Izin (hari)', 'izin'], ['Tanpa Keterangan (hari)', 'alpha']].map(([lb, k]) => (
              <tr key={k}><td className={td}>{lb}</td><td className={td + ' text-center font-bold'}>{getAbsensiRecap(s.id, 'Ganjil')[k]}</td><td className={td + ' text-center font-bold'}>{getAbsensiRecap(s.id, 'Genap')[k]}</td></tr>
            ))}</tbody>
          </table></div>
          <p className="text-xs text-slate-600">Keputusan: <b>{keputusanText(getKeputusan(s)) || 'belum ditentukan'}</b></p>
        </div>
      </div>
    );
  };

  const reviewModal = reviewSiswa ? (
    <WideModal isOpen={true} onClose={() => setReviewSiswa(null)} title={`Review Buku Induk — ${reviewSiswa.nama}`}>
      {renderReview(students.find(x => x.id === reviewSiswa.id) || reviewSiswa)}
      <div className="flex justify-end gap-2 pt-4 mt-4 border-t border-slate-100">
        <button onClick={() => setReviewSiswa(null)} className="px-4 py-2 border border-slate-200 rounded-xl font-bold text-slate-600 hover:bg-slate-50 text-sm">Tutup</button>
        {isGenap && <button onClick={() => { const x = students.find(y => y.id === reviewSiswa.id) || reviewSiswa; setReviewSiswa(null); mintaCetak([x]); }} disabled={printing} className="px-5 py-2 bg-purple-700 text-white rounded-xl font-bold hover:bg-purple-800 text-sm flex items-center gap-1.5 disabled:opacity-60"><Download size={14}/> Cetak PDF</button>}
      </div>
    </WideModal>
  ) : null;

  const dialogCetakModal = dialogCetak ? (
    <WideModal isOpen={true} onClose={() => setDialogCetak(null)} title="Cetak Buku Induk">
      <div className="space-y-3">
        <p className="text-xs text-slate-500">Pilih halaman yang akan dicetak untuk <b>{dialogCetak.list.length === 1 ? dialogCetak.list[0].nama : `${dialogCetak.list.length} siswa`}</b>.</p>
        <label className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer ${pilihRek ? 'border-purple-300 bg-purple-50' : 'border-slate-200'}`}>
          <input type="checkbox" checked={pilihRek} onChange={e => setPilihRek(e.target.checked)} className="mt-0.5 w-4 h-4 accent-purple-700" />
          <span><span className="block text-sm font-bold text-slate-800">Halaman Rekap Nilai</span><span className="block text-[11px] text-slate-500">Nilai Semester 1 &amp; 2, kokurikuler, ekstrakurikuler, kehadiran, dan keputusan.</span></span>
        </label>
        <label className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer ${pilihIdn ? 'border-purple-300 bg-purple-50' : 'border-slate-200'}`}>
          <input type="checkbox" checked={pilihIdn} onChange={e => setPilihIdn(e.target.checked)} className="mt-0.5 w-4 h-4 accent-purple-700" />
          <span><span className="block text-sm font-bold text-slate-800">Halaman Identitas (A–D)</span><span className="block text-[11px] text-slate-500">Biasanya cukup dicetak sekali, tidak tiap tahun.</span></span>
        </label>
        <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
          <button onClick={() => setDialogCetak(null)} className="px-4 py-2 border border-slate-200 rounded-xl font-bold text-slate-600 hover:bg-slate-50 text-sm">Batal</button>
          <button disabled={!pilihIdn && !pilihRek} onClick={() => { const l = dialogCetak.list; setDialogCetak(null); handleCetak(l, { identitas: pilihIdn, rekap: pilihRek }); }}
            className="px-5 py-2 bg-purple-700 text-white rounded-xl font-bold hover:bg-purple-800 text-sm disabled:opacity-50 flex items-center gap-1.5"><Download size={14}/> Cetak</button>
        </div>
      </div>
    </WideModal>
  ) : null;

  const catatanModal = showCatatan ? (
    <WideModal isOpen={true} onClose={() => { setShowCatatan(false); setCatatanMassal({}); }} title={`Catatan Wali Kelas — ${ctx.activeSemester} ${ctx.activeTahun}`}>
      <div className="space-y-2">
        <p className="text-[11px] text-slate-500">Ketik catatan tiap siswa. Tersimpan otomatis saat Anda pindah ke kolom lain dan tampil di Rapor.</p>
        {[...(students || [])].sort((a, b) => a.nama.localeCompare(b.nama)).map((s, i) => (
          <div key={s.id} className="border border-slate-100 rounded-lg p-2">
            <p className="text-xs font-bold text-slate-700 mb-1">{i + 1}. {s.nama}</p>
            <textarea rows={2} value={catatanMassal[s.id] ?? getCatatan(s)}
              onChange={e => setCatatanMassal(p => ({ ...p, [s.id]: e.target.value }))}
              onBlur={() => { const v = catatanMassal[s.id]; if (v !== undefined && v !== getCatatan(s)) simpanCatatan(s, v); }}
              className="w-full bg-slate-50 border border-slate-200 p-2 rounded-lg text-xs outline-none focus:ring-2 focus:ring-purple-500" />
          </div>
        ))}
        <div className="flex justify-end pt-2">
          <button onClick={() => { setShowCatatan(false); setCatatanMassal({}); }} className="px-5 py-2 bg-purple-700 text-white rounded-xl font-bold hover:bg-purple-800 text-sm">Selesai</button>
        </div>
      </div>
    </WideModal>
  ) : null;

  // ====== DETAIL SISWA ======
  if (selectedSiswa) {
    return (
      <div className="max-w-3xl mx-auto space-y-4 pb-10 animate-fade-in">
        {reviewModal}{catatanModal}{dialogCetakModal}
        <div className="rounded-2xl p-3 md:p-4 flex items-center justify-between" style={{background:'linear-gradient(135deg,#5b21b6 0%,#6d28d9 55%,#4338ca 100%)'}}>
          <div>
            <button onClick={() => setSelectedSiswa(null)} className="text-purple-200 text-xs font-bold mb-1 hover:text-white transition">← Kembali ke Daftar Siswa</button>
            <h2 className="text-base font-black text-white">Rapor dan Buku Induk — {selectedSiswa.nama}</h2>
            <p className="text-purple-200 text-xs mt-0.5">{ctx.loggedInKelas} · {ctx.activeSemester} · {ctx.activeTahun}</p>
          </div>
          <FileText className="text-white/40" size={32} />
        </div>

        <div className="bg-white p-5 rounded-2xl shadow-sm border border-slate-100 space-y-4">
          <div className="grid grid-cols-2 gap-3 text-sm bg-slate-50 border border-slate-100 rounded-xl p-4">
            <div><span className="text-slate-400 block text-xs">Nama Peserta Didik</span><span className="font-bold text-slate-800">{selectedSiswa.nama}</span></div>
            <div><span className="text-slate-400 block text-xs">Kelas</span><span className="font-bold text-slate-800">{ctx.loggedInKelas}</span></div>
            <div><span className="text-slate-400 block text-xs">NIS / NISN</span><span className="font-bold text-slate-800">{selectedSiswa.nis||'-'} / {selectedSiswa.nisn||'-'}</span></div>
            <div><span className="text-slate-400 block text-xs">Semester / Tahun</span><span className="font-bold text-slate-800">{ctx.activeSemester} · {ctx.activeTahun}</span></div>
            <div><span className="text-slate-400 block text-xs">Peringkat ({ctx.activeSemester})</span><span className="font-bold text-purple-700">{rankingMap[selectedSiswa.id] ? `Ke-${rankingMap[selectedSiswa.id]} dari ${Object.keys(rankingMap).length} siswa` : '-'}</span></div>
            <div><span className="text-slate-400 block text-xs">Rata-rata Nilai ({ctx.activeSemester})</span><span className="font-bold text-purple-700">{getRataRata(selectedSiswa.id) !== null ? getRataRata(selectedSiswa.id).toFixed(1) : '-'}</span></div>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-sm">
              <thead>
                <tr style={{background:'linear-gradient(135deg,#5b21b6,#4338ca)'}}>
                  <th className="text-center p-3 text-white font-bold w-14">No</th>
                  <th className="text-left p-3 text-white font-bold">Mata Pelajaran</th>
                  <th className="text-center p-3 text-white font-bold w-28">Sem 1 (Ganjil)</th>
                  <th className="text-center p-3 text-white font-bold w-28">Sem 2 (Genap)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {bukuIndukMapelList.map((m, i) => (
                  <tr key={m.key}>
                    <td className="p-2.5 text-center font-bold text-slate-500">{i + 1}</td>
                    <td className="p-2.5 text-slate-700">{m.label}{m.star ? ' ' + m.star : ''}</td>
                    <td className="p-2.5 text-center font-bold text-purple-700">{nilaiTxt(getNilaiAkhir(selectedSiswa.id, m.key, 'Ganjil'))}</td>
                    <td className="p-2.5 text-center font-bold text-purple-700">{nilaiTxt(getNilaiAkhir(selectedSiswa.id, m.key, 'Genap'))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div>
            <p className="text-xs font-bold text-slate-500 mb-2 uppercase tracking-wide">Rekap Kehadiran</p>
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-xs">
                <thead><tr className="bg-slate-50 text-slate-500"><th className="p-2 text-left font-bold">Semester</th><th className="p-2 font-bold text-amber-600">Sakit</th><th className="p-2 font-bold text-blue-600">Izin</th><th className="p-2 font-bold text-red-600">Alpha</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {BI_SEMESTER.map(sm => { const r = getAbsensiRecap(selectedSiswa.id, sm.key); return (
                    <tr key={sm.key}><td className="p-2 font-semibold text-slate-700">{sm.label}</td><td className="p-2 text-center font-black text-amber-700">{r.sakit}</td><td className="p-2 text-center font-black text-blue-700">{r.izin}</td><td className="p-2 text-center font-black text-red-700">{r.alpha}</td></tr>
                  ); })}
                </tbody>
              </table>
            </div>
          </div>

          {hasFootnotes && (
            <div className="text-[11px] text-slate-400 italic space-y-0.5 px-1">
              {bukuIndukMapelList.filter(m => m.star).map(m => (
                <p key={m.key}>
                  {m.star} {m.key === 'PAI'
                    ? 'Diisi sesuai dengan agama yang dianut oleh peserta didik'
                    : 'Memilih salah satu dari Seni Musik, Seni Rupa, Seni Tari, atau Seni Teater'}
                </p>
              ))}
            </div>
          )}

          <div className="rounded-xl border border-purple-100 bg-purple-50/50 p-3 space-y-2">
            <p className="text-xs font-bold text-purple-800">Keputusan Semester 2 {isKelasAkhir ? '(Kelulusan Kelas 6)' : '(Kenaikan Kelas)'}</p>
            <select value={getKeputusan(siswaAktif)} disabled={!isGenap} onChange={e => handleKeputusan(siswaAktif, e.target.value)}
              className="w-full bg-white border border-slate-200 p-2.5 rounded-xl text-sm font-bold outline-none focus:ring-2 focus:ring-purple-500 disabled:bg-slate-100 disabled:text-slate-400">
              <option value="">— Belum ditentukan —</option>
              {keputusanOptions.map(o => <option key={o.v} value={o.v}>{o.t}</option>)}
            </select>
            {!isGenap && <p className="text-[11px] text-amber-600 font-semibold">Dropdown aktif saat semester Genap (semester 2) dipilih.</p>}
          </div>

          <div className="rounded-xl border border-slate-200 p-3 space-y-2">
            <p className="text-xs font-bold text-slate-700">Rapor {ctx.activeSemester} · Catatan Wali Kelas</p>
            <textarea rows={3} value={catatanDraft} onChange={e => setCatatanDraft(e.target.value)}
              onBlur={() => { if (siswaAktif && catatanDraft !== getCatatan(siswaAktif)) simpanCatatan(siswaAktif, catatanDraft); }}
              placeholder="Tulis catatan wali kelas untuk rapor semester ini..."
              className="w-full bg-slate-50 border border-slate-200 p-2.5 rounded-xl text-sm outline-none focus:ring-2 focus:ring-purple-500" />
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-xs font-bold text-slate-500">Tanggal Rapor</label>
              <input type="date" value={tanggalRapor} onChange={e => setTanggalRapor(e.target.value)} className="bg-slate-50 border border-slate-200 p-1.5 rounded-lg text-xs font-bold outline-none" />
              <span className="text-[11px] text-slate-400">Catatan tersimpan otomatis.</span>
            </div>
          </div>

          {isGenap ? (
            <>
              <div>
                <label className="block text-sm font-bold text-slate-600 mb-1">Tanggal Buku Induk</label>
                <input type="date" value={tanggalBuku} onChange={e => setTanggalBuku(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 p-3 rounded-xl font-medium outline-none focus:ring-2 focus:ring-purple-500 text-sm" />
                <p className="text-[11px] text-slate-400 mt-1">Tanggal ini akan dicetak pada bagian tanda tangan PDF.</p>
              </div>
            </>
          ) : (
            <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-100 rounded-xl p-3 font-semibold">
              Semester Ganjil: Buku Induk hanya bisa direview. Cetak PDF tersedia setelah semester Genap dipilih (PDF memuat Semester 1 dan 2 berdampingan).
            </p>
          )}

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button onClick={() => setSelectedSiswa(null)} className="px-4 py-2.5 border border-slate-200 rounded-xl font-bold text-slate-600 hover:bg-slate-50 transition">Tutup</button>
            <button onClick={() => handleCetakRapor([siswaAktif])} disabled={printingRapor} className="px-5 py-2.5 bg-emerald-600 text-white rounded-xl font-bold hover:bg-emerald-700 transition flex items-center gap-2 disabled:opacity-60">
              <Download size={16}/> {printingRapor ? 'Menyiapkan...' : 'Cetak Rapor'}
            </button>
            <button onClick={() => setReviewSiswa(selectedSiswa)} className="px-5 py-2.5 bg-indigo-50 text-indigo-700 border border-indigo-100 rounded-xl font-bold hover:bg-indigo-100 transition flex items-center gap-2">
              <Eye size={16}/> Review Buku Induk
            </button>
            {isGenap && (
              <button onClick={() => mintaCetak([siswaAktif])} disabled={printing} className="px-5 py-2.5 bg-purple-700 text-white rounded-xl font-bold hover:bg-purple-800 transition shadow-lg shadow-purple-200 flex items-center gap-2 disabled:opacity-60">
                <Download size={16}/> {printing ? 'Menyiapkan...' : 'Cetak PDF Buku Induk'}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ====== DAFTAR SISWA ======
  return (
    <div className="max-w-3xl mx-auto space-y-4 pb-10 animate-fade-in">
      {reviewModal}{catatanModal}{dialogCetakModal}
      <div className="rounded-2xl p-3 md:p-4" style={{background:'linear-gradient(135deg,#5b21b6 0%,#6d28d9 55%,#4338ca 100%)'}}>
        <h2 className="text-base font-black text-white">Rapor dan Buku Induk</h2>
        <p className="text-purple-200 text-xs mt-0.5">{isGenap ? 'Cetak Buku Induk per siswa' : 'Review Buku Induk per siswa'} · {ctx.activeSemester} · {ctx.activeTahun} · {ctx.loggedInKelas} · {students.length} Siswa</p>
        {isGenap ? (
          <div className="flex flex-wrap items-center gap-3 mt-3 text-white">
            <input type="date" value={tanggalBuku} onChange={e => setTanggalBuku(e.target.value)} className="bg-white/90 text-slate-800 rounded-lg px-2 py-1 text-xs font-bold outline-none" />
            <button onClick={() => mintaCetak([...(students || [])].sort((x, y) => x.nama.localeCompare(y.nama)))} disabled={printing}
              className="flex items-center gap-1.5 bg-white text-purple-800 px-3 py-1.5 rounded-xl font-bold text-xs hover:bg-purple-50 transition disabled:opacity-60">
              <Download size={13}/> {printing ? 'Menyiapkan...' : 'Cetak Semua Siswa (PDF)'}
            </button>
          </div>
        ) : (
          <p className="mt-3 text-[11px] font-semibold text-amber-200 bg-white/10 rounded-xl px-3 py-2">Semester Ganjil: hanya tersedia Review untuk mengecek data. Cetak PDF aktif di semester Genap (memuat Semester 1 dan 2 berdampingan).</p>
        )}
        <div className="flex flex-wrap items-center gap-2 mt-3 pt-3 border-t border-white/20 text-white">
          <span className="text-xs font-bold">Rapor {ctx.activeSemester}:</span>
          <input type="date" value={tanggalRapor} onChange={e => setTanggalRapor(e.target.value)} className="bg-white/90 text-slate-800 rounded-lg px-2 py-1 text-xs font-bold outline-none" />
          <button onClick={muatNilaiMapel} disabled={memuatMapel} className="flex items-center gap-1.5 bg-white/15 border border-white/30 text-white px-3 py-1.5 rounded-xl font-bold text-xs hover:bg-white/25 transition disabled:opacity-60">{memuatMapel ? 'Memuat...' : '↻ Muat Ulang Nilai Mapel'}</button>
          <button onClick={() => { setCatatanMassal({}); setShowCatatan(true); }} className="flex items-center gap-1.5 bg-white/15 border border-white/30 text-white px-3 py-1.5 rounded-xl font-bold text-xs hover:bg-white/25 transition">📝 Catatan Wali Kelas</button>
          <button onClick={() => handleCetakRapor([...(students || [])].sort((x, y) => x.nama.localeCompare(y.nama)))} disabled={printingRapor}
            className="flex items-center gap-1.5 bg-emerald-400 text-emerald-950 px-3 py-1.5 rounded-xl font-bold text-xs hover:bg-emerald-300 transition disabled:opacity-60">
            <Download size={13}/> {printingRapor ? 'Menyiapkan...' : 'Cetak Rapor Semua Siswa'}
          </button>
        </div>
      </div>

      <div className="bg-white p-4 rounded-2xl shadow-sm border border-slate-100">
        <input
          type="text" value={searchTerm} onChange={e => setSearchTerm(e.target.value)}
          placeholder="Cari nama siswa..."
          className="w-full bg-slate-50 border border-slate-200 p-3 rounded-xl font-medium outline-none focus:ring-2 focus:ring-purple-500 text-sm mb-3"
        />
        {!filteredStudents.length ? (
          <p className="text-center py-8 text-slate-400 text-sm">Belum ada data siswa</p>
        ) : (
          <div className="space-y-1.5">
            {filteredStudents.map((s, idx) => {
              const totalMapel = bukuIndukMapelList.length;
              const adaNilai = bukuIndukMapelList.filter(m => getNilaiAkhir(s.id, m.key, ctx.activeSemester) !== null).length;
              return (
                <button key={s.id} onClick={() => setSelectedSiswa(s)}
                  className="w-full flex items-center justify-between p-2 rounded-lg border border-slate-100 hover:border-purple-200 hover:bg-purple-50/50 transition text-left">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-full bg-purple-100 text-purple-700 font-bold flex items-center justify-center text-xs shrink-0">{idx+1}</div>
                    <div>
                      <p className="font-bold text-slate-800 text-xs">{s.nama}</p>
                      <p className="text-[10px] text-slate-400">NIS/NISN: {s.nis||'-'} / {s.nisn||'-'}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {s._rank !== null && (
                      <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-indigo-50 text-indigo-600">
                        Peringkat {s._rank}
                      </span>
                    )}
                    {s._avg !== null && (
                      <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-purple-50 text-purple-600">
                        Rata² {s._avg.toFixed(1)}
                      </span>
                    )}
                    <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${adaNilai === totalMapel ? 'bg-emerald-100 text-emerald-700' : adaNilai === 0 ? 'bg-slate-100 text-slate-400' : 'bg-amber-100 text-amber-700'}`}>
                      {adaNilai}/{totalMapel} Nilai
                    </span>
                    <ChevronRight size={14} className="text-slate-300" />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

// end of App
// ============================================================================
// ============================================================================
//   ROLE KEPALA SEKOLAH — Portal Monitoring, Verifikasi, Evaluasi & Laporan
//   Semua kode di bawah ini BARU. Tidak ada satupun komponen/logic Guru di
//   atas yang diubah perilakunya — portal ini murni dipasang berdampingan.
// ============================================================================
// ============================================================================

// Util kecil khusus portal Kepala Sekolah
const kepsekBulanIndo = (tgl) => {
  if (!tgl) return '-';
  try { return new Date(tgl + 'T00:00:00').toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }); }
  catch (e) { return tgl; }
};
const kepsekBulanKey = (tgl) => (tgl && tgl.length >= 7) ? tgl.slice(0, 7) : '';
const kepsekInitial = (nama) => (nama || '?').trim().charAt(0).toUpperCase();

// Kartu statistik kecil dipakai di Dashboard & Monitoring
const KepsekStatCard = ({ icon: Icon, label, value, sub, color = 'purple', onClick }) => {
  const palette = {
    purple: { bg: 'linear-gradient(135deg,#ede9fe,#ddd6fe)', text: '#5b21b6', icon: '#7c3aed' },
    green:  { bg: 'linear-gradient(135deg,#dcfce7,#bbf7d0)', text: '#166534', icon: '#16a34a' },
    amber:  { bg: 'linear-gradient(135deg,#fef3c7,#fde68a)', text: '#92400e', icon: '#d97706' },
    red:    { bg: 'linear-gradient(135deg,#fee2e2,#fecaca)', text: '#991b1b', icon: '#dc2626' },
    blue:   { bg: 'linear-gradient(135deg,#dbeafe,#bfdbfe)', text: '#1e3a8a', icon: '#2563eb' },
  }[color] || {};
  return (
    <button onClick={onClick} disabled={!onClick}
      className={`text-left w-full bg-white rounded-2xl p-4 border border-purple-100 shadow-sm ${onClick ? 'hover:shadow-md hover:-translate-y-0.5 active:scale-[0.98] transition-all cursor-pointer' : ''}`}>
      <div className="flex items-center justify-between mb-2">
        <div className="w-9 h-9 rounded-xl flex items-center justify-center" style={{ background: palette.bg }}>
          <Icon size={18} style={{ color: palette.icon }} />
        </div>
        {onClick && <ChevronRight size={16} className="text-slate-300" />}
      </div>
      <p className="text-2xl font-black text-slate-800 leading-none">{value}</p>
      <p className="text-xs font-bold text-slate-500 mt-1">{label}</p>
      {sub && <p className="text-[10px] text-slate-400 mt-0.5">{sub}</p>}
    </button>
  );
};

// Badge status hadir/belum untuk satu guru pada hari ini
const KepsekBadge = ({ ok, yes = 'Sudah', no = 'Belum' }) => (
  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${ok ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-600'}`}>
    <span className={`w-1.5 h-1.5 rounded-full ${ok ? 'bg-green-500' : 'bg-red-500'}`}></span>
    {ok ? yes : no}
  </span>
);

// ==========================================
// PORTAL UTAMA KEPALA SEKOLAH
// ==========================================
function KepsekPortal({ onLogout, appSettings }) {
  const [activeTab, setActiveTab] = React.useState('dashboard');
  const [isSidebarOpen, setIsSidebarOpen] = React.useState(false);

  // Toast internal (mandiri, tidak numpang ke state Guru)
  const [toasts, setToasts] = React.useState([]);
  const showToast = React.useCallback((message, type = 'success') => {
    const id = generateId();
    setToasts(prev => [...prev, { id, message, type }]);
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 3000);
  }, []);

  // Tahun & semester yang sedang diamati Kepala Sekolah (tersimpan di Firestore-nya sendiri)
  const [activeTahun, setActiveTahun] = React.useState('2025/2026');
  const [activeSemester, setActiveSemester] = React.useState('Ganjil');
  const [showTahunInput, setShowTahunInput] = React.useState(false);
  const [customTahunInput, setCustomTahunInput] = React.useState('');

  // Profil & pengaturan milik akun Kepala Sekolah sendiri
  const [settings, setSettings] = React.useState({
    logoUrl: appSettings?.logoUrl || '', namaSekolah: appSettings?.namaSekolah || 'SD NEGERI NUSANTARA',
    kotaTandatangan: appSettings?.kotaTandatangan || '', password: KEPSEK_DEFAULT_PASSWORD,
  });
  const [profile, setProfile] = React.useState({ nama: '', nip: '', foto: '' });

  // Data seluruh Guru (9 akun: 6 kelas + 3 guru mapel)
  const emptyRoster = () => Object.fromEntries(KEPSEK_ROSTER.map(r => [r.dbId, {
    ...r, students: [], attendance: [], journals: [], tools: [], grades: [], profile: {}, settingsDoc: {}, loaded: false,
  }]));
  const [roster, setRoster] = React.useState(emptyRoster);

  // Data milik Kepala Sekolah sendiri: evaluasi kinerja, catatan tindak lanjut, verifikasi
  const [evaluasiList, setEvaluasiList] = React.useState([]);
  const [catatanList, setCatatanList] = React.useState([]);
  const [verifikasiList, setVerifikasiList] = React.useState([]);

  const [loadingRoster, setLoadingRoster] = React.useState(true);

  // ── Ambil pengaturan, tahun/semester, dan koleksi milik Kepala Sekolah ──
  React.useEffect(() => {
    const unsub1 = onSnapshot(doc(db, 'users', KEPSEK_DB_ID, 'data', 'settings'), snap => {
      if (snap.exists()) setSettings(prev => ({ ...prev, ...snap.data() }));
    });
    const unsub2 = onSnapshot(doc(db, 'users', KEPSEK_DB_ID, 'data', 'tahunSemester'), snap => {
      if (snap.exists()) {
        const d = snap.data();
        if (d.tahun) setActiveTahun(d.tahun);
        if (d.semester) setActiveSemester(d.semester);
      }
    });
    const unsub3 = onSnapshot(collection(db, 'users', KEPSEK_DB_ID, 'evaluasiKinerja'), snap => {
      setEvaluasiList(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    });
    const unsub4 = onSnapshot(collection(db, 'users', KEPSEK_DB_ID, 'catatanTindakLanjut'), snap => {
      setCatatanList(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    });
    const unsub5 = onSnapshot(collection(db, 'users', KEPSEK_DB_ID, 'verifikasi'), snap => {
      setVerifikasiList(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    });
    return () => { unsub1(); unsub2(); unsub3(); unsub4(); unsub5(); };
  }, []);

  // ── Profil Kepala Sekolah tersimpan per-tahun (mengikuti pola Guru) ──
  React.useEffect(() => {
    const profileDocId = `profile_${activeTahun.replace('/', '_')}`;
    const unsub = onSnapshot(doc(db, 'users', KEPSEK_DB_ID, 'data', profileDocId), snap => {
      setProfile(snap.exists() ? snap.data() : { nama: '', nip: '', foto: '' });
    });
    return () => unsub();
  }, [activeTahun]);

  // ── Berlangganan data dasar (siswa/absensi/jurnal/perangkat/nilai/pengaturan) seluruh Guru ──
  React.useEffect(() => {
    const unsubs = [];
    let loadedCount = 0;
    const totalToLoad = KEPSEK_ROSTER.length;
    KEPSEK_ROSTER.forEach(r => {
      let firstLoadDone = false;
      const markLoaded = () => { if (!firstLoadDone) { firstLoadDone = true; loadedCount++; if (loadedCount >= totalToLoad) setLoadingRoster(false); } };

      unsubs.push(onSnapshot(collection(db, 'users', r.dbId, 'students'), snap => {
        const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        setRoster(prev => ({ ...prev, [r.dbId]: { ...prev[r.dbId], students: list } }));
        markLoaded();
      }, () => markLoaded()));

      unsubs.push(onSnapshot(collection(db, 'users', r.dbId, 'attendance'), snap => {
        const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        setRoster(prev => ({ ...prev, [r.dbId]: { ...prev[r.dbId], attendance: list } }));
      }, () => {}));

      unsubs.push(onSnapshot(collection(db, 'users', r.dbId, 'journals'), snap => {
        const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        setRoster(prev => ({ ...prev, [r.dbId]: { ...prev[r.dbId], journals: list } }));
      }, () => {}));

      unsubs.push(onSnapshot(collection(db, 'users', r.dbId, 'tools'), snap => {
        const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        setRoster(prev => ({ ...prev, [r.dbId]: { ...prev[r.dbId], tools: list } }));
      }, () => {}));

      unsubs.push(onSnapshot(collection(db, 'users', r.dbId, 'grades'), snap => {
        const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        setRoster(prev => ({ ...prev, [r.dbId]: { ...prev[r.dbId], grades: list } }));
      }, () => {}));

      unsubs.push(onSnapshot(doc(db, 'users', r.dbId, 'data', 'settings'), snap => {
        setRoster(prev => ({ ...prev, [r.dbId]: { ...prev[r.dbId], settingsDoc: snap.exists() ? snap.data() : {} } }));
      }, () => {}));
    });
    return () => unsubs.forEach(u => u());
  }, []);

  // ── Profil tiap Guru mengikuti tahun ajaran yang sedang diamati Kepala Sekolah ──
  React.useEffect(() => {
    const profileDocId = `profile_${activeTahun.replace('/', '_')}`;
    const unsubs = KEPSEK_ROSTER.map(r => onSnapshot(doc(db, 'users', r.dbId, 'data', profileDocId), snap => {
      setRoster(prev => ({ ...prev, [r.dbId]: { ...prev[r.dbId], profile: snap.exists() ? snap.data() : {} } }));
    }, () => {}));
    return () => unsubs.forEach(u => u());
  }, [activeTahun]);

  // Nama guru mengikuti menu Admin (per tahun ajaran, dan guru pengganti mulai Genap)
  const adminK = useAdminData(activeTahun);

  // ── Data siap-pakai (sudah difilter tahun/semester) untuk setiap Guru ──
  const rosterArr = React.useMemo(() => {
    const todayStr = getTodayDate();
    const bulanIni = todayStr.slice(0, 7);
    return KEPSEK_ROSTER.map(r => {
      const d = roster[r.dbId] || {};
      const profGuru = mergeGuruAdmin(d.profile || {}, adminK.guru && adminK.guru[r.dbId], activeSemester);
      const students = (d.students || []).filter(s => s.tahun === activeTahun);
      const attendance = (d.attendance || []).filter(a => a.tahun === activeTahun && a.semester === activeSemester);
      const journals = (d.journals || []).filter(j => j.tahun === activeTahun && j.semester === activeSemester);
      const tools = (d.tools || []).filter(t => t.tahun === activeTahun && t.semester === activeSemester);
      const grades = (d.grades || []).filter(g => g.tahun === activeTahun && g.semester === activeSemester);
      const attToday = attendance.filter(a => a.tanggal === todayStr);
      const jurnalBulanIni = journals.filter(j => kepsekBulanKey(j.tanggal) === bulanIni);
      const jurnalTerbaru = [...journals].sort((a, b) => (b.tanggal || '').localeCompare(a.tanggal || ''))[0] || null;
      // Kelengkapan nilai: proporsi siswa yang sudah punya minimal satu nilai sumatif tercatat
      const siswaAdaNilai = new Set(grades.filter(g => Object.keys(g).some(k => k.startsWith('s') && g[k] !== '' && g[k] !== undefined)).map(g => g.siswaId));
      const kelengkapanNilai = students.length ? Math.round((siswaAdaNilai.size / students.length) * 100) : 0;
      return {
        ...r,
        namaGuru: profGuru.nama || r.label,
        fotoGuru: d.profile?.foto || '',
        namaSekolahGuru: d.settingsDoc?.namaSekolah || '',
        students, attendance, journals, tools, grades,
        attToday, sudahAbsenHariIni: attToday.length > 0,
        jurnalBulanIni, jumlahJurnalBulanIni: jurnalBulanIni.length, jurnalTerbaru,
        jumlahTools: tools.length, kelengkapanNilai,
      };
    });
  }, [roster, activeTahun, activeSemester, adminK.guru]);

  const totalSiswa = rosterArr.filter(r => r.jenis === 'kelas').reduce((sum, r) => sum + r.students.length, 0);
  // Lookup nama siswa lintas akun: akun Guru Mapel tidak punya koleksi siswa sendiri,
  // mereka mengacu ke siswa milik 6 kelas melalui field siswaId+kelas.
  const allStudentsFlat = React.useMemo(() => rosterArr.filter(r => r.jenis === 'kelas').flatMap(r => r.students), [rosterArr]);
  const studentsById = React.useMemo(() => Object.fromEntries(allStudentsFlat.map(s => [s.id, s])), [allStudentsFlat]);
  const guruSudahAbsen = rosterArr.filter(r => r.jenis === 'kelas' && r.sudahAbsenHariIni).length;
  const guruBelumJurnalBulanIni = rosterArr.filter(r => r.jumlahJurnalBulanIni === 0);
  const catatanBelumSelesai = catatanList.filter(c => c.status !== 'Selesai');
  const semuaJurnal = React.useMemo(() =>
    rosterArr.flatMap(r => r.journals.map(j => ({ ...j, guruLabel: r.namaGuru, guruDbId: r.dbId, kelasLabel: r.kelasLabel })))
      .sort((a, b) => (b.tanggal || '').localeCompare(a.tanggal || '')), [rosterArr]);
  const rataRataKinerja = React.useMemo(() => {
    if (!evaluasiList.length) return null;
    const nilaiTahun = evaluasiList.filter(e => e.tahun === activeTahun);
    if (!nilaiTahun.length) return null;
    const total = nilaiTahun.reduce((s, e) => s + (Number(e.nilaiAkhir) || 0), 0);
    return Math.round((total / nilaiTahun.length) * 10) / 10;
  }, [evaluasiList, activeTahun]);

  const handleNavClick = (id) => { setActiveTab(id); setIsSidebarOpen(false); };

  const kepsekNavItems = [
    { id: 'dashboard', icon: Home, label: 'Dashboard' },
    { id: 'monitoring', icon: GraduationCap, label: 'Monitoring Guru' },
    { id: 'absensi', icon: CalendarCheck, label: 'Absensi Siswa' },
    { id: 'jurnal', icon: BookOpen, label: 'Jurnal Pembelajaran' },
    { id: 'perangkat', icon: FolderOpen, label: 'Perangkat Pembelajaran' },
    { id: 'nilai', icon: Award, label: 'Rekap Nilai Sumatif' },
    { id: 'kinerja', icon: Star, label: 'Penilaian Kinerja Guru' },
    { id: 'catatan', icon: ClipboardList, label: 'Catatan & Tindak Lanjut' },
    { id: 'laporan', icon: BarChart3, label: 'Laporan' },
  ];

  return (
    <ErrorBoundary>
    <div className="h-screen flex flex-col overflow-hidden" style={{ background: '#f0ebfa' }}>
      {/* Toasts */}
      <div className="fixed top-4 right-4 z-[9999] space-y-2 flex flex-col items-end pointer-events-none">
        {toasts.map(t => (
          <div key={t.id} className={`flex items-center gap-2 px-4 py-3 rounded-xl shadow-lg font-bold text-sm pointer-events-auto transition-all animate-fade-in ${t.type === 'error' ? 'bg-red-500 text-white' : 'bg-purple-700 text-white'}`}>
            {t.type === 'error' ? <AlertCircle size={16} /> : <CheckCircle2 size={16} />} {t.message}
          </div>
        ))}
      </div>

      {/* Header Atas — Purple Gradient, identik dengan tampilan Guru */}
      <header className="shrink-0 sticky top-0 z-20 px-4 pt-3 pb-4" style={{ background: 'linear-gradient(135deg,#5b21b6 0%,#6d28d9 50%,#4338ca 100%)', boxShadow: '0 4px 20px rgba(109,40,217,0.25)' }}>
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 bg-white/20 rounded-lg flex items-center justify-center">
              {settings.logoUrl ? <img src={settings.logoUrl} alt="Logo" className="w-6 h-6 object-contain" /> : <Shield size={16} className="text-white" />}
            </div>
            <span className="font-black text-white text-sm tracking-wide hidden sm:block">SIAP GURU</span>
          </div>
          <div className="bg-white rounded-xl px-3 py-1.5 text-right shadow-sm">
            <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">{['MINGGU', 'SENIN', 'SELASA', 'RABU', 'KAMIS', 'JUMAT', 'SABTU'][new Date().getDay()]}</p>
            <LiveClock />
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="relative shrink-0">
            <div className="w-12 h-12 rounded-xl overflow-hidden border-2 border-white/40 bg-white/20 flex items-center justify-center">
              {profile?.foto ? <img src={profile.foto} alt="Profil" className="w-full h-full object-cover" /> : <Shield size={22} className="text-white/70" />}
            </div>
            <span className="absolute bottom-0 right-0 w-3 h-3 bg-green-400 border-2 border-white rounded-full"></span>
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-white font-black text-sm leading-tight truncate">{profile?.nama || 'Kepala Sekolah'}</p>
            <p className="text-purple-200 text-[10px] font-semibold truncate">Kepala Sekolah</p>
            <p className="text-purple-300 text-[10px] truncate">{settings.namaSekolah || 'SIAP GURU'}</p>
          </div>
          <div className="flex flex-col gap-1 shrink-0">
            {showTahunInput ? (
              <div className="flex items-center gap-1">
                <input type="text" value={customTahunInput} onChange={e => setCustomTahunInput(e.target.value)} placeholder="2031/2032"
                  className="bg-white/20 border border-white/30 text-white placeholder-white/50 px-2 py-1 rounded-lg text-xs font-bold outline-none w-20" />
                <button onClick={() => { const val = customTahunInput.trim(); if (/^\d{4}\/\d{4}$/.test(val)) { setActiveTahun(val); setDoc(doc(db, 'users', KEPSEK_DB_ID, 'data', 'tahunSemester'), { tahun: val, semester: activeSemester }, { merge: true }); setShowTahunInput(false); setCustomTahunInput(''); } }} className="bg-white text-purple-700 px-2 py-1 rounded-lg text-xs font-bold">✓</button>
                <button onClick={() => { setShowTahunInput(false); setCustomTahunInput(''); }} className="bg-white/20 text-white px-2 py-1 rounded-lg text-xs font-bold">✕</button>
              </div>
            ) : (
              <select value={activeTahun} onChange={(e) => { const val = e.target.value; if (val === '__custom__') { setShowTahunInput(true); return; } setActiveTahun(val); setDoc(doc(db, 'users', KEPSEK_DB_ID, 'data', 'tahunSemester'), { tahun: val, semester: activeSemester }, { merge: true }); }} className="bg-white/20 border border-white/30 text-white px-2 py-1 rounded-lg text-xs font-semibold outline-none">
                {!TAHUN_OPTIONS.includes(activeTahun) && <option value={activeTahun}>{activeTahun}</option>}
                {TAHUN_OPTIONS.map(t => <option key={t} value={t} style={{ background: '#5b21b6' }}>{t}</option>)}
                <option value="__custom__" style={{ background: '#5b21b6' }}>+ Tahun Lain</option>
              </select>
            )}
            <select value={activeSemester} onChange={(e) => { const val = e.target.value; setActiveSemester(val); setDoc(doc(db, 'users', KEPSEK_DB_ID, 'data', 'tahunSemester'), { tahun: activeTahun, semester: val }, { merge: true }); }} className="bg-white/20 border border-white/30 text-white px-2 py-1 rounded-lg text-xs font-semibold outline-none">
              <option value="Ganjil" style={{ background: '#5b21b6' }}>Ganjil</option>
              <option value="Genap" style={{ background: '#5b21b6' }}>Genap</option>
            </select>
          </div>
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden relative">
        {isSidebarOpen && <div className="fixed inset-0 bg-black/40 z-20 md:hidden backdrop-blur-sm" onClick={() => setIsSidebarOpen(false)}></div>}

        <aside className={`fixed md:relative inset-y-0 left-0 z-30 w-56 h-full flex flex-col transition-transform duration-300 ease-in-out ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full'} md:translate-x-0`} style={{ background: '#faf7ff', borderRight: '1px solid #ede9fe' }}>
          <div className="flex items-center justify-between p-4 md:hidden border-b border-purple-100">
            <span className="font-black text-slate-800 text-sm">Menu</span>
            <button onClick={() => setIsSidebarOpen(false)} className="text-slate-400 p-1 bg-purple-50 rounded-lg"><X size={18} /></button>
          </div>
          <nav className="flex-1 overflow-y-auto py-3 px-2 space-y-0.5">
            {kepsekNavItems.map(item => (
              <button key={item.id} onClick={() => handleNavClick(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl font-semibold text-sm transition-all ${activeTab === item.id ? 'text-purple-800' : 'text-slate-500 hover:bg-purple-50 hover:text-slate-700'}`}
                style={activeTab === item.id ? { background: 'linear-gradient(135deg,#ede9fe,#ddd6fe)' } : {}}>
                <item.icon size={16} className={activeTab === item.id ? 'text-purple-700' : 'text-slate-400'} />
                {item.label}
              </button>
            ))}
          </nav>
          <div className="p-2 space-y-0.5" style={{ borderTop: '1px solid #ede9fe' }}>
            <button onClick={() => handleNavClick('settings')}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl font-semibold text-sm transition-all ${activeTab === 'settings' ? 'text-purple-800' : 'text-slate-500 hover:bg-purple-50 hover:text-slate-700'}`}
              style={activeTab === 'settings' ? { background: 'linear-gradient(135deg,#ede9fe,#ddd6fe)' } : {}}>
              <Settings size={16} className={activeTab === 'settings' ? 'text-purple-700' : 'text-slate-400'} /> Pengaturan
            </button>
            <button onClick={onLogout} className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl font-semibold text-sm text-red-400 hover:bg-red-50 hover:text-red-600 transition-all">
              <LogOut size={16} /> Keluar
            </button>
          </div>
        </aside>

        {/* Tombol hamburger mobile (di atas konten, karena header kepsek tidak menaruhnya) */}
        <button onClick={() => setIsSidebarOpen(true)} className="md:hidden fixed top-[13px] left-[124px] z-20 text-white/0 w-0 h-0"></button>

        <main className="flex-1 overflow-y-auto p-4 md:p-6 pb-24 md:pb-6" style={{ background: '#f0ebfa' }}>
          {/* Tombol menu mobile di pojok konten */}
          <button onClick={() => setIsSidebarOpen(true)} className="md:hidden mb-3 flex items-center gap-2 bg-white text-purple-700 font-bold text-xs px-3 py-2 rounded-xl shadow-sm border border-purple-100">
            <Menu size={15} /> Menu Kepala Sekolah
          </button>

          {activeTab === 'dashboard' && (
            <KepsekDashboard rosterArr={rosterArr} totalSiswa={totalSiswa} guruSudahAbsen={guruSudahAbsen}
              guruBelumJurnalBulanIni={guruBelumJurnalBulanIni} catatanBelumSelesai={catatanBelumSelesai}
              semuaJurnal={semuaJurnal} rataRataKinerja={rataRataKinerja} activeTahun={activeTahun}
              activeSemester={activeSemester} setActiveTab={setActiveTab} profile={profile} loadingRoster={loadingRoster} />
          )}
          {activeTab === 'monitoring' && <KepsekMonitoring rosterArr={rosterArr} activeTahun={activeTahun} activeSemester={activeSemester} loadingRoster={loadingRoster} />}
          {activeTab === 'absensi' && <KepsekAbsensi rosterArr={rosterArr} studentsById={studentsById} activeTahun={activeTahun} activeSemester={activeSemester} showToast={showToast} />}
          {activeTab === 'jurnal' && <KepsekJurnal rosterArr={rosterArr} semuaJurnal={semuaJurnal} verifikasiList={verifikasiList} activeTahun={activeTahun} activeSemester={activeSemester} showToast={showToast} />}
          {activeTab === 'perangkat' && <KepsekPerangkat rosterArr={rosterArr} verifikasiList={verifikasiList} activeTahun={activeTahun} activeSemester={activeSemester} showToast={showToast} />}
          {activeTab === 'nilai' && <KepsekNilai rosterArr={rosterArr} studentsById={studentsById} activeTahun={activeTahun} activeSemester={activeSemester} showToast={showToast} />}
          {activeTab === 'kinerja' && <KepsekKinerja rosterArr={rosterArr} evaluasiList={evaluasiList} activeTahun={activeTahun} activeSemester={activeSemester} showToast={showToast} />}
          {activeTab === 'catatan' && <KepsekCatatan rosterArr={rosterArr} catatanList={catatanList} activeTahun={activeTahun} showToast={showToast} />}
          {activeTab === 'laporan' && <KepsekLaporan rosterArr={rosterArr} evaluasiList={evaluasiList} catatanList={catatanList} settings={settings} profile={profile} activeTahun={activeTahun} activeSemester={activeSemester} showToast={showToast} />}
          {activeTab === 'settings' && <KepsekSettings settings={settings} profile={profile} activeTahun={activeTahun} showToast={showToast} />}
        </main>
      </div>

      {/* Bottom Navigation — Mobile */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 bg-white border-t border-purple-100 px-1 z-30" style={{ boxShadow: '0 -4px 20px rgba(109,40,217,0.10)', paddingBottom: 'env(safe-area-inset-bottom,0px)' }}>
        <div className="flex items-center justify-around py-1">
          <button onClick={() => handleNavClick('dashboard')} className={`flex flex-col items-center gap-0.5 px-3 py-2 rounded-xl transition-all ${activeTab === 'dashboard' ? 'text-purple-700' : 'text-slate-400'}`}>
            <Home size={20} strokeWidth={activeTab === 'dashboard' ? 2.5 : 1.8} />
            <span className="text-[9px] font-black tracking-wide">BERANDA</span>
          </button>
          <button onClick={() => handleNavClick('monitoring')} className={`flex flex-col items-center gap-0.5 px-3 py-2 rounded-xl transition-all ${activeTab === 'monitoring' ? 'text-purple-700' : 'text-slate-400'}`}>
            <GraduationCap size={20} strokeWidth={activeTab === 'monitoring' ? 2.5 : 1.8} />
            <span className="text-[9px] font-black tracking-wide">GURU</span>
          </button>
          <div className="relative flex flex-col items-center" style={{ marginTop: '-22px' }}>
            <button onClick={() => handleNavClick('catatan')} className="w-14 h-14 rounded-full flex items-center justify-center shadow-lg active:scale-95 transition-transform" style={{ background: 'linear-gradient(135deg,#2563eb,#4f46e5)', boxShadow: '0 4px 18px rgba(79,70,229,0.45)' }}>
              <ClipboardList size={22} className="text-white" />
            </button>
          </div>
          <button onClick={() => handleNavClick('laporan')} className={`flex flex-col items-center gap-0.5 px-3 py-2 rounded-xl transition-all ${activeTab === 'laporan' ? 'text-purple-700' : 'text-slate-400'}`}>
            <BarChart3 size={20} strokeWidth={activeTab === 'laporan' ? 2.5 : 1.8} />
            <span className="text-[9px] font-black tracking-wide">LAPORAN</span>
          </button>
          <button onClick={onLogout} className="flex flex-col items-center gap-0.5 px-3 py-2 rounded-xl text-slate-400">
            <LogOut size={20} strokeWidth={1.8} />
            <span className="text-[9px] font-black tracking-wide">KELUAR</span>
          </button>
        </div>
      </nav>
    </div>
    </ErrorBoundary>
  );
}

// ==========================================
// 1) DASHBOARD KEPALA SEKOLAH
// ==========================================
const KepsekDashboard = ({ rosterArr, totalSiswa, guruSudahAbsen, guruBelumJurnalBulanIni, catatanBelumSelesai, semuaJurnal, rataRataKinerja, activeTahun, activeSemester, setActiveTab, profile, loadingRoster }) => {
  const todayLong = new Date().toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const totalGuru = rosterArr.length;
  const totalKelas = rosterArr.filter(r => r.jenis === 'kelas').length;

  return (
    <div className="max-w-6xl mx-auto space-y-5 animate-fade-in">
      <div className="rounded-3xl p-5 text-white relative overflow-hidden" style={{ background: 'linear-gradient(135deg,#5b21b6,#4338ca)' }}>
        <div className="absolute -right-8 -top-8 w-40 h-40 bg-white/10 rounded-full"></div>
        <div className="absolute -right-2 bottom-0 w-24 h-24 bg-white/10 rounded-full"></div>
        <p className="text-purple-200 text-xs font-bold uppercase tracking-widest mb-1">{todayLong}</p>
        <h2 className="text-xl font-black mb-1">Selamat Datang, {profile?.nama || 'Kepala Sekolah'} 👋</h2>
        <p className="text-purple-200 text-sm">Pantau seluruh kegiatan sekolah Tahun Ajaran <strong className="text-white">{activeTahun}</strong> · Semester <strong className="text-white">{activeSemester}</strong></p>
        {loadingRoster && <p className="text-purple-200 text-xs mt-2 flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-yellow-300 animate-pulse"></span> Memuat data seluruh guru...</p>}
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <KepsekStatCard icon={GraduationCap} label="Total Guru" value={totalGuru} sub={`${totalKelas} Kelas + 3 Mapel`} color="purple" onClick={() => setActiveTab('monitoring')} />
        <KepsekStatCard icon={Users} label="Total Siswa" value={totalSiswa} sub="Seluruh kelas" color="blue" onClick={() => setActiveTab('absensi')} />
        <KepsekStatCard icon={CalendarCheck} label="Absen Hari Ini" value={`${guruSudahAbsen}/${totalKelas}`} sub="Guru kelas sudah absen" color={guruSudahAbsen === totalKelas ? 'green' : 'amber'} onClick={() => setActiveTab('absensi')} />
        <KepsekStatCard icon={Star} label="Rata Kinerja" value={rataRataKinerja !== null ? rataRataKinerja : '-'} sub={rataRataKinerja !== null ? 'dari skala 100' : 'Belum ada penilaian'} color="amber" onClick={() => setActiveTab('kinerja')} />
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl p-4 border border-purple-100 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-black text-slate-700 text-sm flex items-center gap-2"><AlertCircle size={16} className="text-amber-500" /> Guru Belum Isi Jurnal Bulan Ini</h3>
            <span className="text-xs font-bold text-slate-400">{guruBelumJurnalBulanIni.length} guru</span>
          </div>
          {guruBelumJurnalBulanIni.length === 0 ? (
            <p className="text-xs text-slate-400 italic py-3 text-center">🎉 Semua guru sudah mengisi jurnal bulan ini.</p>
          ) : (
            <div className="space-y-1.5 max-h-48 overflow-y-auto">
              {guruBelumJurnalBulanIni.map(r => (
                <div key={r.dbId} className="flex items-center gap-2 px-3 py-2 bg-amber-50 rounded-xl">
                  <div className="w-7 h-7 rounded-lg bg-amber-200 text-amber-700 flex items-center justify-center font-black text-xs shrink-0">{kepsekInitial(r.namaGuru)}</div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold text-slate-700 truncate">{r.namaGuru}</p>
                    <p className="text-[10px] text-slate-400">{r.label}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white rounded-2xl p-4 border border-purple-100 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-black text-slate-700 text-sm flex items-center gap-2"><ClipboardList size={16} className="text-blue-500" /> Tindak Lanjut Belum Selesai</h3>
            <span className="text-xs font-bold text-slate-400">{catatanBelumSelesai.length} catatan</span>
          </div>
          {catatanBelumSelesai.length === 0 ? (
            <p className="text-xs text-slate-400 italic py-3 text-center">🎉 Tidak ada tindak lanjut tertunda.</p>
          ) : (
            <div className="space-y-1.5 max-h-48 overflow-y-auto">
              {catatanBelumSelesai.slice(0, 6).map(c => (
                <div key={c.id} className="flex items-center gap-2 px-3 py-2 bg-blue-50 rounded-xl">
                  <span className={`w-2 h-2 rounded-full shrink-0 ${c.status === 'Proses' ? 'bg-amber-400' : 'bg-red-400'}`}></span>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-bold text-slate-700 truncate">{c.judul || '(Tanpa judul)'}</p>
                    <p className="text-[10px] text-slate-400 truncate">{c.guruLabel || '-'} · {c.status || 'Baru'}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="bg-white rounded-2xl p-4 border border-purple-100 shadow-sm">
        <h3 className="font-black text-slate-700 text-sm flex items-center gap-2 mb-3"><BookOpen size={16} className="text-purple-500" /> Aktivitas Jurnal Terbaru</h3>
        {semuaJurnal.length === 0 ? (
          <p className="text-xs text-slate-400 italic py-3 text-center">Belum ada jurnal yang tercatat pada periode ini.</p>
        ) : (
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {semuaJurnal.slice(0, 8).map(j => (
              <div key={j.id} className="flex items-start gap-3 px-3 py-2.5 rounded-xl hover:bg-purple-50 transition">
                <div className="w-8 h-8 rounded-lg bg-purple-100 text-purple-700 flex items-center justify-center font-black text-xs shrink-0">{kepsekInitial(j.guruLabel)}</div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-xs font-bold text-slate-700">{j.guruLabel}</p>
                    <span className="text-[10px] text-slate-400">· {j.kelasLabel}</span>
                    <span className="text-[10px] text-slate-400">· {kepsekBulanIndo(j.tanggal)}</span>
                  </div>
                  <p className="text-xs text-slate-500 truncate">{j.mapel ? `${j.mapel} — ` : ''}{j.materi || '-'}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { id: 'jurnal', icon: BookOpen, label: 'Cek Jurnal' },
          { id: 'perangkat', icon: FolderOpen, label: 'Cek Perangkat' },
          { id: 'nilai', icon: Award, label: 'Cek Nilai' },
          { id: 'laporan', icon: BarChart3, label: 'Buat Laporan' },
        ].map(a => (
          <button key={a.id} onClick={() => setActiveTab(a.id)} className="bg-white border border-purple-100 rounded-2xl p-3 flex flex-col items-center gap-1.5 hover:shadow-md hover:-translate-y-0.5 transition-all">
            <a.icon size={20} className="text-purple-600" />
            <span className="text-[11px] font-bold text-slate-600 text-center">{a.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
};

// ==========================================
// 2) MONITORING GURU
// ==========================================
const KepsekMonitoring = ({ rosterArr, activeTahun, activeSemester, loadingRoster }) => {
  const [expanded, setExpanded] = React.useState(null);
  const [filterJenis, setFilterJenis] = React.useState('semua');

  const filtered = rosterArr.filter(r => filterJenis === 'semua' || r.jenis === filterJenis);

  return (
    <div className="max-w-6xl mx-auto space-y-4 animate-fade-in">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h2 className="text-lg font-black text-slate-800">👨‍🏫 Monitoring Guru</h2>
          <p className="text-xs text-slate-500">Tahun Ajaran {activeTahun} · Semester {activeSemester}</p>
        </div>
        <div className="flex gap-1.5 bg-white rounded-xl p-1 border border-purple-100">
          {[['semua', 'Semua'], ['kelas', 'Guru Kelas'], ['mapel', 'Guru Mapel']].map(([v, l]) => (
            <button key={v} onClick={() => setFilterJenis(v)} className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${filterJenis === v ? 'bg-purple-700 text-white' : 'text-slate-500 hover:bg-purple-50'}`}>{l}</button>
          ))}
        </div>
      </div>

      {loadingRoster && <p className="text-xs text-slate-400 italic">Memuat data guru...</p>}

      <div className="grid md:grid-cols-2 gap-3">
        {filtered.map(r => {
          const isOpen = expanded === r.dbId;
          return (
            <div key={r.dbId} className="bg-white rounded-2xl border border-purple-100 shadow-sm overflow-hidden">
              <button onClick={() => setExpanded(isOpen ? null : r.dbId)} className="w-full flex items-center gap-3 p-4 text-left hover:bg-purple-50/50 transition">
                <div className="w-11 h-11 rounded-xl overflow-hidden bg-purple-100 text-purple-700 flex items-center justify-center font-black shrink-0">
                  {r.fotoGuru ? <img src={r.fotoGuru} className="w-full h-full object-cover" /> : kepsekInitial(r.namaGuru)}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-black text-slate-800 text-sm truncate">{r.namaGuru}</p>
                  <p className="text-[11px] text-slate-400">{r.label}</p>
                </div>
                <div className="flex flex-col items-end gap-1 shrink-0">
                  <KepsekBadge ok={r.sudahAbsenHariIni} />
                  <span className="text-[10px] text-slate-400">{r.jumlahJurnalBulanIni} jurnal bln ini</span>
                </div>
                <ChevronDown size={16} className={`text-slate-400 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
              </button>
              {isOpen && (
                <div className="px-4 pb-4 pt-1 border-t border-purple-50 space-y-3">
                  <div className="grid grid-cols-3 gap-2">
                    <div className="bg-slate-50 rounded-xl p-2.5 text-center">
                      <p className="text-lg font-black text-slate-700">{r.jenis === 'kelas' ? r.students.length : '-'}</p>
                      <p className="text-[9px] font-bold text-slate-400 uppercase">Siswa</p>
                    </div>
                    <div className="bg-slate-50 rounded-xl p-2.5 text-center">
                      <p className="text-lg font-black text-slate-700">{r.jumlahTools}</p>
                      <p className="text-[9px] font-bold text-slate-400 uppercase">Perangkat</p>
                    </div>
                    <div className="bg-slate-50 rounded-xl p-2.5 text-center">
                      <p className="text-lg font-black text-slate-700">{r.kelengkapanNilai}%</p>
                      <p className="text-[9px] font-bold text-slate-400 uppercase">Nilai Lengkap</p>
                    </div>
                  </div>
                  <div>
                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-wide mb-1.5">Jurnal Terbaru</p>
                    {r.jurnalTerbaru ? (
                      <div className="bg-purple-50 rounded-xl p-2.5">
                        <p className="text-xs font-bold text-slate-700">{kepsekBulanIndo(r.jurnalTerbaru.tanggal)} · {r.jurnalTerbaru.mapel || '-'}</p>
                        <p className="text-[11px] text-slate-500 mt-0.5">{r.jurnalTerbaru.materi || '-'}</p>
                      </div>
                    ) : <p className="text-xs text-slate-400 italic">Belum ada jurnal tercatat.</p>}
                  </div>
                  {r.namaSekolahGuru && <p className="text-[10px] text-slate-400">Nama sekolah pada akun ini: <strong>{r.namaSekolahGuru}</strong></p>}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

// ==========================================
// 3) ABSENSI SISWA (rekap seluruh kelas)
// ==========================================
const KepsekAbsensi = ({ rosterArr, studentsById, activeTahun, activeSemester, showToast }) => {
  const kelasList = rosterArr.filter(r => r.jenis === 'kelas');
  const [selKelas, setSelKelas] = React.useState('');
  const active = kelasList.find(k => k.dbId === selKelas) || kelasList[0];

  const rekapPerSiswa = React.useMemo(() => {
    if (!active) return [];
    const map = {};
    active.attendance.forEach(a => {
      if (!map[a.siswaId]) map[a.siswaId] = { Hadir: 0, Sakit: 0, Izin: 0, Alpha: 0 };
      if (map[a.siswaId][a.status] !== undefined) map[a.siswaId][a.status]++;
    });
    return active.students.map(s => ({ ...s, rekap: map[s.id] || { Hadir: 0, Sakit: 0, Izin: 0, Alpha: 0 } }))
      .sort((a, b) => (a.nama || '').localeCompare(b.nama || ''));
  }, [active]);

  const totalHariTercatat = active ? new Set(active.attendance.map(a => a.tanggal)).size : 0;

  const handleExport = () => {
    if (!active) return;
    const data = rekapPerSiswa.map((s, i) => ({
      No: i + 1, Nama: s.nama, NISN: s.nisn || '-', Hadir: s.rekap.Hadir, Sakit: s.rekap.Sakit, Izin: s.rekap.Izin, Alpha: s.rekap.Alpha,
    }));
    exportToExcel(data, `Rekap_Absensi_${active.kelasLabel}_${activeTahun.replace('/', '-')}`, showToast);
  };

  return (
    <div className="max-w-6xl mx-auto space-y-4 animate-fade-in">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h2 className="text-lg font-black text-slate-800">👥 Absensi Siswa</h2>
          <p className="text-xs text-slate-500">Tahun Ajaran {activeTahun} · Semester {activeSemester} · {totalHariTercatat} hari tercatat</p>
        </div>
        <button onClick={handleExport} className="flex items-center gap-1.5 bg-green-600 text-white text-xs font-bold px-3 py-2 rounded-xl hover:bg-green-700 transition">
          <Download size={14} /> Export Excel
        </button>
      </div>

      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {kelasList.map(k => (
          <button key={k.dbId} onClick={() => setSelKelas(k.dbId)} className={`shrink-0 px-3.5 py-2 rounded-xl text-xs font-bold transition ${(active && active.dbId === k.dbId) ? 'bg-purple-700 text-white' : 'bg-white text-slate-500 border border-purple-100 hover:bg-purple-50'}`}>
            {k.kelasLabel}
          </button>
        ))}
      </div>

      {!active ? <p className="text-sm text-slate-400 italic">Memuat data kelas...</p> : (
        <div className="bg-white rounded-2xl border border-purple-100 shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-purple-50 text-purple-700">
                  <th className="text-left font-black text-xs px-4 py-3">Nama Siswa</th>
                  <th className="font-black text-xs px-2 py-3">Hadir</th>
                  <th className="font-black text-xs px-2 py-3">Sakit</th>
                  <th className="font-black text-xs px-2 py-3">Izin</th>
                  <th className="font-black text-xs px-2 py-3">Alpha</th>
                  <th className="font-black text-xs px-2 py-3">% Hadir</th>
                </tr>
              </thead>
              <tbody>
                {rekapPerSiswa.length === 0 ? (
                  <tr><td colSpan={6} className="text-center py-8 text-slate-400 text-xs italic">Belum ada data siswa/absensi untuk kelas ini.</td></tr>
                ) : rekapPerSiswa.map((s, i) => {
                  const total = s.rekap.Hadir + s.rekap.Sakit + s.rekap.Izin + s.rekap.Alpha;
                  const pct = total ? Math.round((s.rekap.Hadir / total) * 100) : 0;
                  return (
                    <tr key={s.id} className={i % 2 ? 'bg-slate-50/50' : ''}>
                      <td className="px-4 py-2.5 font-semibold text-slate-700">{s.nama}</td>
                      <td className="text-center text-green-600 font-bold">{s.rekap.Hadir}</td>
                      <td className="text-center text-amber-500 font-bold">{s.rekap.Sakit}</td>
                      <td className="text-center text-blue-500 font-bold">{s.rekap.Izin}</td>
                      <td className="text-center text-red-500 font-bold">{s.rekap.Alpha}</td>
                      <td className="text-center">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${pct >= 90 ? 'bg-green-100 text-green-700' : pct >= 75 ? 'bg-amber-100 text-amber-700' : 'bg-red-100 text-red-600'}`}>{pct}%</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

// ==========================================
// 4) JURNAL PEMBELAJARAN (lintas guru + verifikasi)
// ==========================================
const KepsekJurnal = ({ rosterArr, semuaJurnal, verifikasiList, activeTahun, activeSemester, showToast }) => {
  const [selGuru, setSelGuru] = React.useState('semua');
  const [catatanInput, setCatatanInput] = React.useState({});

  const verifMap = React.useMemo(() => Object.fromEntries(verifikasiList.map(v => [v.refId, v])), [verifikasiList]);

  const list = selGuru === 'semua' ? semuaJurnal : semuaJurnal.filter(j => j.guruDbId === selGuru);

  const handleVerifikasi = async (j) => {
    const refId = `jurnal_${j.guruDbId}_${j.id}`;
    try {
      await setDoc(doc(db, 'users', KEPSEK_DB_ID, 'verifikasi', refId), {
        refId, tipe: 'jurnal', guruDbId: j.guruDbId, guruLabel: j.guruLabel, itemId: j.id,
        tanggalItem: j.tanggal || '', catatan: catatanInput[refId] || '', status: 'Diverifikasi',
        tanggalVerifikasi: getTodayDate(), tahun: activeTahun,
      }, { merge: true });
      showToast('Jurnal ditandai sudah diverifikasi');
    } catch (err) { showToast('Gagal menyimpan verifikasi', 'error'); }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-4 animate-fade-in">
      <div>
        <h2 className="text-lg font-black text-slate-800">📔 Jurnal Pembelajaran</h2>
        <p className="text-xs text-slate-500">Tahun Ajaran {activeTahun} · Semester {activeSemester} · {list.length} entri</p>
      </div>

      <select value={selGuru} onChange={e => setSelGuru(e.target.value)} className="w-full md:w-64 border border-purple-200 rounded-xl px-3 py-2 text-sm font-semibold text-slate-600 outline-none focus:border-purple-500">
        <option value="semua">Semua Guru</option>
        {rosterArr.map(r => <option key={r.dbId} value={r.dbId}>{r.namaGuru} — {r.label}</option>)}
      </select>

      <div className="space-y-2.5">
        {list.length === 0 && <p className="text-sm text-slate-400 italic text-center py-8">Belum ada jurnal pada periode ini.</p>}
        {list.map(j => {
          const refId = `jurnal_${j.guruDbId}_${j.id}`;
          const verif = verifMap[refId];
          return (
            <div key={refId} className="bg-white rounded-2xl border border-purple-100 shadow-sm p-4">
              <div className="flex items-start justify-between gap-3 flex-wrap mb-2">
                <div>
                  <p className="font-black text-slate-800 text-sm">{j.guruLabel} <span className="text-slate-400 font-semibold">· {j.kelasLabel}</span></p>
                  <p className="text-[11px] text-slate-400">{kepsekBulanIndo(j.tanggal)} {j.mapel ? `· ${j.mapel}` : ''}</p>
                </div>
                {verif ? (
                  <span className="flex items-center gap-1 text-[10px] font-bold text-green-600 bg-green-50 px-2.5 py-1 rounded-full"><CheckCircle2 size={12} /> Diverifikasi {kepsekBulanIndo(verif.tanggalVerifikasi)}</span>
                ) : (
                  <span className="flex items-center gap-1 text-[10px] font-bold text-slate-400 bg-slate-50 px-2.5 py-1 rounded-full"><AlertCircle size={12} /> Belum diverifikasi</span>
                )}
              </div>
              {j.tujuanPembelajaran && <p className="text-xs text-slate-600 mb-1"><strong>Tujuan:</strong> {j.tujuanPembelajaran}</p>}
              {j.materi && <p className="text-xs text-slate-600 mb-1"><strong>Materi:</strong> {j.materi}</p>}
              {j.kegiatan && <p className="text-xs text-slate-500 mb-1"><strong>Kegiatan:</strong> {j.kegiatan}</p>}
              {j.catatan && <p className="text-xs text-slate-500 italic">Catatan guru: {j.catatan}</p>}

              {!verif && (
                <div className="mt-3 pt-3 border-t border-purple-50 flex items-center gap-2 flex-wrap">
                  <input type="text" placeholder="Catatan verifikasi (opsional)..." value={catatanInput[refId] || ''} onChange={e => setCatatanInput(prev => ({ ...prev, [refId]: e.target.value }))} className="flex-1 min-w-[160px] border border-slate-200 rounded-lg px-3 py-1.5 text-xs outline-none focus:border-purple-400" />
                  <button onClick={() => handleVerifikasi(j)} className="flex items-center gap-1 bg-purple-700 text-white text-xs font-bold px-3 py-1.5 rounded-lg hover:bg-purple-800 transition"><ClipboardCheck size={13} /> Verifikasi</button>
                </div>
              )}
              {verif && verif.catatan && <p className="mt-2 text-[11px] text-green-700 bg-green-50 rounded-lg px-2.5 py-1.5"><strong>Catatan Kepala Sekolah:</strong> {verif.catatan}</p>}
            </div>
          );
        })}
      </div>
    </div>
  );
};

// ==========================================
// 5) PERANGKAT PEMBELAJARAN (lintas guru + verifikasi)
// ==========================================
const KepsekPerangkat = ({ rosterArr, verifikasiList, activeTahun, activeSemester, showToast }) => {
  const [selGuru, setSelGuru] = React.useState('semua');
  const semuaTools = React.useMemo(() => rosterArr.flatMap(r => r.tools.map(t => ({ ...t, guruLabel: r.namaGuru, guruDbId: r.dbId, kelasLabel: r.kelasLabel }))), [rosterArr]);
  const list = selGuru === 'semua' ? semuaTools : semuaTools.filter(t => t.guruDbId === selGuru);
  const verifMap = React.useMemo(() => Object.fromEntries(verifikasiList.map(v => [v.refId, v])), [verifikasiList]);

  const handleVerifikasi = async (t) => {
    const refId = `tools_${t.guruDbId}_${t.id}`;
    try {
      await setDoc(doc(db, 'users', KEPSEK_DB_ID, 'verifikasi', refId), {
        refId, tipe: 'perangkat', guruDbId: t.guruDbId, guruLabel: t.guruLabel, itemId: t.id,
        namaItem: t.nama || '', status: 'Diverifikasi', tanggalVerifikasi: getTodayDate(), tahun: activeTahun,
      }, { merge: true });
      showToast('Perangkat ditandai sudah diverifikasi');
    } catch (err) { showToast('Gagal menyimpan verifikasi', 'error'); }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-4 animate-fade-in">
      <div>
        <h2 className="text-lg font-black text-slate-800">📚 Perangkat Pembelajaran</h2>
        <p className="text-xs text-slate-500">Tahun Ajaran {activeTahun} · Semester {activeSemester} · {list.length} berkas</p>
      </div>

      <select value={selGuru} onChange={e => setSelGuru(e.target.value)} className="w-full md:w-64 border border-purple-200 rounded-xl px-3 py-2 text-sm font-semibold text-slate-600 outline-none focus:border-purple-500">
        <option value="semua">Semua Guru</option>
        {rosterArr.map(r => <option key={r.dbId} value={r.dbId}>{r.namaGuru} — {r.label}</option>)}
      </select>

      <div className="grid md:grid-cols-2 gap-3">
        {list.length === 0 && <p className="text-sm text-slate-400 italic text-center py-8 md:col-span-2">Belum ada perangkat pembelajaran yang diunggah pada periode ini.</p>}
        {list.map(t => {
          const refId = `tools_${t.guruDbId}_${t.id}`;
          const verif = verifMap[refId];
          return (
            <div key={refId} className="bg-white rounded-2xl border border-purple-100 shadow-sm p-4">
              <div className="flex items-start justify-between gap-2 mb-1.5">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-indigo-100 text-indigo-600 flex items-center justify-center shrink-0"><Folder size={15} /></div>
                  <div className="min-w-0">
                    <p className="font-bold text-slate-800 text-sm truncate">{t.nama || '(Tanpa nama)'}</p>
                    <p className="text-[10px] text-slate-400 truncate">{t.jenis || '-'} · {t.guruLabel} · {t.kelasLabel}{t.mapel ? ` · ${t.mapel}` : ''}</p>
                  </div>
                </div>
                {verif ? <CheckCircle2 size={16} className="text-green-500 shrink-0" /> : <AlertCircle size={16} className="text-slate-300 shrink-0" />}
              </div>
              <div className="flex items-center gap-2 mt-2">
                {t.link && <a href={t.link} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-[11px] font-bold text-blue-600 hover:underline"><ExternalLink size={12} /> Buka Berkas</a>}
                {!verif && <button onClick={() => handleVerifikasi(t)} className="ml-auto flex items-center gap-1 bg-purple-50 text-purple-700 text-[11px] font-bold px-2.5 py-1 rounded-lg hover:bg-purple-100 transition"><ClipboardCheck size={12} /> Verifikasi</button>}
                {verif && <span className="ml-auto text-[10px] font-bold text-green-600">Diverifikasi {kepsekBulanIndo(verif.tanggalVerifikasi)}</span>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

// ==========================================
// 6) REKAP NILAI SUMATIF
// ==========================================
const KepsekNilai = ({ rosterArr, studentsById, activeTahun, activeSemester, showToast }) => {
  const kelasList = rosterArr.filter(r => r.jenis === 'kelas');
  const [selKelas, setSelKelas] = React.useState('');
  const active = kelasList.find(k => k.dbId === selKelas) || kelasList[0];

  const mapelTersedia = active ? [...new Set(active.grades.map(g => g.mapel).filter(Boolean))].sort() : [];
  const [selMapel, setSelMapel] = React.useState('');
  const mapelAktif = mapelTersedia.includes(selMapel) ? selMapel : mapelTersedia[0];

  // Ambil pengaturan nilai (jumlah sumatif & bobot) milik Guru untuk mapel yang sedang dilihat,
  // supaya jumlah kolom S1..Sn dan cara hitung Nilai Akhir SAMA PERSIS dengan yang dipakai Guru.
  const [nilaiSettings, setNilaiSettings] = React.useState({ jumlahS: 4, bobotS: 70, bobotSAS: 30 });
  React.useEffect(() => {
    if (!active || !mapelAktif) return;
    const key = mapelAktif.replace(/\s/g, '_');
    const unsub = subscribeSemDoc(active.dbId, `nilaiSettings_${key}`, activeSemester, d => setNilaiSettings(nsFromDoc(d)));
    return () => unsub();
  }, [active && active.dbId, mapelAktif, activeSemester]);

  const { jumlahS, bobotS, bobotSAS } = nilaiSettings;
  const sNums = Array.from({ length: jumlahS }, (_, i) => i + 1);

  const hitungNilaiAkhir = React.useCallback((g) => hitungNilaiAkhirNS(g, nilaiSettings), [nilaiSettings]);

  // Gabungkan SEMUA siswa di kelas (bukan hanya yang sudah punya nilai), supaya kelihatan juga
  // siswa mana yang belum dinilai sama sekali oleh Guru.
  const rekap = React.useMemo(() => {
    if (!active || !mapelAktif) return [];
    const gradesById = Object.fromEntries(active.grades.filter(g => g.mapel === mapelAktif).map(g => [g.siswaId, g]));
    return active.students.map(s => {
      const g = gradesById[s.id] || {};
      return { siswaId: s.id, nama: s.nama, nilai: g, nilaiAkhir: hitungNilaiAkhir(g) };
    }).sort((a, b) => (a.nama || '').localeCompare(b.nama || ''));
  }, [active, mapelAktif, hitungNilaiAkhir]);

  const sudahDinilai = rekap.filter(r => r.nilaiAkhir !== null);
  const rataKelas = sudahDinilai.length
    ? Math.round((sudahDinilai.reduce((s, r) => s + r.nilaiAkhir, 0) / sudahDinilai.length) * 10) / 10
    : null;

  const handleExport = () => {
    if (!rekap.length) return showToast('Tidak ada data nilai untuk diexport', 'error');
    const data = rekap.map((r, i) => {
      const row = { No: i + 1, Nama: r.nama };
      sNums.forEach(n => { row[`S${n}`] = (r.nilai[`s${n}`] !== undefined && r.nilai[`s${n}`] !== '') ? r.nilai[`s${n}`] : ''; });
      row['SAS'] = r.nilai.sas || '';
      row['Nilai Akhir'] = r.nilaiAkhir ?? '';
      return row;
    });
    exportToExcel(data, `Rekap_Nilai_${active.kelasLabel}_${mapelAktif}_${activeTahun.replace('/', '-')}`, showToast);
  };

  return (
    <div className="max-w-6xl mx-auto space-y-4 animate-fade-in">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h2 className="text-lg font-black text-slate-800">📊 Rekap Nilai Sumatif</h2>
          <p className="text-xs text-slate-500">Tahun Ajaran {activeTahun} · Semester {activeSemester}{mapelAktif ? ` · Bobot Sumatif ${bobotS}% : SAS ${bobotSAS}%` : ''}</p>
        </div>
        <button onClick={handleExport} className="flex items-center gap-1.5 bg-green-600 text-white text-xs font-bold px-3 py-2 rounded-xl hover:bg-green-700 transition"><Download size={14} /> Export Excel</button>
      </div>

      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {kelasList.map(k => (
          <button key={k.dbId} onClick={() => { setSelKelas(k.dbId); setSelMapel(''); }} className={`shrink-0 px-3.5 py-2 rounded-xl text-xs font-bold transition ${(active && active.dbId === k.dbId) ? 'bg-purple-700 text-white' : 'bg-white text-slate-500 border border-purple-100 hover:bg-purple-50'}`}>{k.kelasLabel}</button>
        ))}
      </div>

      {mapelTersedia.length > 0 && (
        <select value={mapelAktif || ''} onChange={e => setSelMapel(e.target.value)} className="w-full md:w-64 border border-purple-200 rounded-xl px-3 py-2 text-sm font-semibold text-slate-600 outline-none focus:border-purple-500">
          {mapelTersedia.map(m => <option key={m} value={m}>{m}</option>)}
        </select>
      )}

      {mapelAktif && (
        <div className="flex flex-wrap gap-2">
          <div className="bg-purple-50 rounded-xl px-4 py-2.5 inline-flex items-center gap-2">
            <Award size={16} className="text-purple-600" /><span className="text-sm font-black text-purple-800">Rata-rata Kelas: {rataKelas ?? '-'}</span>
          </div>
          <div className="bg-slate-50 rounded-xl px-4 py-2.5 inline-flex items-center gap-2 text-slate-600">
            <CheckCircle2 size={16} className="text-green-500" /><span className="text-sm font-bold">{sudahDinilai.length} dari {rekap.length} siswa sudah dinilai</span>
          </div>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-purple-100 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="bg-purple-50 text-purple-700">
              <th className="text-left font-black text-xs px-4 py-3 sticky left-0 bg-purple-50">Nama Siswa</th>
              {sNums.map(n => <th key={n} className="font-black text-xs px-2 py-3 whitespace-nowrap">S{n}</th>)}
              <th className="font-black text-xs px-2 py-3 whitespace-nowrap">SAS</th>
              <th className="font-black text-xs px-3 py-3 whitespace-nowrap">Nilai Akhir</th>
            </tr></thead>
            <tbody>
              {!mapelAktif || rekap.length === 0 ? (
                <tr><td colSpan={sNums.length + 3} className="text-center py-8 text-slate-400 text-xs italic">Belum ada nilai tercatat untuk mata pelajaran ini.</td></tr>
              ) : rekap.map((r, i) => (
                <tr key={r.siswaId} className={i % 2 ? 'bg-slate-50/50' : ''}>
                  <td className="px-4 py-2.5 font-semibold text-slate-700 whitespace-nowrap sticky left-0" style={{ background: i % 2 ? '#f8fafc' : '#fff' }}>{r.nama}</td>
                  {sNums.map(n => {
                    const v = r.nilai[`s${n}`];
                    const has = v !== undefined && v !== '';
                    return <td key={n} className={`text-center px-2 py-2.5 ${has ? 'text-slate-700 font-semibold' : 'text-slate-300'}`}>{has ? v : '-'}</td>;
                  })}
                  <td className={`text-center px-2 py-2.5 ${r.nilai.sas ? 'text-slate-700 font-semibold' : 'text-slate-300'}`}>{r.nilai.sas || '-'}</td>
                  <td className="text-center px-3 py-2.5">
                    {r.nilaiAkhir !== null ? (
                      <span className={`inline-block px-2.5 py-1 rounded-full text-xs font-black ${r.nilaiAkhir >= 75 ? 'bg-green-100 text-green-700' : r.nilaiAkhir >= 60 ? 'bg-amber-100 text-amber-700' : 'bg-red-100 text-red-600'}`}>{r.nilaiAkhir}</span>
                    ) : <span className="text-slate-300 text-xs font-bold">Belum ada</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

// ==========================================
// 7) PENILAIAN KINERJA GURU
// ==========================================
const KEPSEK_KINERJA_ASPEK = [
  { key: 'pedagogik', label: 'Kompetensi Pedagogik' },
  { key: 'profesional', label: 'Kompetensi Profesional' },
  { key: 'kepribadian', label: 'Kompetensi Kepribadian' },
  { key: 'sosial', label: 'Kompetensi Sosial' },
  { key: 'kedisiplinan', label: 'Kedisiplinan & Administrasi' },
];

const KepsekKinerja = ({ rosterArr, evaluasiList, activeTahun, activeSemester, showToast }) => {
  const emptyForm = { guruDbId: '', pedagogik: 80, profesional: 80, kepribadian: 80, sosial: 80, kedisiplinan: 80, catatan: '' };
  const [form, setForm] = React.useState(emptyForm);
  const [showModal, setShowModal] = React.useState(false);
  const [editingId, setEditingId] = React.useState(null);

  const listPeriode = evaluasiList.filter(e => e.tahun === activeTahun && e.semester === activeSemester)
    .sort((a, b) => (b.tanggal || '').localeCompare(a.tanggal || ''));

  const hitungNilaiAkhir = (f) => Math.round(KEPSEK_KINERJA_ASPEK.reduce((s, a) => s + (Number(f[a.key]) || 0), 0) / KEPSEK_KINERJA_ASPEK.length);

  const handleOpenNew = () => { setForm(emptyForm); setEditingId(null); setShowModal(true); };
  const handleEdit = (e) => { setForm({ guruDbId: e.guruDbId, pedagogik: e.pedagogik, profesional: e.profesional, kepribadian: e.kepribadian, sosial: e.sosial, kedisiplinan: e.kedisiplinan, catatan: e.catatan || '' }); setEditingId(e.id); setShowModal(true); };
  const handleClose = () => { setShowModal(false); setEditingId(null); setForm(emptyForm); };

  const handleSubmit = async (ev) => {
    ev.preventDefault();
    if (!form.guruDbId) return showToast('Pilih guru terlebih dahulu', 'error');
    const guru = rosterArr.find(r => r.dbId === form.guruDbId);
    const nilaiAkhir = hitungNilaiAkhir(form);
    const payload = { ...form, guruLabel: guru ? guru.namaGuru : '-', guruKelas: guru ? guru.label : '-', nilaiAkhir, tahun: activeTahun, semester: activeSemester, tanggal: getTodayDate() };
    try {
      if (editingId) {
        await updateDoc(doc(db, 'users', KEPSEK_DB_ID, 'evaluasiKinerja', editingId), payload);
        showToast('Penilaian kinerja diperbarui');
      } else {
        await setDoc(doc(db, 'users', KEPSEK_DB_ID, 'evaluasiKinerja', generateId()), payload);
        showToast('Penilaian kinerja tersimpan');
      }
      handleClose();
    } catch (err) { showToast('Gagal menyimpan penilaian', 'error'); }
  };

  const handleDelete = async (id) => {
    try { await deleteDoc(doc(db, 'users', KEPSEK_DB_ID, 'evaluasiKinerja', id)); showToast('Penilaian dihapus'); }
    catch (err) { showToast('Gagal menghapus', 'error'); }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-4 animate-fade-in">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h2 className="text-lg font-black text-slate-800">⭐ Penilaian Kinerja Guru</h2>
          <p className="text-xs text-slate-500">Tahun Ajaran {activeTahun} · Semester {activeSemester}</p>
        </div>
        <button onClick={handleOpenNew} className="flex items-center gap-1.5 bg-purple-700 text-white text-xs font-bold px-3.5 py-2.5 rounded-xl hover:bg-purple-800 transition"><Plus size={15} /> Nilai Guru</button>
      </div>

      <div className="grid md:grid-cols-2 gap-3">
        {listPeriode.length === 0 && <p className="text-sm text-slate-400 italic text-center py-8 md:col-span-2">Belum ada penilaian kinerja pada semester ini.</p>}
        {listPeriode.map(e => (
          <div key={e.id} className="bg-white rounded-2xl border border-purple-100 shadow-sm p-4">
            <div className="flex items-start justify-between gap-2 mb-2">
              <div>
                <p className="font-black text-slate-800 text-sm">{e.guruLabel}</p>
                <p className="text-[11px] text-slate-400">{e.guruKelas} · {kepsekBulanIndo(e.tanggal)}</p>
              </div>
              <div className="text-center shrink-0">
                <p className="text-2xl font-black text-purple-700 leading-none">{e.nilaiAkhir}</p>
                <p className="text-[9px] font-bold text-slate-400">NILAI AKHIR</p>
              </div>
            </div>
            <div className="grid grid-cols-5 gap-1 mb-2">
              {KEPSEK_KINERJA_ASPEK.map(a => (
                <div key={a.key} className="text-center bg-slate-50 rounded-lg py-1.5">
                  <p className="text-xs font-black text-slate-700">{e[a.key]}</p>
                  <p className="text-[7px] font-bold text-slate-400 uppercase leading-tight">{a.label.split(' ')[a.label.split(' ').length - 1]}</p>
                </div>
              ))}
            </div>
            {e.catatan && <p className="text-[11px] text-slate-500 italic mb-2">"{e.catatan}"</p>}
            <div className="flex items-center gap-2 pt-2 border-t border-purple-50">
              <button onClick={() => handleEdit(e)} className="flex items-center gap-1 text-[11px] font-bold text-blue-600 hover:bg-blue-50 px-2 py-1 rounded-lg"><Edit2 size={12} /> Edit</button>
              <button onClick={() => handleDelete(e.id)} className="flex items-center gap-1 text-[11px] font-bold text-red-500 hover:bg-red-50 px-2 py-1 rounded-lg"><Trash2 size={12} /> Hapus</button>
            </div>
          </div>
        ))}
      </div>

      <Modal isOpen={showModal} onClose={handleClose} title={editingId ? 'Ubah Penilaian Kinerja' : 'Penilaian Kinerja Guru'}>
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="text-xs font-bold text-slate-500 block mb-1">Pilih Guru</label>
            <select value={form.guruDbId} onChange={e => setForm({ ...form, guruDbId: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-purple-400" required>
              <option value="">-- Pilih Guru --</option>
              {rosterArr.map(r => <option key={r.dbId} value={r.dbId}>{r.namaGuru} — {r.label}</option>)}
            </select>
          </div>
          {KEPSEK_KINERJA_ASPEK.map(a => (
            <div key={a.key}>
              <label className="text-xs font-bold text-slate-500 flex justify-between mb-1"><span>{a.label}</span><span className="text-purple-700">{form[a.key]}</span></label>
              <input type="range" min="0" max="100" value={form[a.key]} onChange={e => setForm({ ...form, [a.key]: Number(e.target.value) })} className="w-full accent-purple-600" />
            </div>
          ))}
          <div className="bg-purple-50 rounded-xl px-3 py-2.5 flex items-center justify-between">
            <span className="text-xs font-bold text-purple-700">Nilai Akhir (rata-rata)</span>
            <span className="text-xl font-black text-purple-800">{hitungNilaiAkhir(form)}</span>
          </div>
          <div>
            <label className="text-xs font-bold text-slate-500 block mb-1">Catatan Pembinaan (opsional)</label>
            <textarea value={form.catatan} onChange={e => setForm({ ...form, catatan: e.target.value })} rows={3} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-purple-400" placeholder="Masukan atau arahan untuk guru..."></textarea>
          </div>
          <button type="submit" className="w-full bg-purple-700 text-white font-bold py-3 rounded-xl hover:bg-purple-800 transition flex items-center justify-center gap-2"><Save size={16} /> Simpan Penilaian</button>
        </form>
      </Modal>
    </div>
  );
};

// ==========================================
// 8) CATATAN & TINDAK LANJUT
// ==========================================
const KepsekCatatan = ({ rosterArr, catatanList, activeTahun, showToast }) => {
  const emptyForm = { guruDbId: '', judul: '', deskripsi: '', status: 'Baru', tenggat: '' };
  const [form, setForm] = React.useState(emptyForm);
  const [showModal, setShowModal] = React.useState(false);
  const [editingId, setEditingId] = React.useState(null);
  const [filterStatus, setFilterStatus] = React.useState('semua');

  const list = catatanList.filter(c => filterStatus === 'semua' || c.status === filterStatus)
    .sort((a, b) => (b.tanggalDibuat || '').localeCompare(a.tanggalDibuat || ''));

  const handleOpenNew = () => { setForm(emptyForm); setEditingId(null); setShowModal(true); };
  const handleEdit = (c) => { setForm({ guruDbId: c.guruDbId || '', judul: c.judul || '', deskripsi: c.deskripsi || '', status: c.status || 'Baru', tenggat: c.tenggat || '' }); setEditingId(c.id); setShowModal(true); };
  const handleClose = () => { setShowModal(false); setEditingId(null); setForm(emptyForm); };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.judul) return showToast('Judul catatan wajib diisi', 'error');
    const guru = rosterArr.find(r => r.dbId === form.guruDbId);
    const payload = { ...form, guruLabel: guru ? guru.namaGuru : 'Umum / Sekolah', tahun: activeTahun };
    try {
      if (editingId) {
        await updateDoc(doc(db, 'users', KEPSEK_DB_ID, 'catatanTindakLanjut', editingId), payload);
        showToast('Catatan diperbarui');
      } else {
        await setDoc(doc(db, 'users', KEPSEK_DB_ID, 'catatanTindakLanjut', generateId()), { ...payload, tanggalDibuat: getTodayDate() });
        showToast('Catatan ditambahkan');
      }
      handleClose();
    } catch (err) { showToast('Gagal menyimpan catatan', 'error'); }
  };

  const handleDelete = async (id) => {
    try { await deleteDoc(doc(db, 'users', KEPSEK_DB_ID, 'catatanTindakLanjut', id)); showToast('Catatan dihapus'); }
    catch (err) { showToast('Gagal menghapus', 'error'); }
  };

  const quickStatus = async (c, status) => {
    try { await updateDoc(doc(db, 'users', KEPSEK_DB_ID, 'catatanTindakLanjut', c.id), { status }); showToast(`Status diubah menjadi "${status}"`); }
    catch (err) { showToast('Gagal mengubah status', 'error'); }
  };

  const STATUS_COLOR = { Baru: 'bg-red-100 text-red-600', Proses: 'bg-amber-100 text-amber-700', Selesai: 'bg-green-100 text-green-700' };

  return (
    <div className="max-w-6xl mx-auto space-y-4 animate-fade-in">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h2 className="text-lg font-black text-slate-800">📝 Catatan & Tindak Lanjut</h2>
          <p className="text-xs text-slate-500">Pembinaan dan tindak lanjut hasil monitoring</p>
        </div>
        <button onClick={handleOpenNew} className="flex items-center gap-1.5 bg-purple-700 text-white text-xs font-bold px-3.5 py-2.5 rounded-xl hover:bg-purple-800 transition"><Plus size={15} /> Catatan Baru</button>
      </div>

      <div className="flex gap-1.5 bg-white rounded-xl p-1 border border-purple-100 w-fit">
        {[['semua', 'Semua'], ['Baru', 'Baru'], ['Proses', 'Proses'], ['Selesai', 'Selesai']].map(([v, l]) => (
          <button key={v} onClick={() => setFilterStatus(v)} className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${filterStatus === v ? 'bg-purple-700 text-white' : 'text-slate-500 hover:bg-purple-50'}`}>{l}</button>
        ))}
      </div>

      <div className="space-y-2.5">
        {list.length === 0 && <p className="text-sm text-slate-400 italic text-center py-8">Belum ada catatan tindak lanjut.</p>}
        {list.map(c => (
          <div key={c.id} className="bg-white rounded-2xl border border-purple-100 shadow-sm p-4">
            <div className="flex items-start justify-between gap-2 mb-1.5">
              <div>
                <p className="font-black text-slate-800 text-sm">{c.judul}</p>
                <p className="text-[11px] text-slate-400">{c.guruLabel || 'Umum / Sekolah'} · Dibuat {kepsekBulanIndo(c.tanggalDibuat)}{c.tenggat ? ` · Tenggat ${kepsekBulanIndo(c.tenggat)}` : ''}</p>
              </div>
              <span className={`shrink-0 px-2.5 py-1 rounded-full text-[10px] font-bold ${STATUS_COLOR[c.status] || STATUS_COLOR.Baru}`}>{c.status || 'Baru'}</span>
            </div>
            {c.deskripsi && <p className="text-xs text-slate-500 mb-2">{c.deskripsi}</p>}
            <div className="flex items-center gap-2 flex-wrap pt-2 border-t border-purple-50">
              {['Baru', 'Proses', 'Selesai'].filter(s => s !== c.status).map(s => (
                <button key={s} onClick={() => quickStatus(c, s)} className="text-[10px] font-bold text-slate-500 bg-slate-50 hover:bg-slate-100 px-2 py-1 rounded-lg">→ {s}</button>
              ))}
              <button onClick={() => handleEdit(c)} className="ml-auto flex items-center gap-1 text-[11px] font-bold text-blue-600 hover:bg-blue-50 px-2 py-1 rounded-lg"><Edit2 size={12} /> Edit</button>
              <button onClick={() => handleDelete(c.id)} className="flex items-center gap-1 text-[11px] font-bold text-red-500 hover:bg-red-50 px-2 py-1 rounded-lg"><Trash2 size={12} /> Hapus</button>
            </div>
          </div>
        ))}
      </div>

      <Modal isOpen={showModal} onClose={handleClose} title={editingId ? 'Ubah Catatan' : 'Catatan Tindak Lanjut Baru'}>
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="text-xs font-bold text-slate-500 block mb-1">Terkait Guru (opsional)</label>
            <select value={form.guruDbId} onChange={e => setForm({ ...form, guruDbId: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-purple-400">
              <option value="">Umum / Sekolah</option>
              {rosterArr.map(r => <option key={r.dbId} value={r.dbId}>{r.namaGuru} — {r.label}</option>)}
            </select>
          </div>
          <div>
            <label className="text-xs font-bold text-slate-500 block mb-1">Judul</label>
            <input type="text" value={form.judul} onChange={e => setForm({ ...form, judul: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-purple-400" required />
          </div>
          <div>
            <label className="text-xs font-bold text-slate-500 block mb-1">Deskripsi / Rencana Tindak Lanjut</label>
            <textarea value={form.deskripsi} onChange={e => setForm({ ...form, deskripsi: e.target.value })} rows={3} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-purple-400"></textarea>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-bold text-slate-500 block mb-1">Status</label>
              <select value={form.status} onChange={e => setForm({ ...form, status: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-purple-400">
                <option value="Baru">Baru</option><option value="Proses">Proses</option><option value="Selesai">Selesai</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-bold text-slate-500 block mb-1">Tenggat (opsional)</label>
              <input type="date" value={form.tenggat} onChange={e => setForm({ ...form, tenggat: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-purple-400" />
            </div>
          </div>
          <button type="submit" className="w-full bg-purple-700 text-white font-bold py-3 rounded-xl hover:bg-purple-800 transition flex items-center justify-center gap-2"><Save size={16} /> Simpan Catatan</button>
        </form>
      </Modal>
    </div>
  );
};

// ==========================================
// 9) LAPORAN
// ==========================================
const KepsekLaporan = ({ rosterArr, evaluasiList, catatanList, settings, profile, activeTahun, activeSemester, showToast }) => {
  const handleExportRekapGuru = () => {
    const data = rosterArr.map((r, i) => ({
      No: i + 1, Guru: r.namaGuru, Jabatan: r.label, 'Jumlah Siswa': r.jenis === 'kelas' ? r.students.length : '-',
      'Absen Hari Ini': r.sudahAbsenHariIni ? 'Sudah' : 'Belum', 'Jurnal Bulan Ini': r.jumlahJurnalBulanIni,
      'Jumlah Perangkat': r.jumlahTools, 'Kelengkapan Nilai (%)': r.kelengkapanNilai,
    }));
    exportToExcel(data, `Laporan_Monitoring_Guru_${activeTahun.replace('/', '-')}`, showToast);
  };

  const handleExportKinerja = () => {
    const data = evaluasiList.filter(e => e.tahun === activeTahun).map((e, i) => ({
      No: i + 1, Guru: e.guruLabel, Jabatan: e.guruKelas, Semester: e.semester, Tanggal: e.tanggal,
      Pedagogik: e.pedagogik, Profesional: e.profesional, Kepribadian: e.kepribadian, Sosial: e.sosial,
      Kedisiplinan: e.kedisiplinan, 'Nilai Akhir': e.nilaiAkhir, Catatan: e.catatan || '-',
    }));
    exportToExcel(data, `Laporan_Kinerja_Guru_${activeTahun.replace('/', '-')}`, showToast);
  };

  const handleExportCatatan = () => {
    const data = catatanList.filter(c => c.tahun === activeTahun).map((c, i) => ({
      No: i + 1, Judul: c.judul, Guru: c.guruLabel || 'Umum', Status: c.status, 'Tanggal Dibuat': c.tanggalDibuat,
      Tenggat: c.tenggat || '-', Deskripsi: c.deskripsi || '-',
    }));
    exportToExcel(data, `Laporan_Tindak_Lanjut_${activeTahun.replace('/', '-')}`, showToast);
  };

  const handleExportSiswa = () => {
    const data = rosterArr.filter(r => r.jenis === 'kelas').flatMap(r =>
      r.students.map((s, i) => ({ Kelas: r.kelasLabel, Nama: s.nama, NISN: s.nisn || '-', NIS: s.nis || '-', 'Jenis Kelamin': s.jk || '-' }))
    );
    exportToExcel(data, `Laporan_Data_Siswa_${activeTahun.replace('/', '-')}`, showToast);
  };

  const handlePrintRingkasan = async () => {
    try {
      const JsPDF = await loadJsPDF();
      const pdf = new JsPDF({ unit: 'mm', format: 'a4' });
      const totalSiswaKelas = rosterArr.filter(r => r.jenis === 'kelas').reduce((s, r) => s + r.students.length, 0);
      let y = 18;
      pdf.setFont('helvetica', 'bold'); pdf.setFontSize(13);
      pdf.text(settings.namaSekolah || 'SEKOLAH DASAR', 105, y, { align: 'center' }); y += 6;
      pdf.setFontSize(11); pdf.text('LAPORAN RINGKASAN MONITORING KEPALA SEKOLAH', 105, y, { align: 'center' }); y += 5;
      pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9);
      pdf.text(`Tahun Ajaran ${activeTahun} · Semester ${activeSemester}`, 105, y, { align: 'center' }); y += 10;

      pdf.setFont('helvetica', 'bold'); pdf.setFontSize(10); pdf.text('Ringkasan Umum', 14, y); y += 6;
      pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9);
      const ringkasan = [
        `Jumlah Guru: ${rosterArr.length} (6 Guru Kelas, 3 Guru Mapel)`,
        `Jumlah Siswa: ${totalSiswaKelas}`,
        `Guru sudah mengisi absensi hari ini: ${rosterArr.filter(r => r.jenis === 'kelas' && r.sudahAbsenHariIni).length} dari ${rosterArr.filter(r => r.jenis === 'kelas').length}`,
        `Guru belum mengisi jurnal bulan ini: ${rosterArr.filter(r => r.jumlahJurnalBulanIni === 0).length}`,
        `Catatan tindak lanjut belum selesai: ${catatanList.filter(c => c.status !== 'Selesai').length}`,
      ];
      ringkasan.forEach(line => { pdf.text(`•  ${line}`, 16, y); y += 6; });
      y += 4;

      pdf.setFont('helvetica', 'bold'); pdf.setFontSize(10); pdf.text('Rekap per Guru', 14, y); y += 6;
      pdf.setFontSize(8);
      pdf.text('Guru', 16, y); pdf.text('Siswa', 95, y); pdf.text('Absen', 115, y); pdf.text('Jurnal', 140, y); pdf.text('Nilai(%)', 165, y);
      y += 4; pdf.line(14, y, 196, y); y += 4;
      pdf.setFont('helvetica', 'normal');
      rosterArr.forEach(r => {
        if (y > 275) { pdf.addPage(); y = 18; }
        pdf.text(String(r.namaGuru).slice(0, 32), 16, y);
        pdf.text(r.jenis === 'kelas' ? String(r.students.length) : '-', 95, y);
        pdf.text(r.sudahAbsenHariIni ? 'Ya' : 'Tidak', 115, y);
        pdf.text(String(r.jumlahJurnalBulanIni), 140, y);
        pdf.text(`${r.kelengkapanNilai}%`, 165, y);
        y += 5.5;
      });

      y += 8;
      if (y > 260) { pdf.addPage(); y = 18; }
      const tglTTD = new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
      pdf.setFontSize(9);
      pdf.text(`${settings.kotaTandatangan || '.....................'}, ${tglTTD}`, 140, y); y += 5;
      pdf.text('Kepala Sekolah,', 140, y); y += 20;
      pdf.setFont('helvetica', 'bold'); pdf.text(profile?.nama || '(...........................)', 140, y); y += 5;
      pdf.setFont('helvetica', 'normal'); pdf.text(`NIP. ${profile?.nip || '-'}`, 140, y);

      pdf.save(`Laporan_Ringkasan_Kepsek_${activeTahun.replace('/', '-')}.pdf`);
      showToast('Laporan PDF berhasil diunduh!');
    } catch (err) { console.error(err); showToast('Gagal membuat laporan PDF', 'error'); }
  };

  const LAPORAN_ITEMS = [
    { title: 'Laporan Monitoring Guru', desc: 'Rekap kelengkapan absensi, jurnal, perangkat & nilai tiap guru (Excel)', icon: GraduationCap, action: handleExportRekapGuru },
    { title: 'Laporan Penilaian Kinerja', desc: 'Seluruh hasil penilaian kinerja guru tahun ajaran ini (Excel)', icon: Star, action: handleExportKinerja },
    { title: 'Laporan Catatan & Tindak Lanjut', desc: 'Rekap catatan pembinaan beserta status tindak lanjutnya (Excel)', icon: ClipboardList, action: handleExportCatatan },
    { title: 'Data Siswa Seluruh Kelas', desc: 'Daftar seluruh siswa dari kelas 1 sampai 6 (Excel)', icon: Users, action: handleExportSiswa },
    { title: 'Ringkasan Monitoring (PDF)', desc: 'Laporan ringkas siap cetak & tanda tangan untuk arsip sekolah', icon: FileText, action: handlePrintRingkasan },
  ];

  return (
    <div className="max-w-5xl mx-auto space-y-4 animate-fade-in">
      <div>
        <h2 className="text-lg font-black text-slate-800">📋 Laporan</h2>
        <p className="text-xs text-slate-500">Tahun Ajaran {activeTahun} · Semester {activeSemester}</p>
      </div>
      <div className="grid md:grid-cols-2 gap-3">
        {LAPORAN_ITEMS.map((item, i) => (
          <button key={i} onClick={item.action} className="text-left bg-white rounded-2xl border border-purple-100 shadow-sm p-4 flex items-start gap-3 hover:shadow-md hover:-translate-y-0.5 transition-all">
            <div className="w-10 h-10 rounded-xl bg-purple-100 text-purple-700 flex items-center justify-center shrink-0"><item.icon size={19} /></div>
            <div className="flex-1 min-w-0">
              <p className="font-black text-slate-800 text-sm">{item.title}</p>
              <p className="text-[11px] text-slate-500 mt-0.5">{item.desc}</p>
            </div>
            <Download size={16} className="text-slate-300 shrink-0 mt-1" />
          </button>
        ))}
      </div>
    </div>
  );
};

// ==========================================
// 10) PENGATURAN KEPALA SEKOLAH
// ==========================================
const KepsekSettings = ({ settings: initialSettings, profile: initialProfile, activeTahun, showToast }) => {
  const [settingsForm, setSettingsForm] = React.useState(initialSettings);
  const [profileForm, setProfileForm] = React.useState(initialProfile);
  const [pwForm, setPwForm] = React.useState({ lama: '', baru: '', konfirmasi: '' });
  const [showPw, setShowPw] = React.useState(false);

  React.useEffect(() => setSettingsForm(initialSettings), [initialSettings]);
  React.useEffect(() => setProfileForm(initialProfile), [initialProfile]);

  const handleUploadLogo = (e) => {
    const file = e.target.files[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => setSettingsForm(prev => ({ ...prev, logoUrl: ev.target.result }));
    reader.readAsDataURL(file);
  };
  const handleUploadFoto = (e) => {
    const file = e.target.files[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => setProfileForm(prev => ({ ...prev, foto: ev.target.result }));
    reader.readAsDataURL(file);
  };

  const handleSaveSekolah = async () => {
    try {
      await setDoc(doc(db, 'users', KEPSEK_DB_ID, 'data', 'settings'), { logoUrl: settingsForm.logoUrl || '', namaSekolah: settingsForm.namaSekolah || '', kotaTandatangan: settingsForm.kotaTandatangan || '' }, { merge: true });
      showToast('Pengaturan sekolah tersimpan');
    } catch (err) { showToast('Gagal menyimpan pengaturan', 'error'); }
  };

  const handleSaveProfile = async () => {
    try {
      const profileDocId = `profile_${activeTahun.replace('/', '_')}`;
      await setDoc(doc(db, 'users', KEPSEK_DB_ID, 'data', profileDocId), { nama: profileForm.nama || '', nip: profileForm.nip || '', foto: profileForm.foto || '' }, { merge: true });
      showToast('Profil Kepala Sekolah tersimpan');
    } catch (err) { showToast('Gagal menyimpan profil', 'error'); }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    const currentPass = settingsForm.password || KEPSEK_DEFAULT_PASSWORD;
    if (pwForm.lama !== currentPass) return showToast('Password lama salah', 'error');
    if (!pwForm.baru || pwForm.baru.length < 4) return showToast('Password baru minimal 4 karakter', 'error');
    if (pwForm.baru !== pwForm.konfirmasi) return showToast('Konfirmasi password tidak cocok', 'error');
    try {
      await setDoc(doc(db, 'users', KEPSEK_DB_ID, 'data', 'settings'), { password: pwForm.baru }, { merge: true });
      setPwForm({ lama: '', baru: '', konfirmasi: '' });
      showToast('Password berhasil diubah');
    } catch (err) { showToast('Gagal mengubah password', 'error'); }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-4 animate-fade-in">
      <div>
        <h2 className="text-lg font-black text-slate-800">⚙️ Pengaturan</h2>
        <p className="text-xs text-slate-500">Profil, identitas sekolah, dan keamanan akun Kepala Sekolah</p>
      </div>

      <div className="bg-white rounded-2xl border border-purple-100 shadow-sm p-4 space-y-3.5">
        <h3 className="font-black text-slate-700 text-sm flex items-center gap-2"><User size={16} className="text-purple-600" /> Profil Kepala Sekolah</h3>
        <div className="flex items-center gap-3">
          <div className="w-16 h-16 rounded-2xl overflow-hidden bg-purple-100 flex items-center justify-center shrink-0 border-2 border-purple-200">
            {profileForm?.foto ? <img src={profileForm.foto} className="w-full h-full object-cover" /> : <User size={26} className="text-purple-400" />}
          </div>
          <label className="flex items-center gap-1.5 bg-purple-50 text-purple-700 text-xs font-bold px-3 py-2 rounded-xl cursor-pointer hover:bg-purple-100 transition">
            <Upload size={13} /> Unggah Foto
            <input type="file" accept="image/*" className="hidden" onChange={handleUploadFoto} />
          </label>
        </div>
        <div>
          <label className="text-xs font-bold text-slate-500 block mb-1">Nama Lengkap</label>
          <input type="text" value={profileForm?.nama || ''} onChange={e => setProfileForm({ ...profileForm, nama: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-purple-400" placeholder="Nama Kepala Sekolah" />
        </div>
        <div>
          <label className="text-xs font-bold text-slate-500 block mb-1">NIP</label>
          <input type="text" value={profileForm?.nip || ''} onChange={e => setProfileForm({ ...profileForm, nip: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-purple-400" placeholder="Nomor Induk Pegawai" />
        </div>
        <button onClick={handleSaveProfile} className="w-full bg-purple-700 text-white font-bold py-2.5 rounded-xl hover:bg-purple-800 transition flex items-center justify-center gap-2"><Save size={15} /> Simpan Profil</button>
      </div>

      <div className="bg-white rounded-2xl border border-purple-100 shadow-sm p-4 space-y-3.5">
        <h3 className="font-black text-slate-700 text-sm flex items-center gap-2"><ImageIcon size={16} className="text-purple-600" /> Identitas Sekolah</h3>
        <div className="flex items-center gap-3">
          <div className="w-16 h-16 rounded-2xl overflow-hidden bg-slate-100 flex items-center justify-center shrink-0 border-2 border-slate-200">
            {settingsForm?.logoUrl ? <img src={settingsForm.logoUrl} className="w-full h-full object-contain p-1.5" /> : <ImageIcon size={24} className="text-slate-300" />}
          </div>
          <label className="flex items-center gap-1.5 bg-slate-50 text-slate-600 text-xs font-bold px-3 py-2 rounded-xl cursor-pointer hover:bg-slate-100 transition">
            <Upload size={13} /> Unggah Logo
            <input type="file" accept="image/*" className="hidden" onChange={handleUploadLogo} />
          </label>
        </div>
        <div>
          <label className="text-xs font-bold text-slate-500 block mb-1">Nama Sekolah</label>
          <input type="text" value={settingsForm?.namaSekolah || ''} onChange={e => setSettingsForm({ ...settingsForm, namaSekolah: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-purple-400" />
        </div>
        <div>
          <label className="text-xs font-bold text-slate-500 block mb-1">Kota untuk Tanda Tangan Laporan</label>
          <input type="text" value={settingsForm?.kotaTandatangan || ''} onChange={e => setSettingsForm({ ...settingsForm, kotaTandatangan: e.target.value })} className="w-full border border-slate-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-purple-400" placeholder="Contoh: Jakarta" />
        </div>
        <button onClick={handleSaveSekolah} className="w-full bg-purple-700 text-white font-bold py-2.5 rounded-xl hover:bg-purple-800 transition flex items-center justify-center gap-2"><Save size={15} /> Simpan Identitas Sekolah</button>
      </div>

      <div className="bg-white rounded-2xl border border-purple-100 shadow-sm p-4 space-y-3.5">
        <h3 className="font-black text-slate-700 text-sm flex items-center gap-2"><Lock size={16} className="text-purple-600" /> Ubah Password Masuk</h3>
        <form onSubmit={handleChangePassword} className="space-y-3">
          <div className="relative">
            <input type={showPw ? 'text' : 'password'} value={pwForm.lama} onChange={e => setPwForm({ ...pwForm, lama: e.target.value })} placeholder="Password lama" className="w-full border border-slate-200 rounded-xl px-3 py-2.5 pr-10 text-sm outline-none focus:border-purple-400" required />
          </div>
          <div className="relative">
            <input type={showPw ? 'text' : 'password'} value={pwForm.baru} onChange={e => setPwForm({ ...pwForm, baru: e.target.value })} placeholder="Password baru" className="w-full border border-slate-200 rounded-xl px-3 py-2.5 pr-10 text-sm outline-none focus:border-purple-400" required />
          </div>
          <div className="relative">
            <input type={showPw ? 'text' : 'password'} value={pwForm.konfirmasi} onChange={e => setPwForm({ ...pwForm, konfirmasi: e.target.value })} placeholder="Konfirmasi password baru" className="w-full border border-slate-200 rounded-xl px-3 py-2.5 pr-10 text-sm outline-none focus:border-purple-400" required />
            <button type="button" onClick={() => setShowPw(!showPw)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400">{showPw ? <EyeOff size={16} /> : <Eye size={16} />}</button>
          </div>
          <button type="submit" className="w-full bg-slate-800 text-white font-bold py-2.5 rounded-xl hover:bg-slate-900 transition flex items-center justify-center gap-2"><Shield size={15} /> Ubah Password</button>
        </form>
      </div>
    </div>
  );
};
