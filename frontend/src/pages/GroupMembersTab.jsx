import { useCallback, useEffect, useRef, useState } from "react";
import {
  fetchGroupMembers,
  fetchJoinRequests,
  GROUP_ROLES,
  leaveGroup,
  processJoinRequest,
  transferLeadership,
  updateMemberRole,
} from "../api/groupMemberApi";

const ROLE_LABELS = {
  [GROUP_ROLES.LEADER]: "Trưởng nhóm",
  [GROUP_ROLES.VICE_LEADER]: "Phó nhóm",
  [GROUP_ROLES.MEMBER]: "Thành viên",
};

function getErrorText(err, fallback) {
  if (err?.message && err.message !== "Failed to fetch") {
    return err.message;
  }
  return fallback;
}

// NFR-SEC-04 / FR-PROFILE-03: Chỉ hiển thị email/MSSV nếu API trả về rõ ràng.
function renderProtectedContact(member) {
  const email =
    Object.prototype.hasOwnProperty.call(member, "email") &&
    typeof member.email === "string"
      ? member.email.trim()
      : "";
  const studentCode =
    Object.prototype.hasOwnProperty.call(member, "studentCode") &&
    typeof member.studentCode === "string"
      ? member.studentCode.trim()
      : Object.prototype.hasOwnProperty.call(member, "student_code") &&
          typeof member.student_code === "string"
        ? member.student_code.trim()
        : "";

  const parts = [];
  if (studentCode) parts.push(studentCode);
  if (email) parts.push(email);

  if (parts.length === 0) {
    return <span className="italic ulc-text-muted">Đã ẩn thông tin liên hệ</span>;
  }
  return <span>{parts.join(" · ")}</span>;
}

function normalizeRequestsPayload(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.items)) return payload.items;
  if (Array.isArray(payload?.joinRequests)) return payload.joinRequests;
  if (Array.isArray(payload?.join_requests)) return payload.join_requests;
  return [];
}

