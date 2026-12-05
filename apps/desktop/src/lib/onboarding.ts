const prefix = "mailbit.onboarding.complete.";
const completed = new Set<string>();
let revealInbox = false;

export function prepareInboxReveal() { revealInbox = true; }
export function consumeInboxReveal() {
  const reveal = revealInbox;
  revealInbox = false;
  return reveal;
}

export function onboardingComplete(userId: string) {
  if (completed.has(userId)) return true;
  try { return localStorage.getItem(prefix + userId) === "1"; }
  catch { return false; }
}

export function completeOnboarding(userId: string) {
  completed.add(userId);
  try { localStorage.setItem(prefix + userId, "1"); }
  catch { /* Onboarding can still be completed for this visit. */ }
}
