import { FinancialKriteria, FinancialTransaction } from "../types";
export { listPeriodeOptions } from "./saran";

/** Kriteria yang dikelola di tab tersendiri (Qurban/Donasi/Ramadhan/Buka Puasa)
 * dan TIDAK masuk ke perhitungan Laporan Keuangan mingguan (dana khusus, di
 * luar kas umum). */
export const KRITERIA_QURBAN: FinancialKriteria[] = ["Qurban", "Setor UM Qurban", "Terima UM Qurban"];
export const KRITERIA_DONASI: FinancialKriteria[] = ["Donasi"];
export const KRITERIA_RAMADHAN: FinancialKriteria[] = ["Ramadhan", "Setor UM Ramadhan", "Terima UM Ramadhan"];
export const KRITERIA_BUKA_PUASA: FinancialKriteria[] = ["Infaq Buka Puasa"];
/** Mutasi internal antar kantong (bank <-> kas tunai) -- bukan penerimaan/
 * pengeluaran sungguhan, jadi tidak ikut dihitung di Laporan Keuangan supaya
 * tidak dobel/salah arah waktu tabel_up_bank & tabel_up_tunai digabung. */
export const KRITERIA_TRANSFER_UP_TUNAI: FinancialKriteria[] = ["Setor UP Tunai", "Terima UP Tunai"];

/** Transaksi dianggap dana Buka Puasa HANYA berdasarkan Kriteria "Infaq Buka
 * Puasa" (sejak Migrasi 011 dana ini punya tabelnya sendiri). Sebelumnya
 * fungsi ini juga mencocokkan teks "buka puasa" di Keterangan, tapi itu
 * salah menangkap transaksi lain yang sekadar menyebut kata itu di
 * keterangan (mis. Kriteria "Kegiatan Dakwah" dengan keterangan "Kebutuhan
 * buka puasa Jumat Berkah") sehingga tidak ikut terhitung di Laporan. */
export function isBukaPuasa(t: Pick<FinancialTransaction, "kriteria" | "keterangan">): boolean {
  return KRITERIA_BUKA_PUASA.includes(t.kriteria);
}

const EXCLUDED_KRITERIA_DARI_LAPORAN: FinancialKriteria[] = [
  ...KRITERIA_QURBAN,
  ...KRITERIA_DONASI,
  ...KRITERIA_RAMADHAN,
  ...KRITERIA_BUKA_PUASA,
  ...KRITERIA_TRANSFER_UP_TUNAI,
];

/** Kriteria yang ditampilkan sebagai baris Penerimaan/Pengeluaran di Laporan Keuangan
 * (meniru format laporan mingguan yang sudah dipakai pengurus di Google Sheets). */
const KRITERIA_PENERIMAAN: FinancialKriteria[] = ["Transfer", "Setor Tunai Jumat", "QRIS", "Admin", "Lainnya"];
const KRITERIA_PENGELUARAN: FinancialKriteria[] = [
  "Gaji",
  "Kegiatan Dakwah",
  "Kegiatan Sosial",
  "Kegiatan Sarpras",
  "Lainnya",
  "Admin",
];

export interface LaporanBarisKriteria {
  kriteria: FinancialKriteria;
  jumlah: number;
  keterangan: string;
}

export interface LaporanKeuanganResult {
  periode: string;
  tahun: number;
  saldoAwal: number;
  penerimaan: LaporanBarisKriteria[];
  totalPenerimaan: number;
  pengeluaran: LaporanBarisKriteria[];
  totalPengeluaran: number;
  saldoAkhir: number;
  tanggalTerakhir: string | null;
  adaData: boolean;
  /** Total Infaq Buka Puasa periode ini (dana khusus, di luar hitungan Saldo
   * Awal/Akhir di atas) -- ditampilkan sebagai info tambahan di laporan. */
  totalBukaPuasa: number;
}

/** Ekstrak nomor pekan dari label Periode (mis. "Pekan 41" -> 41) -- null
 * kalau labelnya tidak mengikuti pola "Pekan N" (custom/manual), dipakai
 * hitungSaldoAwal() di bawah utk menentukan urutan antar periode. */
function nomorPekan(periode: string): number | null {
  const n = Number(periode.match(/\d+/)?.[0]);
  return Number.isNaN(n) ? null : n;
}

