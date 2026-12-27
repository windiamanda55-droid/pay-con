# Panduan Lengkap Hosting PayConnect ke Vercel + Supabase

Repositori proyek ini sudah disesuaikan untuk arsitektur Vercel (`public/` untuk frontend statis, `api/*.js` untuk Node.js Vercel Functions, dan `lib/db.js` untuk PostgreSQL Supabase) serta sudah di-upload ke GitHub:

- **Repositori GitHub:** `https://github.com/windiamanda55-droid/pay-con`

Ikuti langkah-langkah di bawah ini agar website Anda online dan bisa diakses publik.

---

## Langkah 1: Siapkan Akun Vercel & Supabase

1. Buka [vercel.com](https://vercel.com), klik **Sign Up / Login**, lalu pilih **Continue with GitHub** (login menggunakan akun GitHub yang memiliki repo `pay-con`).
2. Pastikan Anda juga memiliki akun [supabase.com](https://supabase.com) (bisa login langsung dengan akun GitHub yang sama, gratis).

---

## Langkah 2: Import Repositori GitHub ke Vercel

1. Masuk ke [Vercel Dashboard](https://vercel.com/dashboard).
2. Klik tombol **Add New...** → **Project**.
3. Pada bagian **Import Git Repository**, cari repositori **`pay-con`** (`windiamanda55-droid/pay-con`), lalu klik **Import**.
   - *Catatan:* Jika repo belum muncul, klik **Adjust GitHub App Permissions** dan izinkan akses ke repositori `pay-con`.
4. Pada halaman konfigurasi **Configure Project**:
   - **Framework Preset:** biarkan `Other` (otomatis terdeteksi dari `vercel.json`).
   - **Root Directory:** biarkan `./`.
   - **Output Directory:** otomatis memakai `public` (dari `vercel.json`).
5. **JANGAN klik Deploy dulu** jika ingin langsung memasang database, ATAU klik **Deploy** terlebih dahulu lalu pasang database setelahnya (keduanya sama saja — yang penting setelah memasang Environment Variables, lakukan **Redeploy**).

---

## Langkah 3: Hubungkan Database Supabase ke Vercel

Pilih **salah satu** dari dua cara di bawah ini (**Cara A** paling mudah):

### Cara A: Pasang Supabase Langsung dari Vercel Marketplace (Direkomendasikan)

1. Buka project `pay-con` di **Vercel Dashboard**.
2. Klik tab **Storage** (di menu atas project) → klik **Browse Marketplace** (atau **Create Database**).
3. Pilih **Supabase** → klik **Add Integration / Install**.
4. Ikuti wizard untuk membuat project Supabase baru (pilih region terdekat, misalnya **Singapore / `ap-southeast-1`**) dan hubungkan ke project Vercel **`pay-con`**.
5. Setelah selesai, Vercel akan otomatis mengisi variabel seperti `POSTGRES_URL`, `POSTGRES_PRISMA_URL`, dan `POSTGRES_URL_NON_POOLING` ke dalam **Settings → Environment Variables**.

### Cara B: Hubungkan Manual dari Dashboard Supabase.com

Jika Anda sudah membuat project di `supabase.com`:

1. Buka project Anda di [supabase.com/dashboard](https://supabase.com/dashboard).
2. Klik tombol **Connect** di bagian atas halaman (atau buka **Project Settings → Database**).
3. Pilih tab **Connection string** → tipe **Transaction pooler** (port `6543`, cocok untuk serverless seperti Vercel).
4. Salin URI connection string-nya (bentuknya mirip `postgresql://postgres.[ref]:[YOUR-PASSWORD]@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres`) dan ganti `[YOUR-PASSWORD]` dengan password database Anda.
5. Buka Project Anda di **Vercel Dashboard → Settings → Environment Variables**.
6. Tambahkan variabel baru:
   - **Key:** `DATABASE_URL`
   - **Value:** paste connection string Supabase tadi
   - **Environments:** centang **Production**, **Preview**, dan **Development**
   - Klik **Save**.

> **Catatan:** Anda tidak perlu membuat tabel secara manual di Supabase. Saat website pertama kali dibuka, kode di `lib/db.js` akan otomatis membuat tabel (`users`, `products`, `transactions`, `subscriptions`) beserta akun awal dan daftar produk. *(Jika tetap ingin mengimpor manual lewat Supabase SQL Editor, file `supabase_schema.sql` sudah tersedia di repo).*

---

## Langkah 4: Tambahkan `SESSION_SECRET` (Wajib untuk Keamanan Login)

1. Masih di **Vercel Dashboard → Project `pay-con` → Settings → Environment Variables**.
2. Tambahkan variabel baru:
   - **Key:** `SESSION_SECRET`
   - **Value:** isi dengan teks acak yang panjang dan unik (minimal 32 karakter, misalnya `payconnect_rahasia_super_aman_2026_x9k2m8p4`).
   - **Environments:** centang **Production**, **Preview**, dan **Development**.
3. Klik **Save**.

---

## Langkah 5: Deploy / Redeploy agar Website Aktif

1. Jika Anda sudah menambahkan `DATABASE_URL`/`POSTGRES_URL` dan `SESSION_SECRET`:
   - Buka tab **Deployments** di Vercel Dashboard.
   - Klik menu titik tiga (`...`) pada deployment terbaru → pilih **Redeploy** (atau jika baru pertama kali import, klik **Deploy**).
2. Tunggu sekitar 20–40 detik hingga status berubah menjadi **Ready** (centang hijau).
3. Klik tombol **Visit** (atau URL `https://pay-con-xxx.vercel.app`) untuk membuka website Anda!

### Cara Alternatif: Deploy Menggunakan Vercel CLI (Dari Terminal Komputer)

Jika suatu saat ingin deploy langsung lewat terminal:

```powershell
# 1. Install Vercel CLI sekali saja
npm install -g vercel

# 2. Login ke akun Vercel
vercel login

# 3. Hubungkan folder lokal ke project Vercel
vercel link

# 4. Deploy ke production
vercel --prod
```

---

## Langkah 6: Cek Website & Akun Bawaan

Setelah website live di URL Vercel Anda:

1. **Halaman Utama & Transaksi Tamu:**
   - Pastikan gambar hero dan seluruh produk muncul.
   - Coba **Top Up** saldo dan beli produk/langganan, lalu refresh halaman — saldo dan riwayat akan tetap tersimpan di Supabase.
2. **Cek Data di Supabase:**
   - Buka dashboard Supabase → menu **Table Editor** → Anda akan melihat tabel `users`, `products`, `transactions`, dan `subscriptions` sudah terisi otomatis.
3. **Login Demo User & Admin:**
   - **Demo User:** email `user@payconnect.com` | password `user123`
   - **Admin Dashboard:** klik tombol **Admin** di pojok kanan atas navbar → username `Windy Amanda` (atau `admin@gmail.com`) | password `admin123`

> **Penting:** Segera ubah password akun admin atau buat akun admin baru setelah website online agar tidak disalahgunakan orang lain.

---

## Troubleshooting Umum

- **Muncul pesan `Koneksi database gagal: Variabel lingkungan database belum dikonfigurasi`**:
  Pastikan `POSTGRES_URL` (dari Supabase Marketplace) atau `DATABASE_URL` sudah tersimpan di **Settings → Environment Variables**, lalu lakukan **Redeploy**.
- **Perubahan Environment Variables tidak berefek**:
  Setiap perubahan di Environment Variables baru aktif setelah Anda melakukan **Redeploy** di tab **Deployments**.
- **Login langsung keluar lagi**:
  Pastikan website diakses lewat `https://` (domain `.vercel.app` otomatis HTTPS) dan `SESSION_SECRET` sudah diset serta sudah di-redeploy.
