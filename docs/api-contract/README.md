# BỘ TÀI LIỆU TỪ ĐIỂN DỮ LIỆU & API CONTRACT (TASK T-11)

> **Dự án:** University Learning Community (`StudyConnect` — MVP, SRS v0.3)  
> **Mã Task:** `T-11` (Sprint 2)  
> **Người thực hiện:** `TV-01` – Trần Nguyễn Thanh Quý (BA / PM – Squad 1)  
> **Người phê duyệt đối ứng (Reviewer):** `TV-02` – Ngô Mỹ Khánh Băng (UI/UX Designer – Squad 1)  
> **Đối tượng sử dụng:** Toàn bộ **4 Squad Phát triển** (`Squad 2`, `Squad 3`, `Squad 4`, `Squad 5`) — Đồng bộ 100% Database ↔ Backend (FastAPI) ↔ Frontend (React/Vite) ↔ QA Testing.

---

## 1. Cấu trúc Thư mục Gói Tài liệu (`docs/api-contract/`)

Toàn bộ sản phẩm của Task `T-11` được đóng gói gọn trong **1 thư mục độc lập** `docs/api-contract/` nhằm tuân thủ quy tắc *"Không tự ý sửa ngoài phạm vi thư mục Squad"* và tránh tuyệt đối xung đột (`merge conflict`) khi mở Pull Request vào nhánh `develop`:

```text
docs/api-contract/
├── README.md                              # Hướng dẫn sử dụng, đồng bộ BE-FE & mẫu mở Pull Request
├── Data_Dictionary.md                     # Từ điển dữ liệu chi tiết: 10 ENUMs, ERD 20 bảng, 8 Indexes, 9 Configs & Ma trận R/W 4 Squad
├── API_Contract_4_Squads.md               # Đặc tả API Contract đồng bộ BE-FE cho 4 Squad (REST + Socket.IO + Global ErrorCode)
├── openapi.yaml                           # Đặc tả chuẩn OpenAPI 3.0.3 (Swagger) cho toàn bộ hệ thống
└── StudyConnect_Postman_Collection.json   # Bộ Postman Collection v2.1 chia sẵn theo 4 Squad kèm script tự lưu JWT
```

---

## 2. Checklist Đồng bộ BE ↔ FE Theo Từng Squad (Áp dụng ngay Sprint 2)

| Squad | Thành viên (BE / FE) | Nhánh Squad | Điểm cốt lõi cần bám sát trong Bộ Contract này |
| :--- | :--- | :--- | :--- |
| **Squad 2** | `TV-03` Nhân (BE)<br>`TV-04` Thiện (FE) | `squad-2/auth-users` | 1. Mở rộng `POST /api/auth/register` nhận thêm `student_code` & `department_id` (`OPEN-10`); FE lấy danh sách Khoa UUID từ `GET /api/study-groups/departments`.<br>2. Nối thật `loginUser()` ở `authApi.js` vào `POST /api/auth/login` (lưu `data.access_token` vào `studyconnect_access_token`).<br>3. API đánh giá 50/50 (`FR-RATE`) **tuyệt đối ẩn danh `reviewer_id`** đối với sinh viên và Trưởng nhóm (`OPEN-07`). |
| **Squad 3** | `TV-05` Nghĩa (BE)<br>`TV-06` Trí (FE) | `squad-3/groups-waitlist` | 1. Nối `roomApi.js` & `CreateRoomPage.jsx` sang `/api/study-groups` (đồng bộ `maxMembers` đúng `5..30`, truyền đủ `department_id`, `group_type`, `purpose`).<br>2. Chặn trần `< 10` nhóm trong transaction (`FOR UPDATE`) ở cả Tạo phòng, Xin vào phòng và Nhận chỗ Waitlist (`BR-03`).<br>3. Thực thi tự động duyệt có điều kiện (`OPEN-04`), Waitlist tối đa 5 người / giữ chỗ 24h (`OPEN-02`) và xóa mềm file 24h chưa cấp tải (`OPEN-01`). |
| **Squad 4** | `TV-07` Nguyên (BE)<br>`TV-08` Phúc (FE) | `squad-4/workspace-chat` | 1. Bổ sung route `/api/users/me`, `/api/users/me/privacy`, `/api/users/{user_id}` khớp `profileService.ts` (giữ alias `/api/students/profile/{id}`), xóa bỏ key `student_code`/`bio` ở Server khi bị ẩn (`FR-PROFILE-03`); sửa lỗi thiếu export `getAllowedEmailDomains` trong `profileService.ts` & gắn route vào `App.jsx`.<br>2. Luồng rời phòng `POST /api/study-groups/{group_id}/leave` thực thi đúng thứ tự kế nhiệm `BR-10` (Chỉ định $\rightarrow$ `ViceLeader` $\rightarrow$ Thành viên lâu nhất) và thu hồi quyền tức thì (`OPEN-05`).<br>3. Thu hồi tin nhắn chat trong 15 phút (`OPEN-01`) phát đồng thời sự kiện Socket.IO `message_deleted`. |
| **Squad 5** | `TV-09` Bảo (BE)<br>`TV-10` Lộc (FE/QA) | `squad-5/moderation-qa` | 1. **Sửa xung đột khóa JWT:** Hợp nhất `settings.jwt_secret or settings.jwt_secret_key` trong `middlewares/rbac.py` để xác thực được Bearer JWT do `/api/auth/login` cấp.<br>2. Duy trì kiểm tra `check_department_scope` (`403 DEPARTMENT_SCOPE_FORBIDDEN`) cho mọi API cấp Khoa (`AC-10`); chỉ `SchoolAdmin` được gọi `/restore` trong 90 ngày (`OPEN-12`).<br>3. Cung cấp 2 endpoint kích hoạt Cron (`/api/internal/cron/expire-waitlist-invites` & `/check-inactive-groups`) phục vụ QA nghiệm thu `AC-05`, `AC-09`. |

