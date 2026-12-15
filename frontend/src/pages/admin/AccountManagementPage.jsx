import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { getAuthSession } from '../../services/authApi'
import {
  ACCOUNT_STATUS,
  ACCOUNT_STATUS_LABELS,
  MAX_REASON_LENGTH,
  MODERATOR_CATEGORIES,
  SYSTEM_ROLE,
  SYSTEM_ROLE_LABELS,
  createRoleAssignment,
  fetchAdminUsers,
  fetchDepartments,
  fetchRoleAssignments,
  revokeRoleAssignment,
  updateUserStatus,
} from '../../services/adminAccountApi'

// [T-14] Admin trường: khóa/mở khóa tài khoản (FR-AUTH-06) và phân công phạm vi (FR-ADMIN-01)

const MUTED_TEXT_CLASS = 'text-ulc-secondary dark:text-ulc-dark-secondary'
const STRONG_TEXT_CLASS = 'text-ulc-text dark:text-ulc-dark-text'
const BADGE_CLASS =
  'inline-flex rounded-ulc-badge bg-ulc-accent-soft px-2.5 py-1 text-xs font-semibold text-ulc-primary dark:bg-ulc-dark-accent-soft dark:text-ulc-dark-accent'
const DANGER_BUTTON_CLASS =
  'inline-flex items-center justify-center gap-2 rounded-ulc-control bg-red-600 px-[18px] py-3 text-sm font-semibold leading-[19px] text-white transition-colors hover:bg-red-700 focus:outline-none focus:ring-2 focus:ring-red-500/40 disabled:cursor-not-allowed disabled:opacity-60'
const SMALL_BUTTON_CLASS =
  'inline-flex items-center justify-center rounded-ulc-control border border-ulc-border px-3 py-1.5 text-xs font-semibold text-ulc-text transition-colors hover:bg-ulc-muted disabled:cursor-not-allowed disabled:opacity-60 dark:border-ulc-dark-border dark:text-ulc-dark-text dark:hover:bg-ulc-dark-muted'
const SMALL_DANGER_BUTTON_CLASS =
  'inline-flex items-center justify-center rounded-ulc-control border border-red-300 px-3 py-1.5 text-xs font-semibold text-red-700 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-red-500/50 dark:text-red-300 dark:hover:bg-red-500/10'

const STATUS_BADGE_CLASS = {
  [ACCOUNT_STATUS.ACTIVE]:
    'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
  [ACCOUNT_STATUS.PENDING]:
    'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200',
  [ACCOUNT_STATUS.SUSPENDED]:
    'bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300',
  [ACCOUNT_STATUS.DISABLED]: 'bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300',
}

// Hành động đổi trạng thái theo FR-AUTH-06
const STATUS_ACTIONS = {
  suspend: {
    status: ACCOUNT_STATUS.SUSPENDED,
    label: 'Khóa tạm thời',
    title: 'Khóa tạm thời tài khoản',
    hint: 'Người dùng không đăng nhập được cho tới khi được mở khóa.',
    danger: true,
  },
  disable: {
    status: ACCOUNT_STATUS.DISABLED,
    label: 'Vô hiệu hóa',
    title: 'Vô hiệu hóa tài khoản',
    hint: 'Dùng cho vi phạm nghiêm trọng. Có thể mở khóa lại sau.',
    danger: true,
  },
  unlock: {
    status: ACCOUNT_STATUS.ACTIVE,
    label: 'Mở khóa',
    title: 'Mở khóa tài khoản',
    hint: 'Tài khoản trở lại trạng thái Đang hoạt động.',
    danger: false,
  },
}

const TABS = [
  { id: 'accounts', label: 'Tài khoản' },
  { id: 'assignments', label: 'Phân công phạm vi' },
]

function formatDate(value) {
  if (!value) return '—'
  return new Date(value).toLocaleDateString('vi-VN')
}

function StatusBadge({ status }) {
  return (
    <span
      className={`inline-flex whitespace-nowrap rounded-ulc-badge px-2.5 py-1 text-xs font-semibold ${STATUS_BADGE_CLASS[status] || BADGE_CLASS}`}
    >
      {ACCOUNT_STATUS_LABELS[status] || status}
    </span>
  )
}

function RoleBadges({ roles }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {roles.map((item, index) => (
        <span key={`${item.role}-${item.departmentId || index}`} className={BADGE_CLASS}>
          {SYSTEM_ROLE_LABELS[item.role] || item.role}
          {item.departmentName ? ` · ${item.departmentName}` : ''}
        </span>
      ))}
    </div>
  )
}

