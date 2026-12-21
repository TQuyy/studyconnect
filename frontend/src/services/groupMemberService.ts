export const ACCESS_TOKEN_STORAGE_KEY = "studyconnect_access_token";

export type GroupRole = "leader" | "deputy" | "member";

export interface ApiEnvelope<T> {
  success: boolean;
  message?: string | null;
  data: T;
}

export interface GroupMember {
  user_id: string;
  full_name: string;
  email: string;
  student_code?: string | null;
  avatar_url?: string | null;
  role: GroupRole;
  joined_at: string;
}

export interface JoinRequest {
  request_id: string;
  user_id: string;
  full_name: string;
  email: string;
  student_code?: string | null;
  message?: string | null;
  requested_at: string;
}

export interface GroupMembersResponse {
  group_id: string;
  my_role: GroupRole;
  members: GroupMember[];
  join_requests: JoinRequest[];
}

export class ApiError extends Error {
  status: number;
  isNetworkError: boolean;

  constructor(message: string, status: number, isNetworkError = false) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.isNetworkError = isNetworkError;
  }
}

// FR-GROUP-00: Đọc base URL từ .env, không hard-code URL trong mã nguồn.
function getApiBaseUrl(): string {
  const rawUrl = import.meta.env.VITE_API_BASE_URL;
  if (!rawUrl || typeof rawUrl !== "string" || rawUrl.trim() === "") {
    throw new ApiError(
      "Thiếu cấu hình VITE_API_BASE_URL trong tệp môi trường (.env).",
      0,
      false
    );
  }
  return rawUrl.trim().replace(/\/+$/, "");
}

function buildHeaders(includeJson = true): Record<string, string> {
  const headers: Record<string, string> = {};
  if (includeJson) {
    headers["Content-Type"] = "application/json";
  }
  const token = localStorage.getItem(ACCESS_TOKEN_STORAGE_KEY);
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  return headers;
}

function getDefaultStatusMessage(status: number, fallback: string): string {
  switch (status) {
    case 401:
      return "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.";
    case 403:
      return "Bạn không có quyền thực hiện thao tác này trong nhóm.";
    case 404:
      return "Không tìm thấy nhóm hoặc thành viên yêu cầu.";
    case 409:
      return "Thao tác xung đột với trạng thái hiện tại của nhóm.";
    default:
      if (status >= 500) {
        return "Máy chủ đang gặp sự cố. Vui lòng thử lại sau.";
      }
      return fallback;
  }
}

async function parseHttpError(
  res: Response,
  fallbackMessage: string
): Promise<never> {
  let serverMessage: string | undefined;

  try {
    const body = (await res.json()) as Partial<ApiEnvelope<unknown>> & {
      detail?: string;
    };
    if (typeof body?.message === "string" && body.message.trim() !== "") {
      serverMessage = body.message.trim();
    } else if (typeof body?.detail === "string" && body.detail.trim() !== "") {
      serverMessage = body.detail.trim();
    }
  } catch (parseErr) {
    void parseErr;
  }

  const message =
    res.status === 401 || res.status === 403 || res.status === 404
      ? getDefaultStatusMessage(res.status, serverMessage || fallbackMessage)
      : serverMessage || getDefaultStatusMessage(res.status, fallbackMessage);

  throw new ApiError(message, res.status, false);
}

async function executeRequest<T>(
  path: string,
  init: RequestInit,
  fallbackErrorMessage: string
): Promise<T> {
  const baseUrl = getApiBaseUrl();

  let res: Response;
  try {
    res = await fetch(`${baseUrl}${path}`, init);
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new ApiError(
      "Không có kết nối mạng hoặc không thể kết nối tới máy chủ.",
      0,
      true
    );
  }

  if (!res.ok) {
    await parseHttpError(res, fallbackErrorMessage);
  }

  const envelope = (await res.json()) as ApiEnvelope<T>;
  // FR-GROUP-00: Kiểm tra res.success theo chuẩn JSON chung của team.
  if (typeof envelope?.success === "boolean" && !envelope.success) {
    throw new ApiError(
      envelope.message || fallbackErrorMessage,
      res.status,
      false
    );
  }

  return envelope.data;
}

// FR-GROUP-01: Lấy danh sách thành viên và các yêu cầu xin vào nhóm.
export function fetchGroupMembers(
  groupId: string,
  signal?: AbortSignal
): Promise<GroupMembersResponse> {
  return executeRequest<GroupMembersResponse>(
    `/api/groups/${encodeURIComponent(groupId)}/members`,
    {
      method: "GET",
      headers: buildHeaders(false),
      signal,
    },
    "Không thể tải danh sách thành viên."
  );
}

// FR-GROUP-02: Duyệt hoặc từ chối yêu cầu xin vào nhóm (Trưởng/Phó nhóm).
export function handleJoinRequest(
  groupId: string,
  requestId: string,
  action: "approve" | "reject",
  signal?: AbortSignal
): Promise<{ status: string }> {
  return executeRequest<{ status: string }>(
    `/api/groups/${encodeURIComponent(groupId)}/join-requests/${encodeURIComponent(requestId)}`,
    {
      method: "PATCH",
      headers: buildHeaders(true),
      body: JSON.stringify({ action }),
      signal,
    },
    action === "approve"
      ? "Duyệt yêu cầu tham gia thất bại."
      : "Từ chối yêu cầu tham gia thất bại."
  );
}

// FR-GROUP-03: Bổ nhiệm hoặc gỡ quyền Phó nhóm (Chỉ Trưởng nhóm).
export function updateMemberRole(
  groupId: string,
  userId: string,
  role: "deputy" | "member",
  signal?: AbortSignal
): Promise<GroupMember> {
  return executeRequest<GroupMember>(
    `/api/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(userId)}/role`,
    {
      method: "PATCH",
      headers: buildHeaders(true),
      body: JSON.stringify({ role }),
      signal,
    },
    "Cập nhật vai trò thành viên thất bại."
  );
}

// FR-GROUP-04: Chuyển quyền Trưởng nhóm cho thành viên khác (Chỉ Trưởng nhóm).
export function transferLeadership(
  groupId: string,
  newLeaderId: string,
  signal?: AbortSignal
): Promise<{ new_leader_id: string }> {
  return executeRequest<{ new_leader_id: string }>(
    `/api/groups/${encodeURIComponent(groupId)}/transfer-leadership`,
    {
      method: "POST",
      headers: buildHeaders(true),
      body: JSON.stringify({ new_leader_id: newLeaderId }),
      signal,
    },
    "Chuyển quyền Trưởng nhóm thất bại."
  );
}

// FR-GROUP-05: Rời nhóm.
export function leaveGroup(
  groupId: string,
  signal?: AbortSignal
): Promise<{ left: boolean }> {
  return executeRequest<{ left: boolean }>(
    `/api/groups/${encodeURIComponent(groupId)}/leave`,
    {
      method: "POST",
      headers: buildHeaders(true),
      signal,
    },
    "Rời nhóm thất bại."
  );
}
