# Design System — WorldExplorer HUD

Ghi lại từ code thật ngày 2026-12-28, sau lượt sửa audit giao diện
(impeccable `audit` + ui-ux-pro-max). Nguồn sự thật là
`src/styles/world-tokens.css` (token) và `src/styles/world-explorer.css`
(component HUD); file này chỉ mô tả, không thay thế code.
Phần còn lại của app (Health, layout, shadcn/ui) dùng hệ token riêng ở
`src/styles/tokens.css` — HUD luôn là kính tối phủ lên cảnh 3D, không đổi
theo theme sáng/tối của trang.

## Nguyên tắc

- HUD là lớp phủ (overlay) trên canvas WebGL: panel kính tối, chữ sáng,
  không che khu vực chơi chính; vùng không tương tác để `pointer-events: none`.
- Mọi màu trong `world-explorer.css` đi qua token `--color-*`
  (0 mã hex hard-code, kiểm tra bằng grep). Thêm màu mới thì thêm token trước.
- Contrast chữ nhỏ ≥ 4.5:1 ngay cả khi panel kính phủ lên nền cảnh sáng nhất
  (mây trắng `#f8fafc`); đã tính bằng script khi chọn độ đục surface.
- Target chạm: nút desktop cao ≥ 32px, mobile (≤767px) ≥ 40px,
  khoảng cách giữa các nút ≥ 8px. Nút touch chính lớn hơn nhiều
  (joystick 116px, sprint 64px, jump 72px).
- Sàn cỡ chữ HUD: chữ thường ≥ 11px (`--text-2xs`), nút 12px (`--text-xs`);
  chỉ nhãn trang trí trên minimap (la bàn, marker) được dùng 10px
  (`--text-map-label`).

## Màu / token

Định nghĩa trong `.world-explorer` ở `src/styles/world-tokens.css`.

| Nhóm | Token | Giá trị |
| --- | --- | --- |
| Nền cảnh | `--color-background` | `#020617` |
| Panel kính | `--color-surface` | `rgba(15, 23, 42, 0.88)` |
| Panel nâng | `--color-surface-elevated` | `rgba(30, 41, 59, 0.92)` |
| Lõm trong panel | `--color-surface-inset` | `rgba(15, 23, 42, 0.6)` |
| Nút | `--color-surface-button` / `-hover` | `rgba(15, 23, 42, 0.92)` / `rgba(30, 41, 59, 0.92)` |
| Chữ chính | `--color-text-primary` | `#f8fafc` |
| Chữ phụ | `--color-text-secondary` | `#cbd5e1` |
| Chữ mờ | `--color-text-muted` | `#a8bdd3` |
| Chữ trên nút | `--color-text-on-dark` | `#e2e8f0` |
| Nhấn xanh | `--color-text-accent` / `-strong` | `#7dd3fc` / `#bae6fd` |
| Primary / info | `--color-primary` / `--color-info` | `#0ea5e9` / `#38bdf8` |
| Cảnh báo | `--color-warning`, `--color-text-warning-soft` | `#f59e0b`, `#fcd34d` |
| Thành công | `--color-success`, `--color-text-success-soft` | `#10b981`, `#6ee7b7` |
| Viền | `--color-border`, `-subtle`, `-accent`… | slate/sky với alpha 0.14–0.7 |
| Focus ring | `--color-focus-ring` | `rgba(56, 189, 248, 0.65)` |

Contrast đã đo (panel `--color-surface` phủ lên 3 nền cảnh):
chữ mờ 9.42 / 7.16 / 6.64 : 1; primary `#0ea5e9` 6.56 / 4.98 / 4.62 : 1;
info `#38bdf8` 8.49 / 6.44 / 5.98 : 1 (thứ tự: cảnh tối / trời xanh / mây trắng).

## Typography

- Sans: `--font-sans` = Inter, fallback hệ thống. Mono: `--font-mono` =
  JetBrains Mono — chỉ dùng cho số liệu (giờ, tọa độ, tốc độ, phím tắt).
- Thang chữ: `--text-map-label` 10px (chỉ minimap), `--text-2xs` 11px,
  `--text-xs` 12px, `--text-sm` 14px, `--text-base` 16px, rồi 18/20/24/30/36/48px.
