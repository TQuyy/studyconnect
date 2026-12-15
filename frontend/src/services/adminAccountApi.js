import { API_BASE_URL, ApiError, getAuthSession } from './authApi'

/*
 * [T-14] Quản lý tài khoản & phân công phạm vi (FR-AUTH-06, FR-ADMIN-01, FR-AUTH-05)
 *
 * Backend CHƯA có các endpoint dưới đây. Hợp đồng API đề xuất (khớp bảng
 * `users`, `user_role_assignments`, `audit_logs` trong database/*.sql):
 *
 *   GET    /api/admin/users?q=&status=&role=
 *          -> data.items: [{ userId, email, fullName, status, roles: [{ role, departmentId, departmentName }], createdAt }]
 *   PATCH  /api/admin/users/{userId}/status        { status, reason }
 *          status ∈ Active | Temporarily Suspended | Disabled — bắt buộc reason, ghi AuditLog
 *   GET    /api/admin/role-assignments
 *          -> data.items: [{ assignmentId, userId, userEmail, userName, role, departmentId,
 *                           departmentName, assignedCategory, assignedByName, createdAt }]
 *   POST   /api/admin/role-assignments            { user_id, role, department_id, assigned_category }
 *   DELETE /api/admin/role-assignments/{id}       { reason }
 *
 * Chỉ `SchoolAdmin` được gọi (server phải kiểm tra — NFR-SEC-02). Khi Backend trả
 * 404 ROUTE_NOT_FOUND hoặc VITE_USE_MOCK_API=true, service dùng dữ liệu mẫu trong bộ nhớ.
 */

export const ACCOUNT_STATUS = {
  PENDING: 'Pending Verification',
  ACTIVE: 'Active',
  SUSPENDED: 'Temporarily Suspended',
  DISABLED: 'Disabled',
}

export const ACCOUNT_STATUS_LABELS = {
  [ACCOUNT_STATUS.PENDING]: 'Chờ xác thực OTP',
  [ACCOUNT_STATUS.ACTIVE]: 'Đang hoạt động',
  [ACCOUNT_STATUS.SUSPENDED]: 'Khóa tạm thời',
  [ACCOUNT_STATUS.DISABLED]: 'Vô hiệu hóa',
}

export const SYSTEM_ROLE = {
  STUDENT: 'Student',
  MODERATOR: 'Moderator',
  DEPARTMENT_ADMIN: 'DepartmentAdmin',
  SCHOOL_ADMIN: 'SchoolAdmin',
}

export const SYSTEM_ROLE_LABELS = {
  [SYSTEM_ROLE.STUDENT]: 'Sinh viên',
  [SYSTEM_ROLE.MODERATOR]: 'Người kiểm duyệt',
  [SYSTEM_ROLE.DEPARTMENT_ADMIN]: 'Admin khoa',
  [SYSTEM_ROLE.SCHOOL_ADMIN]: 'Admin trường',
}

// Khớp enum report_target_type — tag hàng đợi cho Người kiểm duyệt (FR-REPORT-03)
export const MODERATOR_CATEGORIES = [
  { value: 'User', label: 'Báo cáo người dùng' },
  { value: 'Message', label: 'Báo cáo tin nhắn' },
  { value: 'File', label: 'Báo cáo tài liệu' },
  { value: 'Group', label: 'Báo cáo phòng học' },
  { value: 'Review', label: 'Báo cáo đánh giá' },
]

export const MAX_REASON_LENGTH = 1000

const ADMIN_USERS_PATH = '/api/admin/users'
const ADMIN_ASSIGNMENTS_PATH = '/api/admin/role-assignments'
const DEPARTMENTS_PATH = '/api/study-groups/departments'

const FORCE_MOCK =
  String(import.meta.env.VITE_USE_MOCK_API || '').toLowerCase() === 'true'

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

