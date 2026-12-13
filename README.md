# Smart Shrimp Farm Management System (SSFM)

Dự án Hệ thống Quản lý Trang trại Nuôi tôm Thông minh (SSFM) tập trung vào việc số hóa **Vòng lặp 5 ngày** nhằm kiểm soát tối ưu Tốc độ tăng trưởng và hệ số FCR.

## 🚀 Kiến Trúc Hệ Thống
Dự án bao gồm 4 khối chính độc lập:
1. `backend/`: NestJS + Prisma + PostgreSQL (Cung cấp API cho hệ thống).
2. `frontend-web/`: React + Vite + TailwindCSS (Dashboard cho Quản lý & Kỹ thuật viên).
3. `frontend-mobile/`: React Native Expo (App tối giản cho Nông dân nhập liệu hàng ngày).
4. `ai-service/`: Python + FastAPI (Chatbot RAG hỏi đáp dựa trên cẩm nang kỹ thuật nuôi tôm).

---

## 🛠 Hướng Dẫn Cài Đặt & Chạy Dịch Vụ (Cho Toàn Nhóm)

### Yêu cầu hệ thống:
- [Node.js (v20+)](https://nodejs.org/)
- [Docker Desktop](https://www.docker.com/products/docker-desktop/)
- [Python 3.10+](https://www.python.org/)

### 1. Khởi động Database (PostgreSQL & Redis)
Mở Docker Desktop. Mở terminal ở thư mục gốc và chạy:
```bash
docker-compose up -d
```

### 2. Backend (NestJS)
```bash
cd backend
npm install
cp .env.example .env
npx prisma db push
npm run start:dev
```

Với PostgreSQL cục bộ mới, dùng `npm run db:migrate:deploy` thay cho `npx prisma db push` để tạo dữ liệu hướng dẫn mặc định. Với Supabase dùng quy trình `db push` của dự án, áp dụng [migration quản lý hướng dẫn](backend/prisma/migrations/20261213103000_add_managed_user_guides/migration.sql) trước lần đồng bộ đầu tiên của tính năng này để tạo bài mặc định và bật bảo vệ dữ liệu bản nháp.

### 3. Frontend Web (React Vite)
```bash
cd frontend-web
npm install
npm run dev
```

### 4. Frontend Mobile (Expo)
```bash
cd frontend-mobile
npm install
npm start
```

### 5. AI Service (Python)
```bash
cd ai-service
pip install -r requirements.txt
cp .env.example .env
uvicorn main:app --reload
```

---

## 📘 Logic Cốt Lõi: Vòng Lặp 5 Ngày
- **Ngày 1-4:** Nông dân dùng Mobile App nhập lượng thức ăn, tôm hao, nhiệt độ.
- **Ngày 5:** Nông dân bắt mẫu tôm, cân trọng lượng mẫu ($G_m$) và đếm số lượng ($N_đ$).
- **Hệ thống xử lý:** Tự động tính Size ($Size_m$), FCR thực tế, so sánh với **Bảng Mục Tiêu Tăng Trưởng** và xuất Bảng Khuyến Nghị Cho Ăn cho 5 ngày tiếp theo (có hiệu chỉnh theo nhiệt độ).

## Triển khai các thay đổi bảo mật

- Web gửi `X-Auth-Transport: cookie` khi đăng nhập/đăng ký/khôi phục/refresh. Refresh token chỉ nằm trong cookie HttpOnly; refresh/logout bằng cookie yêu cầu `X-SSFM-CSRF: 1`. Native mobile tiếp tục gửi refresh token trong body. Bản web mới xóa refresh token cũ trong localStorage; người dùng chưa có cookie cần đăng nhập lại.
- Cấu hình `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET` trong môi trường backend/Compose. Không đưa service role key vào frontend. Trước khi triển khai, chuyển bucket tệp chat hiện tại sang **private** trong Supabase Dashboard và kiểm tra chính sách Storage không cấp quyền đọc cho người ngoài. Backend từ chối upload/cấp URL nếu bucket còn public; bucket mới được tạo private.
- Không cần đổi đường dẫn tệp cũ trong DB: backend nhận diện URL public cũ thuộc đúng nhóm và cấp signed URL mới có hạn 15 phút. Web/mobile làm mới lịch sử mỗi 10 phút khi cuộc trò chuyện đang mở. Signed URL là quyền truy cập có thể chia sẻ trong thời hạn đó; không thu hồi tức thì khi người dùng rời nhóm. Các bản client cũ dùng URL public cần cập nhật cùng backend. Liên kết public cũ chỉ hết truy cập sau khi bucket thực tế đã chuyển private; bản sao đã tải xuống không thể thu hồi.
- Tin nhắn chỉ được xác nhận/phát sau khi lưu DB. Web/mobile gửi cùng `clientMessageId` khi chuyển từ socket sang HTTP sau timeout để tránh tạo bản ghi trùng; không cần đổi schema.
- WebSocket giới hạn 5 kết nối và 60 sự kiện chat/receipt mỗi phút cho mỗi tài khoản trên một backend, giới hạn payload 64 KiB, ngắt khi JWT hết hạn và kiểm tra lại trạng thái/quyền tài khoản mỗi 30 giây. Client mobile/web có cơ chế refresh và kết nối lại.
- Nginx có ngưỡng khởi đầu: API 20 request/giây/IP, tổng API 100 request/giây, login 5 request/phút/IP, cùng giới hạn burst/kết nối. Đây là cấu hình ban đầu để hiệu chỉnh bằng load test, không phải số liệu năng lực chịu tải. Nginx ghi đè X-Forwarded-For bằng IP kết nối; NestJS chỉ tin một proxy. Nếu đặt CDN/load balancer phía trước, phải cấu hình real IP chỉ cho các proxy tin cậy trước khi bật các ngưỡng này, tránh gom tất cả người dùng vào IP proxy.
- Kiểm tra `nginx -t` trong image triển khai, HTTPS, firewall bảo vệ origin và test tải trên staging trước khi áp dụng production. Giới hạn tại ứng dụng/proxy không thay thế dịch vụ chống DDoS ở tầng mạng. Các bộ đếm WebSocket/NestJS hiện vẫn theo tiến trình; cần shared storage trước khi nhân bản backend.
- Các việc chưa được thay thế bởi đợt sửa này: thu hồi access token ngay khi logout/reset mật khẩu, kiểm thử phân quyền toàn bộ API, quét malware/giới hạn giải nén tài liệu, quota chi phí AI, backup/restore và migration production có kiểm soát. Access token web vẫn được lưu trong localStorage; kiểm tra chữ ký file chỉ là kiểm tra định dạng sơ bộ.