- HUD gốc 12px; tiêu đề panel 11px chữ đậm 750, giãn chữ 0.5px;
  giờ thời tiết mono 800 24px, nhiệt độ mono 800 20px.

## Spacing, radius, elevation

- Spacing theo lưới 4px: `--space-1` 4px … `--space-24` 96px.
  HUD padding 16px desktop, 12px mobile; gap giữa panel/nút ≥ 8px.
- Radius: `--radius-xs` 4px … `--radius-xl` 16px (panel), `--radius-full` cho chip/nút tròn.
- Shadow: `--shadow-xs`…`--shadow-xl`, bóng tối lệch xuống
  (ví dụ `--shadow-lg: 0 12px 28px rgba(2, 6, 23, 0.68)`).

## Hiệu ứng kính và chuyển động

- `backdrop-filter: blur(8px)` cho panel/nút chip/joystick/nút touch ở desktop;
  tắt hẳn ở ≤767px để giảm chi phí compositor trên canvas WebGL.
  Dialog overlay blur 4px.
- `@media (prefers-reduced-transparency: reduce)`: bỏ blur, surface tăng độ đục
  lên 0.95–0.97 (token override trong `world-tokens.css`).
- Motion: `--motion-fast` 120ms, `-normal` 200ms, `-slow` 300ms, `-slower` 450ms;
  `--ease-standard: cubic-bezier(0.2, 0, 0, 1)`. Transition khai báo theo thuộc
  tính cụ thể (background/border/color/box-shadow/transform), không dùng `all`.
- `@media (prefers-reduced-motion: reduce)`: tắt animation và transform,
  giữ feedback màu/opacity 80ms.

## Responsive

- Breakpoint chiều rộng: 1100px (debug panel), 767px (mobile: nút ≥ 40px,
  tắt blur, minimap thu nhỏ, weather tối đa `min(280px, 100vw - 24px)`),
  480px (weather compact, character wrap).
- Breakpoint chiều cao: `max-height: 1000px` xếp guide vào cột trái cuộn được;
  `max-height: 600px` ẩn panel môi trường, joystick 88px.
- Toàn màn hình `100dvh`, touch controls chừa `env(safe-area-inset-bottom)`,
  viewport không khóa zoom.

## Trạng thái và accessibility

- `:focus-visible`: outline 2px `--color-info` (nút/input/slider) hoặc
  box-shadow 2px `--color-focus-ring` (`.ds-btn`/`.ds-input`).
- Hover sáng nền nút; active (aria-pressed) viền/nền nhấn xanh, chữ
  `--color-text-accent-strong`; disabled opacity 0.48, `cursor: not-allowed`.
- Nút HUD qua `HudButton` (`aria-label`/`aria-pressed`/`aria-expanded`);
  dialog trả focus khi đóng; loading `role="status"`, lỗi `role="alert"`.
- Dữ liệu thật (DEM/GIS) lazy-load theo opt-in: đang tải hiện chữ trạng
  thái trong overlay (`aria-live="polite"`, không spinner); lỗi tải hiện
  notice `role="alert"` dưới màn hình kèm nút thử lại, thế giới synthetic
  vẫn chạy phía dưới.
- Joystick `role="slider"` có `aria-valuetext` gồm hướng (8 hướng) + phần trăm,
  song ngữ qua key `joystickValue`/`joystick*` trong messages vi/en.
- Mọi chuỗi hiển thị qua i18n (`src/messages/{en,vi}/worldExplorer.json`),
  không hard-code trong component.

## Panel địa danh (2026-12-28)

- Nút "Địa danh" trên toolbar mở panel tìm kiếm (combobox + listbox,
  lọc không dấu, mũi tên/Enter/Esc) trên dữ liệu OpenStreetMap thật
  (`src/worlds/danang/data/danang-landmarks.ts`, attribution ODbL hiển thị
  trong panel và thẻ thông tin).
