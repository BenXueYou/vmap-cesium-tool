export type TrajectoryTexture = 0 | 1 | 2 | 3;

// 缺失、空值及非法值不叠加白色纹理；0 表示在彩色底线内部叠加白色实线。
export const normalizeTrajectoryTexture = (value: unknown): TrajectoryTexture | undefined => {
  if (value === 0 || value === "0") return 0;
  if (value === 1 || value === "1") return 1;
  if (value === 2 || value === "2") return 2;
  if (value === 3 || value === "3") return 3;
  return undefined;
};
