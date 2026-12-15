export function formatTime(timeStr: string): string {
  if (!timeStr) return "-";

  const timeParts = timeStr.split(":");

  if (timeParts.length >= 2) {
    const hours = timeParts[0].padStart(2, "0");
    const minutes = timeParts[1].padStart(2, "0");
    return `${hours}:${minutes}`;
  }

  return timeStr;
}