async function requestApi(path, { method = 'GET', body } = {}) {
  const session = getAuthSession()
  let response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(session?.accessToken ? { Authorization: `Bearer ${session.accessToken}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new ApiError('Không thể kết nối tới máy chủ. Hãy kiểm tra Backend đã chạy chưa.', {
      status: 0,
      errorCode: 'NETWORK_ERROR',
    })
  }

  let payload
  try {
    payload = await response.json()
  } catch {
    payload = null
  }

  if (!response.ok || payload?.success === false) {
    throw new ApiError(payload?.message || 'Yêu cầu thất bại. Vui lòng thử lại.', {
      status: response.status,
      errorCode: payload?.errorCode || 'HTTP_ERROR',
    })
  }
  return payload
}

function isMissingRoute(error) {
  return (
    error instanceof ApiError &&
    (error.errorCode === 'ROUTE_NOT_FOUND' || error.status === 404 || error.status === 405)
  )
}

// Gọi API thật; nếu Backend chưa có route thì chạy bản giả lập và báo isMock = true
async function withMockFallback(realCall, mockCall) {
  if (FORCE_MOCK) return { ...(await mockCall()), isMock: true }
  try {
    return { ...(await realCall()), isMock: false }
  } catch (error) {
    if (isMissingRoute(error) || error?.errorCode === 'NETWORK_ERROR') {
      return { ...(await mockCall()), isMock: true }
    }
    throw error
  }
}

// ---------------------------------------------------------------------------
// Dữ liệu mẫu (chỉ dùng khi Backend chưa sẵn sàng)
// ---------------------------------------------------------------------------

const mockDelay = (ms = 350) => new Promise((resolve) => setTimeout(resolve, ms))

const mockDepartments = [
  { departmentId: 'dep-cntt', code: 'CNTT', name: 'Công nghệ Thông tin' },
  { departmentId: 'dep-toan', code: 'TOAN', name: 'Toán - Tin học' },
  { departmentId: 'dep-ly', code: 'VLY', name: 'Vật lý - Vật lý Kỹ thuật' },
  { departmentId: 'dep-hoa', code: 'HOA', name: 'Hóa học' },
]

const mockUsers = [
  { userId: 'u-001', email: 'nhan.admin@hcmus.edu.vn', fullName: 'Lê Trần Hữu Nhân', status: 'Active', createdAt: '2026-11-20T08:00:00Z' },
  { userId: 'u-002', email: 'tri.cntt@hcmus.edu.vn', fullName: 'Võ Minh Trí', status: 'Active', createdAt: '2026-11-22T08:00:00Z' },
  { userId: 'u-003', email: 'loc.mod@hcmus.edu.vn', fullName: 'Phan Phước Lộc', status: 'Active', createdAt: '2026-11-23T08:00:00Z' },
  { userId: 'u-004', email: '23120001@student.hcmus.edu.vn', fullName: 'Nguyễn Văn An', status: 'Active', createdAt: '2026-12-01T08:00:00Z' },
  { userId: 'u-005', email: '23120002@student.hcmus.edu.vn', fullName: 'Trần Thị Bình', status: 'Temporarily Suspended', createdAt: '2026-12-02T08:00:00Z' },
  { userId: 'u-006', email: '23120003@student.hcmus.edu.vn', fullName: 'Lê Hoàng Cường', status: 'Pending Verification', createdAt: '2026-12-10T08:00:00Z' },
  { userId: 'u-007', email: '22120099@student.hcmus.edu.vn', fullName: 'Phạm Gia Duy', status: 'Disabled', createdAt: '2026-10-05T08:00:00Z' },
]

let mockAssignments = [
  { assignmentId: 'a-001', userId: 'u-001', role: 'SchoolAdmin', departmentId: null, assignedCategory: null, createdAt: '2026-11-20T08:00:00Z', assignedByName: 'Hệ thống' },
  { assignmentId: 'a-002', userId: 'u-002', role: 'DepartmentAdmin', departmentId: 'dep-cntt', assignedCategory: null, createdAt: '2026-11-22T09:00:00Z', assignedByName: 'Lê Trần Hữu Nhân' },
  { assignmentId: 'a-003', userId: 'u-003', role: 'Moderator', departmentId: 'dep-cntt', assignedCategory: 'Message', createdAt: '2026-11-23T09:00:00Z', assignedByName: 'Lê Trần Hữu Nhân' },
]

let mockSequence = 100

function departmentName(departmentId) {
  return mockDepartments.find((item) => item.departmentId === departmentId)?.name || null
}

function decorateAssignment(assignment) {
  const user = mockUsers.find((item) => item.userId === assignment.userId)
  return {
    ...assignment,
    userEmail: user?.email,
    userName: user?.fullName,
    departmentName: departmentName(assignment.departmentId),
  }
}

function rolesOf(userId) {
  return mockAssignments
    .filter((item) => item.userId === userId)
    .map((item) => ({
      role: item.role,
      departmentId: item.departmentId,
      departmentName: departmentName(item.departmentId),
    }))
}

function normalize(value) {
  return (value || '')
    .toString()
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
}

// ---------------------------------------------------------------------------
// API công khai
// ---------------------------------------------------------------------------

export async function fetchDepartments() {
  return withMockFallback(
    async () => ({ items: (await requestApi(DEPARTMENTS_PATH))?.data ?? [] }),
    async () => ({ items: mockDepartments }),
  )
}

export async function fetchAdminUsers({ q = '', status = '', role = '' } = {}) {
  return withMockFallback(
    async () => {
      const query = new URLSearchParams()
      if (q.trim()) query.set('q', q.trim())
      if (status) query.set('status', status)
      if (role) query.set('role', role)
      const suffix = query.toString() ? `?${query}` : ''
      const payload = await requestApi(`${ADMIN_USERS_PATH}${suffix}`)
      return { items: payload?.data?.items ?? [] }
    },
    async () => {
      await mockDelay()
      const keyword = normalize(q)
      const items = mockUsers
        .map((user) => {
          const roles = rolesOf(user.userId)
          return { ...user, roles: roles.length ? roles : [{ role: SYSTEM_ROLE.STUDENT }] }
        })
        .filter((user) => !status || user.status === status)
        .filter((user) => !role || user.roles.some((item) => item.role === role))
        .filter((user) => !keyword || normalize(`${user.fullName} ${user.email}`).includes(keyword))
      return { items }
    },
  )
}

/** [FR-AUTH-06] Khóa tạm thời / vô hiệu hóa / mở khóa — bắt buộc lý do để ghi AuditLog */
export async function updateUserStatus({ userId, status, reason }) {
  const trimmedReason = reason?.trim()
  if (!trimmedReason) {
    throw new ApiError('Bắt buộc nhập lý do để ghi nhận vào nhật ký quản trị.', {
      status: 400,
      errorCode: 'REASON_REQUIRED',
    })
  }

  return withMockFallback(
    async () => {
      const payload = await requestApi(
        `${ADMIN_USERS_PATH}/${encodeURIComponent(userId)}/status`,
        { method: 'PATCH', body: { status, reason: trimmedReason } },
      )
      return { item: payload?.data }
    },
    async () => {
      await mockDelay()
      const user = mockUsers.find((item) => item.userId === userId)
      if (!user) throw new ApiError('Không tìm thấy tài khoản.', { status: 404, errorCode: 'USER_NOT_FOUND' })
      user.status = status
      return { item: { ...user } }
    },
  )
}

export async function fetchRoleAssignments() {
  return withMockFallback(
    async () => ({ items: (await requestApi(ADMIN_ASSIGNMENTS_PATH))?.data?.items ?? [] }),
    async () => {
      await mockDelay()
      return { items: mockAssignments.map(decorateAssignment) }
    },
  )
}

/** [FR-ADMIN-01] Gán Admin khoa (bắt buộc khoa) hoặc Người kiểm duyệt (khoa/tag tùy chọn) */
export async function createRoleAssignment({ userId, role, departmentId, assignedCategory }) {
  if (role === SYSTEM_ROLE.DEPARTMENT_ADMIN && !departmentId) {
    throw new ApiError('Admin khoa bắt buộc phải gán một Khoa.', {
      status: 400,
      errorCode: 'DEPARTMENT_REQUIRED',
    })
  }

  return withMockFallback(
    async () => {
      const payload = await requestApi(ADMIN_ASSIGNMENTS_PATH, {
        method: 'POST',
        body: {
          user_id: userId,
          role,
          department_id: departmentId || null,
          assigned_category: assignedCategory || null,
        },
      })
      return { item: payload?.data }
    },
    async () => {
      await mockDelay()
      const duplicated = mockAssignments.some(
        (item) =>
          item.userId === userId &&
          item.role === role &&
          (item.departmentId || null) === (departmentId || null),
      )
      if (duplicated) {
        // Khớp ràng buộc uq_user_role_dept (user_id, role, department_id)
        throw new ApiError('Tài khoản này đã có vai trò này ở phạm vi đã chọn.', {
          status: 409,
          errorCode: 'ASSIGNMENT_EXISTS',
        })
      }
      mockSequence += 1
      const assignment = {
        assignmentId: `a-${mockSequence}`,
        userId,
        role,
        departmentId: departmentId || null,
        assignedCategory: assignedCategory || null,
        createdAt: new Date().toISOString(),
        assignedByName: getAuthSession()?.user?.fullName || 'Admin trường',
      }
      mockAssignments = [...mockAssignments, assignment]
      return { item: decorateAssignment(assignment) }
    },
  )
}

export async function revokeRoleAssignment({ assignmentId, reason }) {
  const trimmedReason = reason?.trim()
  if (!trimmedReason) {
    throw new ApiError('Bắt buộc nhập lý do thu hồi quyền.', {
      status: 400,
      errorCode: 'REASON_REQUIRED',
    })
  }

  return withMockFallback(
    async () => {
      await requestApi(`${ADMIN_ASSIGNMENTS_PATH}/${encodeURIComponent(assignmentId)}`, {
        method: 'DELETE',
        body: { reason: trimmedReason },
      })
      return {}
    },
    async () => {
      await mockDelay()
      mockAssignments = mockAssignments.filter((item) => item.assignmentId !== assignmentId)
      return {}
    },
  )
}