function scopeLabel(assignment) {
  if (assignment.role === SYSTEM_ROLE.SCHOOL_ADMIN) return 'Toàn trường'
  const parts = [assignment.departmentName || 'Tất cả khoa']
  if (assignment.assignedCategory) {
    parts.push(
      MODERATOR_CATEGORIES.find((item) => item.value === assignment.assignedCategory)?.label ||
        assignment.assignedCategory,
    )
  }
  return parts.join(' · ')
}

// Hộp thoại xác nhận có lý do bắt buộc (ghi AuditLog — SRS mục kiểm toán bắt buộc)
function ReasonDialog({ title, subject, hint, confirmLabel, danger, isSubmitting, errorMessage, onCancel, onConfirm }) {
  const [reason, setReason] = useState('')
  const trimmed = reason.trim()

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="reason-dialog-title">
      <div
        className="absolute inset-0 bg-[rgba(5,9,18,0.48)] dark:bg-[rgba(5,9,18,0.72)]"
        onClick={isSubmitting ? undefined : onCancel}
      />
      <div className="ulc-card relative z-10 flex w-full max-w-md flex-col gap-4 p-6">
        <h2 id="reason-dialog-title" className={`text-lg font-semibold ${STRONG_TEXT_CLASS}`}>
          {title}
        </h2>
        <p className={`text-sm ${MUTED_TEXT_CLASS}`}>
          <strong className={STRONG_TEXT_CLASS}>{subject}</strong>
          {hint ? <><br />{hint}</> : null}
        </p>
        <label htmlFor="reason-text" className={`text-sm font-semibold ${STRONG_TEXT_CLASS}`}>
          Lý do (bắt buộc, lưu vào nhật ký quản trị)
        </label>
        <textarea
          id="reason-text"
          rows={4}
          maxLength={MAX_REASON_LENGTH}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder="Ví dụ: Spam tin nhắn quảng cáo trong nhiều phòng học."
          className="ulc-input resize-y"
        />
        {errorMessage && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {errorMessage}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="ulc-btn-secondary" onClick={onCancel} disabled={isSubmitting}>
            Hủy
          </button>
          <button
            type="button"
            className={danger ? DANGER_BUTTON_CLASS : 'ulc-btn-primary'}
            onClick={() => onConfirm(trimmed)}
            disabled={isSubmitting || !trimmed}
          >
            {isSubmitting ? 'Đang xử lý...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

function ListSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-busy="true" aria-label="Đang tải dữ liệu">
      {[0, 1, 2, 3].map((key) => (
        <div key={key} className="ulc-card h-16 animate-pulse bg-ulc-muted dark:bg-ulc-dark-muted" />
      ))}
    </div>
  )
}

function ErrorCard({ error, onRetry }) {
  return (
    <div role="alert" className="ulc-card flex flex-col items-start gap-3 p-6">
      <p className="text-sm text-red-600 dark:text-red-400">
        {error?.message || 'Không thể tải dữ liệu.'}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="ulc-btn-primary" onClick={onRetry}>
          Thử lại
        </button>
        {error?.status === 401 && (
          <Link to="/login" className="ulc-btn-secondary">
            Đăng nhập lại
          </Link>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Tab 1: Tài khoản
// ---------------------------------------------------------------------------

function AccountsTab({ users, currentEmail, onAction }) {
  const [keyword, setKeyword] = useState('')
  const [status, setStatus] = useState('')
  const [role, setRole] = useState('')

  const visibleUsers = useMemo(() => {
    const normalized = keyword.trim().toLowerCase()
    return users.filter((user) => {
      if (status && user.status !== status) return false
      if (role && !user.roles.some((item) => item.role === role)) return false
      if (!normalized) return true
      return `${user.fullName} ${user.email}`.toLowerCase().includes(normalized)
    })
  }, [users, keyword, status, role])

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 md:grid-cols-[2fr_1fr_1fr]">
        <input
          type="search"
          className="ulc-input"
          placeholder="Tìm theo họ tên hoặc email..."
          value={keyword}
          onChange={(event) => setKeyword(event.target.value)}
          aria-label="Tìm tài khoản"
        />
        <select className="ulc-input" value={status} onChange={(event) => setStatus(event.target.value)} aria-label="Lọc theo trạng thái">
          <option value="">Tất cả trạng thái</option>
          {Object.values(ACCOUNT_STATUS).map((value) => (
            <option key={value} value={value}>
              {ACCOUNT_STATUS_LABELS[value]}
            </option>
          ))}
        </select>
        <select className="ulc-input" value={role} onChange={(event) => setRole(event.target.value)} aria-label="Lọc theo vai trò">
          <option value="">Tất cả vai trò</option>
          {Object.values(SYSTEM_ROLE).map((value) => (
            <option key={value} value={value}>
              {SYSTEM_ROLE_LABELS[value]}
            </option>
          ))}
        </select>
      </div>

      <p className={`text-sm ${MUTED_TEXT_CLASS}`}>
        Hiển thị {visibleUsers.length}/{users.length} tài khoản
      </p>

      {visibleUsers.length === 0 ? (
        <div className={`ulc-card p-6 text-sm ${MUTED_TEXT_CLASS}`}>Không có tài khoản nào phù hợp với bộ lọc.</div>
      ) : (
        <ul className="flex flex-col gap-3">
          {visibleUsers.map((user) => {
            const isSelf = currentEmail && user.email?.toLowerCase() === currentEmail
            const isSchoolAdmin = user.roles.some((item) => item.role === SYSTEM_ROLE.SCHOOL_ADMIN)
            const canChange = !isSelf && !isSchoolAdmin && user.status !== ACCOUNT_STATUS.PENDING

            return (
              <li key={user.userId} className="ulc-card flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between">
                <div className="flex min-w-0 flex-col gap-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`font-semibold ${STRONG_TEXT_CLASS}`}>{user.fullName}</span>
                    <StatusBadge status={user.status} />
                  </div>
                  <span className={`break-all text-sm ${MUTED_TEXT_CLASS}`}>
                    {user.email} · tạo ngày {formatDate(user.createdAt)}
                  </span>
                  <RoleBadges roles={user.roles} />
                </div>

                <div className="flex shrink-0 flex-wrap gap-2">
                  {!canChange && (
                    <span className={`text-xs ${MUTED_TEXT_CLASS}`}>
                      {isSelf
                        ? 'Tài khoản của bạn'
                        : isSchoolAdmin
                          ? 'Không thể khóa Admin trường'
                          : 'Chờ người dùng xác thực OTP'}
                    </span>
                  )}
                  {canChange && user.status === ACCOUNT_STATUS.ACTIVE && (
                    <>
                      <button type="button" className={SMALL_BUTTON_CLASS} onClick={() => onAction('suspend', user)}>
                        Khóa tạm thời
                      </button>
                      <button type="button" className={SMALL_DANGER_BUTTON_CLASS} onClick={() => onAction('disable', user)}>
                        Vô hiệu hóa
                      </button>
                    </>
                  )}
                  {canChange && user.status !== ACCOUNT_STATUS.ACTIVE && (
                    <button type="button" className="ulc-btn-primary !px-3 !py-1.5 !text-xs" onClick={() => onAction('unlock', user)}>
                      Mở khóa
                    </button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Tab 2: Phân công phạm vi
// ---------------------------------------------------------------------------

const EMPTY_FORM = { userId: '', role: SYSTEM_ROLE.DEPARTMENT_ADMIN, departmentId: '', assignedCategory: '' }

function AssignmentForm({ users, departments, onSubmit }) {
  const [form, setForm] = useState(EMPTY_FORM)
  const [error, setError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  const eligibleUsers = useMemo(
    () => users.filter((user) => user.status === ACCOUNT_STATUS.ACTIVE),
    [users],
  )
  const isModerator = form.role === SYSTEM_ROLE.MODERATOR

  function update(name, value) {
    setError('')
    setForm((current) => ({
      ...current,
      [name]: value,
      ...(name === 'role' && value !== SYSTEM_ROLE.MODERATOR ? { assignedCategory: '' } : {}),
    }))
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (!form.userId) return setError('Vui lòng chọn tài khoản.')
    if (form.role === SYSTEM_ROLE.DEPARTMENT_ADMIN && !form.departmentId) {
      return setError('Admin khoa bắt buộc phải chọn Khoa phụ trách.')
    }
    setIsSubmitting(true)
    try {
      await onSubmit(form)
      setForm(EMPTY_FORM)
    } catch (submitError) {
      setError(submitError?.message || 'Không thể phân công. Vui lòng thử lại.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="ulc-card flex flex-col gap-4 p-5" noValidate>
      <div>
        <h2 className={`text-lg font-semibold ${STRONG_TEXT_CLASS}`}>Thêm phân công</h2>
        <p className={`text-sm ${MUTED_TEXT_CLASS}`}>
          Admin khoa chỉ quản lý được dữ liệu trong Khoa được gán (AC-10). Người kiểm duyệt nhận báo cáo theo Khoa và loại báo cáo (AC-11).
        </p>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <label className="flex flex-col gap-1.5">
          <span className={`text-sm font-semibold ${STRONG_TEXT_CLASS}`}>Tài khoản</span>
          <select className="ulc-input" value={form.userId} onChange={(event) => update('userId', event.target.value)}>
            <option value="">Chọn tài khoản đang hoạt động</option>
            {eligibleUsers.map((user) => (
              <option key={user.userId} value={user.userId}>
                {user.fullName} — {user.email}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1.5">
          <span className={`text-sm font-semibold ${STRONG_TEXT_CLASS}`}>Vai trò</span>
          <select className="ulc-input" value={form.role} onChange={(event) => update('role', event.target.value)}>
            <option value={SYSTEM_ROLE.DEPARTMENT_ADMIN}>{SYSTEM_ROLE_LABELS[SYSTEM_ROLE.DEPARTMENT_ADMIN]}</option>
            <option value={SYSTEM_ROLE.MODERATOR}>{SYSTEM_ROLE_LABELS[SYSTEM_ROLE.MODERATOR]}</option>
          </select>
        </label>

        <label className="flex flex-col gap-1.5">
          <span className={`text-sm font-semibold ${STRONG_TEXT_CLASS}`}>
            Khoa {isModerator ? '(không bắt buộc)' : '(bắt buộc)'}
          </span>
          <select className="ulc-input" value={form.departmentId} onChange={(event) => update('departmentId', event.target.value)}>
            <option value="">{isModerator ? 'Tất cả khoa' : 'Chọn khoa phụ trách'}</option>
            {departments.map((item) => (
              <option key={item.departmentId} value={item.departmentId}>
                {item.name}
              </option>
            ))}
          </select>
        </label>

        {isModerator && (
          <label className="flex flex-col gap-1.5">
            <span className={`text-sm font-semibold ${STRONG_TEXT_CLASS}`}>Loại báo cáo phụ trách</span>
            <select
              className="ulc-input"
              value={form.assignedCategory}
              onChange={(event) => update('assignedCategory', event.target.value)}
            >
              <option value="">Tất cả loại báo cáo</option>
              {MODERATOR_CATEGORIES.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}

      <div className="flex justify-end">
        <button type="submit" className="ulc-btn-primary" disabled={isSubmitting}>
          {isSubmitting ? 'Đang phân công...' : 'Phân công'}
        </button>
      </div>
    </form>
  )
}

function AssignmentsTab({ assignments, users, departments, onCreate, onRevoke }) {
  const managed = assignments.filter((item) => item.role !== SYSTEM_ROLE.STUDENT)

  return (
    <div className="flex flex-col gap-4">
      <AssignmentForm users={users} departments={departments} onSubmit={onCreate} />

      <h2 className={`text-lg font-semibold ${STRONG_TEXT_CLASS}`}>Phân công hiện tại ({managed.length})</h2>
      {managed.length === 0 ? (
        <div className={`ulc-card p-6 text-sm ${MUTED_TEXT_CLASS}`}>Chưa có phân công nào.</div>
      ) : (
        <ul className="flex flex-col gap-3">
          {managed.map((item) => (
            <li key={item.assignmentId} className="ulc-card flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between">
              <div className="flex min-w-0 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`font-semibold ${STRONG_TEXT_CLASS}`}>{item.userName || item.userEmail}</span>
                  <span className={BADGE_CLASS}>{SYSTEM_ROLE_LABELS[item.role] || item.role}</span>
                </div>
                <span className={`break-all text-sm ${MUTED_TEXT_CLASS}`}>{item.userEmail}</span>
                <span className={`text-sm ${STRONG_TEXT_CLASS}`}>
                  <span className="font-semibold">Phạm vi: </span>
                  {scopeLabel(item)}
                </span>
                <span className={`text-xs ${MUTED_TEXT_CLASS}`}>
                  Gán ngày {formatDate(item.createdAt)}
                  {item.assignedByName ? ` bởi ${item.assignedByName}` : ''}
                </span>
              </div>
              {item.role !== SYSTEM_ROLE.SCHOOL_ADMIN && (
                <button type="button" className={SMALL_DANGER_BUTTON_CLASS} onClick={() => onRevoke(item)}>
                  Thu hồi
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Trang chính
// ---------------------------------------------------------------------------

export default function AccountManagementPage() {
  const [session] = useState(getAuthSession)
  const [activeTab, setActiveTab] = useState('accounts')
  const [users, setUsers] = useState([])
  const [assignments, setAssignments] = useState([])
  const [departments, setDepartments] = useState([])
  const [loadState, setLoadState] = useState('loading')
  const [loadError, setLoadError] = useState(null)
  const [isMock, setIsMock] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [dialog, setDialog] = useState(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')

  const currentRole = session?.user?.role
  const currentEmail = session?.user?.email?.toLowerCase()

  useEffect(() => {
    if (!session) return undefined
    let isCancelled = false

    Promise.all([fetchAdminUsers(), fetchRoleAssignments(), fetchDepartments()])
      .then(([userResult, assignmentResult, departmentResult]) => {
        if (isCancelled) return
        setUsers(userResult.items)
        setAssignments(assignmentResult.items)
        setDepartments(departmentResult.items)
        setIsMock(userResult.isMock || assignmentResult.isMock)
        setLoadState('ready')
      })
      .catch((error) => {
        if (isCancelled) return
        setLoadError(error)
        setLoadState('error')
      })

    return () => {
      isCancelled = true
    }
  }, [session, reloadKey])

  function reload() {
    setLoadState('loading')
    setReloadKey((key) => key + 1)
  }

  function openStatusDialog(actionKey, user) {
    setActionError('')
    setDialog({ kind: 'status', action: STATUS_ACTIONS[actionKey], user })
  }

  function openRevokeDialog(assignment) {
    setActionError('')
    setDialog({ kind: 'revoke', assignment })
  }

  async function runDialogAction(reason) {
    setIsSubmitting(true)
    setActionError('')
    try {
      if (dialog.kind === 'status') {
        const { action, user } = dialog
        await updateUserStatus({ userId: user.userId, status: action.status, reason })
        setUsers((current) =>
          current.map((item) => (item.userId === user.userId ? { ...item, status: action.status } : item)),
        )
        setNotice(`Đã ${action.label.toLowerCase()} tài khoản ${user.email}.`)
      } else {
        const { assignment } = dialog
        await revokeRoleAssignment({ assignmentId: assignment.assignmentId, reason })
        setAssignments((current) => current.filter((item) => item.assignmentId !== assignment.assignmentId))
        setUsers((current) =>
          current.map((user) =>
            user.userId === assignment.userId
              ? {
                  ...user,
                  roles: (() => {
                    const rest = user.roles.filter(
                      (role) =>
                        !(role.role === assignment.role && (role.departmentId || null) === (assignment.departmentId || null)),
                    )
                    return rest.length ? rest : [{ role: SYSTEM_ROLE.STUDENT }]
                  })(),
                }
              : user,
          ),
        )
        setNotice(`Đã thu hồi quyền ${SYSTEM_ROLE_LABELS[assignment.role]} của ${assignment.userEmail}.`)
      }
      setDialog(null)
    } catch (error) {
      setActionError(error?.message || 'Có lỗi xảy ra, vui lòng thử lại.')
    } finally {
      setIsSubmitting(false)
    }
  }

  async function handleCreateAssignment(form) {
    const { item } = await createRoleAssignment(form)
    setAssignments((current) => [...current, item])
    setUsers((current) =>
      current.map((user) =>
        user.userId === form.userId
          ? {
              ...user,
              roles: [
                ...user.roles.filter((role) => role.role !== SYSTEM_ROLE.STUDENT),
                { role: item.role, departmentId: item.departmentId, departmentName: item.departmentName },
              ],
            }
          : user,
      ),
    )
    setNotice(`Đã phân công ${SYSTEM_ROLE_LABELS[item.role]} cho ${item.userEmail}.`)
  }

  // [AC-02] Chưa đăng nhập
  if (!session) {
    return (
      <div className="ulc-card mx-auto flex w-full max-w-xl flex-col items-start gap-3 p-6">
        <h1 className={`text-xl font-bold ${STRONG_TEXT_CLASS}`}>Quản lý tài khoản</h1>
        <p className={`text-sm ${MUTED_TEXT_CLASS}`}>Bạn cần đăng nhập bằng tài khoản Admin trường.</p>
        <Link to="/login" className="ulc-btn-primary">
          Đăng nhập
        </Link>
      </div>
    )
  }

  // Chỉ Admin trường (FR-AUTH-06, FR-ADMIN-01). Server vẫn phải chặn 403 (NFR-SEC-02);
  // ở chế độ dữ liệu mẫu cho phép xem để demo giao diện.
  if (loadState === 'ready' && !isMock && currentRole !== SYSTEM_ROLE.SCHOOL_ADMIN) {
    return (
      <div role="alert" className="ulc-card mx-auto flex w-full max-w-xl flex-col items-start gap-3 p-6">
        <h1 className={`text-xl font-bold ${STRONG_TEXT_CLASS}`}>Không có quyền truy cập</h1>
        <p className={`text-sm ${MUTED_TEXT_CLASS}`}>
          Chỉ Admin trường mới được khóa/mở khóa tài khoản và phân công phạm vi quản trị.
        </p>
        <Link to="/rooms" className="ulc-btn-secondary">
          Về trang phòng học
        </Link>
      </div>
    )
  }

  function renderContent() {
    if (loadState === 'loading') return <ListSkeleton />
    if (loadState === 'error') return <ErrorCard error={loadError} onRetry={reload} />

    if (activeTab === 'accounts') {
      return <AccountsTab users={users} currentEmail={currentEmail} onAction={openStatusDialog} />
    }
    return (
      <AssignmentsTab
        assignments={assignments}
        users={users}
        departments={departments}
        onCreate={handleCreateAssignment}
        onRevoke={openRevokeDialog}
      />
    )
  }

  let dialogProps = null
  if (dialog?.kind === 'status') {
    dialogProps = {
      title: dialog.action.title,
      subject: `${dialog.user.fullName} (${dialog.user.email})`,
      hint: dialog.action.hint,
      confirmLabel: dialog.action.label,
      danger: dialog.action.danger,
    }
  } else if (dialog?.kind === 'revoke') {
    dialogProps = {
      title: 'Thu hồi phân công',
      subject: `${SYSTEM_ROLE_LABELS[dialog.assignment.role]} — ${dialog.assignment.userEmail}`,
      hint: `Phạm vi: ${scopeLabel(dialog.assignment)}`,
      confirmLabel: 'Thu hồi',
      danger: true,
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-ulc-primary dark:text-ulc-dark-accent">
            Quản trị / Tài khoản
          </p>
          <h1 className={`text-3xl font-bold leading-tight ${STRONG_TEXT_CLASS}`}>Quản lý tài khoản</h1>
          <p className={`mt-1 text-sm ${MUTED_TEXT_CLASS}`}>
            Khóa/mở khóa tài khoản vi phạm và phân công Admin khoa, Người kiểm duyệt.
          </p>
        </div>
        <button type="button" className="ulc-btn-secondary" onClick={reload} disabled={loadState === 'loading'}>
          Tải lại
        </button>
      </header>

      {isMock && loadState === 'ready' && (
        <div role="status" className="ulc-card border-amber-400 px-4 py-3 text-sm text-amber-800 dark:border-amber-400/60 dark:text-amber-200">
          Đang dùng <strong>dữ liệu mẫu</strong> vì Backend chưa có API quản lý tài khoản. Thay đổi chỉ lưu tạm trên trình duyệt.
        </div>
      )}

      {notice && (
        <div role="status" className="ulc-card flex items-center justify-between gap-3 border-emerald-500 px-4 py-3 text-sm dark:border-emerald-400">
          <span className={STRONG_TEXT_CLASS}>{notice}</span>
          <button type="button" className={MUTED_TEXT_CLASS} onClick={() => setNotice('')} aria-label="Đóng thông báo">
            ×
          </button>
        </div>
      )}

      <div role="tablist" aria-label="Quản lý tài khoản" className="flex gap-2 border-b border-ulc-border dark:border-ulc-dark-border">
        {TABS.map((tab) => {
          const isActive = activeTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={`-mb-px border-b-2 px-3 py-2 text-sm font-semibold transition-colors ${
                isActive
                  ? 'border-ulc-primary text-ulc-primary dark:border-ulc-dark-accent dark:text-ulc-dark-accent'
                  : `border-transparent ${MUTED_TEXT_CLASS} hover:text-ulc-text dark:hover:text-ulc-dark-text`
              }`}
            >
              {tab.label}
            </button>
          )
        })}
      </div>

      {renderContent()}

      {dialogProps && (
        <ReasonDialog
          key={dialog.kind + (dialog.user?.userId || dialog.assignment?.assignmentId)}
          {...dialogProps}
          isSubmitting={isSubmitting}
          errorMessage={actionError}
          onCancel={() => setDialog(null)}
          onConfirm={runDialogAction}
        />
      )}
    </div>
  )
}