---

## 3. Hướng dẫn Mở Swagger UI & Import Postman Collection

### 3.1. Xem Giao diện Swagger / OpenAPI (`openapi.yaml`)
- **Cách 1 (Trực tuyến nhanh):** Mở [https://editor.swagger.io](https://editor.swagger.io) $\rightarrow$ chọn **File $\rightarrow$ Import file** $\rightarrow$ chọn [`openapi.yaml`](./openapi.yaml).
- **Cách 2 (Ngay trên VS Code):** Cài extension **OpenAPI (Swagger) Editor** (42Crunch) hoặc **Swagger Viewer** $\rightarrow$ mở `docs/api-contract/openapi.yaml` và nhấn `Shift + Alt + P` để xem giao diện tài liệu API trực quan.
- **Cách 3 (FastAPI tích hợp sẵn):** Khi chạy Backend (`uvicorn app.main:app --reload`), truy cập `http://localhost:8000/docs` để đối chiếu trực tiếp schema thực tế với bản hợp đồng chuẩn này.

### 3.2. Sử dụng Bộ Postman Collection (`StudyConnect_Postman_Collection.json`)
1. Mở **Postman** $\rightarrow$ nhấn **Import** $\rightarrow$ kéo thả file [`StudyConnect_Postman_Collection.json`](./StudyConnect_Postman_Collection.json).
2. Kiểm tra tab **Variables** của Collection: biến `baseUrl` đã được đặt sẵn là `http://localhost:8000`.
3. Mở thư mục **`Squad 2`** $\rightarrow$ chạy **`POST /api/auth/login`**:
   - Script trong tab **Tests** đã được cấu hình sẵn để **tự động trích xuất `access_token` và `user.id`** gán vào biến Collection `{{accessToken}}` và `{{userId}}`!
   - Toàn bộ các request ở cả 4 thư mục Squad đều kế thừa sẵn `Bearer {{accessToken}}` nên có thể bấm **Send** thử nghiệm liên hoàn ngay lập tức.

---

## 4. Hướng dẫn Đẩy Code Lên Git & Tạo Pull Request (`T-11`)

Theo đúng quy trình 5 bước trong [`CONTRIBUTING.md`](../../CONTRIBUTING.md):

```bash
# Bước 1: Chuyển về nhánh develop và kéo code mới nhất
git checkout develop
git pull origin develop

# Bước 2: Tạo nhánh tài liệu chuẩn theo mã Task T-11
git checkout -b docs/T-11-data-dictionary-swagger

# Bước 3: Stage thư mục api-contract và commit theo chuẩn Conventional Commits
git add docs/api-contract
git commit -m "docs(T-11): add data dictionary, openapi 3.0 and postman contract for 4 squads"

# Bước 4: Đẩy nhánh lên remote repository
git push -u origin docs/T-11-data-dictionary-swagger
```

### Mẫu Điền Sẵn Khi Mở Pull Request (Khớp `.github/PULL_REQUEST_TEMPLATE.md`)

> Copy khối dưới đây dán vào khung mô tả khi tạo Pull Request vào nhánh `develop`:

```markdown
## 1. Thông tin Task & Người thực hiện
- **Mã Task:** `T-11`
- **Sprint:** `Sprint 2`
- **Thành viên thực hiện:** `TV-01` – Trần Nguyễn Thanh Quý
- **Squad:** `Squad 1` (`squad-1/ba-uiux`)
- **Người phê duyệt đối ứng (Reviewer):** `TV-02` – Ngô Mỹ Khánh Băng

---

## 2. Truy vết Đặc tả SRS v0.3
- **Mã Yêu cầu chức năng (`FR-*`):** Toàn bộ `FR-AUTH`, `FR-PROFILE`, `FR-GROUP`, `FR-JOIN`, `FR-MEMBER`, `FR-CHAT`, `FR-FILE`, `FR-TIME`, `FR-RATE`, `FR-REPORT`, `FR-ADMIN`, `FR-LIFE`, `FR-CALL`
- **Quy tắc nghiệp vụ (`BR-*` / `OPEN-*`):** `BR-01` → `BR-17` & `OPEN-01` → `OPEN-12`
- **Tiêu chí nghiệm thu liên quan (`AC-*`):** `AC-01` → `AC-12`, `NFR-SEC-01..04`, `NFR-AUD-01`

---

## 3. Tóm tắt thay đổi chính
- [x] Biên soạn **Từ điển dữ liệu (`docs/api-contract/Data_Dictionary.md`)**: chuẩn hóa 10 kiểu `ENUM` PostgreSQL, sơ đồ ERD 20 bảng vật lý khớp `001_init_schema.sql`, ánh xạ kiểu dữ liệu & tên trường SQL (`snake_case`) ↔ JSON API (`camelCase`), quy tắc ẩn dữ liệu nhạy cảm/ẩn danh và ma trận phân quyền `R/W` cho 4 Squad.
- [x] Biên soạn **Đặc tả API Contract đồng bộ BE ↔ FE (`docs/api-contract/API_Contract_4_Squads.md`)**: thống nhất JSON Envelope, xử lý 4 điểm lệch BE–FE sau Sprint 1, đặc tả đầy đủ REST API + sự kiện realtime `Socket.IO` cho Squad 2, Squad 3, Squad 4, Squad 5 và bảng mã lỗi chuẩn (`Global ErrorCode Registry`).
- [x] Xuất bản tệp **Swagger / OpenAPI 3.0.3 (`docs/api-contract/openapi.yaml`)** và **Postman Collection v2.1 (`docs/api-contract/StudyConnect_Postman_Collection.json`)** chia sẵn theo 4 Squad kèm script tự động lưu JWT `accessToken`.

---

## 4. Checklist Tiêu chí Hoàn thành (Definition of Done - DoD)
- [x] Cú pháp `openapi.yaml` và `StudyConnect_Postman_Collection.json` hợp lệ 100%, import không báo lỗi.
- [x] Đặc tả kiểm tra phân quyền RBAC, phạm vi Khoa (`AC-10`), thu hồi quyền rời nhóm (`OPEN-05`) và ẩn danh người đánh giá (`OPEN-07`) ở phía Server (`NFR-SEC-02`, `NFR-SEC-04`).
- [x] Đặc tả đầy đủ yêu cầu ghi `AuditLog` & `Notification` cho toàn bộ API quản trị và vòng đời phòng (`NFR-AUD-01`, `BR-17`).
- [x] Không chỉnh sửa ngoài phạm vi thư mục `docs/api-contract/`, không commit file `.env` hay dữ liệu nhạy cảm.
```
