import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  GROUP_ROLES,
  fetchGroupMembers,
  fetchJoinRequests,
  leaveGroup,
  processJoinRequest,
  transferLeadership,
  updateMemberRole,
} from "../services/groupMemberApi";

const ROLE_LABELS = {
  LEADER: "Trưởng nhóm",
  VICELEADER: "Phó nhóm",
  MEMBER: "Thành viên",
};

const STATUS_LABELS = {
  ACTIVE: "Đang hoạt động",
  PENDING: "Chờ duyệt",
};

function normalizeRoleKey(role) {
  const raw = String(role || "MEMBER")
    .trim()
    .toUpperCase()
    .replace(/[\s_-]+/g, "");
  if (raw === "VICELEADER" || raw === "DEPUTY") return "VICELEADER";
  if (raw === "LEADER") return "LEADER";
  return "MEMBER";
}

function getMemberId(member) {
  return member?.userId ?? member?.id ?? member?.memberId ?? "";
}

function getRequestId(request) {
  return (
    request?.requestId ??
    request?.request_id ??
    request?.id ??
    request?.userId ??
    ""
  );
}

function getMemberName(member) {
  return (
    member?.fullName ||
    member?.name ||
    member?.username ||
    member?.email ||
    "Thành viên"
  );
}

function getMemberStatus(member) {
  return String(member?.status || "ACTIVE").toUpperCase();
}

