/** Versi aset /brand. NAIKKAN setiap kali gambar di public/brand diganti (pg*.webp, logo-*.webp, invitation-base.pdf, dst).
 *  Nama file aset tetap, jadi browser bisa terus memakai salinan lama dari cache (gambar halaman lama yang masih memuat logo menyatu
 *  + logo HD yang digambar terpisah = tampak dobel/blur). Parameter ?v= memaksa browser mengambil berkas terbaru. */
export const BRAND_V = '20261205'
export const brand = (file: string) => `/brand/${file}?v=${BRAND_V}`