- Mỗi kết quả gắn badge trong/ngoài vùng phủ DEM/GIS 7,2 km (34/37 địa
  danh trong vùng; Ngũ Hành Sơn, chùa Linh Ứng, bán đảo Sơn Trà vẫn ngoài
  và được ghi rõ); chọn địa danh
  thì nhân vật bay tới điểm quan sát gần nhất tới được, thẻ thông tin ghi
  rõ khi điểm quan sát bị giới hạn vùng chơi hoặc khi đang ở chế độ
  synthetic (địa hình không khớp địa lý thật).
- Marker 3D là một `THREE.Points` gộp (1 draw call) cho các địa danh nằm
  trên địa hình hiện tại, cộng vòng nhấn cho địa danh đang chọn; tắt/bật
  được trong panel. Ở chế độ synthetic không có marker nào vì không địa
  danh nào nằm trên thế giới 180 m đó.
- Bay tới tôn trọng `prefers-reduced-motion` (đặt thẳng tới điểm) và hủy
  ngay khi người dùng nhấn phím/joystick di chuyển.

## Cầu và tòa nhà GIS (2026-12-28)

- Đường mang tag `bridge` thật của OpenStreetMap dựng thành cầu: mặt
  cầu nâng trên nước/đất với lan can và trụ; độ nâng là ước lượng thị
  giác ghi rõ trong diagnostics/docs, không phải cao độ đo đạc.
- Cầu Rồng (vòm), Trần Thị Lý + Sông Hàn (dây văng), Thuận Phước
  (dây võng) có cấu trúc cách điệu theo tag `bridge:structure` thật;
  màu nhấn riêng từng cầu, kích thước ước lượng thị giác.
- Tòa nhà có chiều cao thật/ước lượng từ số tầng: tường màu trung
  tính biến thiên theo tòa, dải cửa sổ procedural, mái phẳng màu theo
  loại nhà. Tòa nhà không rõ chiều cao giữ footprint phẳng có màu +
  viền, không bao giờ dựng khối bịa.

## Tour + deep-link địa danh (2026-12-28)

- Deep-link `?landmark=<slug>` (slug = id dataset không dấu, alias ngắn
  như `my-khe` đọc được): mở trang chọn + bay tới địa danh, kết hợp
  được với `?terrain=dem&gis=real`; slug sai bị bỏ qua an toàn. Chọn
  địa danh cập nhật URL bằng `history.replaceState`; thẻ thông tin có
  nút sao chép liên kết với phản hồi song ngữ.
- Nút "Tour" trên toolbar: tour 10 điểm nổi bật trong vùng phủ, bay +
  dừng ngắm 6 giây mỗi điểm, tiến trình "Điểm n/10" `aria-live="polite"`,
  điều khiển tạm dừng/tiếp tục/trước/tiếp/thoát là button thật theo
  chuẩn touch target HUD. Phím di chuyển/joystick/kéo chuột hủy tour
  ngay. Ở synthetic panel ghi rõ vị trí chỉ tương đối + gợi ý bật
  `?terrain=dem&gis=real`.

- Framing địa danh theo loại (2026-12-28): điểm quan sát/camera
  distance/pitch theo category (cầu/bãi biển xa + cao hơn, sân bay
  đứng ngoài nhìn về nhà ga); tour điểm 1 là nhà ga T2. Nút active và
  nút cảm ứng dùng token nền tối opaque (`--color-surface-active`,
  `-sprint`, `-jump`) để đọc được trên nền trời sáng; mobile ẩn pill
  prompt/trạng thái khi panel địa danh/tour mở để không chồng lấn.
  (Gợi ý trong panel tour synthetic đã đổi theo mặc định mới: bỏ
  `?terrain=synthetic` khỏi địa chỉ.)

## Điểm vào Bạch Đằng — chân cầu Rồng (2026-12-28)

- Mặc định không tham số: địa hình thật DEM + GIS, spawn trên phố đi
  bộ Bạch Đằng (lat 16.0623512, lon 108.2242708; tim đường OSM way
  693416739 offset 16 m về phía sông), nhân vật quay mặt đông-đông nam
  về vòm cầu Rồng qua sông Hàn, camera ban đầu xa 10,5 m. Synthetic
  là opt-out `?terrain=synthetic`; `?terrain=dem&gis=real` giữ nguyên;
  `?gis=off` bỏ lớp GIS. Đánh đổi đã chấp nhận: lượt vào mặc định tải
  chunk DEM+GIS ~1,2 MB (lazy-load + fallback synthetic khi lỗi giữ
  nguyên).
