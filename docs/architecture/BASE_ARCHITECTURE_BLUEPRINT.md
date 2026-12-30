# Base Architecture Blueprint — Da Nang 3D Open World

Ngày lập: 2026-12-30 (baseline commit `f71dddb`).
Tài liệu này xác định kiến trúc nền tảng mục tiêu (Target Base Architecture), các design pattern bắt buộc, hàng rào ranh giới module và lộ trình tái cấu trúc theo từng giai đoạn (Phase A → Phase D) nhằm biến codebase từ trạng thái phát triển nhanh/chắp vá thành nền tảng có hệ thống, dễ mở rộng và sẵn sàng nâng cấp đồ họa khớp thực tế.

---

## 1. Chẩn đoán hiện trạng (tại `f71dddb`)

Các giai đoạn đầu (Phase 11–16) đã đặt nền tảng tốt (`EngineRuntime`, `ResourceScope`, `TerrainProvider`, `PrefabRegistry`). Tuy nhiên, trong quá trình dựng nhanh hành lang Bạch Đằng – Cầu Rồng – Cầu Sông Hàn – Ngã 6 – Bờ Đông, codebase đã phát sinh 5 điểm nghẽn kiến trúc:

1. **Khung tái sử dụng gần như bỏ trống:** `src/world-assets/` chỉ có 1 file (`synthetic-rock.ts`). Phần lớn cảnh mới được dựng thủ công bằng primitive Three.js trong các file rất lớn (`bach-dang.ts` 2.137 dòng, `bridge.ts` 1.766 dòng, `nga6.ts` 991 dòng, `east-bank.ts` 852 dòng, `traffic-scene.ts` 840 dòng).
2. **God-files phá vỡ Single Responsibility:** `WorldExplorer/runtime/world.ts` (1.501 dòng), `worlds/danang/scene.ts` (1.122 dòng), `WorldHud.tsx` (1.095 dòng), `useWorldExplorer.ts` (1.004 dòng).
3. **Rò rỉ ranh giới tầng (Tight Coupling):**
   - `src/modules/WorldExplorer/` đang có 35 import trực tiếp vào nội bộ `src/worlds/danang/*` (gồm cả `isInBachDangTunnel`, `dragonShowPhaseAt`, `hanSwingStateAt`, `bachDangGroundLiftMeters`).
   - `src/engine/gis/bridge.ts` thuộc tầng engine dùng chung nhưng chứa đặc tả cầu cụ thể của Đà Nẵng (`HAN_BRIDGE_SPEC`).
   - Một số unit test của `src/engine/` và `src/world-core/` import ngược lên `@/worlds/danang/*` và `@/modules/WorldExplorer/*`.
4. **Độ cao bề mặt bị vá bằng chuỗi `if/else`:** Cao độ hiện chồng chéo giữa DEM, làm phẳng hành lang Bạch Đằng, hầm chui, mặt cầu và `groundLift`, dễ gây hồi quy (lún chân, cây lơ lửng, trượt sai cao độ).
5. **Visual dính cứng vào Logic & Dữ liệu địa lý nhúng trong `.ts`:** Mesh procedural trộn chung với collider/tọa độ, nên khó thay từng công trình bằng model `.glb` chuẩn thực tế; dữ liệu DEM/GIS nằm trong 2 file `.ts` khổng lồ (~14.000 dòng tổng cộng).

---

## 2. Kiến trúc mục tiêu 5 tầng (Target 5-Layer Architecture)

```mermaid
flowchart TD
  UI["Tầng 5: src/modules/WorldExplorer/ (React/Next UI Shell + HUD Store)"]
  CITY["Tầng 4: src/worlds/<city>/ (Composition Root, Zones, City Systems, Data)"]
  ASSETS["Tầng 3: src/world-assets/ (Reusable Visual/Collider Factories & Catalogs)"]
  CORE["Tầng 2: src/world-core/ (Contracts, Schemas, Registries, Data Providers)"]
  ENGINE["Tầng 1: src/engine/ (Pure Runtime, Pipeline, Surface, Spatial, Renderer, Controls)"]

  UI --> CITY
  UI --> CORE
  UI --> ENGINE
  CITY --> ASSETS
  CITY --> CORE
  CITY --> ENGINE
  ASSETS --> CORE
  ASSETS --> ENGINE
  CORE --> ENGINE
```

