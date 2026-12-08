# Photo Vault — คลังรูปส่วนตัว เข้ารหัสทุกรูป

เว็บแอปเก็บรูปสำหรับมือถือ (ออกแบบให้พอดีกับ iPhone 17) เข้าด้วย PIN 6 หลัก
รูปทุกรูปถูก **เข้ารหัส AES-256-GCM บนมือถือก่อนอัปโหลด** สิ่งที่เก็บบนเซิร์ฟเวอร์จึงเป็นรหัส (ciphertext) ที่อ่านไม่ออก ไม่ใช่ไฟล์รูป

- Frontend + Backend: **Next.js 16** (App Router + Route Handlers) ในโปรเจกต์เดียว
- Hosting: **Vercel** (deploy จาก **GitHub**)
- Database + ที่เก็บไฟล์: **Supabase** (PostgreSQL + Storage)

> หมายเหตุ: Supabase ใช้ PostgreSQL ไม่ใช่ MongoDB โปรเจกต์นี้ใช้ Postgres สำหรับข้อมูลอัลบั้ม/รูป และ Supabase Storage สำหรับไฟล์ที่เข้ารหัสแล้ว

---

## ฟีเจอร์

| | |
|---|---|
| 🔒 PIN 6 หลัก | ตั้งครั้งแรกที่เปิดแอป · ใส่ผิด 5 ครั้งล็อกชั่วคราว (30 วิ → เพิ่มเป็น 2 เท่า สูงสุด 30 นาที) · ล็อกอัตโนมัติเมื่อสลับไปแอป/แท็บอื่นนานเกินเวลาที่ตั้ง (2 นาที / 10 นาที / 1 ชม. / 3 ชม. — ค่าเริ่มต้น 2 นาที) · ต้องใส่ PIN ทุกครั้งที่เปิดแอปใหม่ |
| 📁 อัลบั้ม | สร้าง / เปลี่ยนชื่อ / ลบ / ตั้งรูปปก (ชื่ออัลบั้มก็เข้ารหัส) · หน้าปกเลือกได้ 3 แบบใน ตั้งค่า: **โฟลเดอร์** (ค่าเริ่มต้น ไม่โชว์รูป) / **เบลอ** (เห็นแค่โทนสี) / **รูปปก** |
| ⬆️ อัปโหลด | เข้าอัลบั้ม → **เพิ่มรูป** → เลือกหลายไฟล์ → ตรวจดู → **อัปโหลด** · ย่อรูปไว้ล่วงหน้าตั้งแต่ตอนเลือกไฟล์ · แสดงความคืบหน้ารายรูป · ไฟล์ที่ไม่ผ่านกดลองใหม่ได้ |
| 🖼 ดูรูป | ตาราง 3/4/5 คอลัมน์ · แตะดูเต็มจอ ปัดซ้าย/ขวา, ถ่างนิ้วซูม, ปัดลงเพื่อปิด |
| 📤 Export | กด **เลือก** → เลือกหลายรูป → **ส่งออก** → *บันทึกลงแอปรูปภาพ / แชร์* (iOS share sheet → “บันทึก N ภาพ”) หรือ *ดาวน์โหลด ZIP* · ได้ไฟล์ต้นฉบับคุณภาพเต็ม |
| 📱 แอปบนหน้าจอ | Safari → แชร์ → **เพิ่มไปยังหน้าจอโฮม** จะเปิดเต็มจอเหมือนแอป |

## ทำไมโหลดเร็ว

- เก็บ 3 ขนาดต่อรูป: **thumb** (~400px), **preview** (≤2048px สำหรับดูเต็มจอ), **original** (ใช้ตอน export เท่านั้น)
- ภาพเบลอ 6×6 พิกเซลมากับข้อมูลรายการรูป จึงขึ้นทันทีก่อน thumbnail จะโหลดเสร็จ
- ขอ signed URL แบบรวมเป็นชุด (1 request ต่อหนึ่งหน้าจอ) และ 60 รูปแรกเซ็นมาพร้อมรายการรูปเลย
- เก็บ ciphertext ไว้ใน Cache API ของเบราว์เซอร์ (ยังเข้ารหัสอยู่) เปิดครั้งต่อไปไม่ต้องดาวน์โหลดซ้ำ
- คิวโหลดแบบ LIFO: รูปที่เลื่อนมาถึงล่าสุดโหลดก่อน และยกเลิกรูปที่เลื่อนผ่านไปแล้ว
- เปิดดูเต็มจอจาก thumbnail ที่ถอดรหัสแล้วได้ทันที แล้วค่อยเปลี่ยนเป็นภาพ preview ที่คมกว่า พร้อมโหลดรูปข้างเคียงล่วงหน้า
- ไฟล์อัปโหลดตรงจากมือถือไป Supabase Storage (ไม่ผ่าน Vercel จึงไม่ติดขีดจำกัด 4.5MB)

## การเข้ารหัสทำงานอย่างไร

```
มือถือ                                   Vercel (API)                 Supabase
──────                                   ────────────                 ────────
PIN ──────────── login ────────────────▶ ตรวจ PIN (scrypt)
                ◀─── data key + cookie ── HKDF(VAULT_MASTER_KEY)
เลือกรูป → ย่อ → AES-256-GCM ──────────────────────────────────────▶ Storage: <id>/t.bin p.bin o.bin (ciphertext)
                                          บันทึก metadata ที่เข้ารหัส ─▶ Postgres: albums, photos
ดูรูป ◀──────── signed URL ─────────────── เซ็น URL อายุสั้น
     ◀──────────────────────────────────── ciphertext ──────────────── Storage
     ถอดรหัสบนเครื่อง → แสดงผล
```

