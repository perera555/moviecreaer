import "server-only";
import { spawn } from "node:child_process";

/**
 * Free built-in narrator voice for the photo preview (no AI service, no keys). Uses the speech engine
 * that comes with the operating system: Windows Speech (System.Speech) on Windows, espeak-ng on Linux
 * (installed in the Docker image). The text is read from a file, never passed on a command line.
 * Returns false when no engine is available; the preview is then made without a voice.
 */

const WINDOWS_SCRIPT =
  "Add-Type -AssemblyName System.Speech;" +
  "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer;" +
  "$s.Rate = -1;" +
  "$s.SetOutputToWaveFile($env:CF_TTS_OUT);" +
  "$s.Speak([IO.File]::ReadAllText($env:CF_TTS_IN, [Text.Encoding]::UTF8));" +
  "$s.Dispose()";

function run(cmd: string, args: string[], env: Record<string, string> = {}, timeoutMs = 60_000): Promise<boolean> {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(cmd, args, { windowsHide: true, stdio: "ignore", env: { ...process.env, ...env } });
    } catch {
      return resolve(false);
    }
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.on("error", () => {
      clearTimeout(timer);
      resolve(false);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve(code === 0);
    });
  });
}

/** Speaks the text in `textPath` (UTF-8) into a WAV file at `wavPath`. Both are absolute paths. */
export async function speakToWav(textPath: string, wavPath: string): Promise<boolean> {
  if (process.platform === "win32") {
    return run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", WINDOWS_SCRIPT], { CF_TTS_IN: textPath, CF_TTS_OUT: wavPath });
  }
  return run(process.env.ESPEAK_PATH || "espeak-ng", ["-s", "150", "-f", textPath, "-w", wavPath]);
}
