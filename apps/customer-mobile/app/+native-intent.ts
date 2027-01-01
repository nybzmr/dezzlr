// Resolve old notification URLs before Android selects a tab. A hidden tab
// can fall back to the first visible tab before its component mounts.
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  return path.replace(/^(dezzlr:\/\/\/?|\/?)inbox\/?(?=[?#]|$)/i, '$1help');
}
