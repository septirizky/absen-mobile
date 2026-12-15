/**
 * The leave details of the last downloaded letter, kept on the phone.
 *
 * The letter is step 1 (download, get it signed — often on paper, days later) and the
 * request is step 2. Remembering what the letter said lets the request form start from
 * the same type, dates and reason instead of asking for them twice.
 *
 * localStorage can be missing or throw (private mode, cleared data); every access is
 * guarded and a missing draft simply means an empty form.
 */
export type LetterDraft = {
  leaveType: string;
  startDate: string;
  endDate: string;
  notes: string;
  savedAt: string; // ISO date the letter was downloaded
};

const KEY = "leaveLetterDraft";

export function loadLetterDraft(): LetterDraft | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as LetterDraft;
    return d && d.leaveType && d.startDate && d.endDate ? d : null;
  } catch {
    return null;
  }
}

export function saveLetterDraft(d: LetterDraft): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(d));
  } catch {
    /* storage unavailable: the form just starts empty next time */
  }
}

export function clearLetterDraft(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing to clear */
  }
}
