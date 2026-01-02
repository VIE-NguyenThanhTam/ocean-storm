# Ocean Storm / Cơn bão đại dương

🌊 **Xem trực tiếp trên trình duyệt (không cần cài đặt / chạy local):**  
👉 **[https://vie-nguyenthanhtam.github.io/ocean-storm/](https://vie-nguyenthanhtam.github.io/ocean-storm/)**

---

## Giới thiệu / Overview

Hoạt ảnh góc nhìn thứ nhất (20 giây liên tục, không chữ) mô phỏng trải nghiệm sinh tồn trên một chiếc thuyền gỗ dài 3 mét giữa cơn bão Bắc Đại Tây Dương và con sóng thần / sóng quái vật cao tới 31 mét, dựng hoàn toàn bằng **Three.js** và **custom GLSL shaders**.

### Điểm nhấn kỹ thuật
- **Sóng đại dương đa tỉ lệ & sóng quái vật 31m (`src/shaders/oceanShader.js`, `src/waveField.js`)**: Kết hợp 6 dải sóng Gerstner với biên dạng sóng dựng đứng cuộn mép cao 31m, vùng hút lõm phía trước, phản xạ Fresnel, tán xạ ngầm (SSS), bọt biển nhiều lớp và hiệu ứng Snell's window + phản xạ toàn phần khi chìm xuống đáy biển.
- **Mây bão thể tích & tia sét (`src/shaders/skyShader.js`, `src/effects.js`)**: Bầu trời mây vũ tích raymarching 3D phản chiếu ánh sét, tia sét phân nhánh 3D, bọt khí, hơi nước bị gió thổi bạt, hạt mưa nghiêng theo gió và luồng sáng sét xuyên xuống tầng nước sâu.
- **Thuyền gỗ 3m & vật lý gắn liền camera (`src/boat.js`, `src/main.js`)**: Thuyền gỗ ghép ván kèm mái chèo, dây thừng, nước đọng lòng thuyền; mô phỏng lực nổi, rung lắc theo mặt sóng và độ trễ quán tính của mắt người ngồi trên thuyền, cùng mảnh vỡ gỗ nổi lên sau khi sóng ập xuống.
- **Hiệu ứng ống kính & chuyển cảnh mặt nước – đáy biển (`src/shaders/lensPostShader.js`)**: Giọt nước khúc xạ trên ống kính, đường mực nước dao động khi bị nhấn chìm, tán sắc, bloom và ACES Filmic tone mapping.

## Chạy local (tuỳ chọn)

```bash
npm install
npm run dev
```
