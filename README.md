# 🎒 eMaktab Telegram Bot

**eMaktab (kundalik.com)** — O'zbekiston maktablarining elektron kundaligi uchun Telegram bot.

Barcha jarayon **botning o'zida** kechadi — brauzerga yoki boshqa ilovaga o'tish shart emas. Har bir so'rovda bot **"⏳ Iltimos kuting..."** deb turadi va tugagach **"✅ Muvaffaqiyatli tugadi"** deb xabar beradi. Barcha ma'lumotlar **haqiqiy eMaktab'dan** olinadi.

## 🎭 Rollar avtomatik aniqlanadi

Bot eMaktabga kirgandan so'ng rolni (o'quvchi / ota-ona / o'qituvchi) avtomatik aniqlaydi va menyu shunga qarab o'zgaradi.

### O'quvchi / Ota-ona menyusi
| Tugma | Vazifa |
|---|---|
| 📊 **Baholar** | So'nggi baholar (fan, baho, sana, izoh, o'rtacha) |
| 📚 **Dars jadvali** | Bugun/ertaga/haftalik darslar + uy vazifalari |
| 📰 **Yangiliklar** | Maktab/sinf e'lonlari |
| ⚙️ **Sozlamalar** | Akkunt, farzand almashtirish, logout |

### O'qituvchi menyusi
| Tugma | Vazifa |
|---|---|
| 📅 **Bugungi darslar** | Bugun qaysi soatda, qaysi sinfga, qaysi fan darsi borligi |
| 📆 **Ertangi darslar** | Ertangi darslar |
| 🏫 **Sinf kabineti** | (sinf rahbarida) — quyida batafsil |
| 📰 **Yangiliklar** | Maktab/sinf yangiliklari |
| 👤 **Profil** | O'qituvchi profili (F.I.Sh., maktab, sinflar) |
| ⚙️ **Sozlamalar** | Login yangilash, logout |

### 🏫 Sinf kabineti (sinf rahbari uchun)
| Tugma | Vazifa |
|---|---|
| 👨‍🎓 **O'quvchilar ro'yxati** | eMaktabdagi haqiqiy ro'yxat |
| 👪 **Ota-onalar ro'yxati** | eMaktabdagi haqiqiy ro'yxat |
| ✅ **O'quvchilarni faollashtirish** | Bot o'quvchilarning eMaktab hisobiga o'zi avtomatik kirib chiqadi (login/parol saqlanadi) |
| ✅ **Ota-onalarni faollashtirish** | Xuddi shunday, ota-onalar uchun |

> Faollashtirish jarayoni bir necha daqiqa ketishi mumkin — bot davomida "⏳ Iltimos kuting..." deb turadi va oxirida kim muvaffaqiyatli bo'lgani/bo'lmaganini halol ko'rsatadi. Login/parollar bazada **AES-256 shifrlangan** holda saqlanadi va keyingi safar qayta ishlatiladi.

### 🆕 PWA: ✅ Faollashtirish bo'limi