### Quy tắc phụ thuộc (Dependency Rules)

| Tầng | Được phép import | Cấm tuyệt đối |
|---|---|---|
| `src/engine/` | Three.js (chỉ ở các module đồ họa), Pure TS/Web API | `react`, `next`, `@/worlds/*`, `@/modules/*`, `@/world-core/*` |
| `src/world-core/` | `zod`, Pure TS contract từ `@/engine/*` | `react`, `next`, `three`, `@/worlds/*`, `@/modules/*` |
| `src/world-assets/` | `three`, `@/engine/*`, `@/world-core/*` | `react`, `next`, `@/worlds/*`, `@/modules/*` |
| `src/worlds/<city>/` | `three`, `@/engine/*`, `@/world-core/*`, `@/world-assets/*` | `react`, `next`, `@/modules/*` |
| `src/modules/WorldExplorer/` | `react`, `next`, `@/engine/*`, `@/world-core/*`, và **duy nhất 1 entry** của thành phố (`createDaNangWorld`) | Import sâu vào nội bộ `@/worlds/danang/*` *(ratchet giảm dần về 0 trong Phase B)* |

Các quy tắc trên được kiểm tra tự động trong `pnpm test` qua `src/world-core/__tests__/architecture-boundaries.test.ts`.

---

## 3. 6 Design Patterns cốt lõi cho Base

### 3.1 System Pipeline (`src/engine/core/pipeline.ts`)
- Thay thế vòng lặp nguyên khối trong `world.ts`.
- Mỗi hệ thống mô phỏng (`PlayerSystem`, `VehicleSystem`, `TrafficSystem`, `DragonShowSystem`, `HanBridgeSwingSystem`, `EnvironmentSystem`) triển khai `SimulationSystem` (`id`, `priority`, `init?`, `update`, `dispose`).
- `SystemPipeline` sắp xếp theo `priority` xác định, hỗ trợ bật/tắt runtime, dispose ngược thứ tự và tương thích trực tiếp với `EngineRuntime` qua interface `RuntimeSystem`.

### 3.2 Layered Surface Resolver (`src/engine/spatial/surface.ts`)
- Áp dụng **Strategy + Ordered Layer Stack** để thay thế chuỗi `if/else` tính độ cao.
- Gốc là 1 `TerrainProvider` duy nhất (`DEM` hoặc `synthetic`).
- Các lớp kiến trúc (`corridor`, `tunnel-floor`, `bridge-deck`, `platform`) đăng ký `SurfaceLayer` theo thứ tự `priority` với 2 chế độ rõ ràng:
  - `'override'`: thay thế độ cao nền (ví dụ sàn hầm chui thấp hơn DEM hoặc dải đường làm phẳng).
  - `'raise'`: chỉ nâng bề mặt hỗ trợ khi cao hơn mặt hiện tại (ví dụ mặt cầu vượt sông hoặc bục đứng).
- Trả về `ResolvedSurface` kèm `kind` và `layerId` (không bao giờ trả về `0` im lặng khi ngoài vùng phủ).

### 3.3 Typed Event Bus (`src/engine/core/events.ts`)
- Áp dụng **Pub/Sub** thuần TypeScript để gỡ callback đan chéo giữa runtime, zone systems và UI.
- Các sự kiện như `vehicle:entered`, `vehicle:exited`, `show:phase-changed`, `fly:completed`, `zone:mounted` đi qua bus thay vì truyền hàng chục callback qua `WorldBindings`.

### 3.4 Visual–Logic Separation & Asset Swap (`src/world-core/contracts/asset.ts`)
- Mọi landmark, cầu, phương tiện, đồ nội thất đô thị được định nghĩa bằng `AssetSpec` tách rõ:
  - `visual`: `procedural` (placeholder hiện tại) hoặc `gltf` (`.glb`/`.gltf` kèm cờ `draco`/`ktx2` và tỉ lệ).
  - `fallbackVisual`: fallback procedural khi model thật chưa tải xong hoặc lỗi.
  - `colliderProfile` & `lodDistancesMeters`: giữ cố định độc lập với hình thức hiển thị.
