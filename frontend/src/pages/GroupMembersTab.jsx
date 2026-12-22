import { useCallback, useEffect, useMemo, useState } from "react";
import {
  approveMemberRequest,
  assignDeputyMember,
  fetchGroupMembers,
  leaveGroupMember,
  rejectMemberRequest,
  removeGroupMember,
  transferGroupLeadership,
} from "../services/groupMemberApi";

const ROLE_LABELS = {
  LEADER: "Trưởng nhóm",
  DEPUTY: "Phó nhóm",
  MEMBER: "Thành viên",
};

const STATUS_LABELS = {
  ACTIVE: "Đang hoạt động",
  PENDING: "Chờ duyệt",
};

function getMemberId(member) {
  return member?.id ?? member?.userId ?? member?.memberId ?? "";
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

function getMemberRole(member) {
  return String(member?.role || "MEMBER").toUpperCase();
}

function getMemberStatus(member) {
  return String(member?.status || "ACTIVE").toUpperCase();
}

export default function GroupMembersTab({
  groupId,
  currentUserId,
  currentUserRole = "MEMBER",
  onGroupLeft,
  onMembersChanged,
}) {
  const [members, setMembers] = useState([]);
  const [pendingRequests, setPendingRequests] = useState([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [transferTargetId, setTransferTargetId] = useState("");
  const [confirmLeave, setConfirmLeave] = useState(false);

  const normalizedRole = String(currentUserRole || "MEMBER").toUpperCase();
  const isLeader = normalizedRole === "LEADER";
  const isDeputy = normalizedRole === "DEPUTY";
  const canManageRequests = isLeader || isDeputy;

  const executeLoad = useCallback(async () => {
    if (!groupId) {
      setMembers([]);
      setPendingRequests([]);
      return;
    }

    setLoading(true);
    setErrorMessage("");

    try {
      const data = await fetchGroupMembers(groupId);
      const list = Array.isArray(data)
        ? data
        : Array.isArray(data?.members)
          ? data.members
          : [];

      const activeList = list.filter(
        (item) => getMemberStatus(item) !== "PENDING"
      );
      const pendingFromList = list.filter(
        (item) => getMemberStatus(item) === "PENDING"
      );
      const pendingFromPayload = Array.isArray(data?.pendingRequests)
        ? data.pendingRequests
        : [];

      setMembers(activeList);
      setPendingRequests(
        pendingFromPayload.length > 0 ? pendingFromPayload : pendingFromList
      );
    } catch (err) {
      setErrorMessage(
        err?.message || "Không thể tải danh sách thành viên của nhóm."
      );
    } finally {
      setLoading(false);
    }
  }, [groupId]);

  useEffect(() => {
    executeLoad();
  }, [executeLoad]);

  const filteredMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return members.filter((member) => {
      const role = getMemberRole(member);
      if (roleFilter !== "ALL" && role !== roleFilter) {
        return false;
      }
      if (!q) return true;
      const name = getMemberName(member).toLowerCase();
      const email = String(member?.email || "").toLowerCase();
      const code = String(member?.studentCode || member?.mssv || "").toLowerCase();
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
      await executeLoad();
      onMembersChanged?.();
    } catch (err) {
      setErrorMessage(err?.message || "Thao tác không thành công.");
    } finally {
      setBusyKey("");
    }
  };

  const handleApprove = (member) => {
    const memberId = getMemberId(member);
    if (!memberId) return;
    runAction(
      `approve-${memberId}`,
      () => approveMemberRequest(groupId, memberId),
      `Đã duyệt yêu cầu tham gia của ${getMemberName(member)}.`
    );
  };

  const handleReject = (member) => {
    const memberId = getMemberId(member);
    if (!memberId) return;
    runAction(
      `reject-${memberId}`,
      () => rejectMemberRequest(groupId, memberId),
      `Đã từ chối yêu cầu tham gia của ${getMemberName(member)}.`
    );
  };

  const handleToggleDeputy = (member) => {
    const memberId = getMemberId(member);
    if (!memberId) return;
    const nextRole = getMemberRole(member) === "DEPUTY" ? "MEMBER" : "DEPUTY";
    runAction(
      `deputy-${memberId}`,
      () => assignDeputyMember(groupId, memberId, nextRole),
      nextRole === "DEPUTY"
        ? `Đã bổ nhiệm ${getMemberName(member)} làm Phó nhóm.`
        : `Đã gỡ quyền Phó nhóm của ${getMemberName(member)}.`
    );
  };

  const handleRemoveMember = (member) => {
    const memberId = getMemberId(member);
    if (!memberId) return;
    runAction(
      `remove-${memberId}`,
      () => removeGroupMember(groupId, memberId),
      `Đã xóa ${getMemberName(member)} khỏi nhóm.`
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
      () => transferGroupLeadership(groupId, transferTargetId),
      "Đã chuyển quyền Trưởng nhóm thành công."
    );
    setTransferTargetId("");
  };

  const handleLeaveGroup = async () => {
    setBusyKey("leave-group");
    setErrorMessage("");
    setSuccessMessage("");

    try {
      await leaveGroupMember(groupId);
      setConfirmLeave(false);
      onMembersChanged?.();
      onGroupLeft?.();
    } catch (err) {
      setErrorMessage(err?.message || "Không thể rời khỏi nhóm.");
    } finally {
      setBusyKey("");
    }
  };

  return (
    <div className="space-y-6">
      {errorMessage && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {errorMessage}
        </div>
      )}

      {successMessage && (
        <div
          role="status"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700"
        >
          {successMessage}
        </div>
      )}

      {canManageRequests && (
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900">
              Yêu cầu tham gia chờ duyệt ({pendingRequests.length})
            </h3>
            <button
              type="button"
              onClick={executeLoad}
              disabled={loading || Boolean(busyKey)}
              className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Làm mới
            </button>
          </div>

          {pendingRequests.length === 0 ? (
            <p className="text-sm text-slate-500">
              Hiện không có yêu cầu tham gia nào đang chờ duyệt.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {pendingRequests.map((req) => {
                const reqId = getMemberId(req);
                const isApproving = busyKey === `approve-${reqId}`;
                const isRejecting = busyKey === `reject-${reqId}`;

                return (
                  <li
                    key={reqId || getMemberName(req)}
                    className="flex flex-wrap items-center justify-between gap-3 py-3"
                  >
                    <div>
                      <p className="text-sm font-medium text-slate-900">
                        {getMemberName(req)}
                      </p>
                      {req?.email && (
                        <p className="text-xs text-slate-500">{req.email}</p>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleApprove(req)}
                        disabled={Boolean(busyKey)}
                        className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        {isApproving ? "Đang duyệt..." : "Duyệt"}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReject(req)}
                        disabled={Boolean(busyKey)}
                        className="rounded-md border border-rose-300 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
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

      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base font-semibold text-slate-900">
            Danh sách thành viên ({filteredMembers.length}/{members.length})
          </h3>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm tên, email, MSSV..."
              className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-800 focus:border-blue-500 focus:outline-none"
            />
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="rounded-md border border-slate-300 px-3 py-1.5 text-sm text-slate-800 focus:border-blue-500 focus:outline-none"
            >
              <option value="ALL">Tất cả vai trò</option>
              <option value="LEADER">Trưởng nhóm</option>
              <option value="DEPUTY">Phó nhóm</option>
              <option value="MEMBER">Thành viên</option>
            </select>
          </div>
        </div>

        {loading ? (
          <p className="py-6 text-center text-sm text-slate-500">
            Đang tải danh sách thành viên...
          </p>
        ) : filteredMembers.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500">
            Không tìm thấy thành viên phù hợp.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead>
                <tr className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  <th className="py-2.5 pr-4">Thành viên</th>
                  <th className="px-4 py-2.5">Vai trò</th>
                  <th className="px-4 py-2.5">Trạng thái</th>
                  <th className="py-2.5 pl-4 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredMembers.map((member) => {
                  const memberId = getMemberId(member);
                  const role = getMemberRole(member);
                  const status = getMemberStatus(member);
                  const isSelf =
                    currentUserId !== undefined &&
                    String(memberId) === String(currentUserId);

                  return (
                    <tr key={memberId || getMemberName(member)}>
                      <td className="py-3 pr-4">
                        <div className="font-medium text-slate-900">
                          {getMemberName(member)}
                          {isSelf && (
                            <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-normal text-slate-600">
                              Bạn
                            </span>
                          )}
                        </div>
                        {member?.email && (
                          <div className="text-xs text-slate-500">
                            {member.email}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-medium text-blue-700">
                          {ROLE_LABELS[role] || role}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {STATUS_LABELS[status] || status}
                      </td>
                      <td className="py-3 pl-4 text-right">
                        {!isSelf && isLeader && role !== "LEADER" ? (
                          <div className="inline-flex flex-wrap justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => handleToggleDeputy(member)}
                              disabled={Boolean(busyKey)}
                              className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                            >
                              {role === "DEPUTY"
                                ? "Gỡ Phó nhóm"
                                : "Bổ nhiệm Phó nhóm"}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveMember(member)}
                              disabled={Boolean(busyKey)}
                              className="rounded-md border border-rose-300 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                            >
                              Xóa khỏi nhóm
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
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
        <section className="rounded-xl border border-amber-200 bg-amber-50/50 p-4">
          <h3 className="mb-2 text-base font-semibold text-slate-900">
            Chuyển quyền Trưởng nhóm
          </h3>
          <p className="mb-3 text-xs text-slate-600">
            Sau khi chuyển quyền, bạn sẽ trở thành thành viên thường và mất quyền
            quản lý cấp Trưởng nhóm.
          </p>
          <form
            onSubmit={handleTransferLeadership}
            className="flex flex-wrap items-center gap-3"
          >
            <select
              value={transferTargetId}
              onChange={(e) => setTransferTargetId(e.target.value)}
              className="min-w-[220px] rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-amber-500 focus:outline-none"
            >
              <option value="">Chọn thành viên nhận quyền...</option>
              {eligibleTransferMembers.map((member) => {
                const memberId = getMemberId(member);
                return (
                  <option key={memberId} value={memberId}>
                    {getMemberName(member)} ({ROLE_LABELS[getMemberRole(member)] || getMemberRole(member)})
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

      <section className="rounded-xl border border-rose-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-rose-700">Rời nhóm</h3>
            <p className="text-xs text-slate-600">
              {isLeader
                ? "Bạn đang là Trưởng nhóm. Hãy chuyển quyền Trưởng nhóm trước khi rời nếu hệ thống yêu cầu."
                : "Bạn sẽ rời khỏi nhóm học tập này và cần xin duyệt lại nếu muốn tham gia sau."}
            </p>
          </div>

          {!confirmLeave ? (
            <button
              type="button"
              onClick={() => setConfirmLeave(true)}
              disabled={Boolean(busyKey)}
              className="rounded-md border border-rose-300 px-4 py-2 text-sm font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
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
                className="rounded-md border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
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