/**
 * Saldo Awal suatu periode = Saldo Akhir periode SEBELUMNYA (diurutkan dari
 * NOMOR "Pekan N"-nya) + total baris Kriteria "Saldo Awal" yang berlabel
 * periode ini sendiri (dipakai kalau bendahara menyuntik/koreksi saldo lewat
 * tombol "Rekam Saldo Awal", mis. buka rekening baru).
 *
 * SENGAJA TIDAK lagi memotong berdasar urutan TANGGAL transaksi secara
 * global (cara lama, lihat riwayat git) -- di praktiknya urutan tanggal
 * transaksi UP Tunai (kas) vs Bank sering tidak pas pindah pekan bersamaan
 * (mis. pengeluaran UP Tunai Pekan 44 kadang baru dicatat beberapa hari
 * setelah transaksi bank Pekan 45 pertama masuk, atau sebaliknya), jadi
 * potongan berdasar tanggal gampang salah ambil titik -- Saldo Akhir pekan
 * ini & Saldo Awal pekan berikutnya jadi tidak nyambung padahal keduanya
 * "benar" menurut datanya masing-masing. Mengikuti nomor Pekan jauh lebih
 * stabil karena sama sekali tidak peduli urutan tanggal transaksi per
 * baris, asal nomor pekannya sendiri yang benar.
 *
 * Melompati nomor pekan yang kosong (tidak ada transaksi sama sekali di
 * periode itu). Kalau tidak ada periode sebelumnya yang punya data (ini
 * periode paling awal, atau label Periode-nya tidak mengikuti pola
 * "Pekan N"), baliknya 0 (ditambah baris Saldo Awal milik periode ini
 * sendiri kalau ada).
 */
function hitungSaldoAwal(reportable: FinancialTransaction[], periode: string): number {
  const sumSaldoAwalSendiri = reportable
    .filter((t) => t.periode === periode && t.kriteria === "Saldo Awal")
    .reduce((sum, t) => sum + Number(t.debet) - Number(t.kredit), 0);

  const nomor = nomorPekan(periode);
  if (nomor === null) return sumSaldoAwalSendiri;

  let sebelumnya: { label: string; nomor: number } | null = null;
  for (const p of new Set(reportable.map((t) => t.periode))) {
    const n = nomorPekan(p);
    if (n === null || n >= nomor) continue;
    if (!sebelumnya || n > sebelumnya.nomor) sebelumnya = { label: p, nomor: n };
  }
  if (!sebelumnya) return sumSaldoAwalSendiri;

  const saldoAwalSebelumnya = hitungSaldoAwal(reportable, sebelumnya.label);
  const totalSebelumnya = reportable
    .filter((t) => t.periode === sebelumnya!.label && t.kriteria !== "Saldo Awal")
    .reduce((sum, t) => sum + Number(t.debet) - Number(t.kredit), 0);
  return saldoAwalSebelumnya + totalSebelumnya + sumSaldoAwalSendiri;
}

/**
 * Bangun laporan keuangan mingguan untuk satu `periode` (mis. "Pekan 37").
 *
 * `allItems` HARUS gabungan tabel_up_bank + tabel_up_tunai (kas operasional
 * gabungan BRI+BSI+Tunai, lihat FinancePage.tsx) -- BUKAN tabel_bank, supaya
 * dana khusus (Qurban/Donasi/Ramadhan) tidak ikut lewat baris "sesuai csv"
 * yang masih ada di tabel_bank.
 *
 * - Data Qurban/Donasi/Ramadhan/Buka Puasa dikeluarkan sepenuhnya dari perhitungan.
 * - Kriteria "Setor/Terima UP Tunai" (mutasi internal bank<->tunai) juga
 *   dikeluarkan -- itu cuma perpindahan antar kantong, bukan penerimaan/
 *   pengeluaran sungguhan.
 * - Saldo Awal periode = Saldo Akhir periode sebelumnya (lihat hitungSaldoAwal
 *   di atas) -- dirantai berdasarkan NOMOR Pekan, bukan tanggal transaksi.
 */
