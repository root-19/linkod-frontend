/**
 * Formats a capture timestamp for lists: just the time for today, otherwise
 * the date as well (history spans days, and a bare time is ambiguous).
 */
export function formatPostTime(postTime: number): string {
  const date = new Date(postTime);
  const now = new Date();
  const time = date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
  if (date.toDateString() === now.toDateString()) {
    return time;
  }
  const day = date.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() !== now.getFullYear() ? {year: 'numeric'} : {}),
  });
  return `${day}, ${time}`;
}