export default function GroupMembersTab({
  groupId,
  currentUserId,
  currentUserRole = GROUP_ROLES.MEMBER,
  onGroupLeft,
  onMembersChanged,
}) {
  const [members, setMembers] = useState([]);
  const [pendingRequests, setPendingRequests] = useState([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [busyKey, setBusyKey] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [transferTargetId, setTransferTargetId] = useState("");
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [rejectReasonById, setRejectReasonById] = useState({});

  const abortRef = useRef(null);

  const currentRoleKey = normalizeRoleKey(currentUserRole);
  const isLeader = currentRoleKey === "LEADER";
  const isViceLeader = currentRoleKey === "VICELEADER";
  const canManageRequests = isLeader || isViceLeader;

  const loadData = useCallback(
    async ({ silent = false } = {}) => {
      if (!groupId) {
        setMembers([]);
        setPendingRequests([]);
        setErrorMessage("");
        return;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setErrorMessage("");

      try {
        const membersPromise = fetchGroupMembers(groupId, controller.signal);
        const requestsPromise = canManageRequests
          ? fetchJoinRequests(groupId, controller.signal).catch((err) => {
              if (err?.name === "AbortError") throw err;
              return [];
            })
          : Promise.resolve([]);

        const [membersData, requestsData] = await Promise.all([
          membersPromise,
          requestsPromise,
        ]);

        if (controller.signal.aborted) return;

        const memberList = Array.isArray(membersData)
          ? membersData
          : Array.isArray(membersData?.members)
            ? membersData.members
            : Array.isArray(membersData?.items)
              ? membersData.items
              : [];

        const activeMembers = memberList.filter(
          (item) => getMemberStatus(item) !== "PENDING"
        );

        const requestList = Array.isArray(requestsData)
          ? requestsData
          : Array.isArray(requestsData?.requests)
            ? requestsData.requests
            : Array.isArray(requestsData?.items)
              ? requestsData.items
              : [];

        setMembers(activeMembers);
        setPendingRequests(requestList);
      } catch (err) {
        if (err?.name === "AbortError") return;
        setErrorMessage(
          err?.message || "Không thể tải danh sách thành viên của nhóm."
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [canManageRequests, groupId]
  );

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) {
        void loadData({ silent: false });
      }
    });

    return () => {
      active = false;
      abortRef.current?.abort();
    };
  }, [loadData]);

  const filteredMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return members.filter((member) => {
      const roleKey = normalizeRoleKey(member?.role);
      if (roleFilter !== "ALL" && roleKey !== roleFilter) {
        return false;
      }
      if (!q) return true;
      const name = getMemberName(member).toLowerCase();
      const email = String(member?.email || "").toLowerCase();
      const code = String(
        member?.studentCode || member?.mssv || ""
      ).toLowerCase();
      return name.includes(q) || email.includes(q) || code.includes(q);
    });
  }, [members, roleFilter, searchQuery]);

  const eligibleTransferMembers = useMemo(() => {
    return members.filter(
      (member) => String(getMemberId(member)) !== String(currentUserId)
    );
  }, [members, currentUserId]);

  const runAction = async (actionKey, actionFn, successText) => {
    setBusyKey(actionKey);
    setErrorMessage("");
    setSuccessMessage("");

    try {
      await actionFn();
      setSuccessMessage(successText);
      await loadData({ silent: true });
      onMembersChanged?.();
    } catch (err) {
      setErrorMessage(err?.message || "Thao tác không thành công.");
    } finally {
      setBusyKey("");
    }
  };

  const handleProcessRequest = (request, action) => {
    const requestId = getRequestId(request);
    if (!requestId) return;
    const reason = String(rejectReasonById[requestId] || "").trim();

    runAction(
      `${action}-${requestId}`,
      () =>
        processJoinRequest({
          groupId,
          requestId,
          action,
          reason: action === "reject" && reason ? reason : undefined,
        }),
      action === "approve"
        ? `Đã duyệt yêu cầu tham gia của ${getMemberName(request)}.`
        : `Đã từ chối yêu cầu tham gia của ${getMemberName(request)}.`
    );
  };

  const handleToggleViceLeader = (member) => {
    const userId = getMemberId(member);
    if (!userId) return;
    const currentKey = normalizeRoleKey(member?.role);
    const nextRole =
      currentKey === "VICELEADER" ? GROUP_ROLES.MEMBER : GROUP_ROLES.VICE_LEADER;

    runAction(
      `role-${userId}`,
      () => updateMemberRole({ groupId, userId, role: nextRole }),
      nextRole === GROUP_ROLES.VICE_LEADER
        ? `Đã bổ nhiệm ${getMemberName(member)} làm Phó nhóm.`
        : `Đã gỡ quyền Phó nhóm của ${getMemberName(member)}.`
    );
  };

  const handleTransferLeadership = async (e) => {
    e.preventDefault();
    if (!transferTargetId) {
      setErrorMessage("Vui lòng chọn thành viên để chuyển quyền Trưởng nhóm.");
      return;
    }

    await runAction(
      "transfer-leader",
      () => transferLeadership(groupId, transferTargetId),
      "Đã chuyển quyền Trưởng nhóm thành công."
    );
    setTransferTargetId("");
  };

  const handleLeaveGroup = async () => {
    setBusyKey("leave-group");
    setErrorMessage("");
    setSuccessMessage("");

    try {
      await leaveGroup(groupId);
      setConfirmLeave(false);
      onMembersChanged?.();
      onGroupLeft?.();
    } catch (err) {
      setErrorMessage(err?.message || "Không thể rời khỏi nhóm.");
    } finally {
      setBusyKey("");
    }
  };

  const hasActiveFilter = Boolean(searchQuery.trim()) || roleFilter !== "ALL";

  return (
    <div className="space-y-6 text-slate-900 dark:text-slate-100">
      {errorMessage && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-800 dark:bg-red-950/60 dark:text-red-300"
        >
          <span>{errorMessage}</span>
          <button
            type="button"
            onClick={() => void loadData({ silent: false })}
            disabled={loading || refreshing}
            className="rounded-md border border-red-300 bg-white px-3 py-1 text-xs font-medium text-red-700 hover:bg-red-100 disabled:opacity-50 dark:border-red-700 dark:bg-red-900/40 dark:text-red-200 dark:hover:bg-red-900"
          >
            Thử lại
          </button>
        </div>
      )}

      {successMessage && (
        <div
          role="status"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
        >
          {successMessage}
        </div>
      )}

      {canManageRequests && (
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Yêu cầu tham gia chờ duyệt ({pendingRequests.length})
            </h3>
            <button
              type="button"
              onClick={() => void loadData({ silent: true })}
              disabled={loading || refreshing || Boolean(busyKey)}
              className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {refreshing ? "Đang cập nhật..." : "Làm mới"}
            </button>
          </div>

          {pendingRequests.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Hiện không có yêu cầu tham gia nào đang chờ duyệt.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {pendingRequests.map((req) => {
                const reqId = getRequestId(req);
                const isApproving = busyKey === `approve-${reqId}`;
                const isRejecting = busyKey === `reject-${reqId}`;

                return (
                  <li
                    key={reqId || getMemberName(req)}
                    className="flex flex-wrap items-center justify-between gap-3 py-3"
                  >
                    <div>
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                        {getMemberName(req)}
                      </p>
                      {req?.email && (
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {req.email}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={rejectReasonById[reqId] || ""}
                        onChange={(e) =>
                          setRejectReasonById((prev) => ({
                            ...prev,
                            [reqId]: e.target.value,
                          }))
                        }
                        placeholder="Lý do từ chối (tùy chọn)"
                        className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                      <button
                        type="button"
                        onClick={() => handleProcessRequest(req, "approve")}
                        disabled={Boolean(busyKey)}
                        className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        {isApproving ? "Đang duyệt..." : "Duyệt"}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleProcessRequest(req, "reject")}
                        disabled={Boolean(busyKey)}
                        className="rounded-md border border-rose-300 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-700 dark:text-rose-300 dark:hover:bg-rose-950/50"
                      >
                        {isRejecting ? "Đang từ chối..." : "Từ chối"}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Danh sách thành viên ({filteredMembers.length}/{members.length})
            </h3>
            {refreshing && (
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Đang đồng bộ...
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm tên, email, MSSV..."
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              <option value="ALL">Tất cả vai trò</option>
              <option value="LEADER">Trưởng nhóm</option>
              <option value="VICELEADER">Phó nhóm</option>
              <option value="MEMBER">Thành viên</option>
            </select>
          </div>
        </div>

        {loading && members.length === 0 ? (
          <div className="space-y-2.5 py-2" aria-label="Đang tải thành viên">
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="h-12 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800"
              />
            ))}
          </div>
        ) : members.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">
            Nhóm hiện chưa có thành viên nào.
          </p>
        ) : filteredMembers.length === 0 ? (
          <div className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">
            <p>Không tìm thấy thành viên khớp với bộ lọc hiện tại.</p>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setRoleFilter("ALL");
                }}
                className="mt-2 rounded-md border border-slate-300 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Xóa bộ lọc
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm dark:divide-slate-800">
              <thead>
                <tr className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pr-4">Thành viên</th>
                  <th className="px-4 py-2.5">Vai trò</th>
                  <th className="px-4 py-2.5">Trạng thái</th>
                  <th className="py-2.5 pl-4 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredMembers.map((member) => {
                  const memberId = getMemberId(member);
                  const roleKey = normalizeRoleKey(member?.role);
                  const status = getMemberStatus(member);
                  const isSelf =
                    currentUserId !== undefined &&
                    String(memberId) === String(currentUserId);

                  return (
                    <tr key={memberId || getMemberName(member)}>
                      <td className="py-3 pr-4">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {getMemberName(member)}
                          {isSelf && (
                            <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-normal text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                              Bạn
                            </span>
                          )}
                        </div>
                        {member?.email && (
                          <div className="text-xs text-slate-500 dark:text-slate-400">
                            {member.email}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-medium text-blue-700 dark:bg-blue-950/70 dark:text-blue-300">
                          {ROLE_LABELS[roleKey] || member?.role || "Thành viên"}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                        {STATUS_LABELS[status] || status}
                      </td>
                      <td className="py-3 pl-4 text-right">
                        {!isSelf && isLeader && roleKey !== "LEADER" ? (
                          <button
                            type="button"
                            onClick={() => handleToggleViceLeader(member)}
                            disabled={Boolean(busyKey)}
                            className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            {roleKey === "VICELEADER"
                              ? "Gỡ Phó nhóm"
                              : "Bổ nhiệm Phó nhóm"}
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400 dark:text-slate-500">
                            —
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {isLeader && (
        <section className="rounded-xl border border-amber-200 bg-amber-50/50 p-4 dark:border-amber-800/70 dark:bg-amber-950/30">
          <h3 className="mb-2 text-base font-semibold text-slate-900 dark:text-slate-100">
            Chuyển quyền Trưởng nhóm
          </h3>
          <p className="mb-3 text-xs text-slate-600 dark:text-slate-300">
            Sau khi chuyển quyền, bạn sẽ mất quyền quản lý cấp Trưởng nhóm.
          </p>
          <form
            onSubmit={handleTransferLeadership}
            className="flex flex-wrap items-center gap-3"
          >
            <select
              value={transferTargetId}
              onChange={(e) => setTransferTargetId(e.target.value)}
              className="min-w-[220px] rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              <option value="">Chọn thành viên nhận quyền...</option>
              {eligibleTransferMembers.map((member) => {
                const memberId = getMemberId(member);
                const roleKey = normalizeRoleKey(member?.role);
                return (
                  <option key={memberId} value={memberId}>
                    {getMemberName(member)} ({ROLE_LABELS[roleKey] || roleKey})
                  </option>
                );
              })}
            </select>
            <button
              type="submit"
              disabled={!transferTargetId || Boolean(busyKey)}
              className="rounded-md bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700 disabled:opacity-50"
            >
              {busyKey === "transfer-leader"
                ? "Đang chuyển..."
                : "Chuyển quyền"}
            </button>
          </form>
        </section>
      )}

      <section className="rounded-xl border border-rose-200 bg-white p-4 dark:border-rose-900/70 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-rose-700 dark:text-rose-400">
              Rời nhóm
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {isLeader
                ? "Bạn đang là Trưởng nhóm. Khi rời nhóm, hệ thống sẽ tự kế nhiệm theo quy tắc BR-10."
                : "Bạn sẽ rời khỏi nhóm học tập này và cần xin duyệt lại nếu muốn tham gia sau."}
            </p>
          </div>

          {!confirmLeave ? (
            <button
              type="button"
              onClick={() => setConfirmLeave(true)}
              disabled={Boolean(busyKey)}
              className="rounded-md border border-rose-300 px-4 py-2 text-sm font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-700 dark:text-rose-300 dark:hover:bg-rose-950/50"
            >
              Rời nhóm
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleLeaveGroup}
                disabled={busyKey === "leave-group"}
                className="rounded-md bg-rose-600 px-4 py-2 text-sm font-medium text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {busyKey === "leave-group" ? "Đang rời..." : "Xác nhận rời"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmLeave(false)}
                disabled={busyKey === "leave-group"}
                className="rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Hủy
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