export function buildLaporanKeuangan(
  allItems: FinancialTransaction[],
  periode: string,
  /** Sumber data untuk total Infaq Buka Puasa (default: tabel_infaq_buka_puasa
   * -- lihat FinancePage.tsx). Terpisah dari `allItems` karena dana Buka
   * Puasa dicatat di tabelnya sendiri. */
  bukaPuasaItems: FinancialTransaction[] = allItems
): LaporanKeuanganResult {
  const reportable = allItems.filter(
    (t) => !EXCLUDED_KRITERIA_DARI_LAPORAN.includes(t.kriteria) && !isBukaPuasa(t)
  );

  const rowsPeriode = reportable.filter((t) => t.periode === periode && t.kriteria !== "Saldo Awal");
  const saldoAwal = hitungSaldoAwal(reportable, periode);

  // "Admin" dipakai di KEDUA sisi -- Penerimaan (bunga/bagi hasil bank yang
  // masuk) MAUPUN Pengeluaran (potongan biaya admin bank) -- jadi barisnya
  // sengaja TETAP selalu ditampilkan di kedua tabel seperti kriteria
  // lainnya, walau nilainya 0.
  //
  // Yang perlu dijaga: `matches` di bawah ini mengambil SEMUA transaksi
  // dengan Kriteria yang sama tanpa peduli arahnya (debet/kredit) -- jadi
  // kalau ada transaksi "Admin" yang sebenarnya kredit (potongan biaya),
  // keterangannya JANGAN ikut nongol di baris Penerimaan (field "debet")
  // walau jumlahnya di situ tetap 0 -- begitu juga sebaliknya. Makanya
  // keterangan cuma diambil dari transaksi yang benar-benar mengisi field
  // yang sedang dihitung (nilainya > 0 di field itu).
  const buildRows = (list: FinancialKriteria[], field: "debet" | "kredit"): LaporanBarisKriteria[] =>
    list.map((k) => {
      const matches = rowsPeriode.filter((r) => r.kriteria === k);
      const jumlah = matches.reduce((sum, r) => sum + Number(r[field]), 0);
      const relevan = matches.filter((r) => Number(r[field]) > 0);
      // Gabung teks Keterangan yang unik -- disamakan dulu huruf besar/kecil
      // & spasi di awal-akhirnya (mis. "Buka puasa" dengan "Buka Puasa"
      // dianggap SATU teks yang sama, bukan 2 entri terpisah di laporan).
      // Casing yang dipakai utk tampilan: yang PERTAMA muncul (urut transaksi).
      const uniqueKeterangan = new Map<string, string>();
      for (const v of relevan.map((r) => r.keterangan)) {
        if (!v) continue;
        const teks = v.trim();
        const kunci = teks.toLowerCase();
        if (teks && !uniqueKeterangan.has(kunci)) uniqueKeterangan.set(kunci, teks);
      }
      const keterangan = Array.from(uniqueKeterangan.values()).join(", ");
      return { kriteria: k, jumlah, keterangan };
    });

  const penerimaan = buildRows(KRITERIA_PENERIMAAN, "debet");
  const pengeluaran = buildRows(KRITERIA_PENGELUARAN, "kredit");
  const totalPenerimaan = penerimaan.reduce((a, b) => a + b.jumlah, 0);
  const totalPengeluaran = pengeluaran.reduce((a, b) => a + b.jumlah, 0);
  const saldoAkhir = saldoAwal + totalPenerimaan - totalPengeluaran;

  const tanggalTerakhir = rowsPeriode.reduce<string | null>((latest, r) => {
    if (!r.tanggal) return latest;
    if (!latest || r.tanggal > latest) return r.tanggal;
    return latest;
  }, null);
  const tahun = tanggalTerakhir ? new Date(tanggalTerakhir).getFullYear() : new Date().getFullYear();

  const totalBukaPuasa = bukaPuasaItems
    .filter((t) => t.periode === periode && isBukaPuasa(t))
    .reduce((sum, t) => sum + Number(t.debet) - Number(t.kredit), 0);

  return {
    periode,
    tahun,
    saldoAwal,
    penerimaan,
    totalPenerimaan,
    pengeluaran,
    totalPengeluaran,
    saldoAkhir,
    tanggalTerakhir,
    adaData: rowsPeriode.length > 0,
    totalBukaPuasa,
  };
}
