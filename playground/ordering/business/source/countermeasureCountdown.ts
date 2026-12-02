/** 后端给的是剩余秒数，0 仍表示字段存在。 */
export const hasCountermeasureCountdown = (value: unknown) =>
  value != null && value !== "";

/** -1 表示持续反制，没有结束倒计时。 */
export const isContinuousCountermeasure = (value: unknown) =>
  value === -1 || value === "-1";

export const getCountermeasureRemainingSeconds = (
  value: unknown,
  receivedAt: number | undefined,
  now: number,
): number | null => {
  if (!hasCountermeasureCountdown(value)) return null;
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds < 0) return null;
  return Math.max(0, Math.ceil(seconds - (now - (receivedAt ?? now)) / 1000));
};
