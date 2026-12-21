// FR-MEMBER-01..05: Tầng gọi API quản lý thành viên nhóm (khung JS chuẩn của develop).
import { API_BASE_URL, ApiError, getAuthSession } from "./authApi";

// TODO(T-17): Đối chiếu với Nguyên để chốt đường dẫn & tên trường thực tế của backend.
export const GROUP_MEMBER_ENDPOINTS = {
  members: (groupId) => `/api/groups/${encodeURIComponent(groupId)}/members`,
  joinRequestAction: (groupId, requestId) =>
    `/api/groups/${encodeURIComponent(groupId)}/join-requests/${encodeURIComponent(requestId)}`,
  memberRole: (groupId, userId) =>
    `/api/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(userId)}/role`,
  transferLeadership: (groupId) =>
    `/api/groups/${encodeURIComponent(groupId)}/transfer-leadership`,
  leave: (groupId) => `/api/groups/${encodeURIComponent(groupId)}/leave`,
};

export const GROUP_ROLES = {
  LEADER: "Leader",
  VICE_LEADER: "ViceLeader",
  MEMBER: "Member",
};

function buildHeaders(includeJson = true) {
  const headers = {};
  if (includeJson) {
    headers["Content-Type"] = "application/json";
  }
  const session = getAuthSession?.();
  const token = session?.accessToken || session?.token;
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

function getStatusMessage(status, fallback) {
  switch (status) {
    case 401:
      return "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.";
    case 403:
      return "Bạn không có quyền thực hiện thao tác này.";
    case 404:
      return "Không tìm thấy nhóm hoặc thành viên yêu cầu.";
    case 409:
      return "Thao tác xung đột với trạng thái hiện tại của nhóm.";
    default:
      return status >= 500 ? "Máy chủ đang gặp sự cố. Vui lòng thử lại sau." : fallback;
  }
}

async function requestEnvelope(path, init, fallbackMessage) {
  const baseUrl = String(API_BASE_URL || "").replace(/\/+$/, "");

  let res;
  try {
    res = await fetch(`${baseUrl}${path}`, init);
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    throw new ApiError(
      "Không có kết nối mạng hoặc không thể kết nối tới máy chủ.",
      0
    );
  }

  let payload = null;
  try {
    payload = await res.json();
  } catch (parseErr) {
    void parseErr;
  }

  if (!res.ok) {
    const message =
      payload?.message ||
      payload?.detail ||
      getStatusMessage(res.status, fallbackMessage);
    throw new ApiError(message, res.status);
  }

  if (payload && typeof payload.success === "boolean" && !payload.success) {
    throw new ApiError(payload.message || fallbackMessage, res.status);
  }

  return payload?.data;
}

// FR-MEMBER-01: Lấy danh sách thành viên & join_requests của nhóm.
export function fetchGroupMembers(groupId, signal) {
  return requestEnvelope(
    GROUP_MEMBER_ENDPOINTS.members(groupId),
    { method: "GET", headers: buildHeaders(false), signal },
    "Không thể tải danh sách thành viên."
  );
}

// FR-MEMBER-02: Duyệt / từ chối yêu cầu xin vào nhóm.
export function processJoinRequest(groupId, requestId, action, signal) {
  return requestEnvelope(
    GROUP_MEMBER_ENDPOINTS.joinRequestAction(groupId, requestId),
    {
      method: "PATCH",
      headers: buildHeaders(true),
      body: JSON.stringify({ action }),
      signal,
    },
    action === "approve" ? "Duyệt yêu cầu thất bại." : "Từ chối yêu cầu thất bại."
  );
}

// FR-MEMBER-03: Bổ nhiệm / gỡ Phó nhóm (Leader <-> ViceLeader / Member).
export function updateMemberRole(groupId, userId, role, signal) {
  return requestEnvelope(
    GROUP_MEMBER_ENDPOINTS.memberRole(groupId, userId),
    {
      method: "PATCH",
      headers: buildHeaders(true),
      body: JSON.stringify({ role }),
      signal,
    },
    "Cập nhật vai trò thành viên thất bại."
  );
}

// FR-MEMBER-03: Chuyển quyền Trưởng nhóm.
export function transferLeadership(groupId, newLeaderId, signal) {
  return requestEnvelope(
    GROUP_MEMBER_ENDPOINTS.transferLeadership(groupId),
    {
      method: "POST",
      headers: buildHeaders(true),
      body: JSON.stringify({ newLeaderId }),
      signal,
    },
    "Chuyển quyền Trưởng nhóm thất bại."
  );
}

// FR-MEMBER-03 / BR-10 / AC-07: Rời nhóm (Trưởng nhóm rời -> backend tự kế nhiệm).
export function leaveGroup(groupId, signal) {
  return requestEnvelope(
    GROUP_MEMBER_ENDPOINTS.leave(groupId),
    {
      method: "POST",
      headers: buildHeaders(true),
      signal,
    },
    "Rời nhóm thất bại."
  );
}
