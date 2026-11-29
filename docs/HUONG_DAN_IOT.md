# Hướng dẫn: Tự động hóa nhập số đo nước bằng IoT (giả lập → IoT thật)

> Áp dụng cho repo **Smart-Shrimp-Farm-Management-System** (NestJS 11 + Prisma 7 + Supabase, React/Vite, Expo).
> Mục tiêu: mỗi ao chọn **Thủ công** hoặc **IoT**. Ở chế độ IoT, 9 chỉ số tự động từ cảm biến,
> kỹ thuật viên chỉ nhập **màu nước**. Thiết bị mất kết nối → tự quay về nhập thủ công.
> Lúc chưa có IoT thật dùng **server ảo** (Mosquitto + simulator); khi có ESP32 thật chỉ cần gửi đúng định dạng.

---

## Mục lục

0. [Kiến trúc & các quyết định phù hợp với dự án](#0-kiến-trúc--các-quyết-định-phù-hợp-với-dự-án)
1. [Chuẩn bị nhánh Git](#1-chuẩn-bị-nhánh-git)
2. [Dựng server IoT ảo (Mosquitto + simulator)](#2-dựng-server-iot-ảo-mosquitto--simulator)
3. [Sửa database (Prisma)](#3-sửa-database-prisma)
4. [Sửa lỗi sẵn có ở module water-quality](#4-sửa-lỗi-sẵn-có-ở-module-water-quality)
5. [Backend: tạo `IotModule`](#5-backend-tạo-iotmodule)
6. [Frontend web](#6-frontend-web)
7. [Mobile (Expo)](#7-mobile-expo)
8. [Kiểm thử](#8-kiểm-thử)
9. [Deploy lên VPS](#9-deploy-lên-vps)
10. [Chuyển sang IoT thật (ESP32)](#10-chuyển-sang-iot-thật-esp32)
11. [Cập nhật tài liệu Report & weekly report](#11-cập-nhật-tài-liệu-report--weekly-report)

---

## 0. Kiến trúc & các quyết định phù hợp với dự án

```
[iot-simulator] ─┐                                   ┌─► Supabase: water_quality_records (15 phút/bản ghi)
                 ├─MQTT─► [Mosquitto] ─► [backend IotModule] ─┼─► Socket.IO "iotTelemetry" (giá trị trực tiếp)
[ESP32 thật]  ───┘                                   └─► Notifications (DANGER/WARNING) + dataChanged
[Form thủ công web/mobile] ──── POST /api/water-quality (giữ nguyên) ─┘
```

| Đặc điểm của dự án | Quyết định |
|---|---|
| DB là **Supabase ở xa** (mỗi kết nối mới ~1s, gói free 500 MB) | **Không lưu dữ liệu thô 30 giây/lần** vào DB. Giữ trong RAM, cứ **15 phút gộp trung bình** thành 1 `WaterQualityRecord`. Chỉ số **Nguy hiểm** thì ghi + cảnh báo **ngay** |
| Production **không có Redis** (chỉ `docker-compose.yml` dev có) | Bộ đệm in-memory trong backend (1 instance là đủ cho đồ án) |
| Đã có `RealtimeService`, `NotificationsGateway`, `notifyWaterQualityUpdate` | Dùng lại, không viết hệ thống thông báo mới |
| `WaterQualityRecord.createdBy` bắt buộc là User | Tạo **user hệ thống "Thiết bị IoT"** (không đăng nhập được) |
| Production đồng bộ schema bằng `prisma db push` (DB dùng chung) | Chỉ thêm cột/bảng mới, **có default** → an toàn với dữ liệu cũ |
| Team không phải ai cũng chạy Mosquitto | Biến `IOT_ENABLED=false` → backend chạy bình thường như cũ |
| Mosquitto + simulator chạy trong network `data` của compose | **Không mở cổng 1883 ra Internet** khi chỉ dùng giả lập |

**Định dạng dữ liệu (cố định cho cả thiết bị ảo và thật):**

```
Topic:  ssfm/{farmId}/{pondId}/{deviceCode}/telemetry
        ssfm/{farmId}/{pondId}/{deviceCode}/status      ("online" | "offline", retained)
Payload:
{ "ts": "2026-11-29T05:00:00Z", "temperature": 27.4, "ph": 8.1, "dissolvedOxygen": 3.8,
  "salinity": 15.2, "alkalinity": 120, "nh3": 0.12, "no2": 0.05, "h2s": 0.01, "transparency": 32 }
```

---

## 1. Chuẩn bị nhánh Git

Theo Git Flow của nhóm (Report 2 mục 6.2):

```powershell
git checkout development
git pull
git checkout -b feature/iot-water-quality
```

Commit theo Conventional Commits, ví dụ `feat(iot): add mqtt ingestion module`.

---

## 2. Dựng server IoT ảo (Mosquitto + simulator)

### 2.1 Cấu trúc thư mục (ở thư mục gốc repo)

```
mosquitto/
  mosquitto.conf
  acl
  passwd            ← tạo bằng lệnh, KHÔNG commit
iot-simulator/
  package.json
  index.js
  devices.example.json
  devices.json      ← KHÔNG commit
  Dockerfile
```

Thêm vào `.gitignore` ở gốc repo:

```
mosquitto/passwd
iot-simulator/devices.json
```

### 2.2 `mosquitto/mosquitto.conf`

```
listener 1883
allow_anonymous false
password_file /mosquitto/config/passwd
acl_file /mosquitto/config/acl
persistence true
persistence_location /mosquitto/data/
```

### 2.3 `mosquitto/acl` — mỗi thiết bị chỉ được ghi topic của chính nó

```
# Áp dụng cho mọi tài khoản (%u = username = deviceCode)
pattern write ssfm/+/+/%u/telemetry
pattern write ssfm/+/+/%u/status
pattern read ssfm/sim/control

# Backend đọc toàn bộ, và được gửi lệnh điều khiển simulator (dùng khi demo)
user backend
topic read ssfm/#
topic write ssfm/sim/control
```

### 2.4 Tạo tài khoản MQTT

Chạy ở thư mục gốc repo. Lệnh đầu có `-c` (tạo file mới), các lệnh sau **không** có `-c`:

```powershell
docker run --rm -v "${PWD}/mosquitto:/mosquitto/config" eclipse-mosquitto:2 mosquitto_passwd -c -b /mosquitto/config/passwd backend DOI_MAT_KHAU_BACKEND
```

```powershell
docker run --rm -v "${PWD}/mosquitto:/mosquitto/config" eclipse-mosquitto:2 mosquitto_passwd -b /mosquitto/config/passwd dev-ao-01 DOI_MAT_KHAU_01
```

```powershell
docker run --rm -v "${PWD}/mosquitto:/mosquitto/config" eclipse-mosquitto:2 mosquitto_passwd -b /mosquitto/config/passwd dev-ao-02 DOI_MAT_KHAU_02
```

> Username của thiết bị (`dev-ao-01`) chính là **mã thiết bị** sẽ đăng ký trong hệ thống ở bước 6.4.

### 2.5 Simulator

`iot-simulator/package.json`

```json
{
  "name": "ssfm-iot-simulator",
  "type": "module",
  "private": true,
  "scripts": { "start": "node index.js" },
  "dependencies": { "mqtt": "^5.10.0" }
}
```

`iot-simulator/devices.example.json` (copy thành `devices.json` rồi điền ID thật — lấy bằng `npx prisma studio` trong `backend/`, bảng `farms` và `ponds`):

```json
[
  { "deviceCode": "dev-ao-01", "password": "DOI_MAT_KHAU_01", "farmId": "<uuid-farm>", "pondId": "<uuid-pond-1>", "baseSalinity": 15 },
  { "deviceCode": "dev-ao-02", "password": "DOI_MAT_KHAU_02", "farmId": "<uuid-farm>", "pondId": "<uuid-pond-2>", "baseSalinity": 18 }
]
```

`iot-simulator/index.js`

```js
import mqtt from 'mqtt';
import { readFileSync } from 'node:fs';

const MQTT_URL = process.env.MQTT_URL || 'mqtt://localhost:1883';
const INTERVAL_MS = Number(process.env.INTERVAL_MS || 30000);
const devices = JSON.parse(readFileSync(new URL('./devices.json', import.meta.url), 'utf8'));

const scenarios = new Map(); // deviceCode -> { name, until }
const rnd = (a) => (Math.random() * 2 - 1) * a;
const round = (v, d) => Math.max(0, Math.round(v * 10 ** d) / 10 ** d);
// Sóng ngày–đêm: =1 đúng giờ peakHour, =-1 sau đó 12 tiếng
const wave = (h, peakHour) => Math.sin(((h - peakHour + 6) / 24) * 2 * Math.PI);
// Giờ Việt Nam (UTC+7), không phụ thuộc múi giờ container
const vnHour = (d) => (d.getUTCHours() + 7 + d.getUTCMinutes() / 60) % 24;

// Cảm biến thật đo amoni tổng (TAN); NH3 độc phụ thuộc pH và nhiệt độ
function nh3FromTan(tan, ph, temp) {
  const pKa = 0.09018 + 2729.92 / (temp + 273.15);
  return tan / (1 + 10 ** (pKa - ph));
}

function generate(dev, now) {
  const h = vnHour(now);
  let temperature = 28 + 2 * wave(h, 14) + rnd(0.2);        // nóng nhất ~14h
  let dissolvedOxygen = 5.8 + 1.5 * wave(h, 17) + rnd(0.2);  // thấp nhất ~5h sáng
  let ph = 8.33 + 0.12 * wave(h, 15) + rnd(0.03);
  let salinity = dev.baseSalinity + rnd(0.2);
  let alkalinity = 125 + rnd(3);
  let tan = 1.2 + rnd(0.1);
  let no2 = 0.08 + rnd(0.02);
  let h2s = 0.01 + rnd(0.003);
  let transparency = 33 + rnd(1);

  const sc = scenarios.get(dev.deviceCode);
  if (sc && sc.until > Date.now()) {
    switch (sc.name) {
      case 'DO_CRASH':    dissolvedOxygen = 2.3 + rnd(0.2); break;
      case 'HEAVY_RAIN':  salinity -= 7; ph -= 0.6; alkalinity -= 35; temperature -= 2; break;
      case 'HEAT_WAVE':   temperature += 5; dissolvedOxygen -= 1.5; break;
      case 'NH3_SPIKE':   tan *= 5; break;
      case 'H2S_SPIKE':   h2s = 0.07 + rnd(0.01); break;
      case 'ALGAE_BLOOM': transparency = 18 + rnd(1); ph += 0.4; break;
    }
  } else if (sc) {
    scenarios.delete(dev.deviceCode);
  }

  return {
    temperature: round(temperature, 1),
    ph: round(ph, 2),
    dissolvedOxygen: round(dissolvedOxygen, 2),
    salinity: round(salinity, 1),
    alkalinity: round(alkalinity, 0),
    nh3: round(nh3FromTan(tan, ph, temperature), 3),
    no2: round(no2, 3),
    h2s: round(h2s, 3),
    transparency: round(transparency, 0),
  };
}

for (const dev of devices) {
  const base = `ssfm/${dev.farmId}/${dev.pondId}/${dev.deviceCode}`;
  const client = mqtt.connect(MQTT_URL, {
    clientId: dev.deviceCode,
    username: dev.deviceCode,
    password: dev.password,
    will: { topic: `${base}/status`, payload: 'offline', qos: 1, retain: true },
  });

  client.on('connect', () => {
    console.log(`[${dev.deviceCode}] connected`);
    client.publish(`${base}/status`, 'online', { qos: 1, retain: true });
    client.subscribe('ssfm/sim/control');
  });

  // Lệnh demo: {"deviceCode":"dev-ao-01" | "*", "scenario":"DO_CRASH", "minutes":10}
  client.on('message', (_topic, buf) => {
    try {
      const { deviceCode, scenario, minutes = 10 } = JSON.parse(buf.toString());
      if (deviceCode !== dev.deviceCode && deviceCode !== '*') return;
      if (scenario === 'NORMAL') scenarios.delete(dev.deviceCode);
      else scenarios.set(dev.deviceCode, { name: scenario, until: Date.now() + minutes * 60000 });
      console.log(`[${dev.deviceCode}] scenario -> ${scenario}`);
    } catch { /* bỏ qua lệnh sai định dạng */ }
  });

  client.on('error', (e) => console.error(`[${dev.deviceCode}]`, e.message));

  setInterval(() => {
    if (!client.connected) return;
    const sc = scenarios.get(dev.deviceCode);
    if (sc?.name === 'OFFLINE' && sc.until > Date.now()) return; // giả lập thiết bị im lặng
    const now = new Date();
    client.publish(`${base}/telemetry`, JSON.stringify({ ts: now.toISOString(), ...generate(dev, now) }), { qos: 1 });
  }, INTERVAL_MS);
}
```

`iot-simulator/Dockerfile`

```dockerfile
FROM node:20-alpine
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev
COPY . .
CMD ["node", "index.js"]
```

### 2.6 Thêm vào `docker-compose.yml` (môi trường dev)

Dưới `services:` (cạnh `db`, `redis`):

```yaml
  mqtt:
    image: eclipse-mosquitto:2
    container_name: ssfm-mqtt
    restart: unless-stopped
    ports:
      - "1883:1883"
    volumes:
      - ./mosquitto/mosquitto.conf:/mosquitto/config/mosquitto.conf:ro
      - ./mosquitto/acl:/mosquitto/config/acl:ro
      - ./mosquitto/passwd:/mosquitto/config/passwd:ro
      - mqttdata:/mosquitto/data

  iot-simulator:
    build: ./iot-simulator
    container_name: ssfm-iot-simulator
    restart: unless-stopped
    environment:
      MQTT_URL: mqtt://mqtt:1883
      INTERVAL_MS: 30000
    depends_on:
      - mqtt
```

Và ở `volumes:` cuối file thêm `mqttdata:` cạnh `pgdata:`.

### 2.7 Chạy thử

```powershell
docker compose up -d --build mqtt iot-simulator
```

```powershell
docker compose logs -f iot-simulator
```

Mở **MQTTX** → kết nối `localhost:1883`, user `backend` → subscribe `ssfm/#`. Thấy gói dữ liệu mỗi 30 giây là xong bước 2.

---

## 3. Sửa database (Prisma)

### 3.1 `backend/prisma/schema.prisma`

Thêm 2 enum (đặt cạnh các enum khác ở đầu file):

```prisma
enum WaterDataMode {
  MANUAL
  IOT
}

enum WaterRecordSource {
  MANUAL
  IOT
  MIXED
}
```

Trong `model Pond` thêm 2 dòng:

```prisma
  dataMode            WaterDataMode        @default(MANUAL)
  iotDevices          IotDevice[]
```

Trong `model WaterQualityRecord` thêm:

```prisma
  source          WaterRecordSource @default(MANUAL)
  deviceId        String?
  device          IotDevice?        @relation(fields: [deviceId], references: [id], onDelete: SetNull)
```

Thêm model mới (cuối file):

```prisma
/// Thiết bị IoT đo nước. `code` = username MQTT = đoạn {deviceCode} trong topic.
model IotDevice {
  id                  String               @id @default(uuid())
  code                String               @unique
  name                String?
  pondId              String               @map("pond_id")
  pond                Pond                 @relation(fields: [pondId], references: [id], onDelete: Cascade)
  isActive            Boolean              @default(true) @map("is_active")
  lastSeenAt          DateTime?            @map("last_seen_at")
  createdAt           DateTime             @default(now()) @map("created_at")
  updatedAt           DateTime             @updatedAt @map("updated_at")
  waterQualityRecords WaterQualityRecord[]

  @@index([pondId])
  @@map("iot_devices")
}
```

### 3.2 Đồng bộ lên DB

DB là Supabase **dùng chung** → làm giống cách nhóm đang làm, **không** dùng `migrate dev`/`migrate reset` (có thể đòi xóa dữ liệu):

```powershell
cd backend
```

```powershell
npx prisma db push
```

```powershell
npx prisma generate
```

> Nếu Prisma hỏi "data loss" → **dừng lại**, kiểm tra schema; thay đổi ở trên chỉ thêm cột có default nên không được có cảnh báo này.

(Tùy chọn) Để giữ lịch sử migration như các thư mục `prisma/migrations/2026...`, tạo `backend/prisma/migrations/20261130000000_iot_water_quality/migration.sql`:

```sql
CREATE TYPE "WaterDataMode" AS ENUM ('MANUAL', 'IOT');
CREATE TYPE "WaterRecordSource" AS ENUM ('MANUAL', 'IOT', 'MIXED');

ALTER TABLE "ponds" ADD COLUMN "dataMode" "WaterDataMode" NOT NULL DEFAULT 'MANUAL';

CREATE TABLE "iot_devices" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT,
  "pond_id" TEXT NOT NULL,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "last_seen_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "iot_devices_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "iot_devices_code_key" ON "iot_devices"("code");
CREATE INDEX "iot_devices_pond_id_idx" ON "iot_devices"("pond_id");
ALTER TABLE "iot_devices" ADD CONSTRAINT "iot_devices_pond_id_fkey"
  FOREIGN KEY ("pond_id") REFERENCES "ponds"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "water_quality_records"
  ADD COLUMN "source" "WaterRecordSource" NOT NULL DEFAULT 'MANUAL',
  ADD COLUMN "deviceId" TEXT;
ALTER TABLE "water_quality_records" ADD CONSTRAINT "water_quality_records_deviceId_fkey"
  FOREIGN KEY ("deviceId") REFERENCES "iot_devices"("id") ON DELETE SET NULL ON UPDATE CASCADE;
```

---

## 4. Sửa lỗi sẵn có ở module water-quality

**Lỗi NO2 bị ghi bằng giá trị H2S** — `backend/src/modules/water-quality/water-quality.service.ts`, hàm `create` (khoảng dòng 71–72):

```ts
// TRƯỚC (sai: 2 khí khác nhau bị lấy giá trị của nhau)
no2: dto.no2 ?? dto.h2s ?? 0,
h2s: dto.h2s ?? dto.no2 ?? 0,

// SAU
no2: dto.no2 ?? 0,
h2s: dto.h2s ?? null,
```

Và trong `dispatchWaterQualityNotification` (khoảng dòng 153) đổi `h2s: dto.h2s ?? dto.no2 ?? 0` thành `h2s: dto.h2s ?? 0`.

> Dữ liệu cũ: các bản ghi trước đây có cột `no2` = giá trị H2S. Không cần sửa dữ liệu cũ, chỉ ghi chú trong Report 5 (defect).

**Thêm hàm ghi bản ghi từ IoT** — cũng trong `water-quality.service.ts`. Thêm import ở đầu file:

```ts
import { getIotSystemUserId } from '../iot/iot-system-user.js';
```

Thêm method public (đặt ngay sau hàm `create`):

```ts
  /**
   * Ghi 1 bản ghi nước do thiết bị IoT tạo (đã gộp trung bình).
   * Không đi qua HTTP nên phải tự quyết định có gửi thông báo hay không.
   */
  async createFromIot(
    input: {
      pondId: string;
      deviceId: string;
      recordTime: Date;
      temperature: number;
      ph: number;
      dissolvedOxygen: number;
      salinity: number;
      alkalinity: number;
      nh3: number;
      no2: number;
      h2s: number;
      transparency: number;
    },
    options: { notify: boolean },
  ) {
    const pond = await this.prisma.pond.findUnique({
      where: { id: input.pondId },
      include: { farm: { select: { id: true, name: true, ownerId: true } } },
    });
    if (!pond) throw new NotFoundException('Khong tim thay ao nuoi');

    const systemUserId = await getIotSystemUserId(this.prisma);
    const record = await this.prisma.waterQualityRecord.create({
      data: { ...input, source: 'IOT', createdBy: systemUserId },
    });

    if (options.notify) {
      this.dispatchWaterQualityNotification(
        pond,
        'Thiết bị IoT',
        {
          ...input,
          recordTime: input.recordTime.toISOString(),
        } as CreateWaterQualityDto,
        systemUserId,
      ).catch((err) =>
        console.error('[WaterQualityService] Lỗi gửi thông báo IoT:', err),
      );
    }
    return { record, farmId: pond.farmId };
  }
```

> Thông báo hiện có dạng "KTV Thiết bị IoT vừa đo…". Nếu muốn đẹp hơn, trong `dispatchWaterQualityNotification` đổi chữ `KTV ${techDisplayName}` thành `${techDisplayName}` và truyền `'KTV ' + tên` ở hàm `create`.

---

## 5. Backend: tạo `IotModule`

### 5.1 Cài thư viện

```powershell
cd backend
```

```powershell
npm install mqtt
```

### 5.2 Biến môi trường

Thêm vào `backend/.env` (dev):

```
IOT_ENABLED=true
MQTT_URL=mqtt://localhost:1883
MQTT_USERNAME=backend
MQTT_PASSWORD=DOI_MAT_KHAU_BACKEND
IOT_AGGREGATE_MINUTES=15
IOT_OFFLINE_MINUTES=5
IOT_ALERT_COOLDOWN_MINUTES=30
```

Thêm các dòng tương tự vào `.env.example` (để trống mật khẩu) để thành viên khác biết. Ai không chạy Mosquitto thì để `IOT_ENABLED=false`.

### 5.3 Cấu trúc thư mục

```
backend/src/modules/iot/
  iot.module.ts
  iot.controller.ts
  iot.service.ts
  iot-telemetry.ts
  iot-system-user.ts
  dto/
    create-iot-device.dto.ts
    update-pond-mode.dto.ts
    save-water-color.dto.ts
  iot-telemetry.spec.ts
```

### 5.4 `iot-system-user.ts`

```ts
import { PrismaService } from '../../prisma/prisma.service.js';

/** User hệ thống đứng tên các bản ghi nước do IoT tạo. Không có mật khẩu, không đăng nhập được. */
export const IOT_SYSTEM_EMAIL = 'iot-gateway@ssfm.system';

let cachedId: string | null = null;

export async function getIotSystemUserId(prisma: PrismaService): Promise<string> {
  if (cachedId) return cachedId;
  const user = await prisma.user.upsert({
    where: { email: IOT_SYSTEM_EMAIL },
    update: {},
    create: {
      email: IOT_SYSTEM_EMAIL,
      fullName: 'Thiết bị IoT',
      role: 'TECHNICIAN',
      isActive: false,
    },
    select: { id: true },
  });
  cachedId = user.id;
  return cachedId;
}
```

> Trang quản lý user của Admin sẽ thấy user này; có thể lọc bỏ theo `IOT_SYSTEM_EMAIL` nếu muốn.

### 5.5 `iot-telemetry.ts` — kiểm tra & gộp dữ liệu

```ts
export const TELEMETRY_KEYS = [
  'temperature',
  'ph',
  'dissolvedOxygen',
  'salinity',
  'alkalinity',
  'nh3',
  'no2',
  'h2s',
  'transparency',
] as const;

export type TelemetryKey = (typeof TELEMETRY_KEYS)[number];
export type TelemetryValues = Record<TelemetryKey, number>;
export interface Telemetry extends TelemetryValues {
  ts: Date;
}

/** Miền hợp lệ — trùng với CreateWaterQualityDto + giới hạn hợp lý cho chỉ số không có max. */
const RANGES: Record<TelemetryKey, [number, number]> = {
  temperature: [15, 40],
  ph: [5, 10],
  dissolvedOxygen: [0, 20],
  salinity: [0, 50],
  alkalinity: [0, 300],
  nh3: [0, 10],
  no2: [0, 10],
  h2s: [0, 5],
  transparency: [0, 200],
};

/** Trả về null nếu gói dữ liệu thiếu chỉ số hoặc giá trị ngoài miền (cảm biến lỗi). */
export function parseTelemetry(raw: unknown, now = Date.now()): Telemetry | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const values = {} as TelemetryValues;
  for (const key of TELEMETRY_KEYS) {
    const v = Number(obj[key]);
    const [min, max] = RANGES[key];
    if (!Number.isFinite(v) || v < min || v > max) return null;
    values[key] = v;
  }
  let ts = obj.ts ? new Date(String(obj.ts)) : new Date(now);
  if (Number.isNaN(ts.getTime())) return null;
  // Đồng hồ thiết bị chạy sai (lệch > 5 phút) → dùng giờ server
  if (Math.abs(ts.getTime() - now) > 5 * 60_000) ts = new Date(now);
  return { ...values, ts };
}

export function averageTelemetry(samples: Telemetry[]): TelemetryValues {
  const out = {} as TelemetryValues;
  for (const key of TELEMETRY_KEYS) {
    const sum = samples.reduce((acc, s) => acc + s[key], 0);
    const decimals = key === 'nh3' || key === 'no2' || key === 'h2s' ? 3 : 2;
    out[key] = Number((sum / samples.length).toFixed(decimals));
  }
  return out;
}
```

### 5.6 DTO

`dto/create-iot-device.dto.ts`

```ts
import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class CreateIotDeviceDto {
  /** Trùng username MQTT, ví dụ dev-ao-01 */
  @Matches(/^[a-z0-9-]{3,40}$/, {
    message: 'Mã thiết bị chỉ gồm chữ thường, số, dấu gạch ngang (3–40 ký tự)',
  })
  code: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  name?: string;

  @IsString({ message: 'pondId phải là chuỗi hợp lệ' })
  pondId: string;
}
```

`dto/update-pond-mode.dto.ts`

```ts
import { IsIn } from 'class-validator';

export class UpdatePondModeDto {
  @IsIn(['MANUAL', 'IOT'], { message: 'dataMode phải là MANUAL hoặc IOT' })
  dataMode: 'MANUAL' | 'IOT';
}
```

`dto/save-water-color.dto.ts`

```ts
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class SaveWaterColorDto {
  @IsString({ message: 'Màu nước phải là chuỗi ký tự' })
  @MaxLength(50)
  waterColor: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
```

### 5.7 `iot.service.ts`

```ts
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NotificationLevel } from '@prisma/client';
import { connect, type MqttClient } from 'mqtt';
import { PrismaService } from '../../prisma/prisma.service.js';
import { NotificationsGateway } from '../notifications/notifications.gateway.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { RealtimeService } from '../realtime/realtime.service.js';
import { WaterQualityService } from '../water-quality/water-quality.service.js';
import {
  assessWaterMetrics,
  type WaterStatus,
} from '../water-quality/water-quality-status.js';
import { type AuthUser, FarmAccessService } from '../farm-access/farm-access.service.js';
import {
  averageTelemetry,
  parseTelemetry,
  type Telemetry,
} from './iot-telemetry.js';

interface DeviceInfo {
  id: string;
  code: string;
  pondId: string;
  farmId: string;
  pondName: string;
  isActive: boolean;
  dataMode: 'MANUAL' | 'IOT';
}

interface PondState {
  device: DeviceInfo;
  samples: Telemetry[];
  latest?: { data: Telemetry; status: WaterStatus; alerts: string[]; metrics: unknown[] };
  lastMessageAt?: number;
  lastSeenSavedAt?: number;
  online: boolean;
  offlineNotified: boolean;
  lastNotifiedStatus?: WaterStatus;
  lastNotifiedAt?: number;
}

const LIVE_EVENT = 'iotTelemetry';
const STATUS_EVENT = 'iotDeviceStatus';

@Injectable()
export class IotService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(IotService.name);
  private client?: MqttClient;
  private timers: NodeJS.Timeout[] = [];
  private devices = new Map<string, DeviceInfo>(); // key = device code
  private ponds = new Map<string, PondState>(); // key = pondId
  private readonly enabled: boolean;
  private readonly aggregateMs: number;
  private readonly offlineMs: number;
  private readonly cooldownMs: number;

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly waterQuality: WaterQualityService,
    private readonly notifications: NotificationsService,
    private readonly gateway: NotificationsGateway,
    private readonly realtime: RealtimeService,
    private readonly farmAccess: FarmAccessService,
  ) {
    this.enabled = this.config.get('IOT_ENABLED') === 'true';
    this.aggregateMs = Number(this.config.get('IOT_AGGREGATE_MINUTES') ?? 15) * 60_000;
    this.offlineMs = Number(this.config.get('IOT_OFFLINE_MINUTES') ?? 5) * 60_000;
    this.cooldownMs = Number(this.config.get('IOT_ALERT_COOLDOWN_MINUTES') ?? 30) * 60_000;
  }

  // ─── Vòng đời ─────────────────────────────────────────────────────────────
  async onModuleInit() {
    if (!this.enabled) {
      this.logger.log('IOT_ENABLED != true → bỏ qua kết nối MQTT');
      return;
    }
    await this.reloadDevices();

    this.client = connect(this.config.get<string>('MQTT_URL') ?? 'mqtt://localhost:1883', {
      username: this.config.get<string>('MQTT_USERNAME'),
      password: this.config.get<string>('MQTT_PASSWORD'),
      clientId: `ssfm-backend-${process.pid}`,
      reconnectPeriod: 5000,
    });
    this.client.on('connect', () => {
      this.logger.log('Đã kết nối MQTT broker');
      this.client?.subscribe(['ssfm/+/+/+/telemetry', 'ssfm/+/+/+/status'], { qos: 1 });
    });
    this.client.on('error', (err) => this.logger.warn(`MQTT lỗi: ${err.message}`));
    this.client.on('message', (topic, payload) => {
      this.handleMessage(topic, payload.toString()).catch((err) =>
        this.logger.error(`Xử lý gói ${topic} lỗi: ${err?.message ?? err}`),
      );
    });

    this.timers.push(setInterval(() => void this.flushAll(), this.aggregateMs));
    this.timers.push(setInterval(() => void this.checkOffline(), 60_000));
    this.timers.push(setInterval(() => void this.reloadDevices(), 5 * 60_000));
  }

  async onModuleDestroy() {
    this.timers.forEach(clearInterval);
    await this.flushAll(); // ghi nốt dữ liệu đang đệm khi backend tắt
    await this.client?.endAsync();
  }

  // ─── Danh sách thiết bị (cache trong RAM) ─────────────────────────────────
  async reloadDevices() {
    const rows = await this.prisma.iotDevice.findMany({
      include: { pond: { select: { id: true, name: true, farmId: true, dataMode: true } } },
    });
    const next = new Map<string, DeviceInfo>();
    for (const d of rows) {
      next.set(d.code, {
        id: d.id,
        code: d.code,
        pondId: d.pondId,
        farmId: d.pond.farmId,
        pondName: d.pond.name,
        isActive: d.isActive,
        dataMode: d.pond.dataMode,
      });
    }
    this.devices = next;
    // Cập nhật thông tin thiết bị trong trạng thái ao đang theo dõi
    for (const state of this.ponds.values()) {
      const fresh = next.get(state.device.code);
      if (fresh) state.device = fresh;
    }
  }

  // ─── Nhận gói dữ liệu ─────────────────────────────────────────────────────
  private async handleMessage(topic: string, payload: string) {
    const parts = topic.split('/');
    if (parts.length !== 5 || parts[0] !== 'ssfm') return;
    const [, farmId, pondId, code, kind] = parts;

    const device = this.devices.get(code);
    // Chống giả mạo: topic phải khớp đúng ao/trại đã đăng ký cho thiết bị
    if (!device || !device.isActive || device.pondId !== pondId || device.farmId !== farmId) {
      return;
    }
    const state = this.getState(device);

    if (kind === 'status') {
      if (payload === 'offline') await this.markOffline(state);
      return;
    }
    if (kind !== 'telemetry') return;

    let json: unknown;
    try {
      json = JSON.parse(payload);
    } catch {
      return;
    }
    const data = parseTelemetry(json);
    if (!data) {
      this.logger.warn(`[${code}] gói dữ liệu không hợp lệ, bỏ qua`);
      return;
    }

    const wasOffline = !state.online;
    state.lastMessageAt = Date.now();
    state.online = true;
    state.offlineNotified = false;
    await this.touchLastSeen(state);
    if (wasOffline) this.emitStatus(state);

    // Ao đang ở chế độ thủ công → chỉ theo dõi online, không dùng số liệu
    if (device.dataMode !== 'IOT') return;

    const assessment = assessWaterMetrics(data);
    state.latest = {
      data,
      status: assessment.overall,
      alerts: assessment.alerts,
      metrics: assessment.metrics,
    };
    state.samples.push(data);

    const audience = await this.realtime.getFarmUserIds(device.farmId);
    this.gateway.emitToUsers(audience, LIVE_EVENT, this.snapshot(state), { includeAdmins: true });

    // Nguy hiểm → không chờ 15 phút, ghi + cảnh báo ngay (có cooldown)
    if (assessment.overall === 'Danger' && this.shouldNotify(state, 'Danger', false)) {
      await this.flushPond(state, true);
    }
  }

  // ─── Gộp & ghi DB ─────────────────────────────────────────────────────────
  private async flushAll() {
    for (const state of this.ponds.values()) {
      await this.flushPond(state, false).catch((err) =>
        this.logger.error(`Ghi bản ghi IoT ao ${state.device.pondId} lỗi: ${err?.message ?? err}`),
      );
    }
  }

  private async flushPond(state: PondState, alreadyDecided: boolean) {
    if (!state.samples.length) return;
    const samples = state.samples;
    state.samples = [];
    const avg = averageTelemetry(samples);
    const status = assessWaterMetrics(avg).overall;
    const notify = alreadyDecided || this.shouldNotify(state, status, true);

    const { record, farmId } = await this.waterQuality.createFromIot(
      {
        pondId: state.device.pondId,
        deviceId: state.device.id,
        recordTime: samples[samples.length - 1].ts,
        ...avg,
      },
      { notify },
    );
    // Không đi qua HTTP nên RealtimeInterceptor không tự phát → phát thủ công
    await this.realtime.publish({
      resource: 'water-quality',
      action: 'created',
      audience: { kind: 'farm', farmId },
      farmId,
      entityId: record.id,
    });
  }

  /**
   * Chống spam: báo khi trạng thái đổi (vd Tối ưu → Cảnh báo, hoặc trở lại Tối ưu),
   * hoặc vẫn xấu nhưng đã quá thời gian cooldown.
   */
  private shouldNotify(state: PondState, status: WaterStatus, allowRecovery: boolean) {
    const now = Date.now();
    const prev = state.lastNotifiedStatus;
    let notify = false;
    if (status === 'Optimal') {
      notify = allowRecovery && prev !== undefined && prev !== 'Optimal';
    } else if (prev !== status) {
      notify = true;
    } else if (!state.lastNotifiedAt || now - state.lastNotifiedAt > this.cooldownMs) {
      notify = true;
    }
    if (notify || status === 'Optimal') state.lastNotifiedStatus = status;
    if (notify) state.lastNotifiedAt = now;
    return notify;
  }

  // ─── Online / offline ─────────────────────────────────────────────────────
  private async checkOffline() {
    const now = Date.now();
    for (const state of this.ponds.values()) {
      if (state.online && state.lastMessageAt && now - state.lastMessageAt > this.offlineMs) {
        await this.markOffline(state);
      }
    }
  }

  private async markOffline(state: PondState) {
    if (!state.online && state.offlineNotified) return;
    state.online = false;
    await this.flushPond(state, false).catch(() => undefined);
    this.emitStatus(state);
    if (state.offlineNotified || state.device.dataMode !== 'IOT') return;
    state.offlineNotified = true;

    const recipients = await this.realtime.getFarmUserIds(state.device.farmId);
    const farm = await this.prisma.farm.findUnique({
      where: { id: state.device.farmId },
      select: { name: true },
    });
    await this.notifications.notifyWaterQualityUpdate({
      farmId: state.device.farmId,
      pondId: state.device.pondId,
      pondName: state.device.pondName,
      farmName: farm?.name ?? 'Trang trại',
      technicianName: 'Thiết bị IoT',
      recipientUserIds: recipients,
      level: NotificationLevel.WARNING,
      title: `📡 Mất kết nối thiết bị IoT: ${state.device.pondName}`,
      message: `Thiết bị ${state.device.code} không gửi dữ liệu quá ${this.offlineMs / 60_000} phút. Vui lòng kiểm tra thiết bị và nhập số đo thủ công.`,
    });
  }

  private async touchLastSeen(state: PondState) {
    // Ghi DB tối đa 5 phút/lần để không tốn kết nối Supabase
    const now = Date.now();
    if (state.lastSeenSavedAt && now - state.lastSeenSavedAt < 5 * 60_000) return;
    state.lastSeenSavedAt = now;
    await this.prisma.iotDevice.update({
      where: { id: state.device.id },
      data: { lastSeenAt: new Date(now) },
    });
  }

  private emitStatus(state: PondState) {
    void this.realtime.getFarmUserIds(state.device.farmId).then((ids) =>
      this.gateway.emitToUsers(
        ids,
        STATUS_EVENT,
        { pondId: state.device.pondId, deviceCode: state.device.code, online: state.online },
        { includeAdmins: true },
      ),
    );
  }

  private getState(device: DeviceInfo): PondState {
    let state = this.ponds.get(device.pondId);
    if (!state || state.device.id !== device.id) {
      state = { device, samples: [], online: false, offlineNotified: false };
      this.ponds.set(device.pondId, state);
    }
    return state;
  }

  private snapshot(state: PondState) {
    return {
      pondId: state.device.pondId,
      farmId: state.device.farmId,
      deviceCode: state.device.code,
      dataMode: state.device.dataMode,
      online: state.online,
      receivedAt: state.lastMessageAt ? new Date(state.lastMessageAt).toISOString() : null,
      data: state.latest?.data ?? null,
      status: state.latest?.status ?? null,
      alerts: state.latest?.alerts ?? [],
      metrics: state.latest?.metrics ?? [],
    };
  }

  // ─── API cho controller ───────────────────────────────────────────────────
  async getLive(user: AuthUser, pondId: string) {
    const pond = await this.prisma.pond.findUnique({
      where: { id: pondId },
      select: { id: true, farmId: true, dataMode: true, iotDevices: { select: { code: true, isActive: true, lastSeenAt: true } } },
    });
    if (!pond) throw new NotFoundException('Không tìm thấy ao nuôi');
    await this.farmAccess.assertCanAccessFarm(user, pond.farmId);
    const state = this.ponds.get(pondId);
    return {
      ...(state ? this.snapshot(state) : { online: false, data: null, status: null, alerts: [], metrics: [] }),
      pondId,
      farmId: pond.farmId,
      dataMode: pond.dataMode, // luôn lấy từ DB, đặt sau snapshot để không bị ghi đè
      iotEnabled: this.enabled,
      devices: pond.iotDevices,
    };
  }

  async listDevices(user: AuthUser, farmId: string) {
    await this.farmAccess.assertCanAccessFarm(user, farmId);
    const rows = await this.prisma.iotDevice.findMany({
      where: { pond: { farmId } },
      include: { pond: { select: { name: true, dataMode: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((d) => ({
      ...d,
      online: this.ponds.get(d.pondId)?.online ?? false,
    }));
  }

  async createDevice(user: AuthUser, dto: { code: string; name?: string; pondId: string }) {
    const pond = await this.prisma.pond.findUnique({ where: { id: dto.pondId } });
    if (!pond) throw new NotFoundException('Không tìm thấy ao nuôi');
    await this.farmAccess.assertCanManageFarm(user, pond.farmId);
    const exists = await this.prisma.iotDevice.findUnique({ where: { code: dto.code } });
    if (exists) throw new BadRequestException('Mã thiết bị đã tồn tại');
    const device = await this.prisma.iotDevice.create({ data: dto });
    await this.reloadDevices();
    return device;
  }

  async removeDevice(user: AuthUser, id: string) {
    const device = await this.prisma.iotDevice.findUnique({ where: { id }, include: { pond: true } });
    if (!device) throw new NotFoundException('Không tìm thấy thiết bị');
    await this.farmAccess.assertCanManageFarm(user, device.pond.farmId);
    await this.prisma.iotDevice.delete({ where: { id } });
    this.ponds.delete(device.pondId);
    await this.reloadDevices();
    return { message: 'Đã xóa thiết bị' };
  }

  async setPondMode(user: AuthUser, pondId: string, dataMode: 'MANUAL' | 'IOT') {
    const pond = await this.prisma.pond.findUnique({ where: { id: pondId } });
    if (!pond) throw new NotFoundException('Không tìm thấy ao nuôi');
    await this.farmAccess.assertCanManageFarm(user, pond.farmId);
    const updated = await this.prisma.pond.update({ where: { id: pondId }, data: { dataMode } });
    await this.reloadDevices();
    await this.realtime.publish({
      resource: 'ponds',
      action: 'updated',
      audience: { kind: 'farm', farmId: pond.farmId },
      farmId: pond.farmId,
      entityId: pondId,
      actorId: user.userId,
    });
    return { id: updated.id, dataMode: updated.dataMode };
  }

  /** Gắn màu nước (nhập tay) vào bản ghi IoT gần nhất của ao trong 60 phút. */
  async saveWaterColor(user: AuthUser, pondId: string, waterColor: string, note?: string) {
    const pond = await this.prisma.pond.findUnique({ where: { id: pondId } });
    if (!pond) throw new NotFoundException('Không tìm thấy ao nuôi');
    await this.farmAccess.assertCanAccessFarm(user, pond.farmId);

    // Ghi phần đang đệm trước để có bản ghi mới nhất
    const state = this.ponds.get(pondId);
    if (state) await this.flushPond(state, false);

    const latest = await this.prisma.waterQualityRecord.findFirst({
      where: {
        pondId,
        source: { in: ['IOT', 'MIXED'] },
        recordTime: { gte: new Date(Date.now() - 60 * 60_000) },
      },
      orderBy: { recordTime: 'desc' },
    });
    if (!latest) {
      throw new BadRequestException(
        'Chưa có dữ liệu IoT trong 60 phút gần đây — vui lòng nhập số đo thủ công.',
      );
    }
    const updated = await this.prisma.waterQualityRecord.update({
      where: { id: latest.id },
      data: { waterColor, note: note ?? latest.note, source: 'MIXED' },
    });
    await this.realtime.publish({
      resource: 'water-quality',
      action: 'updated',
      audience: { kind: 'farm', farmId: pond.farmId },
      farmId: pond.farmId,
      entityId: updated.id,
      actorId: user.userId,
    });
    return { id: updated.id, message: 'Đã ghi màu nước vào lần đo IoT gần nhất' };
  }
}
```

### 5.8 `iot.controller.ts`

```ts
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import { IotService } from './iot.service.js';
import { CreateIotDeviceDto } from './dto/create-iot-device.dto.js';
import { UpdatePondModeDto } from './dto/update-pond-mode.dto.js';
import { SaveWaterColorDto } from './dto/save-water-color.dto.js';

@Controller('iot')
@UseGuards(JwtAuthGuard, RolesGuard)
export class IotController {
  constructor(private readonly iot: IotService) {}

  @Get('devices')
  @Roles('FARM_MANAGER', 'TECHNICIAN', 'ADMIN')
  list(@Request() req: any, @Query('farmId') farmId: string) {
    return this.iot.listDevices(req.user, farmId);
  }

  @Post('devices')
  @Roles('FARM_MANAGER')
  create(@Request() req: any, @Body() dto: CreateIotDeviceDto) {
    return this.iot.createDevice(req.user, dto);
  }

  @Delete('devices/:id')
  @Roles('FARM_MANAGER')
  remove(@Request() req: any, @Param('id') id: string) {
    return this.iot.removeDevice(req.user, id);
  }

  @Patch('ponds/:pondId/mode')
  @Roles('FARM_MANAGER')
  setMode(@Request() req: any, @Param('pondId') pondId: string, @Body() dto: UpdatePondModeDto) {
    return this.iot.setPondMode(req.user, pondId, dto.dataMode);
  }

  @Get('ponds/:pondId/live')
  @Roles('FARMER', 'FARM_MANAGER', 'TECHNICIAN', 'ADMIN')
  live(@Request() req: any, @Param('pondId') pondId: string) {
    return this.iot.getLive(req.user, pondId);
  }

  @Post('ponds/:pondId/water-color')
  @Roles('TECHNICIAN')
  saveColor(@Request() req: any, @Param('pondId') pondId: string, @Body() dto: SaveWaterColorDto) {
    return this.iot.saveWaterColor(req.user, pondId, dto.waterColor, dto.note);
  }
}
```

### 5.9 `iot.module.ts` và đăng ký

```ts
import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module.js';
import { FarmAccessModule } from '../farm-access/farm-access.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { WaterQualityModule } from '../water-quality/water-quality.module.js';
import { IotController } from './iot.controller.js';
import { IotService } from './iot.service.js';

// RealtimeModule là @Global nên không cần import
@Module({
  imports: [PrismaModule, FarmAccessModule, NotificationsModule, WaterQualityModule],
  controllers: [IotController],
  providers: [IotService],
})
export class IotModule {}
```

Trong `backend/src/app.module.ts`: thêm `import { IotModule } from './modules/iot/iot.module.js';` và thêm `IotModule,` vào mảng `imports` (ngay sau `WaterQualityModule,`).

### 5.10 Hiển thị nguồn dữ liệu trong lịch sử

Trong `water-quality.service.ts`, chỗ map bản ghi trả về cho lịch sử (đoạn `const content = records.map(...)` khoảng dòng 372) thêm vào object trả về:

```ts
        source: record.source,
```

Phía web/mobile dùng trường này để gắn nhãn "IoT" / "Thủ công" / "IoT + màu nước".

### 5.11 Chạy backend

```powershell
npm run start:dev
```

Log phải có `Đã kết nối MQTT broker`. Lúc này chưa có thiết bị nào được đăng ký nên backend bỏ qua dữ liệu — làm tiếp bước 6.4 để đăng ký.

---

## 6. Frontend web

### 6.1 Cho phép nghe sự kiện socket tùy ý — `frontend-web/src/services/realtime.ts`

Thêm cuối file:

```ts
/**
 * Nghe 1 sự kiện socket bất kỳ (vd: "iotTelemetry"). Dùng chung kết nối với
 * dataChanged; tự giữ kết nối mở trong lúc còn người nghe.
 */
export function subscribeSocketEvent<T>(
  event: string,
  handler: (payload: T) => void,
): () => void {
  const keepAlive: Listener = () => undefined;
  const unsubscribe = subscribeDataChanged(keepAlive);
  const s = socket;
  const fn = handler as (...args: unknown[]) => void;
  s?.on(event, fn);
  return () => {
    s?.off(event, fn);
    unsubscribe();
  };
}
```

### 6.2 `frontend-web/src/services/iot.service.ts`

```ts
import { apiFetch } from '../utils/api';

const apiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3000';

export type WaterDataMode = 'MANUAL' | 'IOT';

export interface IotMetric {
  key: string;
  label: string;
  value: number;
  unit: string;
  status: 'Optimal' | 'Warning' | 'Danger';
  optimalRange: string;
}

export interface IotLiveSnapshot {
  pondId: string;
  farmId: string;
  dataMode: WaterDataMode;
  iotEnabled?: boolean;
  deviceCode?: string;
  online: boolean;
  receivedAt: string | null;
  status: 'Optimal' | 'Warning' | 'Danger' | null;
  alerts: string[];
  metrics: IotMetric[];
  devices?: { code: string; isActive: boolean; lastSeenAt: string | null }[];
}

export interface IotDevice {
  id: string;
  code: string;
  name?: string | null;
  pondId: string;
  isActive: boolean;
  lastSeenAt: string | null;
  online: boolean;
  pond: { name: string; dataMode: WaterDataMode };
}

async function json<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.message || 'Yêu cầu thất bại');
  return data as T;
}

export const iotService = {
  getLive: async (pondId: string) =>
    json<IotLiveSnapshot>(await apiFetch(`${apiUrl}/api/iot/ponds/${pondId}/live`)),

  setMode: async (pondId: string, dataMode: WaterDataMode) =>
    json<{ id: string; dataMode: WaterDataMode }>(
      await apiFetch(`${apiUrl}/api/iot/ponds/${pondId}/mode`, {
        method: 'PATCH',
        body: JSON.stringify({ dataMode }),
      }),
    ),

  saveWaterColor: async (pondId: string, waterColor: string, note?: string) =>
    json<{ id: string; message: string }>(
      await apiFetch(`${apiUrl}/api/iot/ponds/${pondId}/water-color`, {
        method: 'POST',
        body: JSON.stringify({ waterColor, note }),
      }),
    ),

  listDevices: async (farmId: string) =>
    json<IotDevice[]>(await apiFetch(`${apiUrl}/api/iot/devices?farmId=${encodeURIComponent(farmId)}`)),

  createDevice: async (data: { code: string; name?: string; pondId: string }) =>
    json<IotDevice>(
      await apiFetch(`${apiUrl}/api/iot/devices`, { method: 'POST', body: JSON.stringify(data) }),
    ),

  removeDevice: async (id: string) =>
    json<{ message: string }>(await apiFetch(`${apiUrl}/api/iot/devices/${id}`, { method: 'DELETE' })),
};
```

### 6.3 Hook `frontend-web/src/hooks/useIotLive.ts`

```ts
import { useCallback, useEffect, useState } from 'react';
import { iotService, type IotLiveSnapshot } from '../services/iot.service';
import { subscribeSocketEvent } from '../services/realtime';
import { useRealtimeRefresh } from './useRealtimeRefresh';

/** Dữ liệu IoT trực tiếp của 1 ao: tải lần đầu qua API, sau đó cập nhật qua socket. */
export function useIotLive(pondId?: string) {
  const [live, setLive] = useState<IotLiveSnapshot | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!pondId) return setLive(null);
    setLoading(true);
    try {
      setLive(await iotService.getLive(pondId));
    } catch {
      setLive(null);
    } finally {
      setLoading(false);
    }
  }, [pondId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Manager đổi chế độ ao → tải lại
  useRealtimeRefresh('ponds', () => void load(), { enabled: Boolean(pondId) });

  useEffect(() => {
    if (!pondId) return;
    const offData = subscribeSocketEvent<IotLiveSnapshot>('iotTelemetry', (snap) => {
      if (snap.pondId === pondId) setLive((prev) => ({ ...(prev ?? snap), ...snap }));
    });
    const offStatus = subscribeSocketEvent<{ pondId: string; online: boolean }>(
      'iotDeviceStatus',
      (s) => {
        if (s.pondId === pondId) setLive((prev) => (prev ? { ...prev, online: s.online } : prev));
      },
    );
    return () => {
      offData();
      offStatus();
    };
  }, [pondId]);

  return { live, loading, reload: load };
}
```

### 6.4 Màn hình cài đặt IoT cho ao — `frontend-web/src/features/environment/IotPondSettings.tsx`

Dành cho **Farm Manager**: bật/tắt chế độ IoT và đăng ký thiết bị.

```tsx
import { useCallback, useEffect, useState } from 'react';
import { iotService, type IotDevice, type WaterDataMode } from '../../services/iot.service';

interface Props {
  farmId: string;
  pondId: string;
  pondName?: string;
}

export default function IotPondSettings({ farmId, pondId, pondName }: Props) {
  const [mode, setMode] = useState<WaterDataMode>('MANUAL');
  const [devices, setDevices] = useState<IotDevice[]>([]);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [live, all] = await Promise.all([iotService.getLive(pondId), iotService.listDevices(farmId)]);
    setMode(live.dataMode);
    setDevices(all.filter((d) => d.pondId === pondId));
  }, [farmId, pondId]);

  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [load]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="font-semibold text-slate-800">Nguồn dữ liệu nước {pondName ? `– ${pondName}` : ''}</h3>
          <p className="text-xs text-slate-500">IoT: 9 chỉ số tự động, kỹ thuật viên chỉ nhập màu nước.</p>
        </div>
        <div className="inline-flex rounded-xl bg-slate-100 p-1">
          {(['MANUAL', 'IOT'] as WaterDataMode[]).map((m) => (
            <button
              key={m}
              type="button"
              disabled={busy || (m === 'IOT' && devices.length === 0)}
              onClick={() => run(() => iotService.setMode(pondId, m))}
              className={`px-3 py-1.5 text-sm rounded-lg ${mode === m ? 'bg-white shadow font-semibold' : 'text-slate-500'} disabled:opacity-40`}
            >
              {m === 'MANUAL' ? 'Thủ công' : 'IoT'}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        {devices.map((d) => (
          <div key={d.id} className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-sm">
            <span className="flex items-center gap-2">
              <span className={`h-2 w-2 rounded-full ${d.online ? 'bg-emerald-500' : 'bg-red-400'}`} />
              <b>{d.code}</b> {d.name && <span className="text-slate-500">({d.name})</span>}
            </span>
            <button type="button" className="text-red-500 text-xs" disabled={busy}
              onClick={() => run(() => iotService.removeDevice(d.id))}>
              Gỡ
            </button>
          </div>
        ))}
        {devices.length === 0 && <p className="text-xs text-slate-500">Chưa có thiết bị. Thêm thiết bị trước khi bật IoT.</p>}
      </div>

      <form className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => iotService.createDevice({ code: code.trim(), pondId })).then(() => setCode(''));
        }}>
        <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Mã thiết bị, vd dev-ao-01"
          className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm" />
        <button type="submit" disabled={busy || !code.trim()}
          className="rounded-xl bg-indigo-600 px-4 py-2 text-sm text-white disabled:opacity-40">
          Thêm
        </button>
      </form>
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}
```

Gắn vào trang chi tiết ao (`frontend-web/src/components/PondDetailPanel.tsx`) ở chỗ đã có biến `pond`, chỉ hiện cho Manager:

```tsx
import IotPondSettings from '../features/environment/IotPondSettings';
// ...
{userRole === 'FARM_MANAGER' && (
  <IotPondSettings farmId={pond.farmId} pondId={pond.id} pondName={pond.name} />
)}
```

(`userRole` lấy giống cách file đó đang lấy vai trò người dùng; nếu chưa có: `JSON.parse(localStorage.getItem('user') || '{}').role`.)

**Đăng ký thiết bị ảo:** vào ao có `pondId` trùng với `devices.json` → thêm mã `dev-ao-01` → bấm **IoT**.

### 6.5 Bảng giá trị trực tiếp — `frontend-web/src/features/environment/IotLivePanel.tsx`

```tsx
import type { IotLiveSnapshot } from '../../services/iot.service';

const COLOR = {
  Optimal: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Warning: 'bg-amber-50 text-amber-700 border-amber-200',
  Danger: 'bg-red-50 text-red-700 border-red-200',
};
const LABEL = { Optimal: 'Tối ưu', Warning: 'Cảnh báo', Danger: 'Nguy hiểm' };

export default function IotLivePanel({ live }: { live: IotLiveSnapshot }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="mb-4 flex items-center justify-between">
        <h3 className="font-semibold text-slate-800 flex items-center gap-2">
          <span className={`h-2.5 w-2.5 rounded-full ${live.online ? 'bg-emerald-500 animate-pulse' : 'bg-red-400'}`} />
          Dữ liệu IoT trực tiếp {live.deviceCode && <span className="text-xs text-slate-500">({live.deviceCode})</span>}
        </h3>
        <span className="text-xs text-slate-500">
          {live.receivedAt ? `Cập nhật ${new Date(live.receivedAt).toLocaleTimeString('vi-VN')}` : 'Đang chờ dữ liệu…'}
        </span>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
        {live.metrics.map((m) => (
          <div key={m.key} className={`rounded-xl border px-3 py-2 ${COLOR[m.status]}`}>
            <div className="text-xs">{m.label}</div>
            <div className="text-lg font-semibold">
              {m.value} <span className="text-xs font-normal">{m.unit}</span>
            </div>
            <div className="text-[11px]">{LABEL[m.status]} · tối ưu {m.optimalRange}</div>
          </div>
        ))}
      </div>
      {live.alerts.length > 0 && (
        <ul className="mt-3 list-disc pl-5 text-sm text-red-700">
          {live.alerts.map((a) => <li key={a}>{a}</li>)}
        </ul>
      )}
    </div>
  );
}
```

> `metrics` do backend tính bằng `assessWaterMetrics` → ngưỡng luôn trùng với lúc nhập tay. NO2 hiện chưa có ngưỡng trong `water-quality-status.ts` nên không hiện; muốn hiện thì thêm `no2` vào `WATER_METRIC_INFO` và `STATUS_CHECKS` (ví dụ tối ưu ≤ 0.3, cảnh báo 0.3–1.0).

### 6.6 Sửa form nhập — `frontend-web/src/features/environment/RecordWaterQuality.tsx`

1) Import:

```tsx
import { useIotLive } from '../../hooks/useIotLive';
import IotLivePanel from './IotLivePanel';
import { iotService } from '../../services/iot.service';
```

2) Trong component, sau các `useState` về ao:

```tsx
  const { live } = useIotLive(selectedPondId || undefined);
  const iotMode = live?.dataMode === 'IOT';
  const iotActive = iotMode && live?.online;   // offline → tự quay về form thủ công

  const handleSaveColorOnly = async () => {
    if (!form.waterColor) {
      showToast('Vui lòng chọn màu nước', 'error');
      return;
    }
    setSaving(true);
    try {
      await iotService.saveWaterColor(selectedPondId, form.waterColor, form.note || undefined);
      showToast('Đã ghi màu nước vào lần đo IoT gần nhất.', 'success');
      setForm(INITIAL_FORM);
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };
```

3) Trong JSX, bọc lưới 8 ô nhập số (các `<WaterField ... />` từ pH tới DO, khoảng dòng 1040–1130) bằng điều kiện:

```tsx
{iotActive ? (
  <IotLivePanel live={live!} />
) : (
  <>
    {iotMode && (
      <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-2 text-sm text-amber-800">
        Thiết bị IoT đang mất kết nối — vui lòng nhập số đo thủ công.
      </div>
    )}
    {/* ...giữ nguyên các WaterField hiện có... */}
  </>
)}
```

`WaterColorField` và ô ghi chú **để ngoài** điều kiện (luôn hiện).

4) Nút lưu: khi `iotActive` thì gọi `handleSaveColorOnly` thay cho `handleSubmit`:

```tsx
<form onSubmit={iotActive ? (e) => { e.preventDefault(); void handleSaveColorOnly(); } : handleSubmit}>
```

(Đổi đúng thẻ `<form>` đang dùng `onSubmit={handleSubmit}` trong file.)

5) Nhãn nguồn trong lịch sử (`WaterQualityHistory.tsx` / `WaterRecordCard.tsx`): thêm `source?: 'MANUAL' | 'IOT' | 'MIXED'` vào type `WaterQualityRecord` trong `water-quality.service.ts`, rồi hiển thị badge:

```tsx
{record.source && record.source !== 'MANUAL' && (
  <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] text-indigo-700">
    {record.source === 'IOT' ? 'IoT' : 'IoT + màu nước'}
  </span>
)}
```

---

## 7. Mobile (Expo)

Mobile là nơi Farmer/Technician dùng hằng ngày, làm tương tự web:

| Web | Mobile |
|---|---|
| `services/realtime.ts` thêm `subscribeSocketEvent` | `frontend-mobile/src/services/realtime.ts` — thêm hàm tương tự |
| `services/iot.service.ts` | `frontend-mobile/src/services/iotService.ts` — copy, đổi cách gọi API theo `waterQualityService.ts` của mobile |
| `useIotLive` | copy nguyên hook (React Native dùng được) |
| `IotLivePanel` | viết lại bằng `View`/`Text` theo style của `WaterRecordCard.tsx` mobile |
| Sửa `RecordWaterQuality.tsx` | Sửa `screens/water-quality/RecordWaterQualityScreen.tsx`: `iotActive` → hiện panel + chọn màu nước; offline → form cũ |

Cài đặt chế độ IoT chỉ cần làm trên web (Manager).

---

## 8. Kiểm thử

### 8.1 Unit test — `backend/src/modules/iot/iot-telemetry.spec.ts`

```ts
import { averageTelemetry, parseTelemetry } from './iot-telemetry';

const ok = {
  ts: new Date().toISOString(),
  temperature: 28, ph: 8.3, dissolvedOxygen: 5, salinity: 15, alkalinity: 120,
  nh3: 0.1, no2: 0.05, h2s: 0.01, transparency: 33,
};

describe('parseTelemetry', () => {
  it('nhận gói hợp lệ', () => {
    expect(parseTelemetry(ok)?.ph).toBe(8.3);
  });
  it('từ chối giá trị ngoài miền (cảm biến lỗi)', () => {
    expect(parseTelemetry({ ...ok, ph: 14 })).toBeNull();
  });
  it('từ chối gói thiếu chỉ số', () => {
    const missing: Record<string, unknown> = { ...ok };
    delete missing.nh3;
    expect(parseTelemetry(missing)).toBeNull();
  });
  it('dùng giờ server khi đồng hồ thiết bị lệch', () => {
    const now = Date.now();
    const t = parseTelemetry({ ...ok, ts: '2020-01-01T00:00:00Z' }, now);
    expect(t?.ts.getTime()).toBe(now);
  });
});

describe('averageTelemetry', () => {
  it('tính trung bình', () => {
    const a = parseTelemetry({ ...ok, temperature: 27 })!;
    const b = parseTelemetry({ ...ok, temperature: 29 })!;
    expect(averageTelemetry([a, b]).temperature).toBe(28);
  });
});
```

```powershell
npm test -- iot-telemetry
```

### 8.2 Kịch bản kiểm thử hệ thống (đưa vào `Report5_Test_REPORT.xlsx`)

Để demo nhanh, đặt tạm `IOT_AGGREGATE_MINUTES=1` và `INTERVAL_MS=5000` trong simulator.

| # | Bước | Kết quả mong đợi |
|---|---|---|
| 1 | Ao ở chế độ Thủ công, simulator chạy | Không tạo bản ghi IoT; form nhập tay như cũ |
| 2 | Manager thêm `dev-ao-01`, bật **IoT** | Form của Technician đổi sang bảng trực tiếp, cập nhật mỗi chu kỳ |
| 3 | Chờ 1 chu kỳ gộp | Lịch sử có bản ghi nhãn **IoT**, người tạo "Thiết bị IoT" |
| 4 | Technician chọn màu "xanh lục", lưu | Bản ghi gần nhất có màu nước, nhãn **IoT + màu nước** |
| 5 | MQTTX publish `ssfm/sim/control`: `{"deviceCode":"dev-ao-01","scenario":"DO_CRASH","minutes":5}` | Ô DO đỏ ngay; Manager/Farmer nhận thông báo **NGUY HIỂM** ngay (không chờ 15 phút) |
| 6 | Để DO_CRASH chạy tiếp | **Không** bị spam thông báo (cooldown 30 phút) |
| 7 | Publish `"scenario":"NORMAL"` | Có 1 thông báo trạng thái trở lại ổn định ở chu kỳ gộp kế tiếp |
| 8 | Publish `"scenario":"OFFLINE","minutes":10` | Sau `IOT_OFFLINE_MINUTES`: chấm đỏ, thông báo "Mất kết nối", form tự mở ô nhập tay |
| 9 | `docker compose stop iot-simulator` | Broker gửi `offline` (LWT) → giống bước 8 |
| 10 | Gửi gói có `"ph": 14` | Bị bỏ qua, log cảnh báo "gói dữ liệu không hợp lệ" |
| 11 | Dùng tài khoản `dev-ao-02` publish vào topic của `dev-ao-01` | Mosquitto từ chối (ACL); backend không nhận |
| 12 | Đặt `IOT_ENABLED=false`, chạy lại backend | Hệ thống chạy như trước khi có IoT |

---

## 9. Deploy lên VPS

### 9.1 Thêm vào `docker-compose.production.yml`

```yaml
  mqtt:
    image: eclipse-mosquitto:2
    restart: unless-stopped
    volumes:
      - ./mosquitto/mosquitto.conf:/mosquitto/config/mosquitto.conf:ro
      - ./mosquitto/acl:/mosquitto/config/acl:ro
      - ./mosquitto/passwd:/mosquitto/config/passwd:ro
      - mqtt_data:/mosquitto/data
    networks:
      - data
    # KHÔNG khai báo "ports" khi chỉ dùng simulator → broker không lộ ra Internet

  iot-simulator:
    build:
      context: ./iot-simulator
    restart: unless-stopped
    environment:
      MQTT_URL: mqtt://mqtt:1883
      INTERVAL_MS: 30000
    depends_on:
      - mqtt
    networks:
      - data
```

Trong service `backend` → `environment` thêm:

```yaml
      IOT_ENABLED: ${IOT_ENABLED:-false}
      MQTT_URL: mqtt://mqtt:1883
      MQTT_USERNAME: ${MQTT_USERNAME:-backend}
      MQTT_PASSWORD: ${MQTT_PASSWORD:-}
      IOT_AGGREGATE_MINUTES: ${IOT_AGGREGATE_MINUTES:-15}
      IOT_OFFLINE_MINUTES: ${IOT_OFFLINE_MINUTES:-5}
      IOT_ALERT_COOLDOWN_MINUTES: ${IOT_ALERT_COOLDOWN_MINUTES:-30}
```

Ở `volumes:` cuối file thêm `mqtt_data:` cạnh `ai_data:`.

### 9.2 Các bước trên VPS

1. `git pull` nhánh đã merge vào `main`.
2. Tạo `mosquitto/passwd` trên VPS bằng lệnh ở mục 2.4 (mật khẩu mạnh, khác dev).
3. Tạo `iot-simulator/devices.json` với `farmId`/`pondId` **của DB production**.
4. Thêm `IOT_ENABLED=true`, `MQTT_PASSWORD=...` vào `.env.production`.
5. Đồng bộ schema (lệnh có sẵn trong compose):

   ```powershell
   docker compose -f docker-compose.production.yml --env-file .env.production --profile migrate run --rm migrate
   ```

6. Build & chạy:

   ```powershell
   docker compose -f docker-compose.production.yml --env-file .env.production up -d --build
   ```

7. Kiểm tra: `docker compose -f docker-compose.production.yml logs -f backend` có dòng `Đã kết nối MQTT broker`.

---

## 10. Chuyển sang IoT thật (ESP32)

Backend **không phải sửa**. Chỉ cần:

1. **Mở broker ra ngoài có TLS.** Thêm listener vào `mosquitto.conf`:

   ```
   listener 8883
   certfile /mosquitto/certs/fullchain.pem
   keyfile /mosquitto/certs/privkey.pem
   ```

   Mount chứng chỉ Let's Encrypt của domain vào `/mosquitto/certs`, thêm `ports: ["8883:8883"]` cho service `mqtt`, mở cổng 8883 trên firewall VPS (UFW) và tắt proxy Cloudflare cho bản ghi DNS của broker (Cloudflare proxy không chuyển MQTT).
2. Tạo tài khoản MQTT cho thiết bị (mục 2.4) và đăng ký mã trên web (mục 6.4).
3. Nạp firmware ESP32 gửi đúng topic/JSON. Khung code Arduino (thư viện `PubSubClient`, `ArduinoJson`):

   ```cpp
   // topic: ssfm/<farmId>/<pondId>/<deviceCode>/telemetry
   StaticJsonDocument<256> doc;
   doc["temperature"] = readTemp();
   doc["ph"] = readPh();
   doc["dissolvedOxygen"] = readDo();
   doc["salinity"] = readSalinity();
   doc["alkalinity"] = readAlkalinity();
   doc["nh3"] = calcNh3(readTan(), doc["ph"], doc["temperature"]);
   doc["no2"] = readNo2();
   doc["h2s"] = readH2s();
   doc["transparency"] = ntuToCm(readTurbidityNtu());
   char buf[256];
   serializeJson(doc, buf);
   mqtt.publish(TOPIC_TELEMETRY, buf);
   ```

   Không gửi `ts` nếu thiết bị không có đồng hồ thời gian thực — backend tự dùng giờ server.
4. Lưu ý quy đổi trên thiết bị (hoặc thêm vào `parseTelemetry`):
   - NH3: cảm biến đo **TAN (NH4⁺)** → tính NH3 theo pH và nhiệt độ (công thức như `nh3FromTan` ở simulator).
   - Độ trong: cảm biến đo **độ đục NTU** → quy đổi sang cm bằng bảng hiệu chuẩn tại ao.
   - pH, DO, NH3 cần hiệu chuẩn định kỳ.
5. Muốn chạy song song: tắt thiết bị ảo tương ứng trong `devices.json`, khởi động lại `iot-simulator`.

---

## 11. Cập nhật tài liệu Report & weekly report

Theo quy trình "code và tài liệu phát triển song song":

| Tài liệu | Cập nhật |
|---|---|
| Report 1 | Thêm feature FE-66: *IoT Water Quality Ingestion (simulator & real devices)*; sửa LI-01 (không còn phụ thuộc hoàn toàn vào nhập tay) |
| Report 2 | Thêm WBS + rủi ro "thiết bị mất kết nối / dữ liệu cảm biến sai" và hướng xử lý |
| Report 3 | Use case: *Cấu hình nguồn dữ liệu ao*, *Đăng ký thiết bị IoT*, *Nhận dữ liệu cảm biến*, *Ghi màu nước*; BR: gộp 15 phút, cảnh báo ngay khi Nguy hiểm, cooldown 30 phút, offline 5 phút |
| Report 4 | Thêm Mosquitto + simulator vào System Architecture; bảng `iot_devices`, cột `dataMode`, `source`; sequence diagram luồng MQTT → backend → thông báo |
| Report 5 | 12 test case ở mục 8.2 + unit test `iot-telemetry`; defect NO2/H2S đã sửa |
| Report 6 | Hướng dẫn Manager bật IoT/đăng ký thiết bị; Technician ghi màu nước |
| Report 7 | Tổng hợp tính năng + hướng phát triển: camera AI nhận diện màu nước |
| `SSFM_Weekly_Report.xlsx` | Thêm dòng cho tuần làm tính năng này (Loại công việc: Code, Deploy, Test, Tài liệu) |
