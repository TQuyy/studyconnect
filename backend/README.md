# StudyConnect Backend

## Setup

1. Use Python 3.11, 3.12, or 3.13 (standard Windows/macOS/Linux Python build).
2. Create the PostgreSQL database and apply `backend/migrations/001_init_schema.sql`, `backend/migrations/002_seed_departments.sql`, and `backend/migrations/003_add_otp_lockout.sql` from the repository root.
3. From `backend/`, create a virtual environment and install pinned dependencies with `pip install -r requirements.lock` (or `pip install -r requirements.txt`).
4. Copy `.env.example` to `.env` and configure:
   - `DATABASE_URL` (cho Auth & Hồ sơ sinh viên — có thể đặt `DB_OPTIONAL_ON_STARTUP=true` khi dev local nếu chỉ test Storage/Chat trước).
   - `CORS_ORIGIN` (danh sách origin frontend cách nhau bởi dấu phẩy; không dùng `*` ở production).
   - `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` (cho Upload file TV-07).
5. Start the API + Socket.IO server with `uvicorn app.main:app --reload`.
6. Run TV-07 test suite with `python -m unittest tests/test_tv07_smoke.py`.

The local default `OTP_DELIVERY=console` writes the verification code to the backend terminal. For SMTP delivery, set `OTP_DELIVERY=smtp` and configure `SMTP_HOST`, `SMTP_FROM`, and any required SMTP credentials. `SMTP_SECURE=true` uses implicit TLS; otherwise the backend uses STARTTLS.

## Routes

### Auth (TV-03)
- `GET /health` — liveness check.
- `POST /api/auth/register` — JSON body: `{ "email", "full_name", "password" }`. Creates a pending account and sends an email verification code.
- `POST /api/auth/verify-otp` — JSON body: `{ "email", "otp" }`. Verifies the code and activates the account.
- `POST /api/auth/resend-otp` — JSON body: `{ "email" }`. Invalidates old codes and sends a new one, with a per-hour limit and cooldown.
- `POST /api/auth/login` — JSON body: `{ "email", "password" }`. Verifies credentials & `Active` status, returns `access_token`, `token_type`, and basic user info.
- `POST /api/auth/logout` — Stateless JWT logout acknowledgement (`200 OK`). **Lưu ý cho FE**: JWT mặc định có thời hạn ngắn (`JWT_EXPIRE_MINUTES=60`); ngay khi gọi `/api/auth/logout`, FE bắt buộc phải xóa `access_token` khỏi `localStorage` và state ngay lập tức.
- `GET /api/auth/me` — Requires `Authorization: Bearer <access_token>`. Returns the current active user profile (`id`, `email`, `full_name`, `role`, `faculty_id`, `status`).

Email domains are loaded from the `allowed_email_domains` row in `system_configs`. If that setting is missing or empty, the backend uses `ALLOWED_EMAIL_DOMAINS_FALLBACK` from `.env.example` and logs a warning. A database connection/query failure is not hidden by this fallback. OTP lifetime (default `2` minutes), failed-attempt limit (default `5`), lockout duration (default `5` minutes), resend frequency, resend cooldown, and bcrypt work factor are configured with `OTP_TTL_MINUTES`, `OTP_MAX_ATTEMPTS`, `OTP_LOCKOUT_MINUTES`, `OTP_RESEND_MAX_PER_HOUR`, `OTP_RESEND_COOLDOWN_SECONDS`, and `BCRYPT_ROUNDS`.

If registration is retried for an email already in `Pending Verification`, the API responds with `409 EMAIL_VERIFICATION_PENDING`; use `/api/auth/resend-otp` to issue another code. The hourly send cap includes the initial registration OTP.

### Storage, Realtime Chat & Student Profile (TV-07)
- `POST /api/upload` — `multipart/form-data` với field `file` (chỉ nhận ảnh `jpg/jpeg/png/webp` hoặc tài liệu `pdf/docx`, tối đa 5MB, kiểm tra magic bytes / cấu trúc `.docx` và đổi tên ngẫu nhiên bằng UUID, đẩy lên Cloudinary với timeout 15s).
- `GET /api/students/profile/{student_id}` — Xem hồ sơ sinh viên từ PostgreSQL (`users` + `student_profiles`, `student_id` dạng UUID; trả đủ `departmentId`, `privacySettings`, `cohortYear`, `studentCode`, `major`, `bio`, `avatarUrl`).
- `PUT /api/students/profile/{student_id}` — Cập nhật hồ sơ sinh viên trong PostgreSQL (hỗ trợ cả `snake_case` và `camelCase`, bắt lỗi trùng `studentCode` -> `409` và `departmentId` không tồn tại -> `400`).
- `Socket.IO` (cùng cổng server tại `/socket.io`) — hỗ trợ các sự kiện: `join_room`, `send_message`, `receive_message`, `typing`, `leave_room` (bắt buộc vào phòng mới được gửi/typing, tách tiền tố phòng nội bộ tránh đụng `sid`, giới hạn LRU RAM và chặn URL không phải `http/https`).