- กุญแจถอดรหัสส่งให้มือถือหลังใส่ PIN ถูกเท่านั้น และเก็บในหน่วยความจำแบบดึงออกมาไม่ได้ (non-extractable) ไม่ถูกบันทึกลงเครื่อง
- ciphertext ทุกชิ้นผูกกับรหัสรูป (AAD) จึงสลับไฟล์กันไม่ได้
- ฐานข้อมูลเปิด RLS และไม่มี policy ใด ๆ มีแค่ server (service_role) ที่เข้าถึงได้ bucket เป็น private
- ถ้ามีคนได้ฐานข้อมูลหรือไฟล์ใน Storage ไปทั้งหมด ก็ยังเปิดรูปไม่ได้ถ้าไม่มี `VAULT_MASTER_KEY`

> ⚠️ **สำรอง `VAULT_MASTER_KEY` ไว้ให้ดี** (เช่นในตัวจัดการรหัสผ่าน) ถ้าคีย์หายหรือถูกเปลี่ยน รูปทั้งหมดจะเปิดไม่ได้อีก

---

## ติดตั้ง (ประมาณ 10 นาที)

### 1) Supabase

1. สร้างโปรเจกต์ที่ <https://supabase.com> (Free tier ใช้ได้)
2. **SQL Editor → New query** → วางเนื้อหาไฟล์ [`supabase/schema.sql`](supabase/schema.sql) → **Run**
   (สร้างตาราง, view, เปิด RLS และสร้าง private bucket ชื่อ `vault`)
3. **Project Settings → API Keys** คัดลอกค่าเหล่านี้
   - `Project URL` → ใช้เป็น `SUPABASE_URL`
   - **Secret key** (`sb_secret_…`) หรือ legacy `service_role` → ใช้เป็น `SUPABASE_SERVICE_ROLE_KEY`
     (ห้ามใช้ Publishable / anon key)

### 2) สร้าง Master Key

```bash
npm run gen-key
# หรือ: openssl rand -base64 32
```

นำค่าที่ได้ไปใช้เป็น `VAULT_MASTER_KEY` แล้ว **เก็บสำรองไว้**

### 3) GitHub

push โฟลเดอร์ `photo-vault/` ขึ้น GitHub จะแยกเป็น repo ใหม่ หรืออยู่ใน repo เดิมก็ได้

### 4) Vercel

1. <https://vercel.com/new> → Import repo จาก GitHub
2. ถ้าโปรเจกต์อยู่ในโฟลเดอร์ย่อย ให้ตั้ง **Root Directory** = `photo-vault`
3. **Environment Variables** (ใส่ทั้ง Production และ Preview)

   | Key | Value |
   |---|---|
   | `SUPABASE_URL` | `https://xxxx.supabase.co` |
   | `SUPABASE_SERVICE_ROLE_KEY` | service_role key |
   | `VAULT_MASTER_KEY` | ค่าจากข้อ 2 |
   | `SUPABASE_BUCKET` | `vault` (ไม่ใส่ก็ได้) |

4. **Deploy**

### 5) ใช้งานครั้งแรก

เปิด URL ของ Vercel บน iPhone แล้ว **ตั้ง PIN ทันที** (ใครเปิดเว็บก่อนจะเป็นคนตั้ง PIN)
จากนั้น Safari → แชร์ → **เพิ่มไปยังหน้าจอโฮม**

---

## พัฒนาบนเครื่อง

```bash
cd photo-vault
npm install
npm run dev          # http://localhost:3000
```

- ถ้าไม่ได้ตั้ง `SUPABASE_URL` แอปจะใช้ **โหมด local** เก็บข้อมูลใน `./.data/` (รวมถึง master key สำหรับ dev) โหมดนี้ไม่ทำงานบน Vercel
- ถ้าจะต่อ Supabase จริงตอน dev ให้คัดลอก `.env.example` เป็น `.env.local` แล้วใส่ค่า
- การเข้ารหัสต้องเปิดผ่าน **https** หรือ **localhost** ถ้าเปิดจากมือถือผ่าน IP ในวง LAN (http) จะใช้ไม่ได้ ให้ทดสอบบน Vercel preview แทน

## โครงสร้าง

```
app/
  page.tsx               หน้ารวมอัลบั้ม
  a/[id]/page.tsx        หน้าอัลบั้ม (ตารางรูป, อัปโหลด, เลือก, export)
  api/auth/*             status / setup / login / logout / change-pin
  api/albums/*           รายการ, สร้าง, เปลี่ยนชื่อ, ตั้งปก, ลบ, รายการรูป, เตรียมอัปโหลด
  api/photos/*           commit / urls (signed) / delete
components/              UI (PinPad, PhotoTile, Uploader, ExportSheet, viewer…)
lib/client/              crypto (AES-GCM), image (ย่อรูป), media (โหลด/แคช/ถอดรหัส), upload, export
lib/server/              auth (scrypt + session), store (Supabase / local)
supabase/schema.sql      สคีมาฐานข้อมูล + bucket
```

## ข้อจำกัด

- ขนาดไฟล์สูงสุด 50MB ต่อรูป (ตามขีดจำกัดของ Supabase free tier)
- Supabase free tier มีพื้นที่ Storage 1GB · โปรเจกต์ที่ไม่มีการใช้งาน 7 วันจะถูก pause (กด Restore ได้ใน dashboard)
- รองรับเฉพาะรูปภาพ (iPhone จะแปลง HEIC เป็น JPEG ให้อัตโนมัติตอนเลือกไฟล์)
- ระบบผู้ใช้คนเดียว (PIN เดียว)
