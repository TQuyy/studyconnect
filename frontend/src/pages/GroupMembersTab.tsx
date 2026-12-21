import { useCallback, useEffect, useRef, useState } from "react";
import {
  ApiError,
  fetchGroupMembers,
  GroupMember,
  GroupRole,
  handleJoinRequest,
  JoinRequest,
  leaveGroup,
  transferLeadership,
  updateMemberRole,
} from "../services/groupMemberService";

export type ViewStatus = "loading" | "ready" | "empty" | "error";

interface GroupMembersTabProps {
  groupId: string;
  onLeftGroup?: () => void;
}

interface FeedbackBanner {
  type: "success" | "error";
  message: string;
}

const ROLE_LABEL: Record<GroupRole, string> = {
  leader: "Trưởng nhóm",
  deputy: "Phó nhóm",
  member: "Thành viên",
};

function getSafeErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error && err.message && err.message !== "Failed to fetch") {
    return err.message;
  }
  return fallback;
}

export default function GroupMembersTab({
  groupId,
  onLeftGroup,
}: GroupMembersTabProps) {
  // FR-GROUP-01: Quản lý đủ 4 trạng thái hiển thị: loading | ready | empty | error.
  const [status, setStatus] = useState<ViewStatus>("loading");
  const [loadError, setLoadError] = useState<string>("");
  const [myRole, setMyRole] = useState<GroupRole>("member");
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [joinRequests, setJoinRequests] = useState<JoinRequest[]>([]);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<FeedbackBanner | null>(null);

  const loadControllerRef = useRef<AbortController | null>(null);

  const canManageRequests = myRole === "leader" || myRole === "deputy";
  const isLeader = myRole === "leader";

  const loadData = useCallback(async () => {
    loadControllerRef.current?.abort();
    const controller = new AbortController();
    loadControllerRef.current = controller;

    setStatus("loading");
    setLoadError("");

    try {
      const data = await fetchGroupMembers(groupId, controller.signal);
      if (controller.signal.aborted) return;

      if (!data || (!data.members?.length && !data.join_requests?.length)) {
        setMembers([]);
        setJoinRequests([]);
        setStatus("empty");
        return;
      }

      setMyRole(data.my_role);
      setMembers(data.members ?? []);
      setJoinRequests(data.join_requests ?? []);
      setStatus("ready");
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setLoadError(
        getSafeErrorMessage(err, "Không thể tải danh sách thành viên.")
      );
      setStatus("error");
    }
  }, [groupId]);

  useEffect(() => {
    void loadData();
    return () => {
      loadControllerRef.current?.abort();
    };
  }, [loadData]);

  // FR-GROUP-02: Duyệt / Từ chối yêu cầu xin vào nhóm (không nuốt lỗi).
  const onProcessRequest = async (
    requestId: string,
    action: "approve" | "reject"
  ) => {
    setFeedback(null);
    setBusyId(requestId);
    try {
      await handleJoinRequest(groupId, requestId, action);
      setFeedback({
        type: "success",
        message:
          action === "approve"
            ? "Đã duyệt yêu cầu tham gia nhóm."
            : "Đã từ chối yêu cầu tham gia nhóm.",
      });
      await loadData();
    } catch (err) {
      setFeedback({
        type: "error",
        message: getSafeErrorMessage(err, "Xử lý yêu cầu thất bại."),
      });
    } finally {
      setBusyId(null);
    }
  };

  // FR-GROUP-03: Bổ nhiệm / Gỡ quyền Phó nhóm.
  const onToggleDeputy = async (member: GroupMember) => {
    const nextRole: "deputy" | "member" =
      member.role === "deputy" ? "member" : "deputy";

    setFeedback(null);
    setBusyId(member.user_id);
    try {
      await updateMemberRole(groupId, member.user_id, nextRole);
      setMembers((prev) =>
        prev.map((m) =>
          m.user_id === member.user_id ? { ...m, role: nextRole } : m
        )
      );
      setFeedback({
        type: "success",
        message:
          nextRole === "deputy"
            ? `Đã bổ nhiệm ${member.full_name} làm Phó nhóm.`
            : `Đã gỡ quyền Phó nhóm của ${member.full_name}.`,
      });
    } catch (err) {
      setFeedback({
        type: "error",
        message: getSafeErrorMessage(err, "Cập nhật vai trò thất bại."),
      });
    } finally {
      setBusyId(null);
    }
  };

  // FR-GROUP-04: Chuyển quyền Trưởng nhóm.
  const onTransferLeader = async (member: GroupMember) => {
    const confirmed = window.confirm(
      `Bạn chắc chắn muốn chuyển quyền Trưởng nhóm cho ${member.full_name}?`
    );
    if (!confirmed) return;

    setFeedback(null);
    setBusyId(member.user_id);
    try {
      await transferLeadership(groupId, member.user_id);
      setFeedback({
        type: "success",
        message: `Đã chuyển quyền Trưởng nhóm cho ${member.full_name}.`,
      });
      await loadData();
    } catch (err) {
      setFeedback({
        type: "error",
        message: getSafeErrorMessage(err, "Chuyển quyền Trưởng nhóm thất bại."),
      });
    } finally {
      setBusyId(null);
    }
  };

  // FR-GROUP-05: Rời nhóm (chặn Trưởng nhóm rời khi chưa chuyển quyền).
  const onLeaveGroup = async () => {
    if (isLeader && members.length > 1) {
      setFeedback({
        type: "error",
        message: "Vui lòng chuyển quyền Trưởng nhóm trước khi rời nhóm.",
      });
      return;
    }

    const confirmed = window.confirm("Bạn chắc chắn muốn rời khỏi nhóm này?");
    if (!confirmed) return;

    setFeedback(null);
    setBusyId("leave-group");
    try {
      await leaveGroup(groupId);
      setFeedback({ type: "success", message: "Bạn đã rời khỏi nhóm." });
      onLeftGroup?.();
    } catch (err) {
      setFeedback({
        type: "error",
        message: getSafeErrorMessage(err, "Rời nhóm thất bại."),
      });
    } finally {
      setBusyId(null);
    }
  };

  if (status === "loading") {
    return (
      <div className="p-6 text-sm text-[var(--text-muted)] dark:text-[var(--text-muted-dark)]">
        Đang tải danh sách thành viên...
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className="p-6 space-y-3 rounded-lg border border-[var(--border-color)] dark:border-[var(--border-color-dark)] bg-[var(--bg-surface)] dark:bg-[var(--bg-surface-dark)]">
        <p className="text-sm text-[var(--color-danger)] dark:text-[var(--color-danger-dark)]">
          {loadError}
        </p>
        <button
          type="button"
          onClick={() => void loadData()}
          className="px-4 py-2 rounded bg-[var(--color-primary)] dark:bg-[var(--color-primary-dark)] text-[var(--text-on-primary)] text-sm"
        >
          Thử lại
        </button>
      </div>
    );
  }

  if (status === "empty") {
    return (
      <div className="p-6 space-y-3 rounded-lg border border-[var(--border-color)] dark:border-[var(--border-color-dark)] bg-[var(--bg-surface)] dark:bg-[var(--bg-surface-dark)]">
        <p className="text-sm text-[var(--text-muted)] dark:text-[var(--text-muted-dark)]">
          Nhóm hiện chưa có thành viên hoặc yêu cầu tham gia nào.
        </p>
        <button
          type="button"
          onClick={() => void loadData()}
          className="px-4 py-2 rounded bg-[var(--color-primary)] dark:bg-[var(--color-primary-dark)] text-[var(--text-on-primary)] text-sm"
        >
          Tải lại
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6 p-6 rounded-lg bg-[var(--bg-surface)] dark:bg-[var(--bg-surface-dark)] text-[var(--text-primary)] dark:text-[var(--text-primary-dark)]">
      {feedback && (
        <div
          role="alert"
          className={`text-sm p-3 rounded border border-[var(--border-color)] dark:border-[var(--border-color-dark)] ${
            feedback.type === "error"
              ? "bg-[var(--bg-danger-subtle)] dark:bg-[var(--bg-danger-subtle-dark)] text-[var(--color-danger)] dark:text-[var(--color-danger-dark)]"
              : "bg-[var(--bg-success-subtle)] dark:bg-[var(--bg-success-subtle-dark)] text-[var(--color-success)] dark:text-[var(--color-success-dark)]"
          }`}
        >
          {feedback.message}
        </div>
      )}

      {/* FR-GROUP-02: Khu vực duyệt yêu cầu xin vào nhóm */}
      {canManageRequests && (
        <section className="space-y-3">
          <h2 className="text-base font-semibold">
            Yêu cầu tham gia ({joinRequests.length})
          </h2>

          {joinRequests.length === 0 ? (
            <p className="text-sm italic text-[var(--text-muted)] dark:text-[var(--text-muted-dark)]">
              Không có yêu cầu chờ duyệt.
            </p>
          ) : (
            <div className="divide-y divide-[var(--border-color)] dark:divide-[var(--border-color-dark)] border border-[var(--border-color)] dark:border-[var(--border-color-dark)] rounded-lg">
              {joinRequests.map((req) => (
                <div
                  key={req.request_id}
                  className="p-4 flex items-center justify-between gap-4 flex-wrap"
                >
                  <div>
                    <p className="text-sm font-medium">{req.full_name}</p>
                    <p className="text-xs text-[var(--text-muted)] dark:text-[var(--text-muted-dark)]">
                      {req.student_code ? `${req.student_code} · ` : ""}
                      {req.email}
                    </p>
                    {req.message && (
                      <p className="text-xs mt-1 text-[var(--text-secondary)] dark:text-[var(--text-secondary-dark)]">
                        “{req.message}”
                      </p>
                    )}
                  </div>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busyId === req.request_id}
                      onClick={() => void onProcessRequest(req.request_id, "reject")}
                      className="px-3 py-1.5 rounded border border-[var(--border-color)] dark:border-[var(--border-color-dark)] text-sm disabled:opacity-50"
                    >
                      Từ chối
                    </button>
                    <button
                      type="button"
                      disabled={busyId === req.request_id}
                      onClick={() => void onProcessRequest(req.request_id, "approve")}
                      className="px-3 py-1.5 rounded bg-[var(--color-primary)] dark:bg-[var(--color-primary-dark)] text-[var(--text-on-primary)] text-sm disabled:opacity-50"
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

      {/* FR-GROUP-01, 03, 04: Danh sách thành viên */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <h2 className="text-base font-semibold">
            Thành viên nhóm ({members.length})
          </h2>

          <button
            type="button"
            disabled={busyId === "leave-group"}
            onClick={() => void onLeaveGroup()}
            className="px-3 py-1.5 rounded border border-[var(--color-danger)] dark:border-[var(--color-danger-dark)] text-[var(--color-danger)] dark:text-[var(--color-danger-dark)] text-sm disabled:opacity-50"
          >
            {busyId === "leave-group" ? "Đang xử lý..." : "Rời nhóm"}
          </button>
        </div>

        <div className="divide-y divide-[var(--border-color)] dark:divide-[var(--border-color-dark)] border border-[var(--border-color)] dark:border-[var(--border-color-dark)] rounded-lg">
          {members.map((member) => (
            <div
              key={member.user_id}
              className="p-4 flex items-center justify-between gap-4 flex-wrap"
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium">{member.full_name}</span>
                  <span className="text-xs px-2 py-0.5 rounded-full border border-[var(--border-color)] dark:border-[var(--border-color-dark)] text-[var(--text-secondary)] dark:text-[var(--text-secondary-dark)]">
                    {ROLE_LABEL[member.role]}
                  </span>
                </div>
                <p className="text-xs text-[var(--text-muted)] dark:text-[var(--text-muted-dark)]">
                  {member.student_code ? `${member.student_code} · ` : ""}
                  {member.email}
                </p>
              </div>

              {isLeader && member.role !== "leader" && (
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busyId === member.user_id}
                    onClick={() => void onToggleDeputy(member)}
                    className="px-3 py-1.5 rounded border border-[var(--border-color)] dark:border-[var(--border-color-dark)] text-xs disabled:opacity-50"
                  >
                    {member.role === "deputy"
                      ? "Gỡ Phó nhóm"
                      : "Bổ nhiệm Phó nhóm"}
                  </button>
                  <button
                    type="button"
                    disabled={busyId === member.user_id}
                    onClick={() => void onTransferLeader(member)}
                    className="px-3 py-1.5 rounded bg-[var(--color-primary)] dark:bg-[var(--color-primary-dark)] text-[var(--text-on-primary)] text-xs disabled:opacity-50"
                  >
                    Chuyển Trưởng nhóm
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
