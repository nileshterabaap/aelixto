export function shouldSuspendOnHandoff(visible: boolean, hardSuspendDisabled: boolean, cycleUsed: boolean): boolean {
  // Never erase a card that the person can still see. API/native players pause
  // in place; the existing destructive stop remains available off-screen.
  return !visible && !hardSuspendDisabled && !cycleUsed;
}