export default function GroupMembersTab({ groupId, onLeftGroup }) {
  // 4 trạng thái: loading | ready | empty | error
  const [viewState, setViewState] = useState("loading");
  const [errorMessage, setErrorMessage] = useState("");
  const [myRole, setMyRole] = useState(GROUP_ROLES.MEMBER);
  const [members, setMembers] = useState([]);
  const [joinRequests, setJoinRequests] = useState([]);

  const [busyId, setBusyId] = useState(null);
  const [banner, setBanner] = useState(null);

  const loadControllerRef = useRef(null);

  const canManageRequests =
    myRole === GROUP_ROLES.LEADER || myRole === GROUP_ROLES.VICE_LEADER;
  const isLeader = myRole === GROUP_ROLES.LEADER;

  const loadMembers = useCallback(
    async ({ silent = false } = {}) => {
      loadControllerRef.current?.abort();
      const controller = new AbortController();
      loadControllerRef.current = controller;

      if (!silent) {
        setViewState("loading");
        setErrorMessage("");
      }

      try {
        const membersData = await fetchGroupMembers(groupId, controller.signal);
        if (controller.signal.aborted) return;

        const nextMembers = Array.isArray(membersData)
          ? membersData
          : Array.isArray(membersData?.members)
            ? membersData.members
            : [];

        const nextRole =
          membersData?.myRole ||
          membersData?.my_role ||
          membersData?.groupRole ||
          GROUP_ROLES.MEMBER;

        let nextRequests = normalizeRequestsPayload(membersData);
        if (
          nextRole === GROUP_ROLES.LEADER ||
          nextRole === GROUP_ROLES.VICE_LEADER
        ) {
          try {
            const reqData = await fetchJoinRequests(groupId, controller.signal);
            if (!controller.signal.aborted) {
              nextRequests = normalizeRequestsPayload(reqData);
            }
          } catch (reqErr) {
            if (reqErr?.name === "AbortError") return;
          }
        }

        setMyRole(nextRole);
        setMembers(nextMembers);
        setJoinRequests(nextRequests);

        if (nextMembers.length === 0 && nextRequests.length === 0) {
          setViewState("empty");
        } else {
          setViewState("ready");
        }
      } catch (err) {
        if (err?.name === "AbortError") return;
        const msg = getErrorText(err, "Không thể tải danh sách thành viên.");
        if (!silent) {
          setErrorMessage(msg);
          setViewState("error");
        } else {
          setBanner({ type: "error", message: msg });
        }
      }
    },
    [groupId]
  );

  useEffect(() => {
    loadMembers({ silent: false });
    return () => {
      loadControllerRef.current?.abort();
    };
  }, [loadMembers]);

  const handleRequestAction = async (requestId, action) => {
    setBusyId(requestId);
    try {
      await processJoinRequest(groupId, requestId, action);
      setJoinRequests((prev) => prev.filter((item) => item.id !== requestId));
      setBanner({
        type: "success",
        message:
          action === "approve"
            ? "Đã duyệt yêu cầu tham gia nhóm."
            : "Đã từ chối yêu cầu tham gia nhóm.",
      });
      await loadMembers({ silent: true });
    } catch (err) {
      setBanner({
        type: "error",
        message: getErrorText(err, "Không thể xử lý yêu cầu tham gia."),
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleDeputy = async (member) => {
    const memberId = member.userId || member.user_id || member.id;
    const nextRole =
      member.role === GROUP_ROLES.VICE_LEADER
        ? GROUP_ROLES.MEMBER
        : GROUP_ROLES.VICE_LEADER;

    setBusyId(memberId);
    try {
      await updateMemberRole(groupId, memberId, nextRole);
      setMembers((prev) =>
        prev.map((m) =>
          (m.userId || m.user_id || m.id) === memberId
            ? { ...m, role: nextRole }
            : m
        )
      );
      setBanner({
        type: "success",
        message:
          nextRole === GROUP_ROLES.VICE_LEADER
            ? `Đã bổ nhiệm ${member.fullName || member.full_name} làm Phó nhóm.`
            : `Đã gỡ quyền Phó nhóm của ${member.fullName || member.full_name}.`,
      });
    } catch (err) {
      setBanner({
        type: "error",
        message: getErrorText(err, "Cập nhật vai trò thất bại."),
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleTransferLeader = async (member) => {
    const memberId = member.userId || member.user_id || member.id;
    const memberName = member.fullName || member.full_name || "thành viên này";
    if (!window.confirm(`Chuyển quyền Trưởng nhóm cho ${memberName}?`)) return;

    setBusyId(memberId);
    try {
      await transferLeadership(groupId, memberId);
      setBanner({
        type: "success",
        message: `Đã chuyển quyền Trưởng nhóm cho ${memberName}.`,
      });
      await loadMembers({ silent: true });
    } catch (err) {
      setBanner({
        type: "error",
        message: getErrorText(err, "Chuyển quyền Trưởng nhóm thất bại."),
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleLeaveGroup = async () => {
    const confirmText = isLeader
      ? "Bạn đang là Trưởng nhóm. Rời nhóm sẽ để hệ thống tự động kế nhiệm theo quy định. Tiếp tục?"
      : "Bạn chắc chắn muốn rời khỏi nhóm này?";
    if (!window.confirm(confirmText)) return;

    setBusyId("leave-group");
    try {
      await leaveGroup(groupId);
      setBanner({ type: "success", message: "Bạn đã rời khỏi nhóm." });
      onLeftGroup?.();
    } catch (err) {
      setBanner({
        type: "error",
        message: getErrorText(err, "Rời nhóm thất bại."),
      });
    } finally {
      setBusyId(null);
    }
  };

  if (viewState === "loading") {
    return (
      <div className="ulc-card p-6 text-sm ulc-text-muted">
        Đang tải danh sách thành viên...
      </div>
    );
  }

  if (viewState === "error") {
    return (
      <div className="ulc-card p-6 space-y-3">
        <p className="text-sm ulc-danger-text">{errorMessage}</p>
        <button
          type="button"
          onClick={() => loadMembers({ silent: false })}
          className="ulc-btn-primary px-4 py-2 text-sm"
        >
          Thử lại
        </button>
      </div>
    );
  }

  if (viewState === "empty") {
    return (
      <div className="ulc-card p-6 space-y-3">
        <p className="text-sm ulc-text-muted">
          Nhóm hiện chưa có thành viên hoặc yêu cầu tham gia nào.
        </p>
        <button
          type="button"
          onClick={() => loadMembers({ silent: false })}
          className="ulc-btn-secondary px-4 py-2 text-sm"
        >
          Tải lại
        </button>
      </div>
    );
  }

  return (
    <div className="ulc-card p-6 space-y-6">
      {banner && (
        <div
          role="alert"
          className={`p-3 text-sm rounded ${
            banner.type === "error" ? "ulc-alert-error" : "ulc-alert-success"
          }`}
        >
          {banner.message}
        </div>
      )}

      {canManageRequests && (
        <section className="space-y-3">
          <h2 className="text-base font-semibold">
            Yêu cầu tham gia ({joinRequests.length})
          </h2>

          {joinRequests.length === 0 ? (
            <p className="text-sm italic ulc-text-muted">
              Không có yêu cầu chờ duyệt.
            </p>
          ) : (
            <div className="ulc-list divide-y">
              {joinRequests.map((req) => (
                <div
                  key={req.id}
                  className="p-4 flex items-center justify-between gap-4 flex-wrap"
                >
                  <div>
                    <p className="text-sm font-medium">
                      {req.fullName || req.full_name}
                    </p>
                    <p className="text-xs ulc-text-muted">
                      {renderProtectedContact(req)}
                    </p>
                  </div>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busyId === req.id}
                      onClick={() => handleRequestAction(req.id, "reject")}
                      className="ulc-btn-secondary px-3 py-1.5 text-sm disabled:opacity-50"
                    >
                      Từ chối
                    </button>
                    <button
                      type="button"
                      disabled={busyId === req.id}
                      onClick={() => handleRequestAction(req.id, "approve")}
                      className="ulc-btn-primary px-3 py-1.5 text-sm disabled:opacity-50"
                    >
                      Duyệt
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <h2 className="text-base font-semibold">
            Thành viên nhóm ({members.length})
          </h2>

          <button
            type="button"
            disabled={busyId === "leave-group"}
            onClick={handleLeaveGroup}
            className="ulc-btn-danger px-3 py-1.5 text-sm disabled:opacity-50"
          >
            {busyId === "leave-group" ? "Đang xử lý..." : "Rời nhóm"}
          </button>
        </div>

        <div className="ulc-list divide-y">
          {members.map((member) => {
            const memberId = member.userId || member.user_id || member.id;
            const memberRole = member.role || member.groupRole || member.group_role;
            return (
              <div
                key={memberId}
                className="p-4 flex items-center justify-between gap-4 flex-wrap"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium">
                      {member.fullName || member.full_name}
                    </span>
                    <span className="ulc-badge text-xs px-2 py-0.5">
                      {ROLE_LABELS[memberRole] || memberRole}
                    </span>
                  </div>
                  <p className="text-xs ulc-text-muted">
                    {renderProtectedContact(member)}
                  </p>
                </div>

                {isLeader && memberRole !== GROUP_ROLES.LEADER && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busyId === memberId}
                      onClick={() => handleToggleDeputy(member)}
                      className="ulc-btn-secondary px-3 py-1.5 text-xs disabled:opacity-50"
                    >
                      {memberRole === GROUP_ROLES.VICE_LEADER
                        ? "Gỡ Phó nhóm"
                        : "Bổ nhiệm Phó nhóm"}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === memberId}
                      onClick={() => handleTransferLeader(member)}
                      className="ulc-btn-primary px-3 py-1.5 text-xs disabled:opacity-50"
                    >
                      Chuyển Trưởng nhóm
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