- Đoạn chi tiết ~360 m Bạch Đằng (`src/worlds/danang/bach-dang.ts`):
  mặt đường + vạch kẻ/vạch qua đường, phố đi bộ lát đá có mạch nối,
  vỉa hè tây, bó vỉa, lan can + tường/kè bờ sông, mặt nước sông Hàn,
  cây/đèn/ghế/thùng rác instanced, biển tên đường song ngữ và biển
  tên tòa nhà có tên OSM. Hình học thật: tim đường, footprint + tên
  nhà mặt tiền tây, vị trí cầu/sông, cao độ DEM. Ước lượng thị giác
  ghi rõ: bề rộng phố đi bộ, vị trí cây/đèn/ghế (cách đều), vị trí
  biển, cao độ mặt nước, và chiều cao 5/7 nhà mặt tiền không có dữ
  liệu OSM (ngoại lệ duy nhất của quy tắc "không rõ chiều cao thì
  phẳng", chỉ trong đoạn này, ghi trong F3 GIS-01/GIS-07 và ghi chú
  HUD song ngữ). Phần còn lại của thành phố giữ mức chi tiết cũ.

## Độ giống thật Bạch Đằng / cầu Rồng / cầu Sông Hàn (2026-12-28, vòng 2)

- Theo phản hồi chủ dự án ("không giống phần nào cả") + ảnh tham
  chiếu thật: phố đi bộ **lát gạch đỏ nâu** (texture canvas
  procedural), bồn hoa + hàng rào cây dọc lan can, hàng cây trưởng
  thành tán dày + cọ ven sông, **cổng đèn trang trí** khung chữ nhật
  trên phố đi bộ (dải phát sáng đọc được ban đêm), cầu gỗ cong vươn
  trên mặt nước, vỏ sò lattice trắng công viên APEC (cách điệu),
  xe cộ cách điệu trên lòng đường, nước sông Hàn **xanh nâu đục**.
- **Cầu Rồng dựng lại**: thân vòm vàng **dày, có gân** (đoạn xen kẽ
  hai tông vàng + vòng đai), hai gù + yên giữa, vây lưng, dây treo
  hai mép cầu, **đầu rồng vàng lớn ở đầu đông** (mõm, hàm mở, răng,
  lưỡi, mắt, sừng, bờm cam, râu), **đuôi thon + quạt vây ở đầu
  tây**, mặt cầu pale + lan can xanh lá + vỉa hè gạch đỏ hai bên +
  vạch làn, đèn hình cá, dải mặt cầu giữa hai chiều xe, một hàng
  trụ thon bê tông xám (không còn khối trắng khổng lồ). Camera đầu
  tiên nhắm về phía đầu rồng để đầu lọt khung hình.
- **Cầu Sông Hàn dựng lại**: tháp **chữ A xanh dương**, dây văng
  **đỏ** quạt hai phía, chóp vương miện/cánh buồm, **trụ tròn**
  giữa sông; cấu trúc dựng trên profile gộp 3 run OSM thẳng hàng để
  tháp đứng giữa sông. Mặt cầu pale, lan can xanh.
- Bờ đông Trần Hưng Đạo trong hành lang nhìn: 139 footprint OSM
  extruded (cùng ngoại lệ chiều cao ước lượng ghi rõ như mặt tiền
  tây, GIS-07 đếm chung 151); mặt tiền tây mở rộng 15 tòa. Núi xa
  cách điệu (Sơn Trà đông bắc, dãy Bà Nà phía tây, Ngũ Hành Sơn
  đông nam) ngoài cửa sổ DEM, ghi rõ là backdrop cách điệu.
- THẬT: tim đường/footprint/tên nhà OSM, vị trí cầu/sông, cao độ
  DEM, màu/đặc điểm nhận diện từ ảnh thật. CÁCH ĐIỆU/ƯỚC LƯỢNG: mọi
  kích thước cấu trúc cầu + đầu/đuôi rồng, vị trí cây/đèn/cổng/hoa/
  xe, chiều cao nhà trong hành lang nhìn, vỏ APEC, núi xa, màu nước.
