import { execFile } from "node:child_process";

// Opens the panel in the default browser (used by the Windows launcher).
export function openBrowser(url) {
  const [cmd, args] =
    process.platform === "win32"
      ? ["cmd", ["/c", "start", "", url]]
      : process.platform === "darwin"
        ? ["open", [url]]
        : ["xdg-open", [url]];
  execFile(cmd, args, () => {});
}