Telegram botdagi "Sinf kabineti → Faollashtirish" endi **ilovada ham** bor
(o'qituvchi menyusi → **✅ Faollashtirish**):

1. **🎒 O'quvchilarni faollashtirish** / **👪 Ota-onalarni faollashtirish** — ikkita bo'lim,
   ikkalasi ham bir xil ishlaydi (faqat a'zo turi farq qiladi).
2. **➕ Yangi login/parol qo'shish** — login/parol kiritiladi va **haqiqiy eMaktab**
   (`login.emaktab.uz`) bilan tekshiriladi:
   - to'g'ri bo'lsa → **"✅ Muvaffaqiyatli qo'shildi"**, AES-256-GCM bilan shifrlab saqlanadi;
   - xato bo'lsa → **"Login yoki parol xato"**.
3. **✅ Barchasini faollashtirish** — saqlangan login/parollar bilan eMaktabga
   **navbatma-navbat** kirib chiqadi va hisobot beradi:
   `24 ta o'quvchidan 21 tasi kirdi · 3 tasida login yoki parol xato`.
   - xato chiqqan a'zo ustiga bosilsa: **login ko'rinadi, parol `••••••`** ko'rinishida yashirin;
   - **✏️ tahrirlash** — yangi login/parol kiritib **Saqlash** → "✅ saqlandi";
     keyingi safar aynan **oxirgi saqlangan** login/parol bilan kiriladi.

> Parollar hech qachon ekranga/API javobiga chiqmaydi (`member_accounts.emaktab_password_enc`,
> AES-256-GCM). Vercel'ning 60 soniyalik limiti uchun tekshirish **bo'laklab** bajariladi
> (`/api/pwa/activate/run` → `remaining`), jarayon davomida progress ko'rinadi.

### 🔑 Ega paneli: login/parol generatsiyasi (`/owner`)

Ega (tizim egasi) odamlar uchun **login+parolni serverda yaratadi**; odam shu juftlik bilan
ilovaga kiradi va **faqat ikkita tugmani** ko'radi (🎒 o'quvchilarni / 👪 ota-onalarni faollashtirish).

**Qanday ishlaydi:**

1. Ega `/owner` sahifasida **maxfiy login + parol + tasdiqlash kodi (2FA)** bilan kiradi.
   Qiymatlar **Vercel ENV**'da saqlanadi (kodda hash ham yo'q):

   | ENV | Nima |
   |---|---|
   | `SYS_LOGIN` | maxfiy login |
   | `SYS_PASS` | maxfiy parol |
   | `SYS_2FA` | tasdiqlash kodi |

   Yangi qiymat yaratish: `openssl rand -base64 18` (login), `openssl rand -base64 24` (parol),
   `openssl rand -hex 4` (2FA kod). **ENV bo'sh bo'lsa ega kirishi umuman ishlamaydi**
   (fail-closed — bo'sh parol bilan kirib bo'lmaydi). Botdagi tizim kirishi ham xuddi shu ENV'dan
   o'qiydi, ya'ni bitta qiymat ikkala joyda ishlaydi.