- `AssetSwapRegistry.overrideVisual(assetId, gltfSource)` cho phép thay từng công trình (Cầu Rồng, Cầu Sông Hàn, APEC, tàu Marina…) sang model 3D chuẩn thực tế mà **không sửa logic va chạm, giao thông hay HUD**.

### 3.5 World Composition Root & Zone Modules (`src/world-core/contracts/world.ts`)
- Mỗi khu vực địa lý là một `ZoneModule` tự khép kín (`zones/bach-dang/`, `zones/dragon-bridge/`, `zones/han-bridge/`, `zones/nga6/`, `zones/east-bank/`).
- Khi `mount(context)`, zone tự đăng ký surface layer, collider, visual mesh (vào `ResourceScope`) và system cục bộ, trả về `ZoneHandle` để unmount/rollback sạch sẽ.
- `WorldDefinition` là giao diện duy nhất mà `WorldExplorer` giao tiếp.

### 3.6 HUD Slice Store & Widget Decomposition (Phase C)
- Tách `useWorldExplorer.ts` (1.004 dòng) thành Zustand session store (nhận snapshot giới hạn tần số 10 Hz từ runtime) + các hook chuyên biệt (`useWeatherFeed`, `useWorldRuntime`).
- Tách `WorldHud.tsx` (1.095 dòng) thành các widget độc lập (`HudTopBar`, `HudWeatherCard`, `HudMiniMap`, `HudVehiclePanel`, `HudDebugDrawer`, `HudTouchControls`), mỗi widget chỉ subscribe phần state cần thiết.

---

## 4. Lộ trình triển khai an toàn (Strangler Fig — 4 Phase)

Mỗi phase giữ toàn bộ ứng dụng chạy ổn định và pass đầy đủ `pnpm lint`, `pnpm format:check`, `pnpm type-check`, `pnpm test`.

| Phase | Mục tiêu | Kết quả bàn giao (Deliverables) | Tiêu chí xong (Exit Criteria) |
|---|---|---|---|
| **Phase A** *(hiện tại)* | Blueprint, Core Contracts & Guardrails | Tài liệu này; `WorldEventBus`, `SystemPipeline`, `SurfaceResolver`; `AssetSpec`/`AssetSwapRegistry`, `WorldDefinition`/`ZoneModule`; architecture boundary test + unit tests | 0 lỗi lint/type/format/test; hard boundary = 0 vi phạm; ratchet khóa chặt coupling cũ |
| **Phase B** | Tách ruột `world.ts`, `scene.ts`, `bridge.ts` | Chuyển `dragon-show`, `han-swing`, `traffic`, `rideables` thành `SimulationSystem`; chuyển `bach-dang`/`nga6`/`east-bank`/`bridges` thành `ZoneModule` dùng `SurfaceResolver`; di chuyển `HAN_BRIDGE_SPEC` ra khỏi `src/engine/`; đưa `WorldExplorer` về 1 entry `createDaNangWorld()` | Số import trực tiếp `WorldExplorer -> worlds/danang/*` giảm từ 35 xuống ≤ 1; `world.ts` < 400 dòng |
| **Phase C** | Chuẩn hóa Asset Pipeline, Data & HUD | Nạp `GLTFLoader`/`DRACOLoader`/`KTX2Loader` vào `src/engine/assets/`; tách DEM/GIS từ `.ts` sang static binary/gzip trong `public/data/` + Web Worker decode; tách `WorldHud.tsx` + `useWorldExplorer.ts` sang Zustand slices; dọn boilerplate dependency thừa; thêm Playwright WebGL smoke test | Không còn file `.ts` dữ liệu > 500 dòng; `WorldHud.tsx` tách thành widget < 250 dòng; có smoke test trình duyệt thật |
| **Phase D** | Nâng cấp đồ họa & độ khớp thực tế | Thay dần từng công trình trọng điểm (Cầu Rồng, Cầu Sông Hàn, bờ sông Bạch Đằng, Bờ Đông, mặt tiền phố) bằng model `.glb`/texture/dữ liệu địa lý chuẩn thông qua `AssetSwapRegistry` | Đổi visual từng landmark không phá test gameplay/collision; đo FPS ổn định trên GPU thật |
