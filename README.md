@gemini is this ai code

https://voanhduc-01.github.io/Check_AI_Code/

<!--
# CodeOrigin — Trình phát hiện mã nguồn AI

Ứng dụng Web + CLI + REST API giúp phân tích và ước lượng xác suất mã nguồn do AI tạo ra (ChatGPT, Claude, Gemini, GitHub Copilot...) với cơ chế **phân tích pháp y 7 chiều minh bạch**, **bản đồ nhiệt từng dòng** và tuỳ chọn **Gemini 3.8 Flash Deep Analysis**.

## Tính năng chính

- **100% cục bộ & bảo mật riêng tư:** Chạy tức thì (không phụ thuộc bên thứ 3, không gửi code ra ngoài) với 0 dependency ngoài.
- **Phân tích 7 chiều chuyên sâu:**
  1. Phong cách Comment & Docstring (hỗ trợ cả tiếng Anh và tiếng Việt).
  2. Đặt tên & Từ vựng định danh (LLM generic naming vs. human pragmatic abbreviations).
  3. Nhịp cấu trúc & Đối xứng (chu kỳ *Comment → Khối 2–6 dòng → Dòng trống*, mật độ khoảng trắng).
  4. Mẫu phòng thủ & Boilerplate (defensive guard clauses, thông báo lỗi chuẩn câu, dữ liệu ví dụ Alice/Bob).
  5. Entropy & Độ đồng đều Token (Shannon Entropy + Burstiness cục bộ theo cửa sổ trượt).
  6. Dấu vết ẩn / Copy-Paste Forensics (em-dash `—` trong comment, ký tự Unicode Zero-Width, ngoặc cong, dấu vết Markdown chat).
  7. Chỉ số Tự nhiên chống báo nhầm (comment thực chiến, mã ticket, code comment-out, lệnh debug nhanh, hiệu chỉnh Bayesian cho đoạn code ngắn & mã minify).
- **4 chế độ làm việc trên giao diện Web:**
  - **Kiểm tra đoạn mã:** Dán code, kéo-thả tệp, xem biểu đồ radar 7 chiều, bằng chứng kèm nút nhảy dòng và bản đồ nhiệt từng dòng.
  - **Quét dự án (Batch Scanner):** Quét cùng lúc nhiều tệp hoặc cả thư mục dự án, xuất bảng CSV.
  - **So sánh A / B:** Đối chiếu khoảng cách văn phong và chênh lệch xác suất AI giữa 2 phiên bản mã nguồn.
  - **Lịch sử cục bộ:** Lưu 25 lần kiểm tra gần nhất trong trình duyệt, xuất báo cáo Markdown / JSON.
- **Tuỳ chọn Gemini Deep Analysis:** Kết hợp điểm cục bộ với mô hình `gemini-3.8-flash` (qua Interactions API với `store: false`) khi nhập `GEMINI_API_KEY` trong mục Cài đặt hoặc biến môi trường.
- **Công cụ dòng lệnh (CLI):** Quét nhanh 1 tệp hoặc toàn bộ thư mục dự án từ terminal.

## Cách chạy

### 1. Chạy ứng dụng Web
- **Cách nhanh nhất (Windows):** Nhấp đúp trực tiếp vào tệp `start.bat` trong thư mục dự án (tự chạy máy chủ và mở trình duyệt).
- **Hoặc chạy qua Terminal / PowerShell:**
```bash
node server.mjs
```
Sau đó mở trình duyệt tại: `http://127.0.0.1:3456`

*(Tuỳ chọn bật sẵn Gemini Deep Mode qua biến môi trường: `GEMINI_API_KEY=your_key node server.mjs`)*

### 2. Chạy CLI kiểm tra tệp hoặc thư mục
```bash
node cli.mjs path/to/file.js
node cli.mjs ./src
node cli.mjs ./src --json
```

### 3. Chạy bộ kiểm thử tự động
```bash
node --test tests/engine.test.mjs
```

### 4. Đưa lên GitHub Pages (miễn phí, chạy trực tiếp trên trình duyệt)

Dự án đã được cấu trúc sẵn để chạy 100% tĩnh trên GitHub Pages (đường dẫn tương đối `./`, tệp `.nojekyll`, `404.html`, gọi Gemini API trực tiếp từ trình duyệt khi cần và sẵn workflow `.github/workflows/deploy-pages.yml`):

1. Tạo một repository mới trên GitHub (ví dụ `codeorigin-ai-detector`).
2. Đẩy mã nguồn lên GitHub:
   ```powershell
   cd d:\my_project\project10
   git init
   git branch -M main
   git add .
   git commit -m "Initial commit: CodeOrigin AI Code Detector"
   git remote add origin https://github.com/<TEN_GITHUB_CUA_BAN>/<TEN_REPO>.git
   git push -u origin main
   ```
3. Vào **Settings → Pages** của repo trên GitHub:
   - **Cách A (Khuyên dùng — Tự động chạy test & deploy):** Ở mục **Build and deployment → Source**, chọn **GitHub Actions**. Workflow `Deploy CodeOrigin to GitHub Pages` sẽ tự động chạy và xuất bản trang web tại `https://<TEN_GITHUB_CUA_BAN>.github.io/<TEN_REPO>/`.
   - **Cách B (Đơn giản không cần Actions):** Ở mục **Source**, chọn **Deploy from a branch** → Branch **`main`** → Folder **`/ (root)`** → **Save**.
  -->
