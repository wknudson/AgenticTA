export const MATCH_DRAG_TYPE = 'application/x-agenticta-match';

export function matchingDropIndex(payload: string, activityId: number, cardIndex: number, optionCount: number): number | null {
  try {
    const data = JSON.parse(payload);
    if (data.activityId !== activityId || data.cardIndex !== cardIndex || !Number.isInteger(data.optionIndex)
      || data.optionIndex < 0 || data.optionIndex >= optionCount) return null;
    return data.optionIndex;
  } catch { return null; }
}