### Admin Users & Role Scope (T-13, chỉ `SchoolAdmin`)
Xem chi tiết đặc tả & mẫu JSON tại `docs/api-t13.md`:
- `GET /api/admin/users` — Danh sách, tìm kiếm & lọc tài khoản (`q`, `status`, `role`, `department_id`, `page`, `limit`).
- `GET /api/admin/users/{user_id}` — Xem chi tiết 1 tài khoản kèm danh sách vai trò/phạm vi.
- `PATCH /api/admin/users/{user_id}/status` — Khóa tạm thời (`Temporarily Suspended`), vô hiệu hóa (`Disabled`), hoặc mở khóa (`Active`) tài khoản (ghi `audit_logs` & `notifications`).
- `POST /api/admin/users/staff` — Tạo mới tài khoản `DepartmentAdmin` / `Moderator` ở trạng thái `Active` kèm phạm vi phân công.
- `PUT /api/admin/users/{user_id}/roles` — Gán hoặc cập nhật phạm vi `DepartmentAdmin` / `Moderator` cho tài khoản đã có.
- `DELETE /api/admin/users/{user_id}/roles/{assignment_id}` — Thu hồi một phân công vai trò/phạm vi cụ thể.

### Contributions 50/50 & Peer Reviews (T-23)
- `GET /api/study-groups/{group_id}/contributions/me` — Thành viên đang `Active` xem chỉ số tín hiệu hệ thống, điểm 50/50 (`systemScore`, `peerScore`, `finalScore`, `contributionLabel`) và nhận xét ẩn danh (`anonymousFeedbacks`, không lộ người chấm — `OPEN-06`, `OPEN-07`).
- `GET /api/study-groups/{group_id}/contributions` — Bảng tổng quan mức đóng góp cả nhóm (chỉ `Leader` của phòng, `DepartmentAdmin` đúng khoa, hoặc `SchoolAdmin`; thành viên thường trả `403 GROUP_ROLE_FORBIDDEN`).
- `POST /api/study-groups/{group_id}/reviews` — Gửi hoặc cập nhật đánh giá đóng góp (1–5 sao kèm `criteriaDetail` & `comment`), chống tự chấm (`400 SELF_REVIEW_FORBIDDEN`), giới hạn cooldown 7 ngày (`429 REVIEW_COOLDOWN_ACTIVE`), kiểm tra thời gian tham gia tối thiểu (cấu hình `REVIEW_MIN_MEMBERSHIP_HOURS`) và tự động gắn cờ rủi ro trả đũa vào `audit_logs` (`FR-RATE-04`, `FR-RATE-06`).
- `POST /api/study-groups/{group_id}/contributions/signals` — Endpoint quản trị (`DepartmentAdmin` đúng khoa / `SchoolAdmin`) ghi nhận tín hiệu hệ thống (`valid_message`, `file_uploaded`, `schedule_updated`); đồng thời hệ thống tự đồng bộ từ DB và ghi nhận tự động tin nhắn hợp lệ từ Socket.IO (`FR-RATE-01`, `OPEN-11`).

### Reports & Moderation Escalation (T-33)
- `POST /api/reports` — Người dùng `Active` gửi báo cáo vi phạm (`User`, `Message`, `File`, `Group`, `Review`), tự động gắn `department_id` của đối tượng.
- `GET /api/reports/me` — Danh sách báo cáo do người dùng hiện tại đã gửi.
- `GET /api/moderation/reports` — Hàng đợi kiểm duyệt (`Moderator`, `DepartmentAdmin`, `SchoolAdmin`), tự động lọc theo phạm vi Khoa / `assigned_category`.
- `GET /api/moderation/reports/{report_id}` — Chi tiết báo cáo kèm `evidenceSnapshot` (gồm cả nội dung đã soft-delete `FR-CHAT-05` và log điểm gốc `FR-RATE-06`) & lịch sử `actions`.
- `POST /api/moderation/reports/{report_id}/claim` — Tiếp nhận xử lý (`New -> In Review`).
- `POST /api/moderation/reports/{report_id}/escalate` — Chuyển cấp `Escalated` lên `DepartmentAdmin` hoặc `SchoolAdmin` + ghi `audit_logs` & gửi `notifications`.
- `POST /api/moderation/reports/{report_id}/resolve` — Kết luận vi phạm (`Resolved`), hỗ trợ `hideTargetContent` soft-delete `Message`/`File`.
- `POST /api/moderation/reports/{report_id}/reject` — Bác bỏ báo cáo (`Rejected`).

### Demo Accounts Seed (Sprint 3)
Run from `backend/` (chỉ dùng cho môi trường dev/demo, không chạy khi `APP_ENV=production`):
```powershell
.\.venv\Scripts\python.exe -m scripts.seed_demo_accounts --password "<DemoPassword>"
```