2. **➕ Yangi hisob** — ism-familiya kiritiladi, login/parol serverda avtomatik yaratiladi:
   - login: `<familiya>.<4 belgi>` — masalan `aliyev.k7m2`
   - parol: `xxxx-xxxx` — masalan `m7kq-9dxt` (chalkashadigan `0/O`, `1/l` belgilari yo'q)
   - parol **faqat bir marta** ko'rsatiladi (📋 nusxa tugmasi bilan odamga yuboriladi).
3. Ega **eMaktab login/parolini** ham bog'lashi mumkin — bog'lansa odam hech narsa kiritmaydi;
   bog'lanmasa, odam ilovada **bir marta** eMaktab login/parolini kiritadi (🔗 "Bog'lash" ekrani)
   va shu paytdan keyin faqat ega bergan login/parol yetarli bo'ladi.
4. **🔁 Yangi parol** — parolni almashtirish (eskisi darhol ishlamaydi).
   **🗑 Bekor qilish** — hisob o'chadi, joriy sessiyalar ham darhol yaroqsiz bo'ladi.

> Parollar `user_accounts.password_enc` da **AES-256-GCM** bilan saqlanadi; loginlar kichik
> harflar bilan normallashtiriladi. Ega sessiyasi — `owner_sid` (httpOnly, 12 soat).

### 🔐 Hisobni tasdiqlash (2FA) — rasmiy `@emaktab_auth_bot`

eMaktab ba'zi hisoblar uchun **tasdiqlashni** so'raydi (`__2FA__` sahifasi). Ilova buni
**aniqlaydi** va tasdiqlash oynasini ko'rsatadi:

1. **🤖 Rasmiy botga o'tish** tugmasi → `https://t.me/emaktab_auth_bot` ochiladi
   (Telefon yoki kompyuterda Telegram ochiladi).
2. Botda **telefon raqami** tasdiqlanadi.
3. Ilova tasdiqlash oynasini **har 8 soniyada** tekshiradi
   (`/api/pwa/account/status`) — tasdiqlanishi bilan **o'zi kiradi**, qayta urinish shart emas.

Faollashtirish hisobotida ham 2FA bo'lgan a'zolar alohida ko'rsatiladi
(`tasdiqlash kerak (2FA)`) va ular uchun ham **🤖 Botga o'tish** tugmasi chiqadi.

> Bu kod bo'lib ishlamaydi — tasdiqlash faqat eMaktabning rasmiy boti orqali bo'ladi
> (qonuniy yo'l). Ilova faqat jarayonni kuzatib, avtomatik davom ettiradi.

---

## 🔄 `/start` oqimi

1. Bot `bot_users` jadvalini tekshiradi: bu Telegram ID avval ro'yxatdan o'tganmi?
2. **Ro'yxatdan o'tmagan bo'lsa** → xush kelibsiz + eMaktab login/parol so'raydi. Kiritilgan ma'lumotlar `ENCRYPTION_KEY` bilan shifrlanib bazaga saqlanadi (login/parol xabarlari chatdan darhol o'chiriladi).
3. **Ro'yxatdan o'tgan bo'lsa** → qayta so'ramaydi, darhol menyuni ochadi.

---

## 🛠 Texnik tuzilma

```
src/
├── app/
│   ├── api/pwa/activate/         # ✅ Faollashtirish (roster · member · run)
│   ├── api/pwa/account/          # 🔑 Ega hisobi: login · bind · status (2FA)
│   ├── api/owner/                # 🔐 Ega paneli: login · accounts (yaratish/parol/bekor)
│   ├── owner/                    # 🔐 /owner — ega UI (login+parol generatsiyasi)
│   ├── api/telegram/webhook/     # Telegram webhook endpointi
│   ├── api/telegram/set-webhook/ # Webhook'ni bir martalik sozlash
│   └── api/health/               # Sog'liqni tekshirish (DB ulanishi)
├── db/
│   ├── schema.ts                 # bot_users, member_accounts (Drizzle ORM)
│   └── index.ts                  # PostgreSQL (Supabase)
└── lib/
    ├── bot.ts                    # Bot mantig'i, rollar, menyu handlerlari
    ├── emaktab.ts                # eMaktab klienti (login, baholar, jadval, yangiliklar, sinflar)
    ├── crypto.ts                 # AES-256-GCM shifrlash (ENCRYPTION_KEY)
    ├── format.ts                 # Telegram HTML formatlash
    └── telegram.ts               # Telegram Bot API klienti + klaviaturalar
```

### eMaktab integratsiyasi (cookie-based, rasmiy OAuth emas)
- `POST https://login.emaktab.uz/login` — form login → cookie'lar
- `GET /api/userfeed` — bosh sahifa state (jadval, baholar, kontekst, rollar)
- `GET /api/v2/marks/diary` — baholar, darslar, uy vazifalari
- `GET /api/userfeed/posts` — yangiliklar lentasi
- `GET https://schools.emaktab.uz/v2/myclasses` — o'qituvchi sinflari
- `GET https://schools.emaktab.uz/v2/class?class=ID` — sinf kabineti (o'quvchilar/ota-onalar)

> ⚠️ eMaktab IDlari 19+ xonali — ular doimo **string** sifatida saqlanadi.

### Xavfsizlik
- Parollar **AES-256-GCM** + `ENCRYPTION_KEY` bilan shifrlanadi
- Login/parol yozilgan xabarlar chatdan **darhol o'chiriladi**
- Bot hech qachon jim qolmaydi — xatolik bo'lsa sababini ko'rsatadi

---

## ⚙️ O'rnatish

### 1. `.env` fayli

```env
TELEGRAM_BOT_TOKEN=...        # @BotFather dan
DATABASE_URL=...              # PostgreSQL (Supabase) connection string
ENCRYPTION_KEY=...            # Maxfiy satr — parollarni shifrlash kaliti
APP_URL=...                   # Ilovaning ommaviy URL (webhook uchun)
TELEGRAM_WEBHOOK_SECRET=...   # Webhook himoyasi uchun maxfiy satr
```

### 2. Bazani tayyorlash

```bash
npm install
npm run db:push      # jadvallarni yaratadi/yangiladi
```

### 3. Ishga tushirish

```bash
npm run dev          # ishlab chiqish
npm run build && npm start   # production
```

### 4. Webhook'ni ulash

```
GET https://<APP_URL>/api/telegram/set-webhook?secret=<TELEGRAM_WEBHOOK_SECRET>
```

`{"ok": true}` qaytsa — tayyor! Telegram'da `/start` yuboring.

---

## 🧪 Testlar

```bash
npx tsx scripts/verify-parsing.ts   # 48 ta test — haqiqiy API namunalari bilan
```

## 📦 Buyruqlar

`/start` · `/grades` · `/schedule` · `/news` · `/status` · `/logout` · `/cancel` · `/help`
