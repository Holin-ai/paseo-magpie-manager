// React Native's global declaration omits Node's static AbortSignal.timeout.
export function deadline(ms: number) {
  return (AbortSignal as typeof AbortSignal & {timeout(ms: number): AbortSignal}).timeout(ms);
}
