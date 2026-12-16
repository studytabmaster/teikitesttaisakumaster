import { describe, expect, it } from "vitest";
import { getPollPercent, isRoomUnread, upsertMessage, validatePollDraft, type GroupMessage } from "@/lib/openChat";

const message: GroupMessage = {
  id: "1",
  group_id: "g1",
  sender_id: "u1",
  content: "hello",
  image_url: null,
  media_type: "text",
  reply_to_id: null,
  poll_options: null,
  poll_anonymous: false,
  created_at: "2026-12-16T00:00:00.000Z",
};

describe("投票ルール", () => {
  it("質問は1〜200文字に制限する", () => {
    expect(validatePollDraft("", ["A", "B"])).toBe("質問は1〜200文字で入力してください");
    expect(validatePollDraft("x".repeat(201), ["A", "B"])).toBe("質問は1〜200文字で入力してください");
  });

  it("空欄を除いた選択肢を2〜4個に制限する", () => {
    expect(validatePollDraft("質問", ["A", ""])).toBe("選択肢は2〜4個で入力してください");
    expect(validatePollDraft("質問", ["A", "B"])).toBeNull();
  });

  it("重複する選択肢を拒否する", () => {
    expect(validatePollDraft("質問", ["同じ", "同じ"])).toBe("同じ選択肢は使えません");
  });

  it("選択肢を80文字以内に制限する", () => {
    expect(validatePollDraft("質問", ["x".repeat(81), "B"])).toBe("各選択肢は80文字以内で入力してください");
  });

  it("得票率を四捨五入し、0票では0%を返す", () => {
    expect(getPollPercent(1, 3)).toBe(33);
    expect(getPollPercent(0, 0)).toBe(0);
  });
});

describe("未読とメッセージ反映", () => {
  it("最終活動が既読時刻より新しいときだけ未読にする", () => {
    expect(isRoomUnread("2026-12-16T00:01:00.000Z", "2026-12-16T00:00:00.000Z")).toBe(true);
    expect(isRoomUnread("2026-12-16T00:00:00.000Z", "2026-12-16T00:00:00.000Z")).toBe(false);
  });

  it("同じIDの受信メッセージを重複させない", () => {
    const first = upsertMessage([], message);
    const second = upsertMessage(first, { ...message, content: "updated" });
    expect(second).toHaveLength(1);
    expect(second[0]?.content).toBe("updated");
  });
});
