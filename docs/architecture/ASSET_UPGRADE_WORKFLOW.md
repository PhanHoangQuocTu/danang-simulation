# 3D Asset Upgrade Workflow — Phase D (Procedural → Real `.glb`)

Tài liệu hướng dẫn quy trình nâng cấp từng công trình biểu tượng của Đà Nẵng từ khối procedural sang mô hình 3D chuẩn thực tế (`.glb` / photogrammetry / CAD) trên nền **Base Architecture (Phase A–D)** mà **không cần sửa code gameplay, va chạm, giao thông hay HUD**.

---

## 1. Quy ước hệ tọa độ & tỉ lệ (Bắt buộc)

Mọi model `.glb` xuất từ Blender / Maya / reality capture phải tuân thủ đúng hệ trục của engine (`src/engine/geospatial/core.ts`):

- **Đơn vị:** `1 unit = 1 meter` (không dùng cm/mm).
- **Hệ trục (glTF 2.0 / Three.js ENU):**
  - `+X` = Đông (East)
  - `+Y` = Lên trên (Up)
  - `-Z` = Bắc (North)
- **Gốc tọa độ (Pivot):** Đặt tại chân công trình ở cao độ tiếp đất/mặt nước tương ứng với bảng neo bên dưới.

### Bảng neo công trình trọng điểm (`src/worlds/danang/assets.ts`)

| `assetId` | Công trình | Tọa độ neo thế giới `(x, y, z)` | Ghi chú căn chỉnh |
|---|---|---|---|
| `danang.bridge.dragon` | Cầu Rồng | Đầu rồng / mặt nước sông Hàn (`y = 0.18 m`) | Giữ đúng mặt cầu `deckHeightAboveWaterMeters = 15 m` để khớp làn xe & va chạm |
| `danang.bridge.han` | Cầu Sông Hàn (nhịp quay) | Tâm trụ quay (`hanSwingPivot`), xoay theo `hanSwingBaseRotationY` | Ẩn tự động `hanSwing` procedural khi `.glb` tải thành công |
| `danang.landmark.apec-dome` | Công viên APEC (mái vòm cánh diều) | `(2272, terrainY, -652)` | Đường kính vòm ~44 m |
| `danang.landmark.love-bridge` | Cầu Tình Yêu | Tâm cung cầu (`eastBank.loveBridge.centre`, `y = 0.18 m`) | Dài ~68 m, rộng ~6 m |
| `danang.landmark.marina-ship` | Tàu nhà hàng Marina | `(2865, 0.18, -900)` | Bờ đông sông Hàn, phía bắc đầu Cầu Rồng |
| `danang.zone.bach-dang-promenade` | Hành lang phố đi bộ Bạch Đằng | Hành lang `z = -1090..-730` | Thay từng cụm kiến trúc / mặt tiền |

---

## 2. Ngân sách hiệu năng (Target 60 fps WebGL2)

Để đảm bảo mượt trên cả laptop tích hợp GPU và thiết bị di động:

- **Định dạng:** glTF 2.0 binary (`.glb`), nén lưới bằng **Draco** (`draco: true`) và ưu tiên texture **KTX2 / WebP** (kích thước tối đa `2048×2048` cho hero landmark, `1024×1024` cho prop phụ).
- **Ngân sách tam giác khuyến nghị (LOD0):**
  - Hero bridge (`danang.bridge.dragon`, `danang.bridge.han`): **≤ 45.000 triangles**, ≤ 8 draw calls (gộp material).
  - Landmark tầm trung (`apec-dome`, `love-bridge`, `marina-ship`): **≤ 15.000 triangles**, ≤ 4 draw calls.
  - Prop lặp lại (cây, đèn, ghế, xe): **≤ 1.500 triangles**, dùng InstancedMesh.
- **Bản quyền & Provenance (bắt buộc):** Mọi entry trong manifest phải ghi rõ nguồn gốc & giấy phép trong trường `provenance` (ví dụ: `"In-house Blender model (MIT)"` hoặc `"Sketchfab CC-BY-4.0 — Author"`). Không đưa asset không rõ bản quyền vào production.

---

## 3. Cách thay một công trình thực tế (0 dòng code TS)

1. Đặt file `.glb` đã nén vào thư mục:
   ```text
   public/assets/danang/models/<ten-cong-trinh>.glb
   ```
   *(Nếu dùng `draco: true`, đặt bộ decoder Draco WASM/JS vào `public/draco/`.)*

2. Khai báo override trong `public/assets/danang/manifest.json`:
   ```json
   {
     "version": 1,
     "worldId": "danang",
     "overrides": [
       {
         "assetId": "danang.landmark.apec-dome",
         "uri": "/assets/danang/models/apec-dome.glb",
         "draco": true,
         "scale": 1,
         "offsetMeters": [0, 0, 0],
         "rotationYRad": 0,
         "provenance": "In-house surveyed CAD model (2026)"
       }
     ]
   }
   ```

3. Mở ứng dụng:
   - **Frame 1** vẫn dựng ngay tức thì bằng procedural (không màn hình trắng).
   - `mountDaNangUpgradedAssets` (`src/worlds/danang/asset-mounts.ts`) tải bất đồng bộ `.glb` qua `WorldAssetManager`, đặt đúng tọa độ neo và ẩn placeholder cũ khi model thật sẵn sàng.
   - Nếu `.glb` lỗi hoặc 404, hệ thống giữ nguyên procedural và ghi nhận trạng thái `fallback` minh bạch trong `getActiveAssetStatuses()`.